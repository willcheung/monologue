import { describe, expect, it } from "vitest";
import {
  ACTION_API_DOCS,
  ACTION_API_KEY_DOCS,
  ACTION_MCP_URL,
  MINIMAL_ACTION_EXAMPLE,
  invalidActionError,
  invalidActionQueryError,
  invalidJsonActionError,
  unauthorizedActionError,
} from "@/lib/action-api-errors";
import { actionInputSchema, actionListQuerySchema } from "@/lib/action-schema";
import { ATTENTION_NEEDS_YOU, CATEGORIES, SOURCES, STATUSES } from "@/lib/constants";

describe("action API self-healing errors", () => {
  it("keeps the unauthorized shape and points agents at MCP and API-key setup", () => {
    const body = unauthorizedActionError();
    expect(body).toMatchObject({ success: false, error: "Unauthorized" });
    expect(body.hint).toContain("Authorization: Bearer <MONOLOGUE_API_KEY>");
    expect(body.hint).toContain(ACTION_MCP_URL);
    expect(body.hint).toContain(ACTION_API_KEY_DOCS);
    expect(body.docs).toEqual({
      mcp: "https://www.monologue.events/mcp",
      apiKey: "https://www.monologue.events/developers#api-key",
    });
    expect(JSON.stringify(body)).not.toMatch(/mlg_live_|stack|secret/i);
  });

  it("returns schema-derived allowed values and a minimal example for invalid actions", () => {
    const input = { summary: "", category: "research", status: "attention" };
    const parsed = actionInputSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const body = invalidActionError(parsed.error, input);
    expect(body).toMatchObject({ success: false, error: "Invalid action", docs: ACTION_API_DOCS });
    expect(body.issues).toEqual(expect.objectContaining({
      category: expect.any(Array),
      status: expect.any(Array),
    }));
    expect(body.allowedValues).toEqual({ category: [...CATEGORIES], status: [...STATUSES] });
    expect(body.example).toEqual(MINIMAL_ACTION_EXAMPLE);
    expect(actionInputSchema.parse(body.example).category).toBe("code");
    expect(CATEGORIES).toContain(body.example?.category);
    expect(STATUSES).toContain(body.example?.status);
  });

  it("includes source allowed values from the schema constants", () => {
    const input = { ...MINIMAL_ACTION_EXAMPLE, source: "guessed" };
    const parsed = actionInputSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const body = invalidActionError(parsed.error, input);
    expect(body.allowedValues).toEqual({ source: [...SOURCES] });
    expect(body.example).toBeUndefined();
  });

  it("includes attention allowed values from the schema constants", () => {
    const input = { ...MINIMAL_ACTION_EXAMPLE, attention: "later" };
    const parsed = actionInputSchema.safeParse(input);
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const body = invalidActionError(parsed.error, input);
    expect(body.allowedValues).toEqual({ attention: [ATTENTION_NEEDS_YOU] });
  });

  it("adds an example when the JSON body is missing or not an object", () => {
    expect(invalidJsonActionError()).toMatchObject({
      success: false,
      error: "Request body must be valid JSON",
      example: MINIMAL_ACTION_EXAMPLE,
      docs: ACTION_API_DOCS,
    });
    const parsed = actionInputSchema.safeParse(null);
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(invalidActionError(parsed.error, null).example).toEqual(MINIMAL_ACTION_EXAMPLE);
  });

  it("returns schema-derived query allowed values for invalid GET filters", () => {
    const parsed = actionListQuerySchema.safeParse({ category: "research", status: "attention" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const body = invalidActionQueryError(parsed.error);
    expect(body).toMatchObject({ success: false, error: "Invalid query", docs: ACTION_API_DOCS });
    expect(body.allowedValues).toEqual({ category: [...CATEGORIES], status: [...STATUSES] });
  });

  it("accepts REST date-only bounds and documented enum filters", () => {
    expect(actionListQuerySchema.parse({
      category: "code", status: "completed", from: "2026-10-02", to: "2026-10-02T23:59:59Z",
    })).toEqual({
      category: "code", status: "completed", from: "2026-10-02", to: "2026-10-02T23:59:59Z",
    });
  });
});
