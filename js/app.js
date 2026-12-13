import { db } from './db.js';
import { newCard, schedule, previews, counts, buildQueue, Rating } from './srs.js';
import { generateCards, getSettings, saveSettings, isConfigured, testConnection, takeCodeFromLink, DEFAULT_WORKER_URL } from './ai.js';

const app = document.getElementById('app');
const DRAFT_KEY = 'study-cards-draft';

// ---------- small helpers ----------

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const go = (hash) => (location.hash = hash);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function toast(msg) {
  document.querySelectorAll('.toast').forEach((t) => t.remove()); // one message at a time
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, 2600);
}

function getDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
  } catch {
    return null;
  }
}
const setDraft = (d) => (d ? localStorage.setItem(DRAFT_KEY, JSON.stringify(d)) : localStorage.removeItem(DRAFT_KEY));

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 2 + 'px';
}
document.addEventListener('input', (e) => {
  if (e.target.matches('textarea')) autoGrow(e.target);
});
const growAll = () => $$('textarea').forEach(autoGrow);

const icons = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>',
  file: '<svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
};

function header(title, { back = null, right = '' } = {}) {
  return `<header class="bar">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Back">${icons.back}</a>` : '<span class="bar-spacer"></span>'}
    <h1>${esc(title)}</h1>
    ${right || '<span class="bar-spacer"></span>'}
  </header>`;
}

// A pop-up editor for one card. Resolves with {front, back}, 'delete', or null.
function editDialog(card, { allowDelete = true, title = 'Edit card' } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'sheet';
    dlg.innerHTML = `<form method="dialog">
      <h2>${esc(title)}</h2>
      <label>Front (question)<textarea name="front" rows="2" required>${esc(card.front)}</textarea></label>
      <label>Back (answer)<textarea name="back" rows="3" required>${esc(card.back)}</textarea></label>
      <div class="row">
        ${allowDelete ? `<button type="button" class="btn danger ghost" data-act="delete">${icons.trash} Delete</button>` : ''}
        <span class="grow"></span>
        <button type="button" class="btn ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </div>
    </form>`;
    document.body.append(dlg);
    const done = (v) => {
      dlg.close();
      dlg.remove();
      resolve(v);
    };
    dlg.querySelector('[data-act=cancel]').onclick = () => done(null);
    dlg.querySelector('[data-act=delete]')?.addEventListener('click', () => {
      if (confirm('Delete this card?')) done('delete');
    });
    dlg.querySelector('form').onsubmit = (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      done({ front: f.get('front').trim(), back: f.get('back').trim() });
    };
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      done(null);
    });
    dlg.showModal();
    dlg.querySelectorAll('textarea').forEach(autoGrow);
  });
}

// ---------- Home: list of decks ----------

async function viewHome() {
  const decks = await db.decks();
  const allCards = await db.allCards();
  const draft = getDraft();
  const rows = decks.map((d) => {
    const c = counts(allCards.filter((x) => x.deckId === d.id));
    const todo = c.due + c.new;
    return `<li><a class="deck" href="#/deck/${d.id}">
      <div><strong>${esc(d.name)}</strong><small>${plural(c.total, 'card')}</small></div>
      <div class="pills">
        ${c.due ? `<span class="pill due">${c.due} due</span>` : ''}
        ${c.new ? `<span class="pill new">${c.new} new</span>` : ''}
        ${!todo && c.total ? '<span class="pill done">Done ✓</span>' : ''}
      </div></a></li>`;
  });

  app.innerHTML = `
    ${header('Study Cards', { right: `<a class="icon-btn" href="#/settings" aria-label="Settings">${icons.gear}</a>` })}
    <main>
      ${!isConfigured() ? `<a class="notice" href="#/settings">🔑 One-time setup: tap here to enter your access code.</a>` : ''}
      ${draft ? `<a class="notice info" href="#/draft">📝 You have ${plural(draft.cards.length, 'unsaved card')} waiting for review. Tap to continue.</a>` : ''}
      ${
        decks.length
          ? `<ul class="list">${rows.join('')}</ul>`
          : `<div class="empty"><div class="big">🗂️</div><p>No decks yet.</p><p class="muted">Take a photo of your notes or pick a PDF, and the app will turn it into flashcards.</p></div>`
      }
      <button class="link-btn" id="newEmpty">${icons.plus} New empty deck</button>
    </main>
    <a class="fab" href="#/new">${icons.camera}<span>Cards from notes</span></a>`;

  $('#newEmpty').onclick = async () => {
    const name = prompt('Deck name');
    if (!name?.trim()) return;
    const d = await db.createDeck(name);
    go(`#/deck/${d.id}`);
  };
}

// ---------- New: upload notes ----------

async function viewNew(params) {
  const decks = await db.decks();
  const preselect = params.get('deck') || '';
  let files = [];

  app.innerHTML = `
    ${header('Cards from notes', { back: preselect ? `#/deck/${preselect}` : '#/' })}
    <main>
      <section class="panel">
        <h2>1. Add your notes</h2>
        <div class="pick">
          <label class="pick-btn">${icons.camera}<span>Take a photo</span>
            <input type="file" accept="image/*" capture="environment" hidden id="cam"></label>
          <label class="pick-btn">${icons.file}<span>Photos or PDF</span>
            <input type="file" accept="image/*,application/pdf" multiple hidden id="pick"></label>
        </div>
        <ul class="files" id="files"></ul>
        <p class="muted small">Tip: you can add several pages. Take one photo per page, in good light.</p>
      </section>

      <section class="panel">
        <h2>2. Which deck?</h2>
        <select id="deck">
          <option value="">➕ New deck</option>
          ${decks.map((d) => `<option value="${d.id}" ${d.id === preselect ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
        </select>
        <input id="deckName" placeholder="New deck name (optional – we'll suggest one)" ${preselect ? 'hidden' : ''}>
      </section>

      <section class="panel">
        <h2>3. How many cards?</h2>
        <div class="seg" id="detail">
          <button data-v="fewer">Key points</button>
          <button data-v="normal" class="on">Normal</button>
          <button data-v="more">Very detailed</button>
        </div>
        <input id="focus" placeholder="Focus on… (optional, e.g. “only the definitions”)">
      </section>

      <button class="btn primary block" id="go" disabled>Make flashcards</button>
      <p class="error" id="err" hidden></p>
    </main>
    <div class="overlay" id="busy" hidden><div class="spinner"></div><p>Reading your notes…</p><p class="muted small">This can take up to a minute.</p></div>`;

  const renderFiles = () => {
    $('#files').innerHTML = files
      .map((f, i) => {
        const thumb = f.type.startsWith('image/') ? `<img src="${URL.createObjectURL(f)}" alt="">` : `<span class="pdf">PDF</span>`;
        return `<li>${thumb}<span class="fname">${esc(f.name || 'Photo')}</span><button class="icon-btn" data-rm="${i}" aria-label="Remove">${icons.close}</button></li>`;
      })
      .join('');
    $$('[data-rm]').forEach((b) => (b.onclick = () => { files.splice(+b.dataset.rm, 1); renderFiles(); }));
    $('#go').disabled = !files.length;
    $('#go').textContent = files.length ? `Make flashcards from ${plural(files.length, 'file')}` : 'Make flashcards';
  };
  const addFiles = (e) => {
    files.push(...e.target.files);
    e.target.value = '';
    renderFiles();
  };
  $('#cam').onchange = addFiles;
  $('#pick').onchange = addFiles;
  $('#deck').onchange = () => ($('#deckName').hidden = !!$('#deck').value);

  let detail = 'normal';
  $$('#detail button').forEach((b) => (b.onclick = () => {
    detail = b.dataset.v;
    $$('#detail button').forEach((x) => x.classList.toggle('on', x === b));
  }));

  $('#go').onclick = async () => {
    $('#err').hidden = true;
    if (!isConfigured()) return go('#/settings');
    $('#busy').hidden = false;
    try {
      const result = await generateCards({ files, detail, focus: $('#focus').value });
      const deckId = $('#deck').value || null;
      const deckName = deckId ? decks.find((d) => d.id === deckId).name : $('#deckName').value.trim() || result.title || 'My notes';
      setDraft({ deckId, deckName, cards: result.cards });
      go('#/draft');
    } catch (e) {
      $('#err').textContent = e.message;
      $('#err').hidden = false;
    } finally {
      $('#busy').hidden = true;
    }
  };
}

// ---------- Draft: review the generated cards before saving ----------

async function viewDraft() {
  const draft = getDraft();
  if (!draft) return go('#/');

  const cardHtml = (c, i) => `<li class="draft-card" data-i="${i}">
      <div class="draft-head"><span class="num">${i + 1}</span><button class="icon-btn" data-del="${i}" aria-label="Delete card">${icons.trash}</button></div>
      <label>Front<textarea data-f="front" rows="1">${esc(c.front)}</textarea></label>
      <label>Back<textarea data-f="back" rows="1">${esc(c.back)}</textarea></label>
    </li>`;

  const render = () => {
    app.innerHTML = `
      ${header('Check your cards', { back: '#/' })}
      <main class="with-footer">
        <p class="muted">The app wrote ${plural(draft.cards.length, 'card')}. Fix anything that's wrong, delete what you don't need, then save.</p>
        ${draft.deckId ? `<p>Adding to <strong>${esc(draft.deckName)}</strong></p>` : `<label>Deck name<input id="deckName" value="${esc(draft.deckName)}"></label>`}
        <ul class="draft-list">${draft.cards.map(cardHtml).join('')}</ul>
        <button class="btn ghost block" id="add">${icons.plus} Add a card</button>
      </main>
      <footer class="footer">
        <button class="btn ghost" id="discard">Discard</button>
        <button class="btn primary grow" id="save">Save ${plural(draft.cards.length, 'card')}</button>
      </footer>`;
    growAll();

    // keep edits in the saved draft, so nothing is lost if she leaves the page
    $$('.draft-card textarea').forEach((t) => (t.oninput = () => {
      draft.cards[+t.closest('.draft-card').dataset.i][t.dataset.f] = t.value;
      setDraft(draft);
    }));
    $('#deckName')?.addEventListener('input', (e) => { draft.deckName = e.target.value; setDraft(draft); });
    $$('[data-del]').forEach((b) => (b.onclick = () => { draft.cards.splice(+b.dataset.del, 1); setDraft(draft); render(); }));
    $('#add').onclick = () => {
      draft.cards.push({ front: '', back: '' });
      setDraft(draft);
      render();
      const last = $$('.draft-card').at(-1);
      last.scrollIntoView({ behavior: 'smooth', block: 'center' });
      last.querySelector('textarea').focus();
    };
    $('#discard').onclick = () => {
      if (!confirm('Throw away these cards?')) return;
      setDraft(null);
      go('#/');
    };
    $('#save').onclick = async () => {
      const good = draft.cards.map((c) => ({ front: c.front.trim(), back: c.back.trim() })).filter((c) => c.front && c.back);
      if (!good.length) return toast('There are no complete cards to save.');
      let deckId = draft.deckId;
      if (!deckId || !(await db.deck(deckId))) deckId = (await db.createDeck(draft.deckName)).id;
      await db.saveCards(good.map((c) => newCard(deckId, c.front, c.back)));
      setDraft(null);
      toast(`Saved ${plural(good.length, 'card')}`);
      go(`#/deck/${deckId}`);
    };
  };
  render();
}

// ---------- Deck: cards in one deck ----------

async function viewDeck(id) {
  const deck = await db.deck(id);
  if (!deck) return go('#/');
  const cards = (await db.cards(id)).sort((a, b) => a.created - b.created);
  const c = counts(cards);
  const todo = c.due + c.new;
  const stateLabel = { new: 'New', learning: 'Learning', relearning: 'Relearning', review: 'Review' };

  app.innerHTML = `
    ${header(deck.name, { back: '#/', right: `<button class="icon-btn" id="menu" aria-label="Deck options">${icons.edit}</button>` })}
    <main>
      <div class="stats">
        <div><b>${c.due}</b><span>due</span></div>
        <div><b>${c.new}</b><span>new today</span></div>
        <div><b>${c.total}</b><span>total</span></div>
      </div>
      ${
        todo
          ? `<a class="btn primary block big" href="#/study/${id}">Study now · ${todo}</a>`
          : `<div class="btn block big done-box">${c.total ? '🎉 All done for today' : 'No cards yet'}</div>`
      }
      <div class="row">
        <a class="btn ghost grow" href="#/new?deck=${id}">${icons.camera} From notes</a>
        <button class="btn ghost grow" id="addCard">${icons.plus} Add card</button>
      </div>
      ${cards.length > 8 ? `<input id="search" type="search" placeholder="Search ${plural(cards.length, 'card')}">` : ''}
      <ul class="list cards" id="cardList">
        ${cards
          .map((k) => `<li><button class="card-row" data-id="${k.id}">
            <span class="q">${esc(k.front)}</span><span class="a">${esc(k.back)}</span>
            <span class="tag ${k.state}">${stateLabel[k.state]}</span></button></li>`)
          .join('')}
      </ul>
    </main>`;

  $('#search')?.addEventListener('input', (e) => {
    const q = e.target.value.toLowerCase();
    $$('#cardList li').forEach((li) => (li.hidden = q && !li.textContent.toLowerCase().includes(q)));
  });

  $('#addCard').onclick = async () => {
    const r = await editDialog({ front: '', back: '' }, { allowDelete: false, title: 'New card' });
    if (r && r.front && r.back) {
      await db.saveCard(newCard(id, r.front, r.back));
      viewDeck(id);
    }
  };

  $$('.card-row').forEach((b) => (b.onclick = async () => {
    const card = cards.find((k) => k.id === b.dataset.id);
    const r = await editDialog(card);
    if (r === 'delete') await db.deleteCard(card.id);
    else if (r && r.front && r.back) await db.saveCard({ ...card, ...r });
    else return;
    viewDeck(id);
  }));

  $('#menu').onclick = () => {
    const dlg = document.createElement('dialog');
    dlg.className = 'sheet';
    dlg.innerHTML = `<form method="dialog">
      <h2>Deck options</h2>
      <label>Deck name<input name="name" value="${esc(deck.name)}" required></label>
      <div class="row">
        <button type="button" class="btn danger ghost" data-act="delete">${icons.trash} Delete deck</button>
        <span class="grow"></span>
        <button type="button" class="btn ghost" data-act="cancel">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </div></form>`;
    document.body.append(dlg);
    const close = () => { dlg.close(); dlg.remove(); };
    dlg.querySelector('[data-act=cancel]').onclick = close;
    dlg.querySelector('[data-act=delete]').onclick = async () => {
      if (!confirm(`Delete "${deck.name}" and all ${plural(cards.length, 'card')}? This can't be undone.`)) return;
      close();
      await db.deleteDeck(id);
      toast('Deck deleted');
      go('#/');
    };
    dlg.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const name = new FormData(e.target).get('name').trim();
      close();
      if (name && name !== deck.name) {
        await db.saveDeck({ ...deck, name });
        viewDeck(id);
      }
    };
    dlg.showModal();
  };
}

// ---------- Study ----------

async function viewStudy(id) {
  const deck = await db.deck(id);
  if (!deck) return go('#/');
  let queue = buildQueue(await db.cards(id));
  let reviewed = 0;

  const finish = () => {
    app.innerHTML = `
      ${header(deck.name, { back: `#/deck/${id}` })}
      <main class="center">
        <div class="big">🎉</div>
        <h2>Well done!</h2>
        <p>You reviewed ${plural(reviewed, 'card')}.</p>
        <a class="btn primary block" href="#/deck/${id}">Back to deck</a>
        <a class="btn ghost block" href="#/">Home</a>
      </main>`;
  };

  const show = () => {
    if (!queue.length) return finish();
    // Show whatever is due next. If only "learning" cards waiting a few minutes remain, show them early.
    const now = Date.now();
    queue.sort((a, b) => (a.state === 'new') - (b.state === 'new') || a.due - b.due);
    const dueNow = queue.findIndex((k) => k.state === 'new' || k.due <= now);
    const idx = dueNow === -1 ? 0 : dueNow;
    const card = queue[idx];
    const pv = previews(card);

    app.innerHTML = `
      <header class="bar">
        <a class="icon-btn" href="#/deck/${id}" aria-label="Stop">${icons.close}</a>
        <h1>${queue.length} left</h1>
        <button class="icon-btn" id="edit" aria-label="Edit card">${icons.edit}</button>
      </header>
      <main class="study">
        <div class="flash" id="flash">
          <div class="side front">${esc(card.front)}</div>
          <div class="side back" id="back" hidden><hr>${esc(card.back)}</div>
        </div>
      </main>
      <footer class="footer study-footer">
        <button class="btn primary block big" id="reveal">Show answer</button>
        <div class="grades" id="grades" hidden>
          <button class="g again" data-r="${Rating.Again}"><small>${pv[1]}</small>Again</button>
          <button class="g hard" data-r="${Rating.Hard}"><small>${pv[2]}</small>Hard</button>
          <button class="g good" data-r="${Rating.Good}"><small>${pv[3]}</small>Good</button>
          <button class="g easy" data-r="${Rating.Easy}"><small>${pv[4]}</small>Easy</button>
        </div>
      </footer>`;

    const reveal = () => {
      $('#back').hidden = false;
      $('#reveal').hidden = true;
      $('#grades').hidden = false;
    };
    $('#reveal').onclick = reveal;
    $('#flash').onclick = () => $('#back').hidden && reveal();

    $$('#grades .g').forEach((b) => (b.onclick = async () => {
      const updated = schedule(card, +b.dataset.r);
      await db.saveCard(updated);
      reviewed++;
      queue.splice(idx, 1);
      // Cards still being learned come back in this session (within the next hour).
      if (updated.state !== 'review' && updated.due - Date.now() < 60 * 60 * 1000) queue.push(updated);
      show();
    }));

    $('#edit').onclick = async () => {
      const r = await editDialog(card);
      if (r === 'delete') {
        await db.deleteCard(card.id);
        queue.splice(idx, 1);
      } else if (r && r.front && r.back) {
        Object.assign(card, r);
        await db.saveCard(card);
      } else return;
      show();
    };
  };
  show();
}

// ---------- Settings ----------

async function viewSettings() {
  const s = getSettings();
  app.innerHTML = `
    ${header('Settings', { back: '#/' })}
    <main>
      <section class="panel">
        <h2>Access code</h2>
        <p class="muted small">You only need to do this once. Ask whoever set up the app for the code.</p>
        <label>Access code<input id="code" type="password" autocomplete="off" value="${esc(s.accessCode)}"></label>
        <label class="check"><input type="checkbox" id="show"> Show code</label>
        <div class="row">
          <button class="btn ghost grow" id="test">Test</button>
          <button class="btn primary grow" id="save">Save</button>
        </div>
        <details class="advanced">
          <summary>Advanced</summary>
          <label>Card generator address<input id="url" inputmode="url" placeholder="${esc(DEFAULT_WORKER_URL)}" value="${s.workerUrl === DEFAULT_WORKER_URL ? '' : esc(s.workerUrl)}"></label>
          <p class="muted small">Leave this empty to use the built-in one.</p>
        </details>
      </section>
      <section class="panel">
        <h2>Backup</h2>
        <p class="muted small">Cards are saved only on this phone. Make a backup now and then.</p>
        <div class="row">
          <button class="btn ghost grow" id="export">Save backup</button>
          <label class="btn ghost grow">Restore backup<input type="file" accept="application/json,.json" hidden id="import"></label>
        </div>
      </section>
    </main>`;

  const read = () => ({ workerUrl: $('#url').value, accessCode: $('#code').value });
  $('#show').onchange = (e) => ($('#code').type = e.target.checked ? 'text' : 'password');
  $('#save').onclick = () => {
    if (!read().accessCode.trim()) return toast('Enter the access code first.');
    saveSettings(read());
    toast('Saved');
    go('#/');
  };
  $('#test').onclick = async () => {
    try {
      await testConnection(read().workerUrl, read().accessCode);
      toast('✅ Connected');
    } catch (e) {
      toast('❌ ' + (e.message || 'Could not connect'));
    }
  };
  $('#export').onclick = async () => {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `study-cards-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  };
  $('#import').onchange = async (e) => {
    try {
      const r = await db.importAll(JSON.parse(await e.target.files[0].text()));
      toast(`Restored ${plural(r.decks, 'deck')} and ${plural(r.cards, 'card')}`);
    } catch (err) {
      toast(err.message || 'Could not read that file');
    }
  };
}

// ---------- router ----------

async function route() {
  const [path, query] = location.hash.replace(/^#/, '').split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query || '');
  window.scrollTo(0, 0);
  try {
    if (parts[0] === 'new') await viewNew(params);
    else if (parts[0] === 'draft') await viewDraft();
    else if (parts[0] === 'deck' && parts[1]) await viewDeck(parts[1]);
    else if (parts[0] === 'study' && parts[1]) await viewStudy(parts[1]);
    else if (parts[0] === 'settings') await viewSettings();
    else await viewHome();
  } catch (e) {
    console.error(e);
    app.innerHTML = `${header('Something went wrong', { back: '#/' })}<main><p class="error">${esc(e.message)}</p></main>`;
  }
}

window.addEventListener('hashchange', route);
const fromSetupLink = takeCodeFromLink();
route();
if (fromSetupLink) toast('✅ All set! You can start making cards.');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js');
navigator.storage?.persist?.(); // ask the phone not to clear the cards when space is low
