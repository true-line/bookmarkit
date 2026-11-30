import { describe, it, expect } from "vitest";

import { isBookmarkUuid, mintBookmarkUuid } from "./bookmarkUuid.js";

describe("bookmarkUuid (#409)", () => {
  it("mints lowercase v4 uuids", () => {
    const uuid = mintBookmarkUuid();

    expect(isBookmarkUuid(uuid)).toBe(true);
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("mints a different one every time", () => {
    expect(mintBookmarkUuid()).not.toBe(mintBookmarkUuid());
  });

  it("accepts only uuid-shaped identity", () => {
    expect(isBookmarkUuid("3f2504e0-4f89-4bd3-9a0c-0305e82c3301")).toBe(true);
    expect(isBookmarkUuid(null)).toBe(false);
    expect(isBookmarkUuid("")).toBe(false);
    // Chrome's device-local ids are numbers — never identity.
    expect(isBookmarkUuid("42")).toBe(false);
    expect(isBookmarkUuid("{not a uuid}")).toBe(false);
  });
});
