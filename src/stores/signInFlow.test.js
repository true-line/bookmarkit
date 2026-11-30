// The extension round trip's helpers (#369): the context check and the
// chromiumapp.org return address. The store and background tests cover them
// joined to the SDK send, callback handoff, and landed-link completion.

import { afterEach, describe, expect, it } from "vitest";
import { extensionReturnUrl, isExtensionContext } from "./signInFlow.js";

afterEach(() => {
  delete globalThis.chrome;
});

describe("extension sign-in flow (#369)", () => {
  it("recognises the extension context by the runtime id alone", () => {
    expect(isExtensionContext()).toBe(false);
    globalThis.chrome = { runtime: { id: "abc" } };
    expect(isExtensionContext()).toBe(true);
    globalThis.chrome = { runtime: {} };
    expect(isExtensionContext()).toBe(false);
  });

  it("returns through the extension's chromiumapp.org web address", () => {
    globalThis.chrome = { runtime: { id: "abcdefghijklmnopqrst" } };
    expect(extensionReturnUrl()).toBe("https://abcdefghijklmnopqrst.chromiumapp.org/index.html");
  });
});
