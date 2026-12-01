// Local-only persisted configuration for built-in agent profiles & WebMCP (#398).
// Stored via extensionStorage.js (chrome.storage.local / localStorage — never sync)
// and re-sanitized on every read as untrusted data.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_AGENT_CONFIG,
  DEFAULT_AGENT_ID,
  resolveActiveAgent,
  sanitizeAgentConfig,
  sanitizeAgentProfile,
} from "../tools/agentProfiles.js";
import { readSetting, writeSetting } from "../utils/extensionStorage.js";

export const AGENT_CONFIG_KEY = "bm_agent_config";

function persistConfig(nextConfig) {
  return writeSetting(AGENT_CONFIG_KEY, JSON.stringify(nextConfig)).catch((err) => {
    console.warn("Failed to persist agent config:", err);
  });
}

/**
 * Manage built-in & custom agent profiles plus WebMCP toolset/policy settings.
 *
 * @returns {object}
 */
export function useAgentConfig() {
  const [config, setConfig] = useState(DEFAULT_AGENT_CONFIG);
  const [isLoaded, setIsLoaded] = useState(false);
  const touchedRef = useRef(false);
  const configRef = useRef(config);

  useEffect(() => {
    let cancelled = false;
    readSetting(AGENT_CONFIG_KEY).then((raw) => {
      if (cancelled) return;
      if (!touchedRef.current && raw != null && raw !== "") {
        const clean = sanitizeAgentConfig(raw);
        configRef.current = clean;
        setConfig(clean);
      }
      setIsLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const commit = useCallback((updater) => {
    touchedRef.current = true;
    const prev = configRef.current;
    const candidate = typeof updater === "function" ? updater(prev) : updater;
    const clean = sanitizeAgentConfig(candidate);
    configRef.current = clean;
    persistConfig(clean);
    setConfig(clean);
    return clean;
  }, []);

  const setDefaultAgentId = useCallback(
    (agentId) => {
      commit((prev) => ({ ...prev, defaultAgentId: agentId }));
    },
    [commit]
  );

  const upsertProfile = useCallback(
    (rawProfile) => {
      const candidateId =
        typeof rawProfile?.id === "string" ? rawProfile.id.trim().toLowerCase() : "";
      if (!candidateId) return false;

      const prev = configRef.current;
      const existingBuiltin = prev.profiles.find((p) => p.id === candidateId && p.builtin);
      const sanitized = sanitizeAgentProfile(rawProfile, {
        builtinTemplate: existingBuiltin || null,
      });
      if (!sanitized) return false;

      commit((current) => {
        const exists = current.profiles.some((p) => p.id === sanitized.id);
        const profiles = exists
          ? current.profiles.map((p) => (p.id === sanitized.id ? sanitized : p))
          : [...current.profiles, sanitized];
        return { ...current, profiles };
      });
      return true;
    },
    [commit]
  );

  const deleteProfile = useCallback(
    (agentId) => {
      const id = typeof agentId === "string" ? agentId.trim().toLowerCase() : "";
      if (!id) return false;
      const target = configRef.current.profiles.find((p) => p.id === id);
      if (!target || target.builtin) return false;

      commit((current) => {
        const profiles = current.profiles.filter((p) => p.id !== id);
        const defaultAgentId =
          current.defaultAgentId === id ? DEFAULT_AGENT_ID : current.defaultAgentId;
        return { ...current, defaultAgentId, profiles };
      });
      return true;
    },
    [commit]
  );

  const resetProfile = useCallback(
    (agentId) => {
      const id = typeof agentId === "string" ? agentId.trim().toLowerCase() : "";
      const template = DEFAULT_AGENT_CONFIG.profiles.find((p) => p.id === id);
      if (!template) return false;
      commit((prev) => ({
        ...prev,
        profiles: prev.profiles.map((p) => (p.id === id ? template : p)),
      }));
      return true;
    },
    [commit]
  );

  const updateWebMcpConfig = useCallback(
    (patch = {}) => {
      commit((prev) => ({
        ...prev,
        ...(patch.webMcpToolsets !== undefined ? { webMcpToolsets: patch.webMcpToolsets } : {}),
        ...(patch.webMcpDisabledTools !== undefined
          ? { webMcpDisabledTools: patch.webMcpDisabledTools }
          : {}),
        ...(patch.webMcpWritePolicy !== undefined
          ? { webMcpWritePolicy: patch.webMcpWritePolicy }
          : {}),
      }));
    },
    [commit]
  );

  const replaceConfig = useCallback(
    (nextConfig) => {
      commit(nextConfig);
    },
    [commit]
  );

  const resetAllConfig = useCallback(() => {
    commit(DEFAULT_AGENT_CONFIG);
  }, [commit]);

  const activeAgent = useMemo(() => resolveActiveAgent(config), [config]);

  const getAgent = useCallback((id) => resolveActiveAgent(config, id), [config]);

  return {
    config,
    profiles: config.profiles,
    defaultAgentId: config.defaultAgentId,
    activeAgent,
    getAgent,
    webMcpToolsets: config.webMcpToolsets,
    webMcpDisabledTools: config.webMcpDisabledTools,
    webMcpWritePolicy: config.webMcpWritePolicy,
    isLoaded,
    setDefaultAgentId,
    upsertProfile,
    deleteProfile,
    resetProfile,
    updateWebMcpConfig,
    replaceConfig,
    resetAllConfig,
  };
}
