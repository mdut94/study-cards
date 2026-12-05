// Sends photos / PDFs of notes to the card generator (the Cloudflare Worker),
// which asks Claude to write flashcards and sends them back.

const SETTINGS_KEY = 'study-cards-settings';
const MAX_PDF_BYTES = 25 * 1024 * 1024;
const MAX_IMAGE_SIDE = 2000; // pixels; big phone photos are shrunk before upload

export function getSettings() {
  try {
    return { workerUrl: '', accessCode: '', ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch {
    return { workerUrl: '', accessCode: '' };
  }
}

export function saveSettings(s) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ workerUrl: s.workerUrl.trim().replace(/\/+$/, ''), accessCode: s.accessCode.trim() }));
}

export const isConfigured = () => !!getSettings().workerUrl;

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
  if (!workerUrl) throw new Error('The card generator is not set up yet. Open Settings first.');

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
  const res = await fetch(`${workerUrl.trim().replace(/\/+$/, '')}/check`, { headers: { 'x-access-code': accessCode.trim() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Error ${res.status}`);
  return true;
}
