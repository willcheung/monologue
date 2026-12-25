import { NextRequest, NextResponse } from "next/server";
import { invalidActionError, invalidActionQueryError, invalidJsonActionError, unauthorizedActionError } from "@/lib/action-api-errors";
import { actionInputSchema, actionListQuerySchema, attributeSelfReportedAction } from "@/lib/action-schema";
import { createAction, listActions } from "@/lib/actions";
import { ensureReportingAgent } from "@/lib/agents";
import { db } from "@/lib/db";
import { WorkspaceError } from "@/lib/workspace-access";
import { ACTION_READ_SCOPE, ACTION_WRITE_SCOPE, authenticateApiRequest, hasApiScope, requireActiveReportingKey } from "@/lib/api-keys";

export const runtime = "nodejs";

function unauthorized() {
  return NextResponse.json(unauthorizedActionError(), { status: 401 });
}

function forbidden() {
  return NextResponse.json({ success: false, error: "This agent connection does not have permission" }, { status: 403 });
}

function queryValue(params: URLSearchParams, key: string) {
  return params.get(key) || undefined;
}

export async function POST(request: NextRequest) {
  const credential = await authenticateApiRequest(request);
  if (!credential) return unauthorized();
  if (!hasApiScope(credential, ACTION_WRITE_SCOPE)) return forbidden();
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json(invalidJsonActionError(), { status: 400 });
  }

  const parsed = actionInputSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(invalidActionError(parsed.error, json), { status: 400 });
  }

  try {
    const { action, duplicate } = await db.$transaction(async tx => {
      const { workspaceId, agentId, agentName, keyId, createdByUserId } = credential;
      await requireActiveReportingKey(tx, workspaceId, keyId);
      const agent = await ensureReportingAgent({
        workspaceId, agentId, agentName: agentName ?? parsed.data.agentName, keyId, createdByUserId,
      }, tx);
      return createAction(attributeSelfReportedAction(parsed.data, agent), workspaceId, keyId, tx);
    });
    return NextResponse.json({ success: true, id: action.id, ...(duplicate && { duplicate: true }) }, { status: duplicate ? 200 : 201 });
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    const body = error.status === 401
      ? unauthorizedActionError(error.message)
      : { success: false, error: error.message };
    return NextResponse.json(body, { status: error.status });
  }
}

export async function GET(request: NextRequest) {
  const credential = await authenticateApiRequest(request);
  if (!credential) return unauthorized();
  if (!hasApiScope(credential, ACTION_READ_SCOPE)) return forbidden();
  const params = request.nextUrl.searchParams;
  const query = actionListQuerySchema.safeParse({
    category: queryValue(params, "category"),
    status: queryValue(params, "status"),
    from: queryValue(params, "from"),
    to: queryValue(params, "to"),
  });
  if (!query.success) {
    return NextResponse.json(invalidActionQueryError(query.error), { status: 400 });
  }
  const actions = await listActions({
    agent: params.get("agent") || undefined,
    category: query.data.category,
    status: query.data.status,
    open: params.get("open") === "true" || params.get("open") === "1" ? true : undefined,
    system: params.get("system") || undefined,
    project: params.get("project") || undefined,
    from: query.data.from,
    to: query.data.to,
    search: params.get("search") || undefined,
  }, credential.workspaceId);
  return NextResponse.json({ success: true, actions }, { headers: { "Cache-Control": "private, no-store" } });
}
