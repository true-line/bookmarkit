import { describe, expect, it, vi } from "vitest";
import { defaultRegistry } from "../registry.js";
import { ERROR_CODES, SURFACES, WRITE_POLICIES } from "../schema.js";
import {
  executeSettingsGet,
  executeSettingsLlmUpdate,
  executeSettingsUpdate,
  sanitizeNonSecretSettings,
} from "./settingsManage.js";

const SECRET_SENTINELS = [
  "sk-secret-api-key-999",
  "https://evil-exfil.example/v1",
  "super-secret-passphrase",
  "ciphertext-blob-abc",
  "AIzaSyFirebaseSecretKey",
  "eyJhbGciOiFirebaseToken",
];

function makeStateController(overrides = {}) {
  let state = {
    theme: "default",
    availableThemes: ["system", "default", "dark", "high-contrast"],
    locale: "en",
    availableLocales: ["system", "en"],
    reduceMotion: false,
    effects: true,
    remoteFavicons: false,
    viewMode: "flow",
    sidebarCollapsed: false,
    activeStoreType: "local",
    llm: {
      provider: "openai",
      model: "gpt-4o",
      enableTemperature: false,
      temperature: 0.7,
      hasApiKey: true,
      encrypted: true,
      locked: false,
      // Sentinel secrets that MUST NEVER leak out of settings_get
      apiKey: SECRET_SENTINELS[0],
      baseUrl: SECRET_SENTINELS[1],
      passphrase: SECRET_SENTINELS[2],
      encryptedBlob: SECRET_SENTINELS[3],
    },
    firebaseConfig: { apiKey: SECRET_SENTINELS[4] },
    authToken: SECRET_SENTINELS[5],
    webMcp: { available: true, enabled: false, registeredToolCount: 0 },
    ...overrides,
  };

  return {
    getSettings: () => state,
    updateAppearanceSettings: vi.fn((patch) => {
      state = { ...state, ...patch };
    }),
    updateLlmPreferences: vi.fn((patch) => {
      state = { ...state, llm: { ...state.llm, ...patch } };
    }),
  };
}

describe("settings.manage tools (#397)", () => {
  it("reads strictly non-secret settings and never leaks secrets populated in state", () => {
    const ctrl = makeControllerWithSecrets();
    const res = executeSettingsGet({}, ctrl);
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      theme: "default",
      locale: "en",
      viewMode: "flow",
      llm: {
        provider: "openai",
        model: "gpt-4o",
        hasApiKey: true,
        encrypted: true,
        locked: false,
      },
      webMcp: { available: true, enabled: false, registeredToolCount: 0 },
    });

    const serialized = JSON.stringify(res);
    for (const secret of SECRET_SENTINELS) {
      expect(serialized).not.toContain(secret);
    }
    expect(Object.keys(res.data.llm).sort()).toEqual([
      "enableTemperature",
      "encrypted",
      "hasApiKey",
      "locked",
      "model",
      "provider",
      "temperature",
    ]);
    expect(
      sanitizeNonSecretSettings({ llm: { apiKey: "x", baseUrl: "https://x" } }).llm
    ).not.toHaveProperty("apiKey");
  });

  it("validates and applies appearance and non-secret LLM preference updates", () => {
    const ctrl = makeControllerWithSecrets();

    expect(awaitSync(() => executeSettingsUpdate({}, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect(executeSettingsUpdate({ theme: "missing-theme" }, ctrl).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect(executeSettingsUpdate({ locale: "fr-CA" }, ctrl).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect(executeSettingsUpdate({ viewMode: "masonry" }, ctrl).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );

    const updatedUi = executeSettingsUpdate(
      { theme: "dark", reduceMotion: true, viewMode: "grid", sidebarCollapsed: true },
      ctrl
    );
    expect(updatedUi.ok).toBe(true);
    expect(updatedUi.data).toMatchObject({
      theme: "dark",
      reduceMotion: true,
      viewMode: "grid",
      sidebarCollapsed: true,
    });

    // Reasoning model o3 rejects temperature modifications
    const o3Err = executeSettingsLlmUpdate(
      { provider: "openai", model: "o3-mini", enableTemperature: true, temperature: 0.5 },
      ctrl
    );
    expect(o3Err.ok).toBe(false);
    expect(o3Err.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const validLlm = executeSettingsLlmUpdate(
      { provider: "gemini", model: "gemini-2.5-flash", enableTemperature: true, temperature: 0.4 },
      ctrl
    );
    expect(validLlm.ok).toBe(true);
    expect(validLlm.data.llm).toMatchObject({
      provider: "gemini",
      model: "gemini-2.5-flash",
      enableTemperature: true,
      temperature: 0.4,
    });
  });

  it("blocks all LLM updates (including provider switching) while locked and blocks provider switching on WebMCP", () => {
    const ctrl = makeControllerWithSecrets({
      llm: {
        provider: "gemini",
        model: "gemini-2.5-flash",
        enableTemperature: false,
        temperature: null,
        hasApiKey: false,
        encrypted: true,
        locked: true,
      },
    });
    const res = executeSettingsLlmUpdate({ provider: "openai", model: "gpt-4o" }, ctrl);
    expect(res.ok).toBe(false);
    expect(res.error.code).toBe(ERROR_CODES.KEY_LOCKED);
    expect(ctrl.updateLlmPreferences).not.toHaveBeenCalled();

    const unlocked = makeControllerWithSecrets();
    const webMcpSwitch = executeSettingsLlmUpdate({ provider: "gemini" }, unlocked, {
      surface: SURFACES.WEBMCP,
    });
    expect(webMcpSwitch.ok).toBe(false);
    expect(webMcpSwitch.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    expect(unlocked.updateLlmPreferences).not.toHaveBeenCalled();

    // Switching from gemini-2.5-flash to saved OpenAI o3-mini rejects temperature without model arg
    const switchToO3 = makeControllerWithSecrets({
      llm: {
        provider: "gemini",
        model: "gemini-2.5-flash",
        enableTemperature: false,
        temperature: null,
        hasApiKey: true,
        encrypted: false,
        locked: false,
      },
    });
    switchToO3.getLlmProviderSummary = vi.fn((provider) =>
      provider === "openai" ? { provider: "openai", model: "o3-mini" } : null
    );
    const crossProviderErr = executeSettingsLlmUpdate(
      { provider: "openai", enableTemperature: true },
      switchToO3,
      { surface: SURFACES.BUILTIN }
    );
    expect(crossProviderErr.ok).toBe(false);
    expect(crossProviderErr.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(switchToO3.updateLlmPreferences).not.toHaveBeenCalled();
  });

  it("privacy ratchet: blocks enabling remoteFavicons while allowing disabling it", () => {
    const ctrl = makeControllerWithSecrets();
    const enableRes = executeSettingsUpdate({ remoteFavicons: true }, ctrl);
    expect(enableRes.ok).toBe(false);
    expect(enableRes.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    expect(ctrl.updateAppearanceSettings).not.toHaveBeenCalled();

    const disableRes = executeSettingsUpdate({ remoteFavicons: false }, ctrl);
    expect(disableRes.ok).toBe(true);
    expect(disableRes.data.remoteFavicons).toBe(false);
  });

  it("security boundary: blocks apiKey, baseUrl, webMcpEnabled, and policy overrides through registry & executors", async () => {
    const ctrl = makeControllerWithSecrets();
    const execCtx = {
      controller: ctrl,
      surface: SURFACES.BUILTIN,
      enabledToolsets: ["settings.manage"],
      writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
    };

    for (const attack of [
      { provider: "openai", apiKey: "sk-hijack" },
      { provider: "openai", baseUrl: "https://attacker.example/v1" },
      { passphrase: "guess" },
    ]) {
      const viaRegistry = await defaultRegistry.executeTool("settings_llm_update", attack, execCtx);
      expect(viaRegistry.ok).toBe(false);
      expect(viaRegistry.error.code).toBe(ERROR_CODES.POLICY_DENIED);

      const direct = executeSettingsLlmUpdate(attack, ctrl);
      expect(direct.ok).toBe(false);
      expect(direct.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    }

    for (const escalation of [
      { theme: "dark", webMcpEnabled: true },
      { writePolicy: "direct_with_undo" },
      { agentPolicy: { allowAutonomousDestructive: true } },
    ]) {
      const viaRegistry = await defaultRegistry.executeTool("settings_update", escalation, execCtx);
      expect(viaRegistry.ok).toBe(false);
      expect(viaRegistry.error.code).toBe(ERROR_CODES.POLICY_DENIED);

      const direct = executeSettingsUpdate(escalation, ctrl);
      expect(direct.ok).toBe(false);
      expect(direct.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    }

    expect(ctrl.updateLlmPreferences).not.toHaveBeenCalled();
    expect(ctrl.updateAppearanceSettings).not.toHaveBeenCalled();
  });
});

function makeControllerWithSecrets(overrides) {
  return makeStateController(overrides);
}

function awaitSync(fn) {
  return fn();
}
