import { describe, expect, it, vi } from "vitest";
import { defaultRegistry } from "../registry.js";
import { ERROR_CODES, SURFACES, WRITE_POLICIES } from "../schema.js";
import {
  executeDissolveFolder,
  executeMoveToFolder,
  executeRenameFolder,
} from "./foldersManage.js";

const LIST = [
  { id: "1", title: "ML Paper", url: "https://a.test", folderId: "Work/ML" },
  { id: "2", title: "Work Note", url: "https://b.test", folderId: "Work" },
  { id: "3", title: "Root", url: "https://c.test", folderId: "" },
];

function makeController() {
  return {
    getBookmarks: () => LIST,
    stageChangeReview: vi.fn(),
    moveBookmarksToFolder: vi.fn(async () => ({ updatedCount: 1 })),
    renameFolder: vi.fn(async () => ({ updatedCount: 2 })),
    dissolveFolder: vi.fn(async () => ({ updatedCount: 1 })),
  };
}

describe("folders.manage tools (#396)", () => {
  it("proposes or applies moving bookmarks into folders and unfiled root", async () => {
    const ctrl = makeController();

    expect(
      (await executeMoveToFolder({ ids: ["missing"], targetFolder: "Work" }, ctrl)).error.code
    ).toBe(ERROR_CODES.NOT_FOUND);

    expect(await executeMoveToFolder({ ids: ["3"], targetFolder: "" }, ctrl)).toEqual({
      ok: true,
      data: { status: "unchanged", targetFolder: "", updatedCount: 0 },
    });

    const proposed = await executeMoveToFolder(
      { ids: ["3"], targetFolder: " Work / Archive " },
      ctrl
    );
    expect(proposed.data).toEqual({
      status: "proposed",
      targetFolder: "Work/Archive",
      proposedCount: 1,
    });
    expect(ctrl.stageChangeReview).toHaveBeenCalledTimes(1);

    const applied = await executeMoveToFolder(
      { ids: ["1"], targetFolder: "", mode: "apply" },
      ctrl
    );
    expect(applied.data).toEqual({ status: "applied", targetFolder: "", updatedCount: 1 });
    expect(ctrl.moveBookmarksToFolder).toHaveBeenCalledWith(["1"], "");
  });

  it("validates self-nesting and renames folders in propose or apply mode", async () => {
    const ctrl = makeController();

    expect((await executeRenameFolder({ from: "Work", to: "Work/Sub" }, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect((await executeRenameFolder({ from: "Work", to: "work" }, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect((await executeRenameFolder({ from: "Missing", to: "Other" }, ctrl)).error.code).toBe(
      ERROR_CODES.NOT_FOUND
    );

    const proposed = await executeRenameFolder({ from: "Work", to: "Career" }, ctrl);
    expect(proposed.data).toEqual({
      status: "proposed",
      from: "Work",
      to: "Career",
      proposedCount: 2,
    });

    const clamped = await defaultRegistry.executeTool(
      "folders_rename",
      { from: "Work", to: "Career", mode: "apply" },
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["folders.manage"],
        writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
      }
    );
    expect(clamped.data.status).toBe("proposed");
    expect(ctrl.renameFolder).not.toHaveBeenCalled();

    const applied = await executeRenameFolder({ from: "Work", to: "Career", mode: "apply" }, ctrl);
    expect(applied.data).toEqual({
      status: "applied",
      from: "Work",
      to: "Career",
      updatedCount: 2,
    });
    expect(ctrl.renameFolder).toHaveBeenCalledWith("Work", "Career");
  });

  it("dissolves a folder into its parent without deleting bookmarks", async () => {
    const ctrl = makeController();

    expect((await executeDissolveFolder({ path: "NoSuchFolder" }, ctrl)).error.code).toBe(
      ERROR_CODES.NOT_FOUND
    );

    const proposed = await executeDissolveFolder({ path: "Work/ML" }, ctrl);
    expect(proposed.data).toEqual({
      status: "proposed",
      path: "Work/ML",
      destination: "Work",
      proposedCount: 1,
    });

    const applied = await executeDissolveFolder({ path: "Work/ML", mode: "apply" }, ctrl);
    expect(applied.data).toEqual({
      status: "applied",
      path: "Work/ML",
      destination: "Work",
      updatedCount: 1,
    });
    expect(ctrl.dissolveFolder).toHaveBeenCalledWith("Work/ML");
  });
});
