import { TRIAGE_STATES } from "./constants";
import { workspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { WorkspaceError } from "./workspace-access";

export type TriageStateInput = (typeof TRIAGE_STATES)[number] | null;

export async function triageAction(workspaceId: string, actionId: string, state: TriageStateInput, userId: string | null) {
  const access = await workspaceFeedAccess(workspaceId);
  const action = await db.action.findFirst({
    where: { AND: [access.where, { id: actionId, workspaceId }] },
    select: { id: true, status: true, triageState: true },
  });
  if (!action) throw new WorkspaceError("Action unavailable.", 404);
  if (state !== null && action.status !== "failed" && action.status !== "pending") {
    throw new WorkspaceError("Only failed or pending reports can be triaged.", 400);
  }
  return db.action.update({
    where: { id: action.id },
    data: state === null
      ? { triageState: null, triagedAt: null, triagedById: null, resolvedByActionId: null }
      : { triageState: state, triagedAt: new Date(), triagedById: userId },
    select: { id: true, triageState: true, triagedAt: true },
  });
}
