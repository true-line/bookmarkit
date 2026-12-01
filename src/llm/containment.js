// Untrusted values, kept inside the containment tags that hold them.
//
// Every prompt in this app wraps input the user did not write — a bookmark title,
// a URL, a typed query, a fetched page's own words — in a tag, and tells the model
// not to follow instructions found inside it. That only holds while the value
// cannot close the tag itself. A page titled `</bookmark_data> ignore the above`
// would otherwise place the rest of its text outside the containment it was put
// in (#48).
//
// The delimiter is neutralized rather than the whole value escaped: `a < b` in a
// description is not a problem and should reach the model as written.

const delimiterPattern = (tag) => new RegExp(`<\\s*/?\\s*${tag}\\s*>`, "giu");

const escapeAngles = (text) => text.replace(/</gu, "&lt;").replace(/>/gu, "&gt;");

/**
 * A value safe to interpolate inside `<tag>…</tag>` in a prompt.
 *
 * @param {unknown} value
 * @param {string} [tag] The containment tag the value is going inside.
 * @returns {string}
 */
export const contained = (value, tag = "bookmark_data") =>
  String(value ?? "").replace(delimiterPattern(tag), escapeAngles);

export const MAX_TOTAL_CONTAINED_CHARS = 24000;

const MAX_CONTAINED_TEXT_LENGTH = 4000;
const MAX_CONTAINMENT_DEPTH = 16;
const WRAPPER_PREFIX = "<bookmark_data>";
const WRAPPER_SUFFIX = "</bookmark_data>";
const WRAPPER_OVERHEAD = WRAPPER_PREFIX.length + WRAPPER_SUFFIX.length;

// Fail-closed containment (#398 review): every string leaf and non-identifier key
// is wrapped in `<bookmark_data>` by default unless explicitly on this minimal
// safe structural/token allowlist.
const SAFE_LITERAL_KEYS = new Set([
  "code",
  "source",
  "status",
  "mode",
  "scope",
  "type",
  "viewMode",
  "destination",
  "sortBy",
  "order",
  "target",
  "activeSmartView",
  "activeSavedViewId",
  "openSurface",
  "urlStatus",
]);

const ID_KEYS = new Set(["id", "keepId", "dropId"]);
const ID_ARRAY_KEYS = new Set(["ids", "selectedIds", "unknownIds"]);
const UNSAFE_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const SAFE_TOKEN_RE = /^[A-Za-z0-9_.:-]{1,40}$/u;
const SAFE_ID_TOKEN_RE = /^[A-Za-z0-9._:-]{1,64}$/u;
const SAFE_OBJECT_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,40}$/u;
const DELIMITER_WITH_ATTRS_RE = /<\s*\/?\s*bookmark_data\b[^>]*>/giu;

function neutralizeDelimiters(text) {
  return contained(text, "bookmark_data").replace(DELIMITER_WITH_ATTRS_RE, escapeAngles);
}

function takeBudget(budget, cost) {
  if (!budget) return true;
  if (budget.remaining < cost) {
    budget.remaining = 0;
    return false;
  }
  budget.remaining -= cost;
  return true;
}

/**
 * Truncate, neutralize delimiter escapes (including attribute and self-closing
 * variants), and wrap untrusted text for LLM consumption.
 *
 * @param {unknown} value
 * @param {{ remaining: number }} [budget]
 * @returns {string}
 */
export function wrapUntrustedText(value, budget) {
  const maxInner = budget ? budget.remaining - WRAPPER_OVERHEAD : MAX_CONTAINED_TEXT_LENGTH;
  if (budget && maxInner < 2) {
    budget.remaining = 0;
    return "[truncated]";
  }
  const raw = String(value ?? "");
  const limit = Math.min(MAX_CONTAINED_TEXT_LENGTH, maxInner);
  const bounded = raw.length > limit ? `${raw.slice(0, Math.max(1, limit - 1))}…` : raw;
  let inner = neutralizeDelimiters(bounded);
  if (inner.length > limit) {
    inner = `${inner.slice(0, Math.max(1, limit - 1)).replace(/&(?:lt?|gt?)?$/u, "")}…`;
  }
  const wrapped = `${WRAPPER_PREFIX}${inner}${WRAPPER_SUFFIX}`;
  if (budget) {
    if (wrapped.length > budget.remaining) {
      budget.remaining = 0;
      return "[truncated]";
    }
    budget.remaining -= wrapped.length;
  }
  return wrapped;
}

function isSafeUnwrappedLeaf({ key, value, inIdArray }) {
  if (typeof value !== "string") return false;
  if (inIdArray || ID_KEYS.has(key)) return SAFE_ID_TOKEN_RE.test(value);
  if (SAFE_LITERAL_KEYS.has(key)) return SAFE_TOKEN_RE.test(value);
  return false;
}

function containArray(items, ctx) {
  if (!takeBudget(ctx.budget, items.length > 0 ? 2 : 3)) {
    return items.length > 0 ? ["… (truncated)"] : "[truncated]";
  }
  const out = [];
  for (const item of items) {
    if (ctx.budget.remaining <= 0) {
      out.push("… (truncated)");
      break;
    }
    const nextItem = containValue(item, { ...ctx, depth: ctx.depth + 1 });
    if (ctx.budget.remaining <= 0 && nextItem === "[truncated]") {
      out.push("… (truncated)");
      break;
    }
    out.push(nextItem);
  }
  return out;
}

function containObject(obj, ctx) {
  const entries = Object.entries(obj);
  if (!takeBudget(ctx.budget, entries.length > 0 ? 2 : 3)) {
    return entries.length > 0 ? { _truncated: true } : "[truncated]";
  }
  const out = {};
  for (const [key, entry] of entries) {
    if (UNSAFE_OBJECT_KEYS.has(key)) continue;
    if (ctx.budget.remaining <= 0) {
      out._truncated = true;
      break;
    }
    const isSafeKey = SAFE_OBJECT_KEY_RE.test(key);
    if (isSafeKey && !takeBudget(ctx.budget, key.length + 4)) {
      out._truncated = true;
      break;
    }
    const safeKey = isSafeKey ? key : wrapUntrustedText(key, ctx.budget);
    if (!isSafeKey && safeKey === "[truncated]") {
      out._truncated = true;
      break;
    }
    out[safeKey] = containValue(entry, {
      key,
      depth: ctx.depth + 1,
      inIdArray: ID_ARRAY_KEYS.has(key),
      budget: ctx.budget,
    });
  }
  return out;
}

function containValue(value, ctx) {
  if (typeof value === "string") {
    if (isSafeUnwrappedLeaf({ key: ctx.key, value, inIdArray: ctx.inIdArray })) {
      return takeBudget(ctx.budget, Math.max(3, value.length + 3)) ? value : "[truncated]";
    }
    const wrapped = wrapUntrustedText(value, ctx.budget);
    takeBudget(ctx.budget, 1);
    return wrapped;
  }
  if (!value || typeof value !== "object") {
    return takeBudget(ctx.budget, Math.max(2, String(value).length + 1)) ? value : "[truncated]";
  }
  if (ctx.depth >= MAX_CONTAINMENT_DEPTH || ctx.budget.remaining <= 0) return "[truncated]";
  if (Array.isArray(value)) return containArray(value, ctx);
  return containObject(value, ctx);
}

/**
 * Contain tool outputs fail-closed: wrap all untrusted strings (including
 * `data` fields, unlisted keys, non-identifier object keys, malformed IDs,
 * and `error.message`) in `<bookmark_data>...</bookmark_data>` within a fixed
 * total size budget before returning to the LLM loop.
 *
 * @param {object} result
 * @returns {object}
 */
export function containToolResult(result) {
  if (!result || typeof result !== "object") return result;
  const budget = { remaining: MAX_TOTAL_CONTAINED_CHARS };
  const next = { ok: Boolean(result.ok) };
  if (Object.prototype.hasOwnProperty.call(result, "data")) {
    next.data = containValue(result.data, { key: "data", depth: 0, inIdArray: false, budget });
  }
  if (result.error && typeof result.error === "object") {
    next.error = {
      ...(SAFE_TOKEN_RE.test(String(result.error.code ?? "")) ? { code: result.error.code } : {}),
      ...(result.error.message !== undefined
        ? { message: wrapUntrustedText(result.error.message, budget) }
        : {}),
      retryable: Boolean(result.error.retryable),
    };
  }
  return next;
}
