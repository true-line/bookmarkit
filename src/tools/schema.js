// Canonical tool contract primitives: risk tiers, policies, bounded envelopes,
// structured results, and lightweight zero-dependency JSON Schema validation.
//
// Pure JS only — never import `ai`, `zod`, React, `chrome.*`, or `firebase/*`
// here so bundle chunk laziness (#362) and WebMCP sharing hold by construction.

export const RISK_TIERS = Object.freeze({
  READ: "read",
  UI: "ui",
  PROPOSE: "propose",
  WRITE: "write",
  DESTRUCTIVE: "destructive",
  NETWORK: "network",
});

export const WRITE_POLICIES = Object.freeze({
  READ_ONLY: "read_only",
  PROPOSE_ONLY: "propose_only",
  DIRECT_WITH_UNDO: "direct_with_undo",
});

export const SURFACES = Object.freeze({
  BUILTIN: "builtin",
  WEBMCP: "webmcp",
});

export const ERROR_CODES = Object.freeze({
  POLICY_DENIED: "POLICY_DENIED",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  NOT_FOUND: "NOT_FOUND",
  INVALID_URL: "INVALID_URL",
  KEY_LOCKED: "KEY_LOCKED",
  PROVIDER_NOT_READY: "PROVIDER_NOT_READY",
  UNSAFE_HOST: "UNSAFE_HOST",
  CONFLICT: "CONFLICT",
  EXECUTION_ERROR: "EXECUTION_ERROR",
});

export const DEFAULT_RESULT_LIMIT = 20;
export const MAX_RESULT_LIMIT = 100;
export const MAX_GET_IDS = 25;

const UNSAFE_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const MAX_NESTING_DEPTH = 12;

function sanitizeArbitraryValue(value, path, errors, depth = 0) {
  if (value === null) return null;
  const kind = typeof value;
  if (kind === "function" || kind === "symbol" || kind === "bigint") {
    errors.push(`${path} must be a JSON-compatible value`);
    return undefined;
  }
  if (kind === "number" && !Number.isFinite(value)) {
    errors.push(`${path} must be a finite number`);
    return undefined;
  }
  if (kind !== "object") return value;
  if (depth >= MAX_NESTING_DEPTH) {
    errors.push(`${path} exceeds maximum nesting depth`);
    return undefined;
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) =>
      sanitizeArbitraryValue(item, `${path}[${idx}]`, errors, depth + 1)
    );
  }
  const clean = {};
  for (const [key, entry] of Object.entries(value)) {
    if (UNSAFE_OBJECT_KEYS.has(key)) {
      errors.push(`Forbidden property "${path}.${key}"`);
      continue;
    }
    if (entry === undefined) continue;
    clean[key] = sanitizeArbitraryValue(entry, `${path}.${key}`, errors, depth + 1);
  }
  return clean;
}

export function clampLimit(value, fallback = DEFAULT_RESULT_LIMIT, max = MAX_RESULT_LIMIT) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

export function clampOffset(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

export function boundedEnvelope(items, total, offset, limit) {
  return {
    items,
    total,
    offset,
    limit,
    truncated: offset + items.length < total,
  };
}

export function okResult(data, meta) {
  return meta ? { ok: true, data, meta } : { ok: true, data };
}

export function errorResult(code, message, retryable = false) {
  return {
    ok: false,
    error: { code, message, retryable },
  };
}

function validateString(schema, value, path, errors) {
  if (typeof value !== "string") {
    errors.push(`${path} must be a string`);
    return undefined;
  }
  if (schema.minLength !== undefined && value.length < schema.minLength) {
    errors.push(`${path} must be at least ${schema.minLength} characters`);
  }
  if (schema.maxLength !== undefined && value.length > schema.maxLength) {
    errors.push(`${path} must be at most ${schema.maxLength} characters`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path} must be one of: ${schema.enum.join(", ")}`);
  }
  return value;
}

function validateNumber(schema, value, path, errors) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push(`${path} must be a finite number`);
    return undefined;
  }
  if (schema.type === "integer" && !Number.isInteger(value)) {
    errors.push(`${path} must be an integer`);
    return undefined;
  }
  if (schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${path} must be >= ${schema.minimum}`);
  }
  if (schema.maximum !== undefined && value > schema.maximum) {
    errors.push(`${path} must be <= ${schema.maximum}`);
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path} must be one of: ${schema.enum.join(", ")}`);
  }
  return value;
}

function validateArray(schema, value, path, errors) {
  if (!Array.isArray(value)) {
    errors.push(`${path} must be an array`);
    return undefined;
  }
  if (schema.minItems !== undefined && value.length < schema.minItems) {
    errors.push(`${path} must contain at least ${schema.minItems} item(s)`);
  }
  if (schema.maxItems !== undefined && value.length > schema.maxItems) {
    errors.push(`${path} must contain at most ${schema.maxItems} item(s)`);
  }
  if (!schema.items) {
    return value.map((item, idx) => sanitizeArbitraryValue(item, `${path}[${idx}]`, errors));
  }
  return value.map((item, idx) => validateValue(schema.items, item, `${path}[${idx}]`, errors));
}

function validateUnknownProperty(schema, entry, path, errors) {
  if (schema.additionalProperties === false) {
    errors.push(`Unknown property "${path}"`);
    return undefined;
  }
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
    return validateValue(schema.additionalProperties, entry, path, errors);
  }
  return sanitizeArbitraryValue(entry, path, errors);
}

function validateObject(schema, value, path, errors) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errors.push(`${path} must be an object`);
    return undefined;
  }
  const props = schema.properties || {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (value[key] === undefined || value[key] === null) {
      errors.push(`${path}.${key} is required`);
    }
  }
  const sanitized = {};
  for (const [key, entry] of Object.entries(value)) {
    if (UNSAFE_OBJECT_KEYS.has(key)) {
      errors.push(`Forbidden property "${path}.${key}"`);
      continue;
    }
    if (entry === undefined) continue;
    sanitized[key] = Object.prototype.hasOwnProperty.call(props, key)
      ? validateValue(props[key], entry, `${path}.${key}`, errors)
      : validateUnknownProperty(schema, entry, `${path}.${key}`, errors);
  }
  return sanitized;
}

function validateValue(schema, value, path, errors) {
  if (!schema || typeof schema !== "object") {
    return sanitizeArbitraryValue(value, path, errors);
  }
  switch (schema.type) {
    case "string":
      return validateString(schema, value, path, errors);
    case "integer":
    case "number":
      return validateNumber(schema, value, path, errors);
    case "boolean":
      if (typeof value !== "boolean") {
        errors.push(`${path} must be a boolean`);
        return undefined;
      }
      return value;
    case "array":
      return validateArray(schema, value, path, errors);
    case "object":
      return validateObject(schema, value, path, errors);
    default:
      return sanitizeArbitraryValue(value, path, errors);
  }
}

/**
 * Validate and sanitize raw tool input against an object JSON Schema.
 * Rejects prototype-polluting keys and unknown properties when
 * `additionalProperties: false` is set.
 *
 * @param {object} schema
 * @param {unknown} rawArgs
 * @returns {{ valid: boolean, sanitized: object, errors: string[] }}
 */
export function validateAgainstSchema(schema, rawArgs) {
  const input = rawArgs == null ? {} : rawArgs;
  const errors = [];
  const sanitized = validateObject(schema || { type: "object" }, input, "args", errors);
  return {
    valid: errors.length === 0,
    sanitized: errors.length === 0 && sanitized ? sanitized : {},
    errors,
  };
}
