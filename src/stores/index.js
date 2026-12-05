// Common store interface and factory
// Interface methods:
// - init(): Promise<void> | void
// - list(): Promise<Bookmark[]>
// - subscribe(callback: (bookmarks: Bookmark[]) => void): () => void
// - teardown(): void — release every backend listener init() registered
// - create(bookmark): Promise<Bookmark>
// - update(id, patch): Promise<void>
// - updateMany(patches: {id, ...patch}[]): Promise<void> (optional; one round-trip
//   for a whole selection. Callers fall back to update() per bookmark.)
// - remove(id): Promise<void>
// - removeMany(ids: string[]): Promise<void> (optional)
// - bulkAdd(bookmarks): Promise<Bookmark[]> (optional)
// - bulkReplace(bookmarks): Promise<void>
// - reorderBookmarks(orderedIds: string[]): Promise<void> (optional)
// - persistSortedOrder({ sortBy: string, order: 'asc'|'desc' }): Promise<void> (optional)

export const STORE_TYPES = {
  CHROME: "chrome",
  FIREBASE: "firebase",
  INDEXED_DB: "indexeddb",
  LOCAL: "local",
};

export async function getStore(type = STORE_TYPES.CHROME, options = {}) {
  if (type === STORE_TYPES.LOCAL) {
    const mod = await import("./localCompositeStore.js");
    return mod.createLocalCompositeStore(options);
  }
  if (type === STORE_TYPES.FIREBASE) {
    const mod = await import("./firebaseStore.js");
    return mod.createFirebaseStore(options);
  }
  if (type === STORE_TYPES.INDEXED_DB) {
    const mod = await import("./indexedDbBookmarkStore.js");
    return mod.createIndexedDbBookmarkStore(options);
  }
  const mod = await import("./chromeBookmarksStore.js");
  return mod.createChromeBookmarksStore(options);
}
