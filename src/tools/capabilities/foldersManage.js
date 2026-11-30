// Folder management tools (`folders.manage`): move, rename, and dissolve folders.
// Uses existing pure folderTree patch builders so moves/renames stay undoable
// and dissolving a folder never deletes bookmarks.

import { changeRow } from "../../utils/changeReview.js";
import {
  UNFILED,
  dissolveFolderPatches,
  isWithinFolder,
  moveToFolderPatches,
  normalizeFolderPath,
  parentFolder,
  renameFolderPatches,
} from "../../utils/folderTree.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, errorResult, okResult } from "../schema.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);

const FOLDER_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

function buildFolderReviewRows(bookmarks, patches) {
  const byId = new Map((bookmarks ?? []).map((b) => [b.id, b]));
  const rows = [];
  for (const patch of patches) {
    const current = byId.get(patch.id);
    if (!current) continue;
    const row = changeRow(current, {
      folderId: { before: current.folderId ?? "", after: patch.folderId },
    });
    if (row) rows.push(row);
  }
  return rows;
}

export async function executeMoveToFolder(args, controller) {
  const bookmarks = controller.getBookmarks() ?? [];
  const wanted = new Set(args?.ids ?? []);
  const matched = bookmarks.some((b) => wanted.has(b?.id));
  if (!matched) {
    return errorResult(ERROR_CODES.NOT_FOUND, "None of the requested bookmark IDs exist.");
  }

  const targetFolder =
    args?.targetFolder === UNFILED ? "" : normalizeFolderPath(args?.targetFolder ?? "");
  const patches = moveToFolderPatches(bookmarks, args.ids, targetFolder);
  if (patches.length === 0) {
    return okResult({ status: "unchanged", targetFolder, updatedCount: 0 });
  }

  if (args?.mode === "apply") {
    const res = await controller.moveBookmarksToFolder(args.ids, targetFolder);
    return okResult({
      status: "applied",
      targetFolder,
      updatedCount: res?.updatedCount ?? patches.length,
    });
  }

  const rows = buildFolderReviewRows(bookmarks, patches);
  controller.stageChangeReview("Review folder move", rows);
  return okResult({
    status: "proposed",
    targetFolder,
    proposedCount: rows.length,
  });
}

function validateRenamePaths(fromPath, toPath) {
  if (!fromPath) return "Source folder path must not be empty.";
  const sameOrNested =
    toPath && (toPath.toLowerCase() === fromPath.toLowerCase() || isWithinFolder(toPath, fromPath));
  if (sameOrNested) return "Cannot rename a folder to itself or into one of its subfolders.";
  return null;
}

export async function executeRenameFolder(args, controller) {
  const fromPath = normalizeFolderPath(args?.from ?? "");
  const toPath = normalizeFolderPath(args?.to ?? "");
  const pathError = validateRenamePaths(fromPath, toPath);
  if (pathError) return errorResult(ERROR_CODES.VALIDATION_ERROR, pathError);

  const bookmarks = controller.getBookmarks() ?? [];
  if (!bookmarks.some((b) => isWithinFolder(b?.folderId, fromPath))) {
    return errorResult(ERROR_CODES.NOT_FOUND, `Folder "${fromPath}" contains no bookmarks.`);
  }

  const patches = renameFolderPatches(bookmarks, fromPath, toPath);
  if (patches.length === 0) {
    return okResult({ status: "unchanged", from: fromPath, to: toPath, updatedCount: 0 });
  }

  if (args?.mode === "apply") {
    const res = await controller.renameFolder(fromPath, toPath);
    return okResult({
      status: "applied",
      from: fromPath,
      to: toPath,
      updatedCount: res?.updatedCount ?? patches.length,
    });
  }

  const rows = buildFolderReviewRows(bookmarks, patches);
  controller.stageChangeReview("Review folder rename", rows);
  return okResult({
    status: "proposed",
    from: fromPath,
    to: toPath,
    proposedCount: rows.length,
  });
}

export async function executeDissolveFolder(args, controller) {
  const folderPath = normalizeFolderPath(args?.path ?? "");
  if (!folderPath) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, "Folder path must not be empty.");
  }

  const bookmarks = controller.getBookmarks() ?? [];
  const patches = dissolveFolderPatches(bookmarks, folderPath);
  if (patches.length === 0) {
    return errorResult(ERROR_CODES.NOT_FOUND, `Folder "${folderPath}" contains no bookmarks.`);
  }

  const destination = parentFolder(folderPath);
  if (args?.mode === "apply") {
    const res = await controller.dissolveFolder(folderPath);
    return okResult({
      status: "applied",
      path: folderPath,
      destination,
      updatedCount: res?.updatedCount ?? patches.length,
    });
  }

  const rows = buildFolderReviewRows(bookmarks, patches);
  controller.stageChangeReview("Review folder dissolution", rows);
  return okResult({
    status: "proposed",
    path: folderPath,
    destination,
    proposedCount: rows.length,
  });
}

export const foldersMoveBookmarksTool = {
  name: "folders_move_bookmarks",
  toolset: "folders.manage",
  capability: "folders.moveBookmarks",
  risk: RISK_TIERS.WRITE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: FOLDER_ANNOTATIONS,
  description:
    'Propose (`mode: "propose"`, default) or apply moving bookmarks into `targetFolder` (use "" for unfiled).',
  inputSchema: {
    type: "object",
    properties: {
      ids: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 200 },
        minItems: 1,
        maxItems: 500,
      },
      targetFolder: { type: "string", maxLength: 500 },
      mode: { type: "string", enum: ["propose", "apply"] },
    },
    required: ["ids", "targetFolder"],
    additionalProperties: false,
  },
  execute: executeMoveToFolder,
};

export const foldersRenameTool = {
  name: "folders_rename",
  toolset: "folders.manage",
  capability: "folders.rename",
  risk: RISK_TIERS.WRITE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: FOLDER_ANNOTATIONS,
  description:
    'Propose (`mode: "propose"`, default) or apply renaming/moving a folder path and all subfolders.',
  inputSchema: {
    type: "object",
    properties: {
      from: { type: "string", minLength: 1, maxLength: 500 },
      to: { type: "string", maxLength: 500 },
      mode: { type: "string", enum: ["propose", "apply"] },
    },
    required: ["from", "to"],
    additionalProperties: false,
  },
  execute: executeRenameFolder,
};

export const foldersDissolveTool = {
  name: "folders_dissolve",
  toolset: "folders.manage",
  capability: "folders.dissolve",
  risk: RISK_TIERS.WRITE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  }),
  description:
    "Dissolve a folder by moving its bookmarks and subfolders up into its parent folder (never deletes bookmarks).",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", minLength: 1, maxLength: 500 },
      mode: { type: "string", enum: ["propose", "apply"] },
    },
    required: ["path"],
    additionalProperties: false,
  },
  execute: executeDissolveFolder,
};

export const FOLDERS_MANAGE_TOOLS = [
  foldersMoveBookmarksTool,
  foldersRenameTool,
  foldersDissolveTool,
];
