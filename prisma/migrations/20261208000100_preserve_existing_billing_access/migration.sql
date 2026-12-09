ALTER TABLE "Workspace" ADD COLUMN "billingLegacyAccess" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Agent" ADD COLUMN "billingLegacyAccess" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Action" ADD COLUMN "billingLegacyHistory" BOOLEAN NOT NULL DEFAULT false;

-- Only identities and workspaces present at the billing rollout keep access.
UPDATE "Workspace" SET "billingLegacyAccess" = true WHERE "ownerId" IS NOT NULL;
UPDATE "Agent" SET "billingLegacyAccess" = true WHERE "workspaceId" IN (
  SELECT "id" FROM "Workspace" WHERE "billingLegacyAccess" = true
);
-- Preserve old history whose identity could not be backfilled safely.
UPDATE "Action" SET "billingLegacyHistory" = true WHERE "agentId" IS NULL AND "workspaceId" IN (
  SELECT "id" FROM "Workspace" WHERE "billingLegacyAccess" = true
);
