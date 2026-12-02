import { describe, expect, it, vi } from "vitest";
import { getMessages } from "../i18n/index.js";
import { executeHtmlImport, executeJsonImport } from "./importHandlers.js";

const existing = [{ id: "1", title: "Existing", url: "https://existing.example" }];

function makeDeps(overrides = {}) {
  return {
    bookmarks: existing,
    saveAllBookmarks: vi.fn().mockResolvedValue(undefined),
    appendBookmarks: vi.fn().mockResolvedValue(undefined),
    showMessage: vi.fn(),
    onComplete: vi.fn(),
    clearLastAction: vi.fn(),
    t: getMessages(),
    ...overrides,
  };
}

describe("importHandlers replace-all empty guard (#412)", () => {
  it("refuses JSON replace-all when the parsed import is empty and never calls saveAllBookmarks", async () => {
    const deps = makeDeps();

    const emptyRes = await executeJsonImport({ ...deps, arr: [], replaceAll: true });
    expect(emptyRes).toMatchObject({ refused: true, importedCount: 0 });
    expect(deps.saveAllBookmarks).not.toHaveBeenCalled();
    expect(deps.appendBookmarks).not.toHaveBeenCalled();
    expect(deps.clearLastAction).not.toHaveBeenCalled();
    expect(deps.onComplete).toHaveBeenCalledTimes(1);
    expect(deps.showMessage).toHaveBeenCalledWith(
      expect.stringContaining("Replace all cancelled"),
      "error"
    );

    const unsafeDeps = makeDeps();
    const unsafeRes = await executeJsonImport({
      ...unsafeDeps,
      arr: [{ title: "Bad", url: "javascript:alert(1)" }],
      replaceAll: true,
    });
    expect(unsafeRes).toMatchObject({ refused: true, importedCount: 0 });
    expect(unsafeDeps.saveAllBookmarks).not.toHaveBeenCalled();
    expect(unsafeDeps.showMessage).toHaveBeenCalledWith(
      expect.stringContaining("Replace all cancelled"),
      "error"
    );
  });

  it("refuses Netscape HTML replace-all when parsed HTML yields zero safe bookmarks", async () => {
    const emptyDeps = makeDeps();
    const emptyRes = await executeHtmlImport({ ...emptyDeps, html: "", replaceAll: true });
    expect(emptyRes).toMatchObject({ refused: true, importedCount: 0 });
    expect(emptyDeps.saveAllBookmarks).not.toHaveBeenCalled();
    expect(emptyDeps.appendBookmarks).not.toHaveBeenCalled();
    expect(emptyDeps.clearLastAction).not.toHaveBeenCalled();
    expect(emptyDeps.onComplete).toHaveBeenCalledTimes(1);
    expect(emptyDeps.showMessage).toHaveBeenCalledWith(
      expect.stringContaining("Replace all cancelled"),
      "error"
    );

    const unsafeDeps = makeDeps();
    const unsafeHtml =
      '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="javascript:evil()">XSS</A></DL>';
    const unsafeRes = await executeHtmlImport({
      ...unsafeDeps,
      html: unsafeHtml,
      replaceAll: true,
    });
    expect(unsafeRes).toMatchObject({ refused: true, importedCount: 0 });
    expect(unsafeDeps.saveAllBookmarks).not.toHaveBeenCalled();
    expect(unsafeDeps.showMessage).toHaveBeenCalledWith(
      expect.stringContaining("Replace all cancelled"),
      "error"
    );
  });

  it("refuses JSON replace-all even when skipExisting is false", async () => {
    const deps = makeDeps();
    const res = await executeJsonImport({
      ...deps,
      arr: [],
      replaceAll: true,
      skipExisting: false,
    });
    expect(res).toMatchObject({ refused: true, importedCount: 0 });
    expect(deps.saveAllBookmarks).not.toHaveBeenCalled();
    expect(deps.clearLastAction).not.toHaveBeenCalled();
  });

  it("executes replace-all when valid bookmarks are present in JSON or HTML", async () => {
    const jsonDeps = makeDeps();
    const jsonRes = await executeJsonImport({
      ...jsonDeps,
      arr: [{ title: "Fresh", url: "https://fresh.example" }],
      replaceAll: true,
    });
    expect(jsonRes).toMatchObject({ refused: false, importedCount: 1 });
    expect(jsonDeps.saveAllBookmarks).toHaveBeenCalledWith([
      expect.objectContaining({ url: "https://fresh.example" }),
    ]);
    expect(jsonDeps.onComplete).toHaveBeenCalledTimes(1);

    const htmlDeps = makeDeps();
    const html =
      '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://a.example">A</A></DL>';
    const htmlRes = await executeHtmlImport({ ...htmlDeps, html, replaceAll: true });
    expect(htmlRes).toMatchObject({ refused: false, importedCount: 1 });
    expect(htmlDeps.saveAllBookmarks).toHaveBeenCalledWith([
      expect.objectContaining({ title: "A", url: "https://a.example" }),
    ]);
    expect(htmlDeps.onComplete).toHaveBeenCalledTimes(1);
  });

  it("keeps the import flow open when persistence rejects on JSON or HTML import", async () => {
    const writeErr = new Error("Storage quota exceeded");

    const jsonReplaceDeps = makeDeps({
      saveAllBookmarks: vi.fn().mockRejectedValue(writeErr),
    });
    await expect(
      executeJsonImport({
        ...jsonReplaceDeps,
        arr: [{ title: "Fresh", url: "https://fresh.example" }],
        replaceAll: true,
      })
    ).rejects.toThrow("Storage quota exceeded");
    expect(jsonReplaceDeps.onComplete).not.toHaveBeenCalled();
    expect(jsonReplaceDeps.clearLastAction).not.toHaveBeenCalled();

    const jsonAppendDeps = makeDeps({
      appendBookmarks: vi.fn().mockRejectedValue(writeErr),
    });
    await expect(
      executeJsonImport({
        ...jsonAppendDeps,
        arr: [{ title: "Fresh", url: "https://fresh.example" }],
        replaceAll: false,
      })
    ).rejects.toThrow("Storage quota exceeded");
    expect(jsonAppendDeps.onComplete).not.toHaveBeenCalled();

    const htmlReplaceDeps = makeDeps({
      saveAllBookmarks: vi.fn().mockRejectedValue(writeErr),
    });
    const html =
      '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://a.example">A</A></DL>';
    await expect(executeHtmlImport({ ...htmlReplaceDeps, html, replaceAll: true })).rejects.toThrow(
      "Storage quota exceeded"
    );
    expect(htmlReplaceDeps.onComplete).not.toHaveBeenCalled();
    expect(htmlReplaceDeps.showMessage).not.toHaveBeenCalled();

    const htmlAppendDeps = makeDeps({
      appendBookmarks: vi.fn().mockRejectedValue(writeErr),
    });
    await expect(executeHtmlImport({ ...htmlAppendDeps, html, replaceAll: false })).rejects.toThrow(
      "Storage quota exceeded"
    );
    expect(htmlAppendDeps.onComplete).not.toHaveBeenCalled();
    expect(htmlAppendDeps.showMessage).not.toHaveBeenCalled();
  });

  it("closes and reports htmlParseFailed when HTML parsing throws", async () => {
    const deps = makeDeps();
    const res = await executeHtmlImport({ ...deps, html: Object.create(null), replaceAll: true });
    expect(res).toMatchObject({ refused: false, importedCount: 0 });
    expect(deps.showMessage).toHaveBeenCalledWith("Failed to parse HTML bookmarks.", "error");
    expect(deps.onComplete).toHaveBeenCalledTimes(1);
    expect(deps.saveAllBookmarks).not.toHaveBeenCalled();
  });
});
