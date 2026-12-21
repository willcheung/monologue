import { z } from "zod";
import { ACTION_REPORT_EXAMPLE } from "./action-report-example";
import { actionInputSchema } from "./action-schema";
import { ACTION_READ_SCOPE, ACTION_WRITE_SCOPE } from "./agent-scopes";
import { CONNECTION_LIFETIME_SECONDS, CONNECTION_POLL_INTERVAL_SECONDS, connectionPollSchema, connectionRequestSchema } from "./connect-schema";
import { CATEGORIES, SOURCES, STATUSES } from "./constants";
import { PUBLIC_SITE_URL } from "./distribution-content";

type JsonSchema = Record<string, unknown>;

export const ACTION_LIST_QUERY_PARAMS = [
  "agent", "category", "status", "system", "project", "from", "to", "search",
] as const;

const actionInputDescriptions: Record<string, string> = {
  agentName: "Display name of the reporting agent. Required, 1–100 characters after trimming. Hosted keys may replace this with the connected agent identity.",
  agentId: "Optional client-supplied agent identifier. The server assigns identity from the authenticated connection when one is present.",
  verb: "Short past-tense verb for the reported action, such as pushed or sent.",
  summary: "Human-readable description of what happened. Reports are self-reported and may be incomplete.",
  category: "Action category. Must be one of the supported category values.",
  status: "Outcome of the reported action or attempt.",
  system: "External system where the action happened, such as GitHub or Email.",
  objectType: "Optional type of the changed object, such as pull_request or order.",
  objectName: "Optional name or identifier of the changed object.",
  project: "Optional project or repository label used for filtering.",
  externalId: "Optional retry key. The same agent, system, and externalId returns the existing event with duplicate: true and does not update it.",
  value: "Optional finite numeric amount associated with the action.",
  currency: "Optional three-letter currency code. Uppercase or lowercase is accepted and stored in uppercase.",
  url: "Optional absolute HTTP or HTTPS link to the result, without embedded credentials.",
  source: "Optional provenance. Agent-key ingestion is stored as self_reported; verified and observed are reserved.",
  metadata: "Optional free-form JSON object for provider-specific details and secondary links.",
  occurredAt: "Optional ISO 8601 timestamp with an explicit offset. Defaults to the server receipt time.",
};

const connectionRequestDescriptions: Record<string, string> = {
  agentName: "Name of the agent requesting a hosted connection.",
  platform: "Optional client platform label stored with the agent identity.",
  skillVersion: "Optional installed skill version stored with the agent identity.",
};

const connectionPollDescriptions: Record<string, string> = {
  requestId: "Connection request ID returned by POST /api/connect/request.",
  deviceCode: "Secret device code returned once by POST /api/connect/request. Store it privately; the server keeps only a hash.",
};

function toOpenApiSchema(schema: z.ZodType): JsonSchema {
  const generated = { ...(z.toJSONSchema(schema, { io: "input" }) as JsonSchema) };
  delete generated.$schema;
  return generated;
}

function withPropertyDescriptions(schema: JsonSchema, descriptions: Record<string, string>): JsonSchema {
  const properties = { ...(schema.properties as Record<string, JsonSchema> | undefined) };
  for (const [name, description] of Object.entries(descriptions)) {
    if (properties[name]) properties[name] = { ...properties[name], description };
  }
  if (properties.currency) {
    properties.currency = { ...properties.currency, pattern: "^[A-Za-z]{3}$" };
  }
  return { ...schema, properties };
}

function errorResponse(description: string, example: Record<string, unknown>) {
  return {
    description,
    content: { "application/json": { schema: { $ref: "#/components/schemas/Error" }, example } },
  };
}

const actionRecordSchema = {
  type: "object",
  additionalProperties: true,
  required: ["id", "agentName", "verb", "summary", "category", "status", "system", "source", "occurredAt"],
  properties: {
    id: { type: "string", description: "Server-assigned event ID." },
    agentId: { type: ["string", "null"], description: "Stable agent identity when the report is linked to an Agent record." },
    agentName: { type: "string", description: "Display name of the reporting agent." },
    verb: { type: "string" },
    summary: { type: "string" },
    category: { type: "string", enum: [...CATEGORIES] },
    status: { type: "string", enum: [...STATUSES] },
    system: { type: "string" },
    objectType: { type: ["string", "null"] },
    objectName: { type: ["string", "null"] },
    project: { type: ["string", "null"] },
    externalId: { type: ["string", "null"] },
    value: { type: ["number", "null"] },
    currency: { type: ["string", "null"] },
    url: { type: ["string", "null"] },
    source: { type: "string", enum: [...SOURCES] },
    metadata: { type: ["object", "null"], additionalProperties: true },
    occurredAt: { type: "string", format: "date-time" },
    createdAt: { type: "string", format: "date-time" },
    workspaceId: { type: "string", description: "Workspace that owns the report. GET ignores a workspaceId query parameter and uses the authenticated key." },
  },
} as const;

const reportExample = { agentName: "Codex", ...ACTION_REPORT_EXAMPLE };

export function buildOpenApiDocument() {
  const actionInput = withPropertyDescriptions(toOpenApiSchema(actionInputSchema), actionInputDescriptions);
  const connectionRequest = withPropertyDescriptions(toOpenApiSchema(connectionRequestSchema), connectionRequestDescriptions);
  const connectionPoll = withPropertyDescriptions(toOpenApiSchema(connectionPollSchema), connectionPollDescriptions);

  return {
    openapi: "3.1.0",
    info: {
      title: "Monologue Agent Feed API",
      version: "0.1.1",
      summary: "Public REST endpoints for reporting and reading a private agent activity feed.",
      description: [
        "Monologue Agent Feed stores self-reported records of external actions that connected agents took.",
        "Reports are not independently verified and do not authorize the underlying action.",
        "REST calls use a workspace-scoped API key. OAuth MCP tokens are not accepted on these routes.",
        `Read and write scopes are ${ACTION_READ_SCOPE} and ${ACTION_WRITE_SCOPE}.`,
        "Hosted automatic connection is available in cloud mode. Single-user mode uses a configured ingestion key.",
        `Human documentation: ${PUBLIC_SITE_URL}/developers.`,
      ].join(" "),
    },
    servers: [
      { url: PUBLIC_SITE_URL, description: "Hosted Monologue Agent Feed" },
      { url: "http://localhost:3000", description: "Local single-user or development server" },
    ],
    tags: [
      { name: "Actions", description: "Report and read workspace-scoped agent actions." },
      { name: "Connect", description: "Start and claim a short-lived hosted agent connection." },
    ],
    paths: {
      "/api/actions": {
        post: {
          tags: ["Actions"],
          operationId: "createAction",
          summary: "Report an action",
          description: `Validate and store one self-reported action. Requires ${ACTION_WRITE_SCOPE}. A new event returns 201. A repeated externalId for the same agent and system returns 200 with duplicate: true.`,
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ActionInput" },
                example: reportExample,
              },
            },
          },
          responses: {
            "201": {
              description: "The action was stored.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ActionCreated" },
                  example: { success: true, id: "clx0exampleactionid01" },
                },
              },
            },
            "200": {
              description: "The same externalId was already stored for this agent and system.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ActionCreated" },
                  example: { success: true, id: "clx0exampleactionid01", duplicate: true },
                },
              },
            },
            "400": errorResponse("The body is not valid JSON or failed schema validation.", {
              success: false, error: "Invalid action", issues: { summary: ["Too small: expected string to have >=1 characters"] },
            }),
            "401": errorResponse("The Authorization header is missing or the API key is invalid.", { success: false, error: "Unauthorized" }),
            "403": errorResponse("The key does not include write permission.", { success: false, error: "This agent connection does not have permission" }),
          },
        },
        get: {
          tags: ["Actions"],
          operationId: "listActions",
          summary: "List actions",
          description: `Return the authenticated workspace's actions, newest first. Requires ${ACTION_READ_SCOPE}. Optional filters are combined. Unknown category or status values are ignored. Date-only from/to bounds use inclusive UTC days.`,
          security: [{ bearerAuth: [] }],
          parameters: [
            { name: "agent", in: "query", required: false, description: "Filter by agent display name.", schema: { type: "string" }, example: "Codex" },
            { name: "category", in: "query", required: false, description: "Filter by action category.", schema: { type: "string", enum: [...CATEGORIES] }, example: "code" },
            { name: "status", in: "query", required: false, description: "Filter by action status.", schema: { type: "string", enum: [...STATUSES] }, example: "completed" },
            { name: "system", in: "query", required: false, description: "Filter by external system name.", schema: { type: "string" }, example: "GitHub" },
            { name: "project", in: "query", required: false, description: "Filter by project label.", schema: { type: "string" } },
            { name: "from", in: "query", required: false, description: "Inclusive start bound. Use a date-only UTC day or an ISO timestamp.", schema: { type: "string" }, example: "2026-10-02" },
            { name: "to", in: "query", required: false, description: "Inclusive end bound. A date-only value includes the full UTC day.", schema: { type: "string" }, example: "2026-10-02T23:59:59Z" },
            { name: "search", in: "query", required: false, description: "Case-sensitive substring match across summary, object name, system, project, and agent name.", schema: { type: "string" }, example: "homepage" },
          ],
          responses: {
            "200": {
              description: "Matching actions for the authenticated workspace.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ActionList" },
                  example: {
                    success: true,
                    actions: [{
                      id: "clx0exampleactionid01",
                      agentId: "clx0exampleagentid01",
                      agentName: "Codex",
                      ...ACTION_REPORT_EXAMPLE,
                      source: "self_reported",
                      occurredAt: "2026-10-02T15:04:05.000Z",
                    }],
                  },
                },
              },
            },
            "401": errorResponse("The Authorization header is missing or the API key is invalid.", { success: false, error: "Unauthorized" }),
            "403": errorResponse("The key does not include read permission.", { success: false, error: "This agent connection does not have permission" }),
          },
        },
      },
      "/api/connect/request": {
        post: {
          tags: ["Connect"],
          operationId: "requestConnection",
          summary: "Start an automatic agent connection",
          description: `Create a ${CONNECTION_LIFETIME_SECONDS}-second hosted connection request. Available in cloud mode. The user opens verificationUrl, signs in, and approves the named agent. Poll with the returned requestId and deviceCode.`,
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ConnectionRequest" },
                example: { agentName: "Codex", platform: "codex", skillVersion: "1.2.19" },
              },
            },
          },
          responses: {
            "201": {
              description: "The connection request was created.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ConnectionRequestCreated" },
                  example: {
                    success: true,
                    requestId: "clx0exampleconnect01",
                    deviceCode: "dGhpcy1pcy1hLXN5bnRoZXRpYy1kZXZpY2UtY29kZS0xMjM0NTY",
                    verificationUrl: `${PUBLIC_SITE_URL}/connect?request=clx0exampleconnect01&code=example-approval-code`,
                    expiresIn: CONNECTION_LIFETIME_SECONDS,
                    interval: CONNECTION_POLL_INTERVAL_SECONDS,
                  },
                },
              },
            },
            "400": errorResponse("The agent name is missing or the body is invalid.", { success: false, error: "Enter an agent name" }),
            "404": errorResponse("Automatic connection is unavailable in single-user mode.", { success: false, error: "Automatic agent connection is available in cloud mode" }),
          },
        },
      },
      "/api/connect/poll": {
        post: {
          tags: ["Connect"],
          operationId: "pollConnection",
          summary: "Claim an approved agent connection",
          description: "Poll a connection request with the device code. Pending approval returns 202. After approval, the API key is returned once. A claimed or expired request returns 410.",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ConnectionPoll" },
                example: {
                  requestId: "clx0exampleconnect01",
                  deviceCode: "dGhpcy1pcy1hLXN5bnRoZXRpYy1kZXZpY2UtY29kZS0xMjM0NTY",
                },
              },
            },
          },
          responses: {
            "200": {
              description: "The approved connection was claimed. Store apiKey privately; it is not shown again.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ConnectionClaimed" },
                  example: {
                    success: true,
                    status: "connected",
                    apiKey: "mlg_example_key_not_a_real_secret",
                    keyId: "clx0examplekeyid0001",
                    agentName: "Codex",
                  },
                },
              },
            },
            "202": {
              description: "The user has not approved the request yet.",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ConnectionPending" },
                  example: { success: false, status: "authorization_pending" },
                },
              },
            },
            "400": errorResponse("The request ID or device code is invalid.", { success: false, error: "Invalid connection request" }),
            "401": errorResponse("The device code does not match the request.", { success: false, status: "invalid", error: "Invalid connection request" }),
            "404": errorResponse("Automatic connection is unavailable in single-user mode.", { success: false, error: "Automatic agent connection is available in cloud mode" }),
            "410": errorResponse("The request expired or was already claimed.", { success: false, status: "expired", error: "Connection request expired" }),
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "API key",
          description: "Workspace-scoped agent API key. Send Authorization: Bearer <key>. Browser sessions and OAuth MCP tokens are not accepted.",
        },
      },
      schemas: {
        ActionInput: actionInput,
        ActionCreated: {
          type: "object",
          additionalProperties: false,
          required: ["success", "id"],
          properties: {
            success: { type: "boolean", const: true },
            id: { type: "string", description: "Event ID of the stored or previously stored action." },
            duplicate: { type: "boolean", description: "Present and true when externalId matched an existing report." },
          },
        },
        Action: actionRecordSchema,
        ActionList: {
          type: "object",
          required: ["success", "actions"],
          properties: {
            success: { type: "boolean", const: true },
            actions: { type: "array", items: { $ref: "#/components/schemas/Action" } },
          },
        },
        ConnectionRequest: connectionRequest,
        ConnectionRequestCreated: {
          type: "object",
          required: ["success", "requestId", "deviceCode", "verificationUrl", "expiresIn", "interval"],
          properties: {
            success: { type: "boolean", const: true },
            requestId: { type: "string" },
            deviceCode: { type: "string", description: "Secret claim code. The server stores only a hash." },
            verificationUrl: { type: "string", format: "uri", description: "Browser URL where the signed-in user approves the named agent." },
            expiresIn: { type: "integer", const: CONNECTION_LIFETIME_SECONDS },
            interval: { type: "integer", const: CONNECTION_POLL_INTERVAL_SECONDS, description: "Suggested polling interval in seconds." },
          },
        },
        ConnectionPoll: connectionPoll,
        ConnectionPending: {
          type: "object",
          required: ["success", "status"],
          properties: {
            success: { type: "boolean", const: false },
            status: { type: "string", const: "authorization_pending" },
          },
        },
        ConnectionClaimed: {
          type: "object",
          required: ["success", "status", "apiKey", "keyId", "agentName"],
          properties: {
            success: { type: "boolean", const: true },
            status: { type: "string", const: "connected" },
            apiKey: { type: "string", description: "Raw API key returned once at claim time." },
            keyId: { type: "string" },
            agentName: { type: "string" },
          },
        },
        Error: {
          type: "object",
          required: ["success"],
          properties: {
            success: { type: "boolean" },
            error: { type: "string" },
            status: { type: "string" },
            issues: { type: "object", additionalProperties: true },
          },
        },
      },
    },
  };
}
