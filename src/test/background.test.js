// The service worker is copied into the package verbatim from public/, so it
// cannot live beside its test under src/ the way the rest of the code does. It
// registers its listeners at import time against a global `chrome`, so the fake
// has to be in place first and the module imported once per test.

import { describe, it, expect, vi, beforeEach } from "vitest";

const listeners = {};

const bookmark = (id, title, url) => ({ id, title, url });

const tree = (bookmarkitChildren) => [
  {
    id: "0",
    children: [
      {
        id: "1",
        title: "Bookmarks bar",
        children: bookmarkitChildren
          ? [{ id: "10", title: "bookmarkit", children: bookmarkitChildren }]
          : [],
      },
    ],
  },
];

const install = async (bookmarkitChildren) => {
  const on = (name) => ({
    addListener: (fn) => {
      listeners[name] = fn;
    },
  });
  const chrome = {
    runtime: {
      id: "self",
      getURL: (p) => `chrome-extension://self/${p}`,
      onMessage: on("message"),
      onInstalled: on("installed"),
    },
    omnibox: {
      onInputChanged: on("inputChanged"),
      onInputEntered: on("inputEntered"),
      setDefaultSuggestion: vi.fn(),
    },
    contextMenus: { create: vi.fn(), onClicked: on("menuClicked") },
    scripting: { executeScript: vi.fn().mockResolvedValue([{ result: "" }]) },
    tabs: {
      create: vi.fn().mockResolvedValue(undefined),
      update: vi.fn().mockResolvedValue(undefined),
      onCreated: on("tabCreated"),
      onUpdated: on("tabUpdated"),
      onRemoved: on("tabRemoved"),
    },
    windows: { create: vi.fn().mockResolvedValue(undefined) },
    bookmarks: {
      getTree: vi.fn().mockResolvedValue(tree(bookmarkitChildren)),
      getSubTree: vi.fn(async () => [
        { id: "10", title: "bookmarkit", children: bookmarkitChildren },
      ]),
    },
  };
  vi.stubGlobal("chrome", chrome);
  vi.resetModules();
  await import("../../public/background.js");
  return chrome;
};

const saved = [
  bookmark("1", "React documentation", "https://react.dev/learn"),
  bookmark("2", "Vite guide", "https://vite.dev/guide/"),
  bookmark("3", "Tags & ratings <spec>", "https://example.test/spec"),
];

beforeEach(() => {
  for (const key of Object.keys(listeners)) delete listeners[key];
});

describe("omnibox suggestions (#52)", () => {
  const suggestionsFor = async (text) => {
    const suggest = vi.fn();
    await listeners.inputChanged(text, suggest);
    return suggest.mock.calls[0][0];
  };

  it("suggests the bookmarks whose title or address contains every word", async () => {
    await install(saved);

    expect(await suggestionsFor("react")).toEqual([
      {
        content: "https://react.dev/learn",
        description: "<match>React documentation</match> <dim>https://react.dev/learn</dim>",
      },
    ]);
    expect((await suggestionsFor("guide vite")).map((s) => s.content)).toEqual([
      "https://vite.dev/guide/",
    ]);
    expect(await suggestionsFor("react vite")).toEqual([]);
  });

  it("matches on the address too, not only the title", async () => {
    await install(saved);

    expect((await suggestionsFor("vite.dev")).map((s) => s.content)).toEqual([
      "https://vite.dev/guide/",
    ]);
  });

  // Chrome parses these descriptions as XML: one unescaped & or < and the whole
  // suggestion list is dropped.
  it("escapes a title that would otherwise break the suggestion list", async () => {
    await install(saved);

    const [suggestion] = await suggestionsFor("spec");

    expect(suggestion.description).toBe(
      "<match>Tags &amp; ratings &lt;spec&gt;</match> <dim>https://example.test/spec</dim>"
    );
  });

  it("says how many matched, and says so when nothing did", async () => {
    const chrome = await install(saved);

    await suggestionsFor("react");
    expect(chrome.omnibox.setDefaultSuggestion).toHaveBeenLastCalledWith({
      description: 'BookmarkIt — 1 match for "react"',
    });

    await suggestionsFor("nothing here");
    expect(chrome.omnibox.setDefaultSuggestion).toHaveBeenLastCalledWith({
      description: 'BookmarkIt — nothing saved matches "nothing here"',
    });
  });

  it("suggests nothing when the collection folder does not exist yet", async () => {
    await install(null);

    expect(await suggestionsFor("react")).toEqual([]);
  });

  it("reads bookmarks inside folders", async () => {
    await install([{ id: "11", title: "Work", children: [saved[0]] }]);

    expect((await suggestionsFor("react")).map((s) => s.content)).toEqual([
      "https://react.dev/learn",
    ]);
  });
});

describe("omnibox opening a result (#52)", () => {
  it("opens the address a picked suggestion handed back", async () => {
    const chrome = await install(saved);

    await listeners.inputEntered("https://vite.dev/guide/", "currentTab");

    expect(chrome.tabs.update).toHaveBeenCalledWith({ url: "https://vite.dev/guide/" });
  });

  it("opens the best match when the query was entered as typed", async () => {
    const chrome = await install(saved);

    await listeners.inputEntered("react", "currentTab");

    expect(chrome.tabs.update).toHaveBeenCalledWith({ url: "https://react.dev/learn" });
  });

  it("honours where the user asked for it", async () => {
    const chrome = await install(saved);

    await listeners.inputEntered("react", "newForegroundTab");
    expect(chrome.tabs.create).toHaveBeenLastCalledWith({ url: "https://react.dev/learn" });

    await listeners.inputEntered("react", "newBackgroundTab");
    expect(chrome.tabs.create).toHaveBeenLastCalledWith({
      url: "https://react.dev/learn",
      active: false,
    });
  });

  it("opens nothing when nothing matched", async () => {
    const chrome = await install(saved);

    await listeners.inputEntered("nothing here", "currentTab");

    expect(chrome.tabs.update).not.toHaveBeenCalled();
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });
});

describe("context menu quick add (#52)", () => {
  const openedUrl = (chrome) => new URL(chrome.windows.create.mock.calls[0][0].url);

  it("registers one item for pages and links", async () => {
    const chrome = await install(saved);

    listeners.installed();

    expect(chrome.contextMenus.create).toHaveBeenCalledWith({
      id: "bookmarkit-quick-add",
      title: "Bookmark with BookmarkIt",
      contexts: ["page", "link"],
    });
  });

  it("bookmarks the page, with its title", async () => {
    const chrome = await install(saved);

    await listeners.menuClicked(
      { menuItemId: "bookmarkit-quick-add", pageUrl: "https://example.test/page" },
      { url: "https://example.test/page", title: "A page" }
    );

    const url = openedUrl(chrome);
    expect(url.pathname.endsWith("popup.html")).toBe(true);
    expect(url.searchParams.get("url")).toBe("https://example.test/page");
    expect(url.searchParams.get("title")).toBe("A page");
  });

  // The link is the point: its address is not the active tab's, so this is the
  // one thing quick add could not have worked out for itself.
  it("bookmarks the link, not the page it sits on", async () => {
    const chrome = await install(saved);
    // #365: Chrome's OnClickData has no link text, so the worker looks the
    // anchor's text up in the clicked frame at click time.
    chrome.scripting.executeScript.mockResolvedValue([{ result: "the link text" }]);

    await listeners.menuClicked(
      {
        menuItemId: "bookmarkit-quick-add",
        pageUrl: "https://example.test/page",
        linkUrl: "https://linked.test/target",
        frameId: 3,
      },
      { id: 1, url: "https://example.test/page", title: "A page" }
    );

    const url = openedUrl(chrome);
    expect(url.searchParams.get("url")).toBe("https://linked.test/target");
    expect(url.searchParams.get("title")).toBe("the link text");
    expect(chrome.scripting.executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 1, frameIds: [3] },
        args: ["https://linked.test/target"],
      })
    );
  });

  // #365: the selection is the user's, somewhere on the page — the link's own
  // text is its title, not the selection's.
  it("bookmarks the link with its own text, not the page's selection", async () => {
    const chrome = await install(saved);
    chrome.scripting.executeScript.mockResolvedValue([{ result: "the link text" }]);

    await listeners.menuClicked(
      {
        menuItemId: "bookmarkit-quick-add",
        pageUrl: "https://example.test/page",
        linkUrl: "https://linked.test/target",
        selectionText: "words selected elsewhere on the page",
      },
      { id: 1, url: "https://example.test/page", title: "A page" }
    );

    const url = openedUrl(chrome);
    expect(url.searchParams.get("title")).toBe("the link text");
  });

  // An image link has no anchor text of its own; with no title the popup falls
  // back to the address.
  it("leaves a text-less link's title to the popup's fallback", async () => {
    const chrome = await install(saved);

    await listeners.menuClicked(
      {
        menuItemId: "bookmarkit-quick-add",
        pageUrl: "https://example.test/page",
        linkUrl: "https://linked.test/cat.jpg",
      },
      { id: 1, url: "https://example.test/page", title: "A page" }
    );

    const url = openedUrl(chrome);
    expect(url.searchParams.has("title")).toBe(false);
  });

  // The frame the menu opened in may have navigated away before the click
  // lands; the link still gets bookmarked, without a title.
  it("still bookmarks the link when the page lookup fails", async () => {
    const chrome = await install(saved);
    chrome.scripting.executeScript.mockRejectedValue(new Error("frame navigated"));

    await listeners.menuClicked(
      {
        menuItemId: "bookmarkit-quick-add",
        pageUrl: "https://example.test/page",
        linkUrl: "https://linked.test/target",
      },
      { id: 1, url: "https://example.test/page", title: "A page" }
    );

    const url = openedUrl(chrome);
    expect(url.searchParams.get("url")).toBe("https://linked.test/target");
    expect(url.searchParams.has("title")).toBe(false);
  });

  it("refuses a target it would not open", async () => {
    const chrome = await install(saved);

    for (const linkUrl of ["javascript:alert(1)", "chrome://settings", "file:///etc/passwd"]) {
      await listeners.menuClicked({ menuItemId: "bookmarkit-quick-add", linkUrl }, {});
    }

    expect(chrome.windows.create).not.toHaveBeenCalled();
  });

  it("ignores a click on somebody else's menu item", async () => {
    const chrome = await install(saved);

    await listeners.menuClicked(
      { menuItemId: "some-other-extension", pageUrl: "https://example.test/" },
      {}
    );

    expect(chrome.windows.create).not.toHaveBeenCalled();
  });
});

describe("Firebase sign-in chromiumapp.org callback (#369)", () => {
  const callbackUrl =
    "https://self.chromiumapp.org/index.html?apiKey=k&oobCode=c&mode=signIn&lang=en";
  const expectedTarget =
    "chrome-extension://self/index.html?apiKey=k&oobCode=c&mode=signIn&lang=en";

  it("redirects tabs.onUpdated chromiumapp.org sign-in callback to extension index.html", async () => {
    const chrome = await install(saved);

    listeners.tabUpdated(7, { url: callbackUrl }, { id: 7, url: callbackUrl });

    expect(chrome.tabs.update).toHaveBeenCalledTimes(1);
    expect(chrome.tabs.update).toHaveBeenCalledWith(7, { url: expectedTarget });
  });

  it("redirects tabs.onCreated pendingUrl/url and accepts root pathname /", async () => {
    const chrome = await install(saved);
    const rootUrl = "https://self.chromiumapp.org/?apiKey=k&oobCode=c&mode=signIn";

    listeners.tabCreated({ id: 11, pendingUrl: callbackUrl });
    listeners.tabCreated({ id: 12, url: rootUrl });

    expect(chrome.tabs.update).toHaveBeenNthCalledWith(1, 11, { url: expectedTarget });
    expect(chrome.tabs.update).toHaveBeenNthCalledWith(2, 12, {
      url: "chrome-extension://self/index.html?apiKey=k&oobCode=c&mode=signIn",
    });
  });

  it("supports wrapped ?link= Firebase action links", async () => {
    const chrome = await install(saved);
    const inner = "https://proj.firebaseapp.com/__/auth/action?apiKey=k&oobCode=c&mode=signIn";
    const wrapped = `https://self.chromiumapp.org/index.html?link=${encodeURIComponent(inner)}`;

    listeners.tabUpdated(9, { url: wrapped }, { id: 9, url: wrapped });

    expect(chrome.tabs.update).toHaveBeenCalledTimes(1);
    expect(chrome.tabs.update).toHaveBeenCalledWith(9, {
      url: `chrome-extension://self/index.html?link=${encodeURIComponent(inner)}`,
    });
  });

  it("deduplicates repeated events for the same tab and resets after navigation, removal, or failure", async () => {
    const chrome = await install(saved);

    listeners.tabUpdated(5, { url: callbackUrl, status: "loading" }, { id: 5, url: callbackUrl });
    listeners.tabUpdated(5, { status: "complete" }, { id: 5, url: callbackUrl });
    expect(chrome.tabs.update).toHaveBeenCalledTimes(1);

    // Tab navigated to the extension page (url changed), clearing deduplication.
    listeners.tabUpdated(
      5,
      { url: expectedTarget, status: "loading" },
      { id: 5, url: expectedTarget }
    );
    listeners.tabUpdated(5, { url: callbackUrl }, { id: 5, url: callbackUrl });
    expect(chrome.tabs.update).toHaveBeenCalledTimes(2);

    // Tab removal clears deduplication.
    listeners.tabRemoved(5);
    listeners.tabUpdated(5, { url: callbackUrl }, { id: 5, url: callbackUrl });
    expect(chrome.tabs.update).toHaveBeenCalledTimes(3);

    // Rejected tabs.update clears deduplication so a retry can proceed.
    chrome.tabs.update.mockRejectedValueOnce(new Error("tab busy"));
    listeners.tabUpdated(6, { url: callbackUrl }, { id: 6, url: callbackUrl });
    await new Promise((r) => setTimeout(r, 0));
    listeners.tabUpdated(6, { url: callbackUrl }, { id: 6, url: callbackUrl });
    expect(chrome.tabs.update).toHaveBeenCalledTimes(5);
  });

  it("normalizes uppercase scheme/host and drops fragments", async () => {
    const chrome = await install(saved);
    const upperWithFragment =
      "HTTPS://SELF.CHROMIUMAPP.ORG/index.html?apiKey=k&oobCode=c&mode=signIn&lang=en#frag";

    listeners.tabUpdated(8, { url: upperWithFragment }, { id: 8, url: upperWithFragment });

    expect(chrome.tabs.update).toHaveBeenCalledTimes(1);
    expect(chrome.tabs.update).toHaveBeenCalledWith(8, { url: expectedTarget });
  });

  it("ignores unrelated, cross-extension, malformed, or incomplete URLs", async () => {
    const chrome = await install(saved);

    const ignored = [
      "https://other.chromiumapp.org/index.html?apiKey=k&oobCode=c&mode=signIn",
      "https://evil@self.chromiumapp.org/index.html?apiKey=k&oobCode=c&mode=signIn",
      "https://self.chromiumapp.org@evil.com/index.html?apiKey=k&oobCode=c&mode=signIn",
      "https://self.chromiumapp.org./index.html?apiKey=k&oobCode=c&mode=signIn",
      "http://self.chromiumapp.org/index.html?apiKey=k&oobCode=c&mode=signIn",
      "https://self.chromiumapp.org:8443/index.html?apiKey=k&oobCode=c&mode=signIn",
      "https://self.chromiumapp.org/other.html?apiKey=k&oobCode=c&mode=signIn",
      "https://self.chromiumapp.org/index.html?apiKey=k&oobCode=c&mode=resetPassword",
      "https://self.chromiumapp.org/index.html?apiKey=k&mode=signIn",
      "https://self.chromiumapp.org/index.html?oobCode=c&mode=signIn",
      "https://self.chromiumapp.org/index.html?link=not-a-valid-url",
      "https://example.test/index.html?apiKey=k&oobCode=c&mode=signIn",
    ];

    ignored.forEach((url, idx) => {
      listeners.tabUpdated(20 + idx, { url }, { id: 20 + idx, url });
      listeners.tabCreated({ id: 50 + idx, url });
    });

    listeners.tabUpdated(-1, { url: callbackUrl }, { id: -1, url: callbackUrl });
    listeners.tabCreated({ url: callbackUrl });

    expect(chrome.tabs.update).not.toHaveBeenCalled();
  });
});
