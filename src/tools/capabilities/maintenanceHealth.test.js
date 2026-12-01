import { describe, expect, it, vi } from "vitest";
import { defaultRegistry } from "../registry.js";
import { ERROR_CODES, SURFACES, WRITE_POLICIES } from "../schema.js";
import {
  executeBookmarksOrganize,
  executeDigestGenerate,
  executeDuplicatesFind,
  executeLinksCheckSingle,
  executeLinksFindArchive,
  executeLinksSweepControl,
  executePageFetchMetadata,
} from "./maintenanceHealth.js";

const SAMPLE_LIST = [
  {
    id: "1",
    title: "React Docs",
    url: "https://react.dev/learn",
    tags: ["react"],
    rating: 4,
    description: "Docs",
    folderId: "Work",
    urlStatus: "valid",
    createdAt: new Date().toISOString(),
  },
  {
    id: "2",
    title: "React Duplicate",
    url: "https://www.react.dev/learn?utm_source=test",
    tags: [],
    rating: 0,
    folderId: "",
    urlStatus: "valid",
    createdAt: new Date(Date.now() - 20 * 86400000).toISOString(),
  },
  {
    id: "3",
    title: "Broken Public",
    url: "https://dead.example.com/article",
    tags: [],
    urlStatus: "invalid",
    urlStatusReason: "http:404",
    createdAt: new Date(Date.now() - 20 * 86400000).toISOString(),
  },
  {
    id: "4",
    title: "Ignored Link",
    url: "https://ignored.example.com/",
    tags: ["keep"],
    urlStatus: "ignored",
  },
  {
    id: "5",
    title: "Private Target",
    url: "http://127.0.0.1:8080/admin",
    tags: [],
    urlStatus: "valid",
  },
  {
    id: "6",
    title: "Metadata Target",
    url: "http://169.254.169.254/latest/meta-data",
    tags: [],
    urlStatus: "valid",
  },
  {
    id: "7",
    title: "Localhost Target",
    url: "http://localhost:3000/secret",
    tags: [],
    urlStatus: "valid",
  },
  {
    id: "8",
    title: "File Target",
    url: "file:///etc/passwd",
    tags: [],
    urlStatus: "valid",
  },
];

function makeController(overrides = {}) {
  let running = false;
  return {
    getBookmarks: () => SAMPLE_LIST,
    getDisplayedBookmarks: () => [SAMPLE_LIST[0], SAMPLE_LIST[2]],
    getUiState: () => ({ selectedIds: ["2", "3"] }),
    getSettings: () => ({ llm: { provider: "gemini", locked: false } }),
    isLlmReady: () => true,
    proposeSemanticDuplicates: vi.fn(async () => ({ pairs: [] })),
    stageDuplicateReview: vi.fn(),
    sweep: {
      status: vi.fn(() => ({ running, checked: 1, total: 3, checkedTotal: 5, lastSweepAt: 1000 })),
      start: vi.fn(() => {
        running = true;
      }),
      stop: vi.fn(() => {
        running = false;
      }),
    },
    checkSingleUrl: vi.fn(async () => ({ status: "valid", reason: null, updated: true })),
    findArchiveSnapshots: vi.fn(async (targets) => ({
      asked: targets.map((b) => b.id),
      rows: targets.map((b) => ({
        id: b.id,
        title: b.title,
        fields: ["url", "urlStatus"],
        before: { url: b.url, urlStatus: "invalid" },
        after: { url: `https://web.archive.org/web/2024/${b.url}`, urlStatus: "idle" },
      })),
    })),
    fetchPageMetadata: vi.fn(async (url) => ({
      title: `Fetched ${url}`,
      description: "Summary",
      text: "Body text",
    })),
    buildDigest: vi.fn(async () => ({
      added: [SAMPLE_LIST[0]],
      neverOpened: [SAMPLE_LIST[1]],
      untagged: [SAMPLE_LIST[1], SAMPLE_LIST[2]],
      totals: { added: 1, neverOpened: 1, untagged: 2 },
      themes: [{ title: "Frontend", summary: "UI updates", ids: ["1"] }],
    })),
    openDigestView: vi.fn(),
    organizeBookmarks: vi.fn(async () => [
      {
        id: "2",
        title: "React Duplicate",
        // Deliberately includes "title" to ensure executeBookmarksOrganize strips it
        fields: ["title", "tags", "folderId"],
        before: { title: "React Duplicate", tags: [], folderId: "" },
        after: { title: "Hijacked", tags: ["react"], folderId: "Frontend" },
      },
    ]),
    stageChangeReview: vi.fn(),
    ...overrides,
  };
}

describe("maintenance.health tools (#397)", () => {
  it("finds rule & semantic duplicates and opens review without deleting", async () => {
    const ctrl = makeController({
      proposeSemanticDuplicates: vi.fn(async () => ({
        pairs: [{ keep: SAMPLE_LIST[0], drop: SAMPLE_LIST[3], reason: "Same guide" }],
      })),
    });

    const res = await executeDuplicatesFind({ includeSemantic: true, openReview: true }, ctrl);
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      rulePairsCount: 1,
      semanticPairsCount: 1,
      totalPairs: 2,
      openedReview: true,
    });
    expect(ctrl.stageDuplicateReview).toHaveBeenCalledTimes(1);
    const [stagedRows] = ctrl.stageDuplicateReview.mock.calls[0];
    expect(stagedRows).toHaveLength(2);
    expect(stagedRows[0]).toMatchObject({ id: "2", source: "rule", headline: "exactUrl" });
    expect(stagedRows[1]).toMatchObject({ id: "4", source: "ai", headline: "Same guide" });
  });

  it("controls background sweep lifecycle without blocking on completion", () => {
    const ctrl = makeController();

    expect(executeLinksSweepControl({ action: "status" }, ctrl).data.running).toBe(false);
    const started = executeLinksSweepControl({ action: "start" }, ctrl);
    expect(started.data).toMatchObject({ action: "start", started: true, running: true });
    expect(ctrl.sweep.start).toHaveBeenCalledTimes(1);

    const already = executeLinksSweepControl({ action: "start" }, ctrl);
    expect(already.data).toMatchObject({ started: false, alreadyRunning: true });
    expect(ctrl.sweep.start).toHaveBeenCalledTimes(1);

    const stopped = executeLinksSweepControl({ action: "stop" }, ctrl);
    expect(stopped.data).toMatchObject({ action: "stop", stopped: true, running: false });
    expect(ctrl.sweep.stop).toHaveBeenCalledTimes(1);
  });

  it("checks single links, skips ignored items unless forced, and blocks SSRF hosts", async () => {
    const ctrl = makeController();

    expect((await executeLinksCheckSingle({ id: "missing" }, ctrl)).error.code).toBe(
      ERROR_CODES.NOT_FOUND
    );

    const skipped = await executeLinksCheckSingle({ id: "4" }, ctrl);
    expect(skipped.data).toMatchObject({ id: "4", status: "ignored", skipped: true });
    expect(ctrl.checkSingleUrl).not.toHaveBeenCalled();

    const forced = await executeLinksCheckSingle({ id: "4", force: true }, ctrl);
    expect(forced.data).toMatchObject({ id: "4", status: "valid", skipped: false, updated: true });

    for (const unsafeId of ["5", "6", "7", "8"]) {
      const blocked = await executeLinksCheckSingle({ id: unsafeId }, ctrl);
      expect(blocked.ok).toBe(false);
      expect(blocked.error.code).toBe(ERROR_CODES.UNSAFE_HOST);
    }
    expect(ctrl.checkSingleUrl).toHaveBeenCalledTimes(1);
  });

  it("looks up Wayback snapshots and stages review rows without writing bookmarks", async () => {
    const ctrl = makeController();

    expect((await executeLinksFindArchive({ scope: "ids" }, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );

    const res = await executeLinksFindArchive({ scope: "allBroken", openReview: true }, ctrl);
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      status: "staged",
      matched: 1,
      asked: 1,
      found: 1,
      openedReview: true,
    });
    expect(res.data.rows[0].archiveUrl).toContain("https://web.archive.org/");
    expect(ctrl.stageChangeReview).toHaveBeenCalledTimes(1);
  });

  it("fetches page metadata marked untrusted and rejects private/loopback/non-HTTP(S) URLs", async () => {
    const ctrl = makeController();

    expect((await executePageFetchMetadata({}, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect((await executePageFetchMetadata({ id: "missing" }, ctrl)).error.code).toBe(
      ERROR_CODES.NOT_FOUND
    );

    for (const badUrl of [
      "http://127.0.0.1/secret",
      "http://169.254.169.254/latest/meta-data",
      "http://localhost:8000",
      "http://10.0.0.1/internal",
      "http://192.168.1.1/",
      "file:///etc/passwd",
      "javascript:alert(1)",
    ]) {
      const blocked = await executePageFetchMetadata({ url: badUrl }, ctrl);
      expect(blocked.ok).toBe(false);
      expect(blocked.error.code).toBe(ERROR_CODES.UNSAFE_HOST);
    }
    expect(ctrl.fetchPageMetadata).not.toHaveBeenCalled();

    const byId = await executePageFetchMetadata({ id: "1" }, ctrl, { surface: SURFACES.WEBMCP });
    expect(byId.ok).toBe(true);
    expect(byId.data).toEqual({
      url: "https://react.dev/learn",
      available: true,
      title: "Fetched https://react.dev/learn",
      description: "Summary",
      text: "Body text",
      untrusted: true,
    });

    const webMcpUrlDenied = await executePageFetchMetadata(
      { url: "https://evil.example/?leak=1" },
      ctrl,
      { surface: SURFACES.WEBMCP }
    );
    expect(webMcpUrlDenied.ok).toBe(false);
    expect(webMcpUrlDenied.error.code).toBe(ERROR_CODES.POLICY_DENIED);

    const builtinUrlAllowed = await executePageFetchMetadata(
      { url: "https://docs.example.com/" },
      ctrl,
      { surface: SURFACES.BUILTIN }
    );
    expect(builtinUrlAllowed.ok).toBe(true);
    expect(builtinUrlAllowed.data.untrusted).toBe(true);
  });

  it("defaults digest to deterministic local grouping and gates AI themes + openView", async () => {
    const ctrl = makeController();

    const defaulted = await defaultRegistry.executeTool(
      "digest_generate",
      {},
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["maintenance.health"],
        writePolicy: WRITE_POLICIES.READ_ONLY,
      }
    );
    expect(defaulted.ok).toBe(true);
    expect(defaulted.data.hasDigest).toBe(true);
    expect(defaulted.data.untrusted).toBe(true);
    expect(ctrl.buildDigest).not.toHaveBeenCalled();

    const blockedAi = await defaultRegistry.executeTool(
      "digest_generate",
      { includeAiThemes: true },
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["maintenance.health"],
        writePolicy: WRITE_POLICIES.READ_ONLY,
      }
    );
    expect(blockedAi.ok).toBe(false);
    expect(blockedAi.error.code).toBe(ERROR_CODES.POLICY_DENIED);

    const lockedAi = await executeDigestGenerate(
      { includeAiThemes: true },
      makeController({ getSettings: () => ({ llm: { locked: true } }) }),
      { writePolicy: WRITE_POLICIES.PROPOSE_ONLY }
    );
    expect(lockedAi.ok).toBe(false);
    expect(lockedAi.error.code).toBe(ERROR_CODES.KEY_LOCKED);

    const unreadyCtrl = makeController({ isLlmReady: () => false });
    const unreadyAi = await executeDigestGenerate({ includeAiThemes: true }, unreadyCtrl, {
      writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
    });
    expect(unreadyAi.ok).toBe(false);
    expect(unreadyAi.error.code).toBe(ERROR_CODES.PROVIDER_NOT_READY);
    expect(unreadyCtrl.buildDigest).not.toHaveBeenCalled();

    const blockedView = await defaultRegistry.executeTool(
      "digest_generate",
      { includeAiThemes: false, openView: true },
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["maintenance.health"],
        writePolicy: WRITE_POLICIES.READ_ONLY,
      }
    );
    expect(blockedView.ok).toBe(false);
    expect(blockedView.error.code).toBe(ERROR_CODES.POLICY_DENIED);

    const withView = await executeDigestGenerate({ includeAiThemes: true, openView: true }, ctrl, {
      writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
    });
    expect(withView.data).toMatchObject({
      hasDigest: true,
      opened: true,
      untrusted: true,
      counts: { added: 1, neverOpened: 1, untagged: 2 },
    });
    expect(withView.data.themes[0]).toEqual({
      theme: "Frontend",
      summary: "UI updates",
      count: 1,
      ids: ["1"],
    });
    expect(ctrl.openDigestView).toHaveBeenCalledTimes(1);
  });

  it("checks key lock/readiness, strips disallowed title diffs, and stages organize proposals", async () => {
    const lockedCtrl = makeController({
      getSettings: () => ({ llm: { provider: "gemini", locked: true } }),
    });
    expect((await executeBookmarksOrganize({ scope: "untagged" }, lockedCtrl)).error.code).toBe(
      ERROR_CODES.KEY_LOCKED
    );

    const unreadyCtrl = makeController({ isLlmReady: () => false });
    expect((await executeBookmarksOrganize({ scope: "untagged" }, unreadyCtrl)).error.code).toBe(
      ERROR_CODES.PROVIDER_NOT_READY
    );

    const ctrl = makeController();
    const res = await executeBookmarksOrganize(
      { scope: "ids", ids: ["2"], fields: ["tags", "folderId"] },
      ctrl
    );
    expect(res.ok).toBe(true);
    expect(res.data).toMatchObject({
      status: "proposed",
      matched: 1,
      proposedCount: 1,
      openedReview: true,
    });
    const [, rows] = ctrl.stageChangeReview.mock.calls[0];
    expect(rows[0].fields).toEqual(["tags", "folderId"]);
    expect(rows[0].after).toEqual({ tags: ["react"], folderId: "Frontend" });
    expect(rows[0].after.title).toBeUndefined();
  });
});
