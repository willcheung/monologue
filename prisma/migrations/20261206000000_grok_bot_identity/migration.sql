ALTER TABLE "Agent" ADD COLUMN "grokBotIdentity" TEXT;
CREATE UNIQUE INDEX "Agent_grokBotIdentity_key" ON "Agent"("grokBotIdentity");
