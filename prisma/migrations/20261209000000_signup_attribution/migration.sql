-- Nullable first-touch signup attribution. Existing rows stay null and count as unknown.
ALTER TABLE "user" ADD COLUMN "signupSource" TEXT;
ALTER TABLE "user" ADD COLUMN "signupMedium" TEXT;
ALTER TABLE "user" ADD COLUMN "signupCampaign" TEXT;
ALTER TABLE "user" ADD COLUMN "signupReferrerHost" TEXT;
