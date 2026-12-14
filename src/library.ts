// "Your songs": files you've uploaded, kept in this browser's IndexedDB so they
// show up in the song list next visit. Sharing a reviewed copy is a separate publisher action.
const DB = "piano";
const STORE = "songs";

export interface SavedSong {
  name: string; // file name, also the key
  title: string;
  file: ArrayBuffer | Blob; // Older saves use Blob. WebKit can fail to persist file-backed blobs.
  playbackName?: string; // for PDF uploads, file contains the recognized MusicXML
  pdfHash?: string;
  pdfTitle?: string;
  reference?: { name: string; file: ArrayBuffer; source?: string; href?: string };
  pdfVersion?: number;
  pdfReader?: "engraved" | "optical";
  added: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "name" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const req = fn(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(req.result);
    transaction.onabort = () => reject(transaction.error);
    db.close();
  });
}

export const listSongs = () =>
  run<SavedSong[]>("readonly", (s) => s.getAll()).then((all) => all.sort((a, b) => a.title.localeCompare(b.title)));
export const getSong = (name: string) => run<SavedSong | undefined>("readonly", (s) => s.get(name));
export const saveSong = (song: SavedSong) => run("readwrite", (s) => s.put(song));
export const forgetSong = (name: string) => run("readwrite", (s) => s.delete(name));
