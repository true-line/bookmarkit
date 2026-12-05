// #212 + #395: Whether BookmarkIt is offering its tools to browser agents via
// WebMCP (`document.modelContext`), and the effect that registers/unregisters them.
//
// Off by default, and limited to read-only `collection.read` until Options
// configuration expands in Phase 4B (#400). Registration waits for a cleanly
// opened store so tools never answer with a half-loaded or errored list.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readSetting, writeSetting } from "../utils/extensionStorage.js";
import {
  DEFAULT_WEBMCP_POLICY,
  DEFAULT_WEBMCP_TOOLSETS,
  isWebMcpSupported,
  registerWebMcpTools,
} from "../webmcp/registerWebMcpTools.js";

export const WEBMCP_TOOLS_KEY = "bm_webmcp_tools_enabled";

/** Both storage homes stringify; only chrome.storage.local keeps a real boolean. */
const readEnabled = async () => {
  const stored = await readSetting(WEBMCP_TOOLS_KEY);
  return stored === true || stored === "true";
};

function buildProxyController(controllerRef, listRef) {
  return {
    getBookmarks: () =>
      controllerRef.current ? controllerRef.current.getBookmarks() : (listRef.current ?? []),
    getDisplayedBookmarks: () =>
      controllerRef.current
        ? controllerRef.current.getDisplayedBookmarks()
        : (listRef.current ?? []),
    getActiveStoreType: () => controllerRef.current?.getActiveStoreType?.() ?? "unknown",
    getUiState: () => controllerRef.current?.getUiState?.() ?? {},
    semanticSearch: (q, list) => controllerRef.current?.semanticSearch?.(q, list) ?? [],
    setAgentPlan: (steps, opts) => controllerRef.current?.setAgentPlan?.(steps, opts),
    widenAgentSearch: (searchTerm, ids) =>
      controllerRef.current?.widenAgentSearch?.(searchTerm, ids),
    setManualFilters: (next) => controllerRef.current?.setManualFilters?.(next),
    clearFilters: (target) => controllerRef.current?.clearFilters?.(target),
    navigate: (dest) => controllerRef.current?.navigate?.(dest),
    setLayout: (patch) => controllerRef.current?.setLayout?.(patch),
    setSelection: (ids) => controllerRef.current?.setSelection?.(ids),
    openBookmark: (b) => controllerRef.current?.openBookmark?.(b),
    openBookmarkEditor: (b) => controllerRef.current?.openBookmarkEditor?.(b),
    createBookmark: (bookmark) => controllerRef.current?.createBookmark?.(bookmark),
    updateBookmark: (id, patch) => controllerRef.current?.updateBookmark?.(id, patch),
    bulkEditBookmarks: (patches) => controllerRef.current?.bulkEditBookmarks?.(patches),
    stageChangeReview: (title, rows) => controllerRef.current?.stageChangeReview?.(title, rows),
    stageDeletion: (ids) => controllerRef.current?.stageDeletion?.(ids),
    deleteBookmarksDirect: (ids) => controllerRef.current?.deleteBookmarksDirect?.(ids),
    persistSortedOrder: (orderParams) => controllerRef.current?.persistSortedOrder?.(orderParams),
    undoLast: () => controllerRef.current?.undoLast?.(),
    moveBookmarksToFolder: (ids, targetFolder) =>
      controllerRef.current?.moveBookmarksToFolder?.(ids, targetFolder),
    renameFolder: (from, to) => controllerRef.current?.renameFolder?.(from, to),
    dissolveFolder: (path) => controllerRef.current?.dissolveFolder?.(path),
    stageImport: (payload) => controllerRef.current?.stageImport?.(payload),
    downloadExport: (spec) => controllerRef.current?.downloadExport?.(spec),
    proposeSemanticDuplicates: (list) =>
      controllerRef.current?.proposeSemanticDuplicates?.(list) ?? { pairs: [] },
    stageDuplicateReview: (rows) => controllerRef.current?.stageDuplicateReview?.(rows),
    sweep: {
      status: () => controllerRef.current?.sweep?.status?.() ?? {},
      start: () => controllerRef.current?.sweep?.start?.(),
      stop: () => controllerRef.current?.sweep?.stop?.(),
    },
    checkSingleUrl: (url, bookmark) => controllerRef.current?.checkSingleUrl?.(url, bookmark),
    findArchiveSnapshots: (list) =>
      controllerRef.current?.findArchiveSnapshots?.(list) ?? { rows: [], asked: [] },
    fetchPageMetadata: (url) => controllerRef.current?.fetchPageMetadata?.(url) ?? null,
    buildDigest: (list) => controllerRef.current?.buildDigest?.(list) ?? null,
    openDigestView: (built) => controllerRef.current?.openDigestView?.(built),
    organizeBookmarks: (list, fields) =>
      controllerRef.current?.organizeBookmarks?.(list, fields) ?? [],
    isLlmReady: () => Boolean(controllerRef.current?.isLlmReady?.()),
    getSettings: () => controllerRef.current?.getSettings?.() ?? {},
    getLlmProviderSummary: (provider) =>
      controllerRef.current?.getLlmProviderSummary?.(provider) ?? null,
    updateAppearanceSettings: (patch) => controllerRef.current?.updateAppearanceSettings?.(patch),
    updateLlmPreferences: (patch) => controllerRef.current?.updateLlmPreferences?.(patch),
    savedViews: {
      list: () => controllerRef.current?.savedViews?.list?.() ?? [],
      getActiveId: () => controllerRef.current?.savedViews?.getActiveId?.() ?? null,
      apply: (v) => controllerRef.current?.savedViews?.apply?.(v),
      save: (n, opts) => controllerRef.current?.savedViews?.save?.(n, opts),
      remove: (id) => controllerRef.current?.savedViews?.remove?.(id),
    },
  };
}

/**
 * @param {object} [state]
 * @param {object} [state.controller] AppController instance.
 * @param {object[]} [state.bookmarks] Fallback list when no controller is passed.
 * @param {boolean} [state.isLoading]
 * @param {object|null} [state.loadError]
 * @param {boolean} [state.active] Whether this runtime offers WebMCP.
 * @param {string[]} [state.enabledToolsets]
 * @param {string[]} [state.disabledTools]
 * @param {string} [state.writePolicy]
 */
export function useWebMcpTools({
  controller,
  bookmarks,
  isLoading,
  loadError,
  active = true,
  enabledToolsets = DEFAULT_WEBMCP_TOOLSETS,
  disabledTools = [],
  writePolicy = DEFAULT_WEBMCP_POLICY,
} = {}) {
  const [enabled, setEnabledState] = useState(false);
  const [supported] = useState(isWebMcpSupported);
  const available = active && supported;
  const [registeredTools, setRegisteredTools] = useState([]);

  const controllerRef = useRef(controller);
  controllerRef.current = controller;
  const listRef = useRef(bookmarks);
  listRef.current = bookmarks;
  const touchedRef = useRef(false);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    readEnabled().then((on) => {
      if (!cancelled && !touchedRef.current) setEnabledState(on);
    });
    return () => {
      cancelled = true;
    };
  }, [active]);

  const setEnabled = useCallback((value) => {
    const next = Boolean(value);
    touchedRef.current = true;
    setEnabledState(next);
    writeSetting(WEBMCP_TOOLS_KEY, next ? "true" : "false");
  }, []);

  const enabledToolsetsKey = useMemo(() => JSON.stringify(enabledToolsets), [enabledToolsets]);
  const disabledToolsKey = useMemo(() => JSON.stringify(disabledTools), [disabledTools]);
  const ready = Boolean(enabled && available && !isLoading && !loadError);

  useEffect(() => {
    if (!ready || !isWebMcpSupported()) {
      setRegisteredTools([]);
      return undefined;
    }
    const abortController = new AbortController();
    const proxyController = buildProxyController(controllerRef, listRef);

    registerWebMcpTools({
      modelContext: document.modelContext,
      controller: proxyController,
      enabledToolsets: JSON.parse(enabledToolsetsKey),
      disabledTools: JSON.parse(disabledToolsKey),
      writePolicy,
      signal: abortController.signal,
    })
      .then((names) => {
        if (!abortController.signal.aborted) setRegisteredTools(names);
      })
      .catch((error) => {
        console.warn("WebMCP tool registration failed:", error);
        const wasAborted = abortController.signal.aborted;
        abortController.abort();
        if (!wasAborted) setRegisteredTools([]);
      });

    return () => {
      abortController.abort();
    };
  }, [ready, enabledToolsetsKey, disabledToolsKey, writePolicy]);

  return {
    webMcpEnabled: enabled,
    setWebMcpEnabled: setEnabled,
    webMcpAvailable: available,
    registeredTools,
  };
}
