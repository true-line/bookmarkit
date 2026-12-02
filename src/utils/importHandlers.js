// Store-facing import execution helpers (#25, #287, #412).
// Kept pure and injected so both JSON and Netscape HTML import handlers
// can be tested directly without mounting BookmarkApp.

import { filterDuplicateImports } from "./duplicates.js";
import { readImportedBookmarks } from "./importedBookmarks.js";
import { parseNetscapeHtml } from "./netscapeBookmarks.js";
import { isSafeHttpUrl } from "./url.js";

/**
 * Format the user-facing toast message after a bookmark import completes.
 *
 * @param {Function} t
 * @param {number} importedCount
 * @param {number} skippedCount
 * @param {string} emptyMessage
 * @returns {{ message: string, type: "success" | "info" }}
 */
export function getImportResultMessage(t, importedCount, skippedCount, emptyMessage) {
  if (importedCount > 0) {
    const skipped = skippedCount > 0 ? ` ${t("app.importSkipped", { count: skippedCount })}` : "";
    return {
      message: `${t("app.importedCount", { count: importedCount })}${skipped}`,
      type: "success",
    };
  }

  if (skippedCount > 0) {
    return {
      message: `${t("app.importNone")} ${t("app.importSkipped", { count: skippedCount })}`,
      type: "info",
    };
  }

  return { message: emptyMessage, type: "info" };
}

function selectImportEntries(safeBookmarks, { bookmarks, replaceAll, skipExisting }) {
  if (!skipExisting) return { bookmarksToImport: safeBookmarks, skippedCount: 0 };
  const existing = replaceAll ? [] : bookmarks;
  const { bookmarks: bookmarksToImport, skippedCount } = filterDuplicateImports(
    safeBookmarks,
    existing
  );
  return { bookmarksToImport, skippedCount };
}

async function persistImportBatch({
  safeBookmarks,
  bookmarks,
  replaceAll,
  skipExisting,
  saveAllBookmarks,
  appendBookmarks,
  showMessage,
  clearLastAction,
  emptyMessage,
  t,
}) {
  const { bookmarksToImport, skippedCount } = selectImportEntries(safeBookmarks, {
    bookmarks,
    replaceAll,
    skipExisting,
  });

  if (replaceAll && bookmarksToImport.length === 0) {
    showMessage?.(t("app.replaceAllEmptyRefused"), "error");
    return { refused: true, importedCount: 0, skippedCount };
  }

  if (replaceAll) {
    await saveAllBookmarks(bookmarksToImport);
  } else if (bookmarksToImport.length > 0) {
    await appendBookmarks(bookmarksToImport);
  }

  const result = getImportResultMessage(t, bookmarksToImport.length, skippedCount, emptyMessage);
  showMessage?.(result.message, result.type);
  clearLastAction?.();
  return { refused: false, importedCount: bookmarksToImport.length, skippedCount };
}

/**
 * Validate, deduplicate, and persist a JSON/Markdown bookmark import.
 * Refuses `replaceAll` with zero usable bookmarks so an empty parse never
 * reaches `saveAllBookmarks([])` / `bulkReplace([])` and wipes the collection (#412).
 */
export async function executeJsonImport({
  arr,
  bookmarks = [],
  replaceAll = false,
  skipExisting = true,
  saveAllBookmarks,
  appendBookmarks,
  showMessage,
  onComplete,
  clearLastAction,
  t,
}) {
  // #25 / #11: Validate at the store-facing edge so only safe http(s) URLs survive.
  const { bookmarks: safeBookmarks } = readImportedBookmarks(arr);
  try {
    return await persistImportBatch({
      safeBookmarks,
      bookmarks,
      replaceAll,
      skipExisting,
      saveAllBookmarks,
      appendBookmarks,
      showMessage,
      clearLastAction,
      emptyMessage: t("app.noBookmarksInData"),
      t,
    });
  } finally {
    onComplete?.();
  }
}

/**
 * Parse, sanitize, deduplicate, and persist a Netscape HTML bookmark import.
 * Refuses `replaceAll` with zero usable bookmarks so malformed/empty HTML
 * never reaches `saveAllBookmarks([])` / `bulkReplace([])` (#412).
 */
export async function executeHtmlImport({
  html,
  bookmarks = [],
  replaceAll = false,
  skipExisting = true,
  saveAllBookmarks,
  appendBookmarks,
  showMessage,
  onComplete,
  clearLastAction,
  t,
}) {
  try {
    const importedBookmarks = parseNetscapeHtml(html);
    // #11: only import links with a safe http(s) URL.
    const safeBookmarks = importedBookmarks.filter((b) => isSafeHttpUrl(b.url));
    return await persistImportBatch({
      safeBookmarks,
      bookmarks,
      replaceAll,
      skipExisting,
      saveAllBookmarks,
      appendBookmarks,
      showMessage,
      clearLastAction,
      emptyMessage: t("app.noBookmarksInHtml"),
      t,
    });
  } catch (e) {
    console.error("Error parsing HTML bookmarks:", e);
    showMessage?.(t("app.htmlParseFailed"), "error");
    return { refused: false, importedCount: 0, skippedCount: 0, error: e };
  } finally {
    onComplete?.();
  }
}
