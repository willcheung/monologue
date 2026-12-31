import { TRIAGE_STATES } from "./constants";
import { workspaceFeedAccess } from "./billing-access";
import { db } from "./db";
import { WorkspaceError } from "./workspace-access";

export type TriageStateInput = (typeof TRIAGE_STATES)[number] | null;

export async function triageAction(workspaceId: string, actionId: string, state: TriageStateInput, userId: string | null, onlyIfOpen = false) {
  const access = await workspaceFeedAccess(workspaceId);
  const where = { AND: [access.where, { id: actionId, workspaceId }] };
  const action = await db.action.findFirst({
    where,
    select: { id: true, status: true },
  });
  if (!action) throw new WorkspaceError("Action unavailable.", 404);
  if (state !== null && action.status !== "failed" && action.status !== "pending") {
    throw new WorkspaceError("Only failed or pending reports can be triaged.", 400);
  }
  const data = state === null
    ? { triageState: null, triagedAt: null, triagedById: null, resolvedByActionId: null }
    : { triageState: state, triagedAt: new Date(), triagedById: userId };
  const select = { id: true, triageState: true, triagedAt: true } as const;
  if (!onlyIfOpen) return db.action.update({ where: { id: action.id }, data, select });

  const [dismissed] = await db.action.updateManyAndReturn({
    where: { ...where, triageState: null }, data, select,
  });
  if (dismissed) return dismissed;

  const current = await db.action.findFirst({ where, select });
  if (!current) throw new WorkspaceError("Action unavailable.", 404);
  if (current.triageState === null) throw new WorkspaceError("This action was reopened. Try again.", 409);
  return current;
}
