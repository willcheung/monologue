-- Additive Morning Brief / Needs You fields. Existing rows stay open and unflagged.
ALTER TABLE "Action" ADD COLUMN "attention" TEXT;
ALTER TABLE "Action" ADD COLUMN "triageState" TEXT;
ALTER TABLE "Action" ADD COLUMN "triagedAt" DATETIME;
ALTER TABLE "Action" ADD COLUMN "triagedById" TEXT;
ALTER TABLE "Action" ADD COLUMN "resolvedByActionId" TEXT;
CREATE INDEX "Action_workspaceId_status_triageState_idx" ON "Action"("workspaceId", "status", "triageState");
