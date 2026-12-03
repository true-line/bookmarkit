// Shared JSON schema properties for bookmark search and agent view filtering (#435).
import { MAX_RESULT_LIMIT } from "../schema.js";

export const SORT_FIELDS = [
  "title",
  "url",
  "rating",
  "folderId",
  "createdAt",
  "updatedAt",
  "lastOpenedAt",
];

export const COMMON_FILTER_PROPERTIES = {
  query: { type: "string", maxLength: 500, description: "Free-text search terms." },
  anyQueries: {
    type: "array",
    items: { type: "string", maxLength: 100 },
    maxItems: 25,
    description:
      "Match bookmarks containing ANY of these keywords/terms across title, URL, description, tags, or folder (OR semantics). Prefer this for broad topic requests instead of running many single searches.",
  },
  excludeQueries: {
    type: "array",
    items: { type: "string", maxLength: 100 },
    maxItems: 25,
    description: "Exclude bookmarks matching ANY of these terms.",
  },
  ids: {
    type: "array",
    items: { type: "string", minLength: 1 },
    maxItems: 200,
    description: "Restrict results to an explicit list of bookmark IDs.",
  },
  fieldMatch: {
    type: "object",
    properties: {
      field: { type: "string", enum: ["title", "url", "description", "tags"] },
      op: { type: "string", enum: ["includes", "startsWith"] },
      value: { type: "string", maxLength: 500 },
    },
    required: ["field", "op", "value"],
    additionalProperties: false,
  },
  includeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
  includeAnyTags: {
    type: "array",
    items: { type: "string", maxLength: 100 },
    maxItems: 50,
    description: "Match bookmarks having AT LEAST ONE of these tags (OR semantics).",
  },
  excludeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
  folder: {
    type: "string",
    maxLength: 500,
    description: 'Folder path like "Work/ML". Subfolders included.',
  },
  unfiled: { type: "boolean", description: "Only bookmarks with no folder. Overrides folder." },
  minRating: { type: "integer", minimum: 0, maximum: 5 },
  maxRating: { type: "integer", minimum: 0, maximum: 5 },
  exactRating: { type: "integer", minimum: 0, maximum: 5 },
  unratedOnly: { type: "boolean" },
  brokenOnly: { type: "boolean" },
  neverOpened: { type: "boolean" },
  untagged: { type: "boolean" },
  order: { type: "string", enum: ["asc", "desc"] },
};

export { MAX_RESULT_LIMIT };
