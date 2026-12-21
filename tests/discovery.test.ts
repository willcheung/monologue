import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GET as getOpenApi } from "@/app/openapi.json/route";
import { GET as getMcpDiscovery } from "@/app/.well-known/mcp.json/route";
import { actionInputSchema } from "@/lib/action-schema";
import { connectionPollSchema, connectionRequestSchema } from "@/lib/connect-schema";
import { CATEGORIES, STATUSES } from "@/lib/constants";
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
      paths: Record<string, Record<string, { parameters?: Array<{ name: string; schema?: { enum?: string[] } }> }>>;
      components: {
        securitySchemes: { bearerAuth: { type: string; scheme: string } };
        schemas: {
          ActionInput: { properties: { category: { enum: string[] }; status: { enum: string[] }; verb: { maxLength: number }; summary: { maxLength: number } }; required: string[] };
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
      properties: { category: { enum: string[] }; status: { enum: string[] }; verb: { maxLength: number }; summary: { maxLength: number } };
      required: string[];
    };
    expect(spec.components.schemas.ActionInput.properties.category.enum).toEqual([...CATEGORIES]);
    expect(spec.components.schemas.ActionInput.properties.status.enum).toEqual([...STATUSES]);
    expect(spec.components.schemas.ActionInput.properties.category.enum).toEqual(inputSchema.properties.category.enum);
    expect(spec.components.schemas.ActionInput.properties.status.enum).toEqual(inputSchema.properties.status.enum);
    expect(spec.components.schemas.ActionInput.properties.verb.maxLength).toBe(inputSchema.properties.verb.maxLength);
    expect(spec.components.schemas.ActionInput.properties.summary.maxLength).toBe(inputSchema.properties.summary.maxLength);
    expect(spec.components.schemas.ActionInput.required).toEqual(inputSchema.required);

    const listParams = spec.paths["/api/actions"].get.parameters ?? [];
    expect(listParams.map(parameter => parameter.name)).toEqual([...ACTION_LIST_QUERY_PARAMS]);
    expect(listParams.find(parameter => parameter.name === "category")?.schema?.enum).toEqual([...CATEGORIES]);
    expect(listParams.find(parameter => parameter.name === "status")?.schema?.enum).toEqual([...STATUSES]);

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
