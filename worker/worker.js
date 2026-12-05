// Cloudflare Worker: the "card generator".
//
// The phone app sends photos / PDFs here. This worker keeps the Anthropic API key
// secret, asks Claude to write flashcards, and sends the cards back as JSON.
//
// Settings (in the Cloudflare dashboard → your worker → Settings → Variables and Secrets):
//   ANTHROPIC_API_KEY  (secret)  your key from console.anthropic.com
//   ACCESS_CODE        (secret)  any password you choose; the app must send the same one
//   ALLOWED_ORIGIN     (text)    your app's address, e.g. https://yourname.github.io
//   MODEL              (text, optional) defaults to claude-sonnet-5-5

const DEFAULT_MODEL = 'claude-sonnet-5-5';

const DETAIL = {
  fewer: 'Only make cards for the most important ideas: the main concepts, key definitions and big facts. Skip minor details.',
  normal: 'Make a card for every important idea, definition, fact, formula and process in the notes.',
  more: 'Be thorough: cover every definition, fact, example, list item, formula and detail that could come up in a test.',
};

const PROMPT = `These are a student's study notes. Turn them into flashcards she can use to study for a test.

Rules for good flashcards:
- One idea per card. Split long lists or multi-part facts into several cards.
- Front: a clear, specific question (or a term to define). It must make sense on its own, without seeing the notes.
- Back: a short, correct answer, usually one sentence or a few words. Use a short list only when the answer really is a list.
- Use only what is in the notes. Do not add facts that are not there.
- Keep her terms, names and wording where you can, so the cards match what she has to learn.
- Write the cards in the same language as the notes.
- Ignore anything you can't read clearly instead of guessing.
- Keep cards in the same order as the notes.

Also give a short title for the deck (3–6 words) based on the topic.`;

const TOOL = {
  name: 'save_flashcards',
  description: 'Save the flashcards made from the notes.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short deck title based on the topic' },
      cards: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            front: { type: 'string', description: 'Question or term' },
            back: { type: 'string', description: 'Answer' },
          },
          required: ['front', 'back'],
        },
      },
    },
    required: ['title', 'cards'],
  },
};

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGIN || '*').split(',').map((s) => s.trim().replace(/\/+$/, ''));
  const allow = allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : allowed[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'content-type, x-access-code',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'content-type': 'application/json' } });
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    if (!env.ACCESS_CODE || request.headers.get('x-access-code') !== env.ACCESS_CODE) {
      return json({ error: 'Wrong access code. Check it in Settings.' }, 401, cors);
    }
    if (url.pathname === '/check') {
      if (!env.ANTHROPIC_API_KEY) return json({ error: 'The worker has no ANTHROPIC_API_KEY set.' }, 500, cors);
      return json({ ok: true }, 200, cors);
    }
    if (url.pathname !== '/generate' || request.method !== 'POST') return json({ error: 'Not found' }, 404, cors);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Bad request.' }, 400, cors);
    }
    const files = Array.isArray(body.files) ? body.files.slice(0, 20) : [];
    if (!files.length) return json({ error: 'No files were sent.' }, 400, cors);

    const content = files.map((f) =>
      f.mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.data } }
        : { type: 'image', source: { type: 'base64', media_type: f.mediaType || 'image/jpeg', data: f.data } }
    );
    let text = `${PROMPT}\n\nHow many cards: ${DETAIL[body.detail] || DETAIL.normal}`;
    const focus = String(body.focus || '').slice(0, 300).trim();
    if (focus) text += `\n\nShe asked you to focus on: ${focus}`;
    content.push({ type: 'text', text });

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: env.MODEL || DEFAULT_MODEL,
        max_tokens: 16000,
        tools: [TOOL],
        tool_choice: { type: 'tool', name: TOOL.name },
        messages: [{ role: 'user', content }],
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `Claude API error ${res.status}`;
      return json({ error: `The AI couldn't make cards: ${msg}` }, 502, cors);
    }
    const tool = (data.content || []).find((b) => b.type === 'tool_use');
    if (!tool) return json({ error: 'The AI did not return any cards. Try again.' }, 502, cors);
    return json({ title: tool.input.title || '', cards: tool.input.cards || [] }, 200, cors);
  },
};
