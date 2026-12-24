import type { LocalEntry, RefData } from "./types";

/**
 * Tiny promise wrapper over IndexedDB (no dependency). IndexedDB — not
 * localStorage — because entries hold photos (Blobs) and localStorage is
 * ~5 MB, string-only and gets wiped more eagerly.
 */
const DB_NAME = "pennypal-field";
const DB_VERSION = 1;
const ENTRIES = "entries";
const REF = "ref";

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("This browser can't store data offline (IndexedDB unavailable)."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(ENTRIES)) db.createObjectStore(ENTRIES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(REF)) db.createObjectStore(REF);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error("Could not open local storage"));
    };
  });
  return dbPromise;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: string, mode: IDBTransactionMode) {
  const db = await openDb();
  return db.transaction(name, mode).objectStore(name);
}

export async function putEntry(entry: LocalEntry): Promise<void> {
  const s = await store(ENTRIES, "readwrite");
  await wrap(s.put(entry));
}

export async function getEntry(id: string): Promise<LocalEntry | undefined> {
  const s = await store(ENTRIES, "readonly");
  return wrap(s.get(id));
}

export async function getAllEntries(): Promise<LocalEntry[]> {
  const s = await store(ENTRIES, "readonly");
  const all = (await wrap(s.getAll())) as LocalEntry[];
  return all.sort((a, b) => a.collected_at.localeCompare(b.collected_at));
}

export async function deleteEntry(id: string): Promise<void> {
  const s = await store(ENTRIES, "readwrite");
  await wrap(s.delete(id));
}

export async function setRef(data: RefData): Promise<void> {
  const s = await store(REF, "readwrite");
  await wrap(s.put(data, "main"));
}

export async function getRef(): Promise<RefData | null> {
  const s = await store(REF, "readonly");
  return ((await wrap(s.get("main"))) as RefData | undefined) ?? null;
}

/** Asks the browser not to evict our data under storage pressure. Best effort. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage?.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* ignore */
  }
  return false;
}
