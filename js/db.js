// Stores decks and cards on the phone itself, using IndexedDB.

const DB_NAME = 'study-cards';
const VERSION = 1;
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('decks')) db.createObjectStore('decks', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('cards')) {
          const cards = db.createObjectStore('cards', { keyPath: 'id' });
          cards.createIndex('deckId', 'deckId');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

const asPromise = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const finished = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

async function store(name, mode = 'readonly') {
  const db = await open();
  return db.transaction(name, mode).objectStore(name);
}

export const db = {
  async decks() {
    const decks = await asPromise((await store('decks')).getAll());
    return decks.sort((a, b) => a.name.localeCompare(b.name));
  },
  async deck(id) {
    return asPromise((await store('decks')).get(id));
  },
  async saveDeck(deck) {
    return asPromise((await store('decks', 'readwrite')).put(deck));
  },
  async createDeck(name) {
    const deck = { id: crypto.randomUUID(), name: name.trim() || 'Untitled deck', created: Date.now() };
    await this.saveDeck(deck);
    return deck;
  },
  async deleteDeck(id) {
    const conn = await open();
    const tx = conn.transaction(['decks', 'cards'], 'readwrite');
    tx.objectStore('decks').delete(id);
    const index = tx.objectStore('cards').index('deckId');
    index.openCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        cursor.delete();
        cursor.continue();
      }
    };
    return finished(tx);
  },
  async cards(deckId) {
    return asPromise((await store('cards')).index('deckId').getAll(deckId));
  },
  async allCards() {
    return asPromise((await store('cards')).getAll());
  },
  async card(id) {
    return asPromise((await store('cards')).get(id));
  },
  async saveCard(card) {
    return asPromise((await store('cards', 'readwrite')).put(card));
  },
  async saveCards(cards) {
    const conn = await open();
    const tx = conn.transaction('cards', 'readwrite');
    cards.forEach((c) => tx.objectStore('cards').put(c));
    return finished(tx);
  },
  async deleteCard(id) {
    return asPromise((await store('cards', 'readwrite')).delete(id));
  },

  // Backup: everything as one JSON object.
  async exportAll() {
    return { app: 'study-cards', version: 1, exported: new Date().toISOString(), decks: await this.decks(), cards: await this.allCards() };
  },
  async importAll(data) {
    if (!data || !Array.isArray(data.decks) || !Array.isArray(data.cards)) throw new Error('That file is not a Study Cards backup.');
    const conn = await open();
    const tx = conn.transaction(['decks', 'cards'], 'readwrite');
    data.decks.forEach((d) => tx.objectStore('decks').put(d));
    data.cards.forEach((c) => tx.objectStore('cards').put(c));
    await finished(tx);
    return { decks: data.decks.length, cards: data.cards.length };
  },
};
