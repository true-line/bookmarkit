// Where the semantic search index lives.
//
// The index outgrew the settings store (#363): kept there it is one JSON value in
// chrome.storage.local, whose 10 MiB quota fits roughly 540 bookmarks on the
// OpenAI default — and past that the write was refused silently, so the session
// kept its index in memory while every later one re-embedded the whole library
// with nothing to show that it happened.
//
// The durable home is IndexedDB, which has no comparable quota. The settings
// store stays behind it as the fallback for environments without IndexedDB, and
// as the migration path: a read that finds nothing in IndexedDB adopts what the
// settings store holds and drops the old copy, the way `adoptLegacyLocalStorage`
// moved the web build's settings into extension storage. Callers get one
// read/write shape; whether a write landed comes back as the boolean (#36), and
// the semantic search hook stays the thing that owns the rules.

import { dropSetting, readSetting, writeSetting } from "./extensionStorage.js";

export const INDEX_STORAGE_KEY = "bookmarkit.semanticIndex";

const DB_NAME = "bookmarkit";
const STORE_NAME = "settings";

/** IndexedDB where the environment has one; null where it does not (jsdom, some webviews). */
const idb = () => (typeof indexedDB !== "undefined" ? indexedDB : null);

/**
 * Run against the index store, resolving what the run returned once the
 * transaction has committed — a request succeeding only means its value was
 * accepted, not that it will be durable.
 */
const withStore = (mode, run) =>
  new Promise((resolve, reject) => {
    const open = idb().open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE_NAME);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE_NAME, mode);
      let request;
      try {
        request = run(tx.objectStore(STORE_NAME));
      } catch (error) {
        db.close();
        reject(error);
        return;
      }
      tx.oncomplete = () => {
        db.close();
        resolve(request?.result);
      };
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    };
  });

/**
 * The stored index, or undefined when nothing is stored.
 *
 * IndexedDB first, where the index is the plain object — structured clone moves
 * it without a JSON pass over every float. When IndexedDB holds nothing but the
 * settings store does, the old JSON-string value is adopted and the settings
 * copy dropped; when IndexedDB is missing or refuses outright, the settings
 * store remains the whole answer. Whatever comes back is what `readIndex`
 * already parses.
 *
 * @returns {Promise<string|object|undefined>}
 */
export const readIndexStore = async () => {
  try {
    if (idb()) {
      const stored = await withStore("readonly", (store) => store.get(INDEX_STORAGE_KEY));
      if (stored !== undefined) return stored;
      const legacy = await readSetting(INDEX_STORAGE_KEY);
      if (legacy == null) return undefined;
      const adopted = typeof legacy === "string" ? JSON.parse(legacy) : legacy;
      // Adopt into IndexedDB itself, not through writeIndexStore: its
      // settings-store fallback would write the value right back where this
      // read came from, and dropping the copy then would delete the only
      // persisted index (#363 review). The legacy copy leaves only after
      // IndexedDB has accepted its own.
      await withStore("readwrite", (store) => store.put(adopted, INDEX_STORAGE_KEY));
      await dropSetting(INDEX_STORAGE_KEY);
      return adopted;
    }
  } catch {
    /* IndexedDB unusable, the adoption write refused, or the old value
    unparsable — the settings store below stands, copy intact */
  }
  return readSetting(INDEX_STORAGE_KEY);
};

/**
 * Store the index — IndexedDB first, the settings store when that is not there
 * or refuses — and say whether it landed (#363: a refused save is told apart
 * from a refused embed).
 *
 * @param {object} index
 * @returns {Promise<boolean>}
 */
export const writeIndexStore = async (index) => {
  try {
    if (idb()) {
      await withStore("readwrite", (store) => store.put(index, INDEX_STORAGE_KEY));
      return true;
    }
  } catch {
    /* IndexedDB refused — the settings store gets its chance below */
  }
  return writeSetting(INDEX_STORAGE_KEY, JSON.stringify(index));
};
