import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  STORE_DRAFT_KEY,
  STORE_SETTING_KEY,
  clearStoreChoice,
  clearStoreDraft,
  firebaseConfigProblem,
  parsePastedConfig,
  readStoreChoice,
  readStoreDraft,
  resolveStoreChoice,
  writeStoreChoice,
  writeStoreDraft,
} from "./storeSetting.js";

// The setting keys through extensionStorage, which falls back to localStorage
// wherever chrome.storage.local is absent — so these tests read and write the
// same keys the app does, through the same helpers.

const FULL_CONFIG = {
  apiKey: "AIza-test",
  authDomain: "proj.firebaseapp.com",
  projectId: "proj",
  appId: "1:000:web:abc",
};

beforeEach(() => {
  localStorage.clear();
  delete globalThis.chrome;
});

afterEach(() => {
  localStorage.clear();
  delete globalThis.chrome;
});

describe("firebaseConfigProblem (#360 requirement 2)", () => {
  it("accepts a config with all four keys present and non-empty", () => {
    expect(firebaseConfigProblem(FULL_CONFIG)).toBeNull();
  });

  it("names every missing or empty key", () => {
    expect(firebaseConfigProblem({})).toEqual({
      missing: ["apiKey", "authDomain", "projectId", "appId"],
    });
    expect(firebaseConfigProblem({ ...FULL_CONFIG, authDomain: "  " })).toEqual({
      missing: ["authDomain"],
    });
    expect(firebaseConfigProblem(undefined)).toEqual({
      missing: ["apiKey", "authDomain", "projectId", "appId"],
    });
  });
});

describe("parsePastedConfig (#360)", () => {
  it("returns the config for valid JSON with the required keys", () => {
    expect(parsePastedConfig(JSON.stringify(FULL_CONFIG))).toEqual({ config: FULL_CONFIG });
  });

  it("refuses invalid JSON, and is not stored by any caller", () => {
    expect(parsePastedConfig("{apiKey:")).toEqual({ problem: "invalid-json" });
    expect(parsePastedConfig("[]")).toEqual({ problem: "invalid-json" });
  });

  it("refuses JSON missing the required keys, naming them", () => {
    const result = parsePastedConfig(JSON.stringify({ apiKey: "AIza" }));
    expect(result.problem).toBe("missing-keys");
    expect(result.missing).toContain("projectId");
  });
});

describe("the setting and the draft round-trip through storage", () => {
  it("stores and reads the committed choice", async () => {
    await writeStoreChoice({ type: "firebase", firebaseConfig: FULL_CONFIG, appId: "proj" });
    expect(JSON.parse(localStorage.getItem(STORE_SETTING_KEY)).type).toBe("firebase");
    await expect(readStoreChoice()).resolves.toEqual({
      type: "firebase",
      firebaseConfig: FULL_CONFIG,
      appId: "proj",
    });
    await clearStoreChoice();
    await expect(readStoreChoice()).resolves.toBeNull();
  });

  it("stores and clears the staged draft", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: FULL_CONFIG, appId: "proj" });
    await expect(readStoreDraft()).resolves.toMatchObject({ appId: "proj" });
    await clearStoreDraft();
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
  });
});

describe("resolveStoreChoice (#360)", () => {
  it("puts a staged draft first, marked staged", async () => {
    await writeStoreChoice({ type: "firebase", firebaseConfig: FULL_CONFIG, appId: "old" });
    await writeStoreDraft({ type: "firebase", firebaseConfig: FULL_CONFIG, appId: "new" });

    const choice = await resolveStoreChoice();

    expect(choice).toMatchObject({ staged: true, appId: "new" });
    expect(choice.firebaseConfig).toEqual(FULL_CONFIG);
  });

  it("puts the committed choice above the build-time default", async () => {
    await writeStoreChoice({ type: "firebase", firebaseConfig: FULL_CONFIG, appId: "proj" });

    const choice = await resolveStoreChoice({
      buildTimeFirebase: true,
      buildTimeConfig: { apiKey: "other" },
    });

    expect(choice).toMatchObject({ staged: false, appId: "proj" });
  });

  it("keeps the build-time Firebase wiring as a deployment default", async () => {
    const choice = await resolveStoreChoice({
      buildTimeFirebase: true,
      buildTimeConfig: FULL_CONFIG,
      buildTimeAppId: "bookmarkit",
      buildTimeAuthToken: "token-1",
    });

    expect(choice).toMatchObject({
      type: "firebase",
      staged: false,
      appId: "bookmarkit",
      initialAuthToken: "token-1",
    });
  });

  it("honours an explicit local choice", async () => {
    await writeStoreChoice({ type: "local" });
    const choice = await resolveStoreChoice({ buildTimeFirebase: false });
    expect(choice).toMatchObject({ type: "local", staged: false });
  });

  it("marks the local store API-less on a surface without the bookmarks API (#361)", async () => {
    const choice = await resolveStoreChoice();
    expect(choice).toMatchObject({ type: "local", apiMissing: true });
  });

  it("does not mark the local store API-less where the bookmarks API exists", async () => {
    globalThis.chrome = { bookmarks: {} };
    const choice = await resolveStoreChoice();
    expect(choice).toMatchObject({ type: "local", apiMissing: false });
  });
});
