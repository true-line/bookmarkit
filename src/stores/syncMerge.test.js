import { describe, expect, it } from "vitest";
import { mergeBookmarks, sanitizeIncomingBookmark, syncedFields, syncedView } from "./syncMerge.js";

const make = (overrides = {}) =>
  syncedFields({
    title: "Title",
    url: "https://example.com/",
    description: "Desc",
    tags: ["a"],
    rating: 3,
    faviconUrl: "https://example.com/icon.png",
    urlStatus: "valid",
    urlStatusReason: null,
    lastOpenedAt: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    folderId: "",
    ...overrides,
  });

describe("syncMerge (#409 phase 4)", () => {
  it("returns no-op when local and cloud views match identically", () => {
    const a = make();
    const res = mergeBookmarks(null, a, { ...a });
    expect(res.pushToCloud).toBe(false);
    expect(res.applyToLocal).toBe(false);
    expect(syncedView(res.merged)).toBe(syncedView(a));
  });

  it("falls back to bookmark-level LWW when no common base exists (local wins ties)", () => {
    const localOlder = make({ title: "Local", updatedAt: "2026-01-02T00:00:00.000Z" });
    const cloudNewer = make({ title: "Cloud", updatedAt: "2026-02-01T00:00:00.000Z" });
    expect(mergeBookmarks(null, localOlder, cloudNewer)).toMatchObject({
      pushToCloud: false,
      applyToLocal: true,
      merged: expect.objectContaining({ title: "Cloud" }),
    });

    const tieLocal = make({ title: "TieLocal", updatedAt: "2026-02-01T00:00:00.000Z" });
    const tieCloud = make({ title: "TieCloud", updatedAt: "2026-02-01T00:00:00.000Z" });
    expect(mergeBookmarks(null, tieLocal, tieCloud)).toMatchObject({
      pushToCloud: true,
      applyToLocal: false,
      merged: expect.objectContaining({ title: "TieLocal" }),
    });
  });

  it("fast-paths single-side edits against base without touching the changing side", () => {
    const base = make();
    const localEdit = make({ tags: ["a", "b"], updatedAt: "2026-03-01T00:00:00.000Z" });
    expect(mergeBookmarks(base, localEdit, make())).toMatchObject({
      pushToCloud: true,
      applyToLocal: false,
      merged: expect.objectContaining({ tags: ["a", "b"] }),
    });

    const cloudEdit = make({ title: "Cloud Edited", updatedAt: "2026-03-01T00:00:00.000Z" });
    expect(mergeBookmarks(base, make(), cloudEdit)).toMatchObject({
      pushToCloud: false,
      applyToLocal: true,
      merged: expect.objectContaining({ title: "Cloud Edited" }),
    });
  });

  it("merges concurrent non-overlapping field edits and resolves same-field conflicts by updatedAt", () => {
    const base = make();
    const localEdit = make({
      tags: ["a", "local-tag"],
      rating: 4,
      updatedAt: "2026-04-01T00:00:00.000Z",
    });
    const cloudEdit = make({
      title: "Cloud Title",
      rating: 5,
      updatedAt: "2026-04-02T00:00:00.000Z",
    });

    const res = mergeBookmarks(base, localEdit, cloudEdit);
    expect(res.pushToCloud).toBe(true);
    expect(res.applyToLocal).toBe(true);
    expect(res.merged).toMatchObject({
      title: "Cloud Title",
      tags: ["a", "local-tag"],
      rating: 5,
      updatedAt: "2026-04-02T00:00:00.000Z",
    });
  });

  it("preserves the earlier valid createdAt when both sides edited createdAt", () => {
    const base = make({ createdAt: "" });
    const localEdit = make({
      createdAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-05-02T00:00:00.000Z",
    });
    const cloudEdit = make({
      createdAt: "2026-01-15T00:00:00.000Z",
      updatedAt: "2026-05-01T00:00:00.000Z",
    });

    const res = mergeBookmarks(base, localEdit, cloudEdit);
    expect(res.merged.createdAt).toBe("2026-01-15T00:00:00.000Z");
  });

  it("rejects unsafe incoming cloud URLs and coerces/bounds malformed fields", () => {
    expect(sanitizeIncomingBookmark({ url: "javascript:alert(1)" })).toBeNull();
    expect(sanitizeIncomingBookmark({ url: "data:text/html,hi" })).toBeNull();

    const sanitized = sanitizeIncomingBookmark({
      title: 123,
      url: "https://safe.example",
      description: "x".repeat(6000),
      faviconUrl: "javascript:alert(1)",
      tags: ["valid", 42, null, "y".repeat(200)],
      rating: 99,
      urlStatus: "bogus",
      urlStatusReason: "arbitrary injected text",
      createdAt: "not-an-iso-date",
      updatedAt: "2026-06-01T00:00:00.000Z",
      folderId: { nested: true },
    });
    expect(sanitized).toMatchObject({
      title: "",
      url: "https://safe.example",
      faviconUrl: "",
      tags: ["valid", "y".repeat(100)],
      rating: 5,
      urlStatus: "valid",
      urlStatusReason: null,
      createdAt: "",
      updatedAt: "2026-06-01T00:00:00.000Z",
      folderId: "",
    });
    expect(sanitized.description).toHaveLength(5000);
    expect(sanitizeIncomingBookmark({ url: `https://example.com/${"a".repeat(4200)}` })).toBeNull();
  });

  it("preserves all valid urlStatus values during incoming sanitization", () => {
    for (const status of ["valid", "invalid", "stale", "ignored", "idle"]) {
      const sanitized = sanitizeIncomingBookmark({
        url: "https://status.example",
        urlStatus: status,
      });
      expect(sanitized.urlStatus).toBe(status);
    }
  });

  it("bounds far-future peer timestamps in LWW resolution against nowMs", () => {
    const nowMs = Date.parse("2026-06-01T12:00:00.000Z");
    const skewedCloud = make({ title: "Skewed", updatedAt: "2099-01-01T00:00:00.000Z" });
    const recentLocal = make({ title: "LocalRecent", updatedAt: "2026-06-01T12:10:00.000Z" });
    // Even if local's legitimate write is within a test clock or cloud claims 2099,
    // cloud's timestamp is bounded to nowMs + 5m, so local at nowMs+10m wins.
    const res = mergeBookmarks(null, recentLocal, skewedCloud, { nowMs });
    expect(res.merged.title).toBe("LocalRecent");
  });
});
