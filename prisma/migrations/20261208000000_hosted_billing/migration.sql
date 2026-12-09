ALTER TABLE "Agent" ADD COLUMN "feedEligibleAt" DATETIME;

-- Recover historical identities only when there is exactly one match in the workspace.
-- Leave ambiguous rows unattributed. Hosted billing never exposes unattributed action data.
UPDATE "Action" AS action
SET "agentId" = (
    SELECT agent."id" FROM "Agent" AS agent
    WHERE agent."workspaceId" = action."workspaceId" AND agent."name" = action."agentName"
)
WHERE action."agentId" IS NULL
  AND (SELECT COUNT(*) FROM "Agent" AS agent
       WHERE agent."workspaceId" = action."workspaceId" AND agent."name" = action."agentName") = 1
  AND (action."externalId" IS NULL OR (
    SELECT COUNT(*) FROM "Action" AS other
    WHERE other."workspaceId" = action."workspaceId" AND other."system" = action."system"
      AND other."externalId" = action."externalId"
  ) = 1);

UPDATE "Agent" AS agent
SET "feedEligibleAt" = COALESCE(
  CASE WHEN EXISTS (
    SELECT 1 FROM "ApiKey" AS credential
    WHERE credential."agentId" = agent."id" AND credential."prefix" <> 'OAuth connection'
      AND instr(' ' || credential."scopes" || ' ', ' actions:write ') > 0
  ) THEN agent."createdAt" END,
  (SELECT MIN(action."createdAt") FROM "Action" AS action
   WHERE action."workspaceId" = agent."workspaceId" AND action."agentId" = agent."id")
);

CREATE INDEX "Agent_workspaceId_feedEligibleAt_id_idx" ON "Agent"("workspaceId", "feedEligibleAt", "id");

CREATE TABLE "BillingAccount" (
  "userId" TEXT NOT NULL PRIMARY KEY,
  "stripeCustomerId" TEXT,
  "stripeSubscriptionId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'free',
  "quantity" INTEGER NOT NULL DEFAULT 0,
  "paidThrough" DATETIME,
  "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  "cardLast4" TEXT,
  "attemptId" TEXT,
  "attemptQuantity" INTEGER,
  "revision" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "BillingAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BillingAccount_stripeCustomerId_key" ON "BillingAccount"("stripeCustomerId");
CREATE UNIQUE INDEX "BillingAccount_stripeSubscriptionId_key" ON "BillingAccount"("stripeSubscriptionId");
