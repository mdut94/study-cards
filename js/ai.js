// Sends photos / PDFs of notes to the card generator (the Cloudflare Worker),
// which asks Claude to write flashcards and sends them back.

const SETTINGS_KEY = 'study-cards-settings';
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_SIDE = 2000; // pixels; big phone photos are shrunk before upload

// The card generator's address is built in, so nobody has to type it.
// (It can still be changed under Settings → Advanced, e.g. if you move the worker.)
export const DEFAULT_WORKER_URL = 'https://study-cards.thanjekwayomduduzi.workers.dev';

const clean = (url) => String(url || '').trim().replace(/\/+$/, '');

export function getSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  } catch {}
  return { workerUrl: clean(saved.workerUrl) || DEFAULT_WORKER_URL, accessCode: saved.accessCode || '' };
}

export function saveSettings(s) {
  const url = clean(s.workerUrl);
  localStorage.setItem(
    SETTINGS_KEY,
    // Only store the address if it differs from the built-in one, so future updates to the default still apply.
    JSON.stringify({ workerUrl: url && url !== DEFAULT_WORKER_URL ? url : '', accessCode: String(s.accessCode || '').trim() })
  );
}

export const isConfigured = () => !!getSettings().accessCode;

// Setup link: opening https://…/study-cards/?code=XXXX saves the access code once,
// then removes it from the address bar so it isn't left in history or bookmarks.
export function takeCodeFromLink() {
  const params = new URLSearchParams(location.search);
  const code = params.get('code');
  if (!code) return false;
  saveSettings({ ...getSettings(), accessCode: code });
  params.delete('code');
  const rest = params.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  return true;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function shrinkImage(file) {
  const bitmap = await createImageBitmap(file); // respects photo rotation
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

export async function fileToPart(file) {
  if (file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf')) {
    if (file.size > MAX_PDF_BYTES) throw new Error(`"${file.name}" is too big (max 25 MB). Try splitting the PDF.`);
    return { mediaType: 'application/pdf', data: await blobToBase64(file) };
  }
  if (file.type.startsWith('image/')) {
    return { mediaType: 'image/jpeg', data: await blobToBase64(await shrinkImage(file)) };
  }
  throw new Error(`"${file.name}" isn't a photo or PDF.`);
}

// detail: 'fewer' | 'normal' | 'more'
export async function generateCards({ files, detail = 'normal', focus = '' }) {
  const { workerUrl, accessCode } = getSettings();
  if (!accessCode) throw new Error('Enter your access code in Settings first.');

  const parts = [];
  for (const f of files) parts.push(await fileToPart(f));

  let res;
  try {
    res = await fetch(`${workerUrl}/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-code': accessCode },
      body: JSON.stringify({ files: parts, detail, focus }),
    });
  } catch {
    throw new Error("Couldn't reach the card generator. Check your internet connection.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `The card generator returned an error (${res.status}).`);
  const cards = (body.cards || [])
    .map((c) => ({ front: String(c.front || '').trim(), back: String(c.back || '').trim() }))
    .filter((c) => c.front && c.back);
  if (!cards.length) throw new Error("No cards could be made from that. Is the photo clear and the right way up?");
  return { title: body.title || '', cards };
}

export async function testConnection(workerUrl, accessCode) {
  const res = await fetch(`${clean(workerUrl) || DEFAULT_WORKER_URL}/check`, { headers: { 'x-access-code': String(accessCode).trim() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
  return true;
}
