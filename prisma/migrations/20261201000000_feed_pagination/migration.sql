CREATE INDEX "Action_workspaceId_occurredAt_createdAt_id_idx" ON "Action"("workspaceId", "occurredAt", "createdAt", "id");
DROP INDEX "Action_workspaceId_occurredAt_idx";
