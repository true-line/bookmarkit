// Maintenance and non-secret settings controller builders extracted from useAppController.js.

import { resolveProviderOptions } from "../llm/index.js";
import { VIEW_MODES } from "../utils/listView.js";

function applyPatchesToBookmarks(bookmarks = [], patches = []) {
  const byId = new Map(patches.map((p) => [p.id, p]));
  return bookmarks.map((b) => (byId.has(b.id) ? { ...b, ...byId.get(b.id) } : b));
}

export function buildMaintenanceMethods(latest) {
  return {
    proposeSemanticDuplicates: async (list) =>
      (await latest.current.proposeSemanticDuplicates?.(list)) ?? { pairs: [] },

    stageDuplicateReview: (rows) => {
      const s = latest.current;
      s.duplicateReview = { rows };
      s.stageDuplicateReviewRows?.(rows);
    },

    sweep: {
      status: () => {
        const s = latest.current;
        return {
          running: Boolean(s.sweepRunning),
          checked: s.sweepChecked ?? 0,
          total: s.sweepTotal ?? 0,
          checkedTotal: s.sweepCheckedTotal ?? 0,
          lastSweepAt: s.sweepLastSweepAt ?? null,
        };
      },
      start: () => {
        if (typeof latest.current.startSweep !== "function") {
          throw new Error("Link sweep controller is unavailable.");
        }
        latest.current.sweepRunning = true;
        return latest.current.startSweep();
      },
      stop: () => {
        latest.current.sweepRunning = false;
        return latest.current.stopSweep?.();
      },
    },

    checkSingleUrl: async (url, bookmark) => {
      if (typeof latest.current.checkSingleUrl !== "function") {
        throw new Error("Link checker is unavailable.");
      }
      const res = await latest.current.checkSingleUrl(url, bookmark);
      if (res?.patch) {
        latest.current.bookmarks = applyPatchesToBookmarks(latest.current.bookmarks, [res.patch]);
      }
      return res ?? { status: "invalid", reason: null, updated: false };
    },

    findArchiveSnapshots: async (list) =>
      (await latest.current.runArchiveLookup?.(list)) ?? { rows: [], asked: [] },

    fetchPageMetadata: async (url) => (await latest.current.fetchPageMetadata?.(url)) ?? null,

    buildDigest: async (list) => (await latest.current.buildDigest?.(list)) ?? null,

    openDigestView: (built) => {
      const s = latest.current;
      s.digest = built;
      s.linkHealthOpen = false;
      s.openDigestView?.(built);
    },

    organizeBookmarks: async (list, fields) =>
      (await latest.current.runOrganizer?.(list, fields)) ?? [],

    isLlmReady: () => Boolean(latest.current.isLlmReady?.()),
  };
}

function pickRawProviderOptions(s, provider, activeProvider) {
  if (provider !== activeProvider) return s.providerOptionsMap?.[provider] ?? {};
  return s.providerOptionsMap?.[provider] ?? s.providerOptions ?? {};
}

function projectLlmSettings(s, forProvider) {
  const activeProvider = s.runtimeProvider ?? "gemini";
  const provider = forProvider ?? activeProvider;
  const effective = resolveProviderOptions(pickRawProviderOptions(s, provider, activeProvider));
  const enc = s.encryption ?? {};
  return {
    provider,
    model: typeof effective.model === "string" ? effective.model : "",
    enableTemperature: Boolean(effective.enableTemperature),
    temperature: typeof effective.temperature === "number" ? effective.temperature : null,
    hasApiKey: Boolean(String(effective.apiKey ?? "").trim()),
    encrypted: Boolean(enc.encrypted),
    locked: Boolean(enc.locked),
  };
}

function projectWebMcpSettings(s) {
  const webMcp = s.getWebMcpState?.() ?? {};
  const count = Number(webMcp.registeredToolCount);
  return {
    available: Boolean(webMcp.available),
    enabled: Boolean(webMcp.enabled),
    registeredToolCount: Number.isFinite(count) ? count : 0,
  };
}

const APPEARANCE_FIELD_WRITERS = [
  ["theme", "currentTheme", "selectTheme", (v) => v],
  ["locale", "localeChoice", "setLocale", (v) => v],
  ["reduceMotion", "reduceMotion", "setReduceMotion", Boolean],
  ["effects", "effects", "setEffects", Boolean],
  ["remoteFavicons", "remoteFavicons", "setRemoteFavicons", Boolean],
  ["viewMode", "viewMode", "setViewMode", (v) => v],
  ["sidebarCollapsed", "sidebarCollapsed", "setSidebarCollapsed", Boolean],
];

export function buildSettingsMethods(latest) {
  return {
    getSettings: () => {
      const s = latest.current;
      return {
        theme: s.currentTheme ?? "default",
        availableThemes: s.availableThemes ?? ["default"],
        locale: s.localeChoice ?? "system",
        availableLocales: s.availableLocales ?? ["en"],
        reduceMotion: Boolean(s.reduceMotion),
        effects: s.effects !== false,
        remoteFavicons: Boolean(s.remoteFavicons),
        viewMode: VIEW_MODES.includes(s.viewMode) ? s.viewMode : "flow",
        sidebarCollapsed: Boolean(s.sidebarCollapsed),
        activeStoreType: s.activeStore?.type ?? "unknown",
        llm: projectLlmSettings(s),
        webMcp: projectWebMcpSettings(s),
      };
    },

    getLlmProviderSummary: (provider) => projectLlmSettings(latest.current, provider),

    updateAppearanceSettings: (patch = {}) => {
      const s = latest.current;
      for (const [patchKey, stateKey, setterKey, coerce] of APPEARANCE_FIELD_WRITERS) {
        if (patch[patchKey] === undefined) continue;
        const nextVal = coerce(patch[patchKey]);
        s[stateKey] = nextVal;
        s[setterKey]?.(nextVal);
      }
    },

    updateLlmPreferences: (patch = {}) => {
      const s = latest.current;
      const prevProvider = s.runtimeProvider ?? "gemini";
      const targetProvider = patch.provider ?? prevProvider;
      if (patch.provider !== undefined) {
        s.runtimeProvider = targetProvider;
        s.setRuntimeProvider?.(targetProvider);
      }
      const optionChanges = {};
      for (const [key, coerce] of [
        ["model", (v) => v],
        ["enableTemperature", Boolean],
        ["temperature", (v) => v],
      ]) {
        if (patch[key] !== undefined) optionChanges[key] = coerce(patch[key]);
      }
      const prevMap = s.providerOptionsMap || {};
      const currentTarget =
        prevMap[targetProvider] ??
        (targetProvider === prevProvider ? (s.providerOptions ?? {}) : {});
      if (Object.keys(optionChanges).length === 0) {
        if (patch.provider !== undefined) {
          s.providerOptions = currentTarget;
        }
        return;
      }
      const nextTarget = { ...currentTarget, ...optionChanges };
      s.providerOptionsMap = { ...prevMap, [targetProvider]: nextTarget };
      s.providerOptions = nextTarget;
      s.updateProviderOptions?.(optionChanges, targetProvider);
    },
  };
}
