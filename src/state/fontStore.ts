// Hochgeladene Schriften liegen als Binärdaten in IndexedDB (localStorage wäre
// dafür zu klein). Alle Funktionen schlucken Fehler: Ohne Datenbank bleibt die
// Schrift einfach nur bis zum Neuladen verfügbar.

export interface StoredFont {
  id: string;
  name: string;
  data: ArrayBuffer;
}

const DB = 'laserstudio';
const STORE = 'fonts';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB nicht verfügbar'));
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('IndexedDB-Fehler'));
        };
      }),
  );
}

export async function listStoredFonts(): Promise<StoredFont[]> {
  try {
    return await run('readonly', (s) => s.getAll() as IDBRequest<StoredFont[]>);
  } catch {
    return [];
  }
}

export async function putStoredFont(font: StoredFont): Promise<boolean> {
  try {
    await run('readwrite', (s) => s.put(font));
    return true;
  } catch {
    return false;
  }
}

export async function deleteStoredFont(id: string): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(id));
  } catch {
    /* nichts zu tun */
  }
}
