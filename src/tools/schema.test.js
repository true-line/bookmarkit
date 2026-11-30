import { describe, expect, it } from "vitest";
import {
  DEFAULT_RESULT_LIMIT,
  MAX_RESULT_LIMIT,
  boundedEnvelope,
  clampLimit,
  clampOffset,
  errorResult,
  okResult,
  validateAgainstSchema,
} from "./schema.js";

describe("tools/schema (#395)", () => {
  it("clamps limit and offset safely", () => {
    expect(clampLimit(undefined)).toBe(DEFAULT_RESULT_LIMIT);
    expect(clampLimit(0)).toBe(DEFAULT_RESULT_LIMIT);
    expect(clampLimit(-5)).toBe(DEFAULT_RESULT_LIMIT);
    expect(clampLimit("not-a-number")).toBe(DEFAULT_RESULT_LIMIT);
    expect(clampLimit(5.9)).toBe(5);
    expect(clampLimit(999)).toBe(MAX_RESULT_LIMIT);

    expect(clampOffset(undefined)).toBe(0);
    expect(clampOffset(-3)).toBe(0);
    expect(clampOffset(12.7)).toBe(12);
  });

  it("builds bounded envelopes and structured results", () => {
    expect(boundedEnvelope(["a", "b"], 5, 0, 2)).toEqual({
      items: ["a", "b"],
      total: 5,
      offset: 0,
      limit: 2,
      truncated: true,
    });
    expect(boundedEnvelope(["e"], 5, 4, 2).truncated).toBe(false);
    expect(okResult({ count: 1 })).toEqual({ ok: true, data: { count: 1 } });
    expect(okResult({ count: 1 }, { source: "test" })).toEqual({
      ok: true,
      data: { count: 1 },
      meta: { source: "test" },
    });
    expect(errorResult("NOT_FOUND", "missing")).toEqual({
      ok: false,
      error: { code: "NOT_FOUND", message: "missing", retryable: false },
    });
  });

  it("validates strict object schemas, nested objects, arrays, and ranges", () => {
    const schema = {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 20 },
        limit: { type: "integer", minimum: 1, maximum: 10 },
        tags: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 3 },
        nested: {
          type: "object",
          properties: { flag: { type: "boolean" } },
          required: ["flag"],
          additionalProperties: false,
        },
      },
      required: ["query"],
      additionalProperties: false,
    };

    const ok = validateAgainstSchema(schema, {
      query: "react",
      limit: 5,
      tags: ["dev"],
      nested: { flag: true },
    });
    expect(ok).toEqual({
      valid: true,
      sanitized: { query: "react", limit: 5, tags: ["dev"], nested: { flag: true } },
      errors: [],
    });

    expect(validateAgainstSchema(schema, {}).valid).toBe(false);
    expect(validateAgainstSchema(schema, { query: "react", extra: 1 }).valid).toBe(false);
    expect(validateAgainstSchema(schema, { query: "react", limit: 1.5 }).valid).toBe(false);
    expect(validateAgainstSchema(schema, { query: "react", limit: 99 }).valid).toBe(false);
    expect(validateAgainstSchema(schema, { query: "react", tags: [] }).valid).toBe(false);
    expect(validateAgainstSchema(schema, { query: "react", nested: { extra: true } }).valid).toBe(
      false
    );
  });

  it("rejects prototype-polluting keys (__proto__, constructor, prototype)", () => {
    const schema = {
      type: "object",
      properties: { query: { type: "string" } },
      additionalProperties: true,
    };
    const protoPayload = JSON.parse('{"query":"ok","__proto__":{"polluted":true}}');
    const res1 = validateAgainstSchema(schema, protoPayload);
    expect(res1.valid).toBe(false);
    expect(res1.errors.join(";")).toMatch(/Forbidden property/);

    const res2 = validateAgainstSchema(schema, { constructor: { prototype: {} } });
    expect(res2.valid).toBe(false);
    expect(res2.errors.join(";")).toMatch(/Forbidden property/);
  });
});
