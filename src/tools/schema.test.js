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

    const nestedOpenSchema = {
      type: "object",
      properties: {
        plan: {
          type: "array",
          items: {
            type: "object",
            properties: {
              action: { type: "string" },
              parameters: { type: "object", additionalProperties: true },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    };

    const nestedProto = JSON.parse(
      '{"plan":[{"action":"searchBookmarks","parameters":{"nested":{"__proto__":{"polluted":true}}}}]}'
    );
    const res3 = validateAgainstSchema(nestedOpenSchema, nestedProto);
    expect(res3.valid).toBe(false);
    expect(res3.errors.join(";")).toMatch(/Forbidden property/);

    const nestedArrProto = JSON.parse(
      '{"plan":[{"action":"searchBookmarks","parameters":{"list":[{"constructor":{}}]}}]}'
    );
    const res4 = validateAgainstSchema(nestedOpenSchema, nestedArrProto);
    expect(res4.valid).toBe(false);
    expect(res4.errors.join(";")).toMatch(/Forbidden property/);

    let deep = { leaf: 1 };
    for (let i = 0; i < 15; i += 1) deep = { child: deep };
    const res5 = validateAgainstSchema(nestedOpenSchema, {
      plan: [{ action: "searchBookmarks", parameters: deep }],
    });
    expect(res5.valid).toBe(false);
    expect(res5.errors.join(";")).toMatch(/maximum nesting depth/);

    for (const badVal of [() => {}, Symbol("x"), BigInt(1), Number.NaN, Number.POSITIVE_INFINITY]) {
      const resBad = validateAgainstSchema(nestedOpenSchema, {
        plan: [{ action: "searchBookmarks", parameters: { val: badVal } }],
      });
      expect(resBad.valid).toBe(false);
    }
  });
});
