import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GET as getOpenApi } from "@/app/openapi.json/route";
import { GET as getMcpDiscovery } from "@/app/.well-known/mcp.json/route";
import { actionInputSchema } from "@/lib/action-schema";
import { connectionPollSchema, connectionRequestSchema } from "@/lib/connect-schema";
import { unauthorizedActionError } from "@/lib/action-api-errors";
import { ATTENTION_NEEDS_YOU, CATEGORIES, STATUSES, TRIAGE_STATES } from "@/lib/constants";
import { MCP_TOOL_NAMES } from "@/lib/mcp-tools";
import { ACTION_LIST_QUERY_PARAMS } from "@/lib/openapi";
import { z } from "zod";

const serverManifest = JSON.parse(readFileSync("server.json", "utf8")) as Record<string, unknown>;

describe("public discovery documents", () => {
  it("serves OpenAPI 3.1 JSON with schema-synced action enums and constraints", async () => {
    const response = getOpenApi();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^application\/json\b/);
    const spec = await response.json() as {
      openapi: string;
      paths: Record<string, Record<string, {
        parameters?: Array<{ name: string; description?: string; schema?: { enum?: string[] } }>;
        responses?: Record<string, { content?: { "application/json"?: { schema?: { $ref?: string }; example?: Record<string, unknown> } } }>;
      }>>;
      components: {
        securitySchemes: { bearerAuth: { type: string; scheme: string } };
        schemas: {
          ActionInput: { properties: { category: { enum: string[] }; status: { enum: string[] }; verb: { maxLength: number }; summary: { maxLength: number }; attention?: { description?: string; const?: string }; resolvesExternalId?: { description?: string } }; required: string[] };
          Action: { properties: { attention?: unknown; triageState?: { enum?: Array<string | null> }; triagedAt?: unknown; resolvedByActionId?: unknown } };
          UnauthorizedError: { required: string[] };
          InvalidActionError: { required: string[] };
          InvalidQueryError: { required: string[] };
          ConnectionRequest: { properties: { agentName: { maxLength: number } } };
          ConnectionPoll: { properties: { deviceCode: { minLength: number; maxLength: number } } };
        };
      };
    };

    expect(spec.openapi).toBe("3.1.0");
    expect(Object.keys(spec.paths).sort()).toEqual(["/api/actions", "/api/connect/poll", "/api/connect/request"]);
    expect(spec.paths["/api/actions"].post).toBeTruthy();
    expect(spec.paths["/api/actions"].get).toBeTruthy();
    expect(spec.paths["/api/connect/request"].post).toBeTruthy();
    expect(spec.paths["/api/connect/poll"].post).toBeTruthy();
    expect(spec.components.securitySchemes.bearerAuth).toMatchObject({ type: "http", scheme: "bearer" });

    const inputSchema = z.toJSONSchema(actionInputSchema, { io: "input" }) as unknown as {
      properties: { category: { enum: string[] }; status: { enum: string[] }; verb: { maxLength: number }; summary: { maxLength: number }; attention: { const: string }; resolvesExternalId: { maxLength: number } };
      required: string[];
    };
    expect(spec.components.schemas.ActionInput.properties.category.enum).toEqual([...CATEGORIES]);
    expect(spec.components.schemas.ActionInput.properties.status.enum).toEqual([...STATUSES]);
    expect(spec.components.schemas.ActionInput.properties.category.enum).toEqual(inputSchema.properties.category.enum);
    expect(spec.components.schemas.ActionInput.properties.status.enum).toEqual(inputSchema.properties.status.enum);
    expect(spec.components.schemas.ActionInput.properties.verb.maxLength).toBe(inputSchema.properties.verb.maxLength);
    expect(spec.components.schemas.ActionInput.properties.summary.maxLength).toBe(inputSchema.properties.summary.maxLength);
    expect(spec.components.schemas.ActionInput.required).toEqual(inputSchema.required);
    expect(spec.components.schemas.ActionInput.properties.attention?.const).toBe(ATTENTION_NEEDS_YOU);
    expect(spec.components.schemas.ActionInput.properties.attention?.const).toBe(inputSchema.properties.attention.const);
    expect(spec.components.schemas.ActionInput.properties.attention?.description).toMatch(/needs_you/);
    expect(spec.components.schemas.ActionInput.properties.resolvesExternalId?.description).toMatch(/pending report/);
    expect(spec.components.schemas.Action.properties.attention).toBeTruthy();
    expect(spec.components.schemas.Action.properties.triageState?.enum).toEqual([...TRIAGE_STATES, null]);
    expect(spec.components.schemas.Action.properties.triagedAt).toBeTruthy();
    expect(spec.components.schemas.Action.properties.resolvedByActionId).toBeTruthy();

    const listParams = spec.paths["/api/actions"].get.parameters ?? [];
    expect(listParams.map(parameter => parameter.name)).toEqual([...ACTION_LIST_QUERY_PARAMS]);
    expect(listParams.find(parameter => parameter.name === "category")?.schema?.enum).toEqual([...CATEGORIES]);
    expect(listParams.find(parameter => parameter.name === "status")?.schema?.enum).toEqual([...STATUSES]);
    expect(listParams.find(parameter => parameter.name === "open")?.schema?.enum).toEqual(["true", "1"]);
    expect(listParams.find(parameter => parameter.name === "search")?.description).toMatch(/Case-insensitive ASCII/);
    expect(listParams.find(parameter => parameter.name === "search")?.description).not.toMatch(/Case-sensitive/);

    const unauthorized = unauthorizedActionError();
    expect(spec.paths["/api/actions"].post.responses?.["401"]?.content?.["application/json"]?.schema?.$ref).toBe("#/components/schemas/UnauthorizedError");
    expect(spec.paths["/api/actions"].get.responses?.["401"]?.content?.["application/json"]?.example).toEqual(unauthorized);
    expect(spec.components.schemas.UnauthorizedError.required).toEqual(["success", "error", "hint", "docs"]);
    expect(spec.paths["/api/actions"].post.responses?.["400"]?.content?.["application/json"]?.schema?.$ref).toBe("#/components/schemas/ActionWriteError");
    expect(spec.paths["/api/actions"].get.responses?.["400"]?.content?.["application/json"]?.schema?.$ref).toBe("#/components/schemas/InvalidQueryError");
    expect(spec.components.schemas.InvalidActionError.required).toEqual(["success", "error", "issues", "hint", "docs"]);
    expect(spec.components.schemas.InvalidQueryError.required).toEqual(["success", "error", "issues", "hint", "docs"]);

    const requestSchema = z.toJSONSchema(connectionRequestSchema, { io: "input" }) as unknown as { properties: { agentName: { maxLength: number } } };
    const pollSchema = z.toJSONSchema(connectionPollSchema, { io: "input" }) as unknown as { properties: { deviceCode: { minLength: number; maxLength: number } } };
    expect(spec.components.schemas.ConnectionRequest.properties.agentName.maxLength).toBe(requestSchema.properties.agentName.maxLength);
    expect(spec.components.schemas.ConnectionPoll.properties.deviceCode).toMatchObject(pollSchema.properties.deviceCode);
  });

  it("serves MCP discovery metadata for the hosted Streamable HTTP server", async () => {
    const response = getMcpDiscovery();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toMatch(/^application\/json\b/);
    const body = await response.json() as Record<string, unknown>;
    expect(body).toMatchObject({
      mcpUrl: "https://www.monologue.events/mcp",
      oauthProtectedResource: "https://www.monologue.events/.well-known/oauth-protected-resource",
      docs: "https://www.monologue.events/developers",
      skill: "https://www.monologue.events/agent-setup/SKILL.md",
    });
    expect(body.scopes).toEqual(["actions:read", "actions:write"]);
    expect(body.tools).toEqual([...MCP_TOOL_NAMES]);
    expect(body.tools).toEqual(["report_action", "read_timeline"]);
  });

  it("keeps the Official MCP Registry server.json valid and honest", () => {
    expect(serverManifest).toMatchObject({
      $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
      name: "io.github.willcheung/monologue",
      version: "0.1.2",
      remotes: [{ type: "streamable-http", url: "https://www.monologue.events/mcp" }],
    });
    expect(typeof serverManifest.description).toBe("string");
    expect(String(serverManifest.description).length).toBeGreaterThan(0);
    expect(String(serverManifest.description).length).toBeLessThanOrEqual(100);
    expect(String(serverManifest.description).toLowerCase()).toContain("self-reported");
  });
});
