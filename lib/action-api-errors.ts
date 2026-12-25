import type { ZodError } from "zod";
import { ATTENTION_NEEDS_YOU, CATEGORIES, SOURCES, STATUSES } from "./constants";
import { MCP_URL, PUBLIC_MONOLOGUE_ORIGIN } from "./setup-prompt";

export const ACTION_API_DOCS = `${PUBLIC_MONOLOGUE_ORIGIN}/developers`;
export const ACTION_API_KEY_DOCS = `${ACTION_API_DOCS}#api-key`;
export const ACTION_MCP_URL = MCP_URL;

export const ACTION_REQUIRED_FIELDS = ["agentName", "verb", "summary", "category", "status", "system"] as const;

export const MINIMAL_ACTION_EXAMPLE = {
  agentName: "Codex",
  verb: "pushed",
  summary: "Pushed the new homepage to GitHub.",
  category: "code",
  status: "completed",
  system: "GitHub",
} as const;

const ENUM_ALLOWED_VALUES = {
  category: CATEGORIES,
  status: STATUSES,
  source: SOURCES,
  attention: [ATTENTION_NEEDS_YOU],
} as const;

type EnumField = keyof typeof ENUM_ALLOWED_VALUES;

export const UNAUTHORIZED_HINT =
  `Send Authorization: Bearer <MONOLOGUE_API_KEY>. Connect over OAuth MCP at ${ACTION_MCP_URL}, or create an API key at ${ACTION_API_KEY_DOCS}.`;

export function unauthorizedActionError(error = "Unauthorized") {
  return {
    success: false as const,
    error,
    hint: UNAUTHORIZED_HINT,
    docs: {
      mcp: ACTION_MCP_URL,
      apiKey: ACTION_API_KEY_DOCS,
    },
  };
}

function failedFields(error: ZodError) {
  return new Set(error.issues.flatMap(issue => issue.path[0] ? [String(issue.path[0])] : []));
}

function allowedValuesFor(fields: Set<string>) {
  const allowedValues: Partial<Record<EnumField, readonly string[]>> = {};
  for (const field of Object.keys(ENUM_ALLOWED_VALUES) as EnumField[]) {
    if (fields.has(field)) allowedValues[field] = ENUM_ALLOWED_VALUES[field];
  }
  return allowedValues;
}

function needsExample(fields: Set<string>, input: unknown) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return true;
  return ACTION_REQUIRED_FIELDS.some(field => fields.has(field) || !(field in input));
}

export function invalidJsonActionError() {
  return {
    success: false as const,
    error: "Request body must be valid JSON",
    hint: "Send a JSON object with the required action fields. Retry with the example payload.",
    example: MINIMAL_ACTION_EXAMPLE,
    docs: ACTION_API_DOCS,
  };
}

export function invalidActionError(error: ZodError, input: unknown) {
  const fields = failedFields(error);
  const allowedValues = allowedValuesFor(fields);
  const example = needsExample(fields, input);
  return {
    success: false as const,
    error: "Invalid action",
    issues: error.flatten().fieldErrors,
    hint: example
      ? "Fix the listed fields and retry with the example payload. Use only the allowed category and status values."
      : "Fix the listed fields and retry. See the developer docs for the accepted action payload.",
    ...(Object.keys(allowedValues).length > 0 && { allowedValues }),
    ...(example && { example: MINIMAL_ACTION_EXAMPLE }),
    docs: ACTION_API_DOCS,
  };
}

export function invalidActionQueryError(error: ZodError) {
  const fields = failedFields(error);
  const allowedValues = allowedValuesFor(fields);
  return {
    success: false as const,
    error: "Invalid query",
    issues: error.flatten().fieldErrors,
    hint: "Use a supported category or status, or omit the filter. Dates must be YYYY-MM-DD or an ISO timestamp with a timezone.",
    ...(Object.keys(allowedValues).length > 0 && { allowedValues }),
    docs: ACTION_API_DOCS,
  };
}
