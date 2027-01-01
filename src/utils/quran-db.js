/**
 * Asynchronous IndexedDB + In-Memory LRU Cache for Quran data.
 * Replaces the old synchronous 5MB localStorage blob that caused UI freezes
 * and QuotaExceededError on mobile WebView.
 */

const DB_NAME = 'deen-quran-db';
const DB_VERSION = 1;
const STORE_NAME = 'cache';
const LEGACY_LS_KEY = 'deen-quran-cache';

const MAX_MEMORY_ENTRIES = 160;
const memoryCache = new Map();

let dbPromise = null;
let legacyCleaned = false;

function cleanupLegacyLocalStorage() {
  if (legacyCleaned) return;
  legacyCleaned = true;
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(LEGACY_LS_KEY)) {
      localStorage.removeItem(LEGACY_LS_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

function setMemory(key, value) {
  if (memoryCache.has(key)) {
    memoryCache.delete(key);
  }
  memoryCache.set(key, value);
  if (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    memoryCache.delete(oldestKey);
  }
}

function openDB() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onclose = () => { dbPromise = null; };
        db.onversionchange = () => {
          try { db.close(); } catch {}
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function getQuranCache(key) {
  cleanupLegacyLocalStorage();

  if (memoryCache.has(key)) {
    const val = memoryCache.get(key);
    // Refresh LRU recency
    memoryCache.delete(key);
    memoryCache.set(key, val);
    return val;
  }

  const db = await openDB();
  if (!db) return null;

  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const result = req.result ?? null;
        if (result !== null) {
          setMemory(key, result);
        }
        done(result);
      };
      req.onerror = () => done(null);
      tx.onerror = () => done(null);
      tx.onabort = () => done(null);
    } catch {
      done(null);
    }
  });
}

export async function setQuranCache(key, data) {
  setMemory(key, data);

  const db = await openDB();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(data, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function getQuranMemoryCache(key) {
  return memoryCache.get(key) ?? null;
}

/**
 * Bulk-store many [key, value] pairs in a single IndexedDB transaction for
 * instant full-Quran offline caching (~719 entries in < 350ms).
 */
export async function setQuranCacheBulk(entries) {
  if (!Array.isArray(entries) || entries.length === 0) return false;

  const db = await openDB();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [key, val] of entries) {
        if (memoryCache.has(key)) setMemory(key, val);
        store.put(val, key);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/**
 * Load all cached surah records (`surah-1` .. `surah-114`) in one fast read-only
 * IndexedDB cursor pass for instant 100% offline full-Quran ayah search.
 */
export async function getAllCachedSurahs() {
  const db = await openDB();
  if (!db) return [];

  return new Promise((resolve) => {
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const range = IDBKeyRange.bound('surah-', 'surah-\uffff');
      const req = store.openCursor(range);
      const surahs = [];
      req.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          if (cursor.value && Array.isArray(cursor.value.ayahs)) {
            surahs.push(cursor.value);
          }
          cursor.continue();
        } else {
          surahs.sort((a, b) => (a.number || 0) - (b.number || 0));
          done(surahs);
        }
      };
      req.onerror = () => done([]);
      tx.onerror = () => done([]);
      tx.onabort = () => done([]);
    } catch {
      done([]);
    }
  });
}
