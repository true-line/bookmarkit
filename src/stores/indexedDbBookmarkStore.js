import { mintBookmarkUuid } from "../utils/bookmarkUuid.js";
import { sortBookmarksByField } from "./bookmarkSort.js";

const DB_NAME = "bookmarkit-library";
const STORE_NAME = "bookmarks";

const byPosition = (rows) => rows.sort((a, b) => a.position - b.position);

function openLibrary() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Another tab is blocking the bookmark library from opening"));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

function addRows(table, bookmarks, start) {
  const now = new Date().toISOString();
  return bookmarks.map((bookmark, index) => {
    const row = {
      ...bookmark,
      id: mintBookmarkUuid(),
      position: start + index,
      createdAt: bookmark.createdAt || now,
      updatedAt: bookmark.updatedAt || now,
    };
    table.add(row);
    return row;
  });
}

function saveOrder(table, ordered) {
  ordered.forEach((row, position) => {
    if (row.position !== position) table.put({ ...row, position });
  });
}

function orderByIds(rows, ids) {
  const remaining = new Map(rows.map((row) => [row.id, row]));
  const ordered = [];
  for (const id of ids) {
    if (!remaining.has(id)) continue;
    ordered.push(remaining.get(id));
    remaining.delete(id);
  }
  return ordered.concat([...remaining.values()]);
}

export function createIndexedDbBookmarkStore({ onError } = {}) {
  const listeners = new Set();
  let db;
  let opening;
  let channel;
  let disposed = false;

  const notify = (rows) => {
    for (const listener of listeners) {
      try {
        listener(rows);
      } catch (error) {
        console.warn("Failed to notify bookmark listener:", error);
      }
    }
  };

  // Read, change, and queue the subscriber snapshot inside one transaction.
  // Requests run in order, even if another tab writes at the same time.
  const transact = (change) =>
    new Promise((resolve, reject) => {
      if (!db) throw new Error("Bookmark library is not open");
      const tx = db.transaction(STORE_NAME, change ? "readwrite" : "readonly");
      const table = tx.objectStore(STORE_NAME);
      let result;
      let snapshot;
      let failure;
      tx.oncomplete = () => resolve({ result, rows: snapshot && byPosition(snapshot.result) });
      tx.onabort = () => reject(failure ?? tx.error ?? new Error("Bookmark transaction aborted"));

      const read = table.getAll();
      read.onsuccess = () => {
        const rows = byPosition(read.result);
        try {
          result = change ? change(table, rows) : rows;
          if (change && listeners.size) snapshot = table.getAll();
        } catch (error) {
          // A synchronous failure (for example, an uncloneable field) must
          // roll back even the requests that were already queued.
          failure = error;
          tx.abort();
        }
      };
    });

  const list = async () => (await transact()).result;

  const write = async (change) => {
    const { result, rows } = await transact(change);
    channel?.postMessage("changed");
    if (rows) notify(rows);
    return result;
  };

  const bulkAdd = (bookmarks) =>
    write((table, rows) => addRows(table, bookmarks, (rows.at(-1)?.position ?? -1) + 1));

  const updateMany = (patches = []) =>
    write((table, rows) => {
      const byId = new Map(rows.map((row) => [row.id, row]));
      const now = new Date().toISOString();
      for (const { id, ...patch } of patches) {
        const current = byId.get(id);
        if (!current) throw new Error(`Bookmark ${id} no longer exists`);
        const next = {
          ...current,
          ...patch,
          id,
          position: current.position,
          createdAt: current.createdAt,
          updatedAt: patch.updatedAt ?? now,
        };
        table.put(next);
        byId.set(id, next);
      }
    });

  const removeMany = (ids = []) =>
    write((table) => {
      for (const id of ids) table.delete(id);
    });

  return {
    async init() {
      if (disposed) throw new Error("Bookmark library has been closed");
      if (db) return;
      opening ??= openLibrary()
        .then((connection) => {
          if (disposed) {
            connection.close();
            throw new Error("Bookmark library has been closed");
          }
          db = connection;
          db.onversionchange = () => {
            connection.close();
            db = undefined;
          };
          if (!channel && typeof BroadcastChannel !== "undefined") {
            channel = new BroadcastChannel(DB_NAME);
            channel.onmessage = ({ data }) => {
              if (data === "changed" && listeners.size) {
                void list().then(notify, (error) => {
                  if (!disposed) onError?.(error);
                });
              }
            };
          }
        })
        .finally(() => {
          opening = undefined;
        });
      await opening;
    },
    list,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    teardown() {
      disposed = true;
      listeners.clear();
      channel?.close();
      channel = undefined;
      db?.close();
      db = undefined;
    },
    async create(bookmark) {
      const [created] = await bulkAdd([bookmark]);
      return created;
    },
    update: (id, patch) => updateMany([{ ...patch, id }]),
    updateMany,
    remove: (id) => removeMany([id]),
    removeMany,
    bulkAdd,
    bulkReplace: (bookmarks) =>
      write((table) => {
        table.clear();
        addRows(table, bookmarks, 0);
      }),
    reorderBookmarks: (ids = []) => write((table, rows) => saveOrder(table, orderByIds(rows, ids))),
    persistSortedOrder: (options) =>
      write((table, rows) => saveOrder(table, sortBookmarksByField(rows, options))),
  };
}
