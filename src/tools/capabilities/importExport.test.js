import { describe, expect, it, vi } from "vitest";
import { ERROR_CODES, WRITE_POLICIES } from "../schema.js";
import { executeBookmarksExport, executeBookmarksImportStage } from "./importExport.js";

const LIST = [
  {
    id: "1",
    title: "Docs",
    url: "https://docs.example.com",
    tags: ["ref"],
    rating: 4,
    folderId: "Work",
  },
  {
    id: "2",
    title: "Blog",
    url: "https://blog.example.com",
    tags: [],
    rating: 0,
    folderId: "",
  },
];

function makeController() {
  return {
    getBookmarks: () => LIST,
    getDisplayedBookmarks: () => [LIST[0]],
    getUiState: () => ({ selectedIds: ["2"] }),
    downloadExport: vi.fn(() => true),
    stageImport: vi.fn(),
  };
}

describe("import_export tools (#396)", () => {
  it("exports bounded JSON, Netscape HTML, and Markdown across scopes and optional download", () => {
    const ctrl = makeController();

    const md = executeBookmarksExport({ format: "markdown", scope: "selected" }, ctrl);
    expect(md.ok).toBe(true);
    expect(md.data).toMatchObject({
      format: "markdown",
      scope: "selected",
      count: 1,
      truncated: false,
      downloaded: false,
    });
    expect(md.data.content).toContain("[Blog](https://blog.example.com)");

    const blockedDownload = executeBookmarksExport({ format: "json", download: true }, ctrl, {
      writePolicy: WRITE_POLICIES.READ_ONLY,
    });
    expect(blockedDownload.ok).toBe(false);
    expect(blockedDownload.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    expect(ctrl.downloadExport).not.toHaveBeenCalled();

    const html = executeBookmarksExport(
      { format: "netscape_html", scope: "displayed", download: true },
      ctrl,
      { writePolicy: WRITE_POLICIES.PROPOSE_ONLY }
    );
    expect(html.data.downloaded).toBe(true);
    expect(html.data.content).toContain("NETSCAPE-Bookmark-file-1");
    expect(ctrl.downloadExport).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "bookmarks.html" })
    );

    const truncated = executeBookmarksExport({ format: "json", maxChars: 20 }, ctrl);
    expect(truncated.data.limit ?? truncated.data.content.length).toBeLessThanOrEqual(100);
    expect(truncated.data.truncated).toBe(true);
  });

  it("rejects invalid payloads and unsafe URLs without staging", () => {
    const ctrl = makeController();

    expect(executeBookmarksImportStage({ format: "json", data: "{broken" }, ctrl).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect(
      executeBookmarksImportStage(
        {
          format: "json",
          data: JSON.stringify([{ title: "XSS", url: "javascript:alert(1)" }]),
        },
        ctrl
      ).error.code
    ).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(ctrl.stageImport).not.toHaveBeenCalled();
  });

  it("computes dry-run counts and opens confirmation UI without direct replace_all writes", () => {
    const ctrl = makeController();

    const jsonStaged = executeBookmarksImportStage(
      {
        format: "json",
        data: JSON.stringify([
          { title: "Existing Docs", url: "https://docs.example.com" },
          { title: "New Guide", url: "https://new.example.com" },
          { title: "Unsafe", url: "javascript:alert(1)" },
        ]),
      },
      ctrl
    );
    expect(jsonStaged.ok).toBe(true);
    expect(jsonStaged.data).toEqual({
      status: "staged",
      format: "json",
      mode: "append",
      skipExisting: true,
      totalParsed: 3,
      wouldImport: 1,
      wouldSkip: 1,
      invalidCount: 1,
    });
    expect(ctrl.stageImport).toHaveBeenCalledWith(
      expect.objectContaining({ type: "json", replaceAll: false, skipExisting: true, count: 2 })
    );

    const replaceMd = executeBookmarksImportStage(
      {
        format: "markdown",
        mode: "replace_all",
        data: "- [Existing](https://docs.example.com)\n- [Fresh](https://fresh.example.com)",
      },
      ctrl
    );
    expect(replaceMd.data).toMatchObject({
      status: "staged",
      mode: "replace_all",
      wouldImport: 2,
      wouldSkip: 0,
    });
    expect(ctrl.stageImport).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: "markdown", replaceAll: true, count: 2 })
    );

    const htmlStaged = executeBookmarksImportStage(
      {
        format: "netscape_html",
        data: '<DL><DT><A HREF="https://fresh.example.com">Fresh</A></DL>',
      },
      ctrl
    );
    expect(htmlStaged.data).toMatchObject({
      status: "staged",
      format: "netscape_html",
      wouldImport: 1,
    });
  });
});
