import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";

const authTest = process.argv.includes("--auth");
const port = authTest ? "3102" : "3101";

// Own a fresh database on every run; never reuse a developer or hosted database.
const directory = realpathSync(mkdtempSync(join(tmpdir(), "monologue-browser-")));
mkdirSync(join(directory, "prisma"));
const databaseUrl = `file:${join(directory, "prisma/workspace-dev.db")}`;
writeFileSync(join(directory, "prisma/workspace-dev.db"), "");
const env = { ...process.env, NODE_ENV: "development", MONOLOGUE_MODE: "cloud", MONOLOGUE_WORKSPACE_DEV: "1", MONOLOGUE_DEMO_MODE: "0", DATABASE_URL: databaseUrl,
  BETTER_AUTH_URL: `http://localhost:${port}`, BETTER_AUTH_SECRET: randomBytes(48).toString("base64url"), MONOLOGUE_MCP_ENABLED: "1", NEXT_TELEMETRY_DISABLED: "1" };
for (const key of ["TURSO_DATABASE_URL", "TURSO_AUTH_TOKEN", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "MONOLOGUE_API_KEY", "RESEND_API_KEY", "MONOLOGUE_EMAIL_FROM", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "SENTRY_DSN", "NEXT_PUBLIC_SENTRY_DSN", "SENTRY_AUTH_TOKEN", "SENTRY_ORG", "SENTRY_PROJECT"]) env[key] = "";
// The billing UI fixture never sends a real payment or inherits a Stripe account.
for (const key of ["STRIPE_SECRET_KEY", "STRIPE_PUBLISHABLE_KEY", "STRIPE_AGENT_PRICE_ID", "STRIPE_WEBHOOK_SECRET"]) env[key] = "";
const billingTest = process.env.MONOLOGUE_BROWSER_BILLING === "1" && !authTest;
env.MONOLOGUE_BILLING_ENABLED = billingTest ? "1" : "0";
if (billingTest) {
  // Only the inline widget browser test uses these inert values. Stripe.js and
  // payment responses are stubbed in that test. No real account is contacted.
  env.STRIPE_SECRET_KEY = "sk_test_browser_fixture";
  env.STRIPE_PUBLISHABLE_KEY = "pk_test_browser_fixture";
  env.STRIPE_AGENT_PRICE_ID = "price_browser_fixture";
  env.STRIPE_WEBHOOK_SECRET = "whsec_browser_fixture";
}
function run(args, cwd = process.cwd()) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, args, { env, cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", code => code === 0 ? resolveRun() : reject(new Error(`Browser fixture setup exited ${code}`)));
  });
}
let server;
try {
  await run(["node_modules/prisma/build/index.js", "migrate", "deploy", "--schema", resolve("prisma/schema.prisma")]);
  // The shared seed's path guard resolves against the owned fixture directory.
  await run(["--import", resolve("node_modules/tsx/dist/loader.mjs"), resolve("scripts/seed-workspace-dev.ts")], directory);
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    await db.apiKey.createMany({
      data: [
        { id: "browser-owner-connection", workspaceId: "dev-studio", agentId: "dev-alex-agent", createdByUserId: "dev-owner", name: "Codex", prefix: "OAuth connection", keyHash: "unused-owner-fixture", scopes: "actions:read", createdAt: new Date("2026-07-20T20:30:00Z"), lastUsedAt: new Date("2026-11-20T20:30:00Z") },
        { id: "browser-owner-second-connection", workspaceId: "dev-studio", agentId: "dev-alex-agent", createdByUserId: "dev-owner", name: "Codex", prefix: "fixture-owner", keyHash: "unused-second-owner-fixture", scopes: "actions:write" },
        { id: "browser-member-connection", workspaceId: "dev-studio", agentId: "dev-maya-agent", createdByUserId: "dev-maya", name: "Codex", prefix: "OAuth connection", keyHash: "unused-member-fixture", scopes: "actions:write actions:read" },
        { id: "browser-unlinked-connection", workspaceId: "dev-studio", createdByUserId: "dev-owner", name: "Legacy browser connection", prefix: "fixture-prefix", keyHash: "unused-unlinked-fixture", scopes: "actions:write" },
      ],
    });
    if (billingTest) {
      await db.billingAccount.create({ data: {
        userId: "dev-owner", status: "active", quantity: 2, cardLast4: "4242",
        paidThrough: new Date(Date.now() + 28 * 86400_000),
      } });
    }
    await db.agent.create({ data: { id: "browser-quiet-agent", workspaceId: "dev-studio", name: "Quiet fixture", connectedByUserId: "dev-owner" } });
    await db.agent.create({ data: { id: "browser-grok-sub-agent", workspaceId: "dev-studio", name: "Grok delegate fixture", platform: "Grok Bot", grokBotIdentity: "browser-grok-identity", connectedByUserId: "dev-owner" } });
    // Short fixture token on purpose: the privacy check flags long mlg_live_ values.
    const waitingKey = "browser-waiting-fixture-key";
    const arrivalKey = "browser-arrival-fixture-key";
    const future = new Date(Date.now() + 86_400_000);
    await db.mcpOAuthClient.create({ data: { id: "https://example.test/browser-client", name: "Claude Code", redirectUris: ["http://127.0.0.1/callback"], authMethod: "none" } });
    await db.workspace.create({ data: { id: "browser-empty", name: "Empty workspace", kind: "shared", ownerId: "dev-owner", members: { create: { userId: "dev-owner", role: "owner" } } } });
    await db.agent.create({ data: { id: "browser-empty-agent", workspaceId: "browser-empty", name: "Not yet", connectedByUserId: "dev-owner" } });
    await db.apiKey.createMany({ data: [
      { id: "browser-empty-revoked", workspaceId: "browser-empty", agentId: "browser-empty-agent", createdByUserId: "dev-owner", name: "Revoked key", prefix: "fixture-revoked", keyHash: "unused-empty-revoked", scopes: "actions:write actions:read", revokedAt: new Date() },
      { id: "browser-empty-readonly", workspaceId: "browser-empty", createdByUserId: "dev-owner", name: "Reader", prefix: "fixture-reader", keyHash: "unused-empty-reader", scopes: "actions:read" },
      { id: "browser-empty-pending", workspaceId: "browser-empty", agentId: "browser-empty-agent", createdByUserId: "dev-owner", name: "Pending MCP", prefix: "OAuth connection", keyHash: "unused-empty-pending", scopes: "actions:write actions:read" },
    ] });
    await db.mcpOAuthCode.create({ data: { codeHash: "unused-empty-pending-code", clientId: "https://example.test/browser-client", keyId: "browser-empty-pending", redirectUri: "http://127.0.0.1/callback", challenge: "unused", resource: "http://127.0.0.1/mcp", expiresAt: future } });
    await db.workspace.create({ data: { id: "browser-waiting", name: "Scout workspace", kind: "shared", ownerId: "dev-owner", members: { create: { userId: "dev-owner", role: "owner" } } } });
    await db.agent.create({ data: { id: "browser-waiting-agent", workspaceId: "browser-waiting", name: "Fixture scout", displayName: "Scout", platform: "Codex", connectedByUserId: "dev-owner" } });
    await db.apiKey.create({ data: { id: "browser-waiting-key", workspaceId: "browser-waiting", agentId: "browser-waiting-agent", createdByUserId: "dev-owner", name: "Fixture scout", prefix: waitingKey.slice(0, 16), keyHash: createHash("sha256").update(waitingKey).digest("hex"), scopes: "actions:write actions:read" } });
    await db.workspace.create({ data: { id: "browser-arrival", name: "Arrival workspace", kind: "shared", ownerId: "dev-owner", members: { create: { userId: "dev-owner", role: "owner" } } } });
    await db.agent.create({ data: { id: "browser-arrival-agent", workspaceId: "browser-arrival", name: "Fixture scout", displayName: "Scout", platform: "Codex", connectedByUserId: "dev-owner" } });
    await db.apiKey.create({ data: { id: "browser-arrival-key", workspaceId: "browser-arrival", agentId: "browser-arrival-agent", createdByUserId: "dev-owner", name: "Fixture scout", prefix: arrivalKey.slice(0, 16), keyHash: createHash("sha256").update(arrivalKey).digest("hex"), scopes: "actions:write actions:read" } });
    await db.workspace.create({ data: { id: "browser-waiting-mcp", name: "Claude workspace", kind: "shared", ownerId: "dev-owner", members: { create: { userId: "dev-owner", role: "owner" } } } });
    await db.agent.create({ data: { id: "browser-mcp-agent", workspaceId: "browser-waiting-mcp", name: "Claude Code", platform: "Claude Code", connectedByUserId: "dev-owner" } });
    await db.apiKey.create({ data: { id: "browser-mcp-key", workspaceId: "browser-waiting-mcp", agentId: "browser-mcp-agent", createdByUserId: "dev-owner", name: "Claude Code", prefix: "OAuth connection", keyHash: "unused-browser-mcp-key", scopes: "actions:write actions:read" } });
    await db.mcpOAuthCode.create({ data: { codeHash: "unused-browser-mcp-code", clientId: "https://example.test/browser-client", keyId: "browser-mcp-key", redirectUri: "http://127.0.0.1/callback", challenge: "unused", resource: "http://127.0.0.1/mcp", expiresAt: future, consumedAt: new Date() } });
    await db.mcpOAuthToken.create({ data: { accessHash: "unused-browser-mcp-access", refreshHash: "unused-browser-mcp-refresh", clientId: "https://example.test/browser-client", keyId: "browser-mcp-key", resource: "http://127.0.0.1/mcp", expiresAt: future, refreshExpiresAt: future } });
    await db.workspace.create({ data: { id: "browser-legacy", name: "Legacy currency fixture", kind: "shared", ownerId: "dev-owner", members: { create: { userId: "dev-owner", role: "owner" } } } });
    await db.action.create({ data: { id: "browser-legacy-currency", workspaceId: "browser-legacy", agentName: "Fixture", verb: "Bought", summary: "Legacy currency receipt", category: "purchase", status: "completed", system: "Fixture", value: 1, currency: "123" } });
    await db.workspace.create({ data: { id: "browser-activity", name: "Private activity fixture", kind: "shared", ownerId: "dev-owner", members: { create: { userId: "dev-owner", role: "owner" } } } });
    for (const id of ["browser-agent-a", "browser-agent-b"]) await db.agent.create({ data: { id, workspaceId: "browser-activity", name: "Fixture agent" } });
    const captured = new Date();
    const dates = Array.from({ length: 28 }, (_, i) => { const date = new Date(captured); date.setUTCHours(0, 0, 0, 0); date.setUTCDate(date.getUTCDate() - 27 + i); return date; });
    for (const [index, date] of dates.entries()) {
      await db.action.createMany({ data: Array.from({ length: [0, 2, 4, 8, 12, 20, 1][index % 7] }, (_, item) => ({
        workspaceId: "browser-activity", agentId: item % 2 ? "browser-agent-a" : "browser-agent-b", agentName: "Fixture agent",
        occurredAt: date, category: "code", system: "Fixture app", status: "completed", verb: "Updated",
        summary: "Never share this customer detail", url: "https://example.test/private", metadata: { private: "Never share this metadata" },
      })) });
    }
  } finally { await db.$disconnect(); }
  if (authTest) {
    const fixtureDb = new PrismaClient({ datasourceUrl: databaseUrl });
    try {
      const id = "browser-password-user";
      await fixtureDb.user.create({ data: { id, name: "Local sample account", email: "password@example.test", emailVerified: true,
        accounts: { create: { id: "browser-password-account", accountId: id, providerId: "credential", password: await hashPassword("Disposable-browser-password-only!") } } } });
      await fixtureDb.workspace.create({ data: { id: "browser-password-workspace", name: "Personal", ownerId: id, personalOwnerId: id,
        members: { create: { userId: id, role: "owner" } }, actions: { create: { id: "browser-password-sample", agentName: "Sample agent", verb: "Updated", summary: "Updated a sample document.", category: "other", status: "completed", system: "Local fixture" } } } });
    } finally { await fixtureDb.$disconnect(); }
    // Exercise real cloud auth against a disposable local libSQL database. The
    // development identity cookie must not authenticate this fixture.
    env.MONOLOGUE_WORKSPACE_DEV = "0";
    env.MONOLOGUE_PASSWORD_SIGN_IN = "1";
    env.TURSO_DATABASE_URL = databaseUrl;
    env.TURSO_AUTH_TOKEN = "disposable-local-file-only";
    env.GOOGLE_CLIENT_ID = "dummy-browser-google-client";
    env.GOOGLE_CLIENT_SECRET = "dummy-browser-google-secret";
  } else {
    env.MONOLOGUE_PASSWORD_SIGN_IN = "0";
  }
  // Build the same source in our fixture directory: a test must not share a
  // Next.js cache, lock or environment files with an existing development server.
  for (const entry of ["app", "components", "lib", "public", "skills", "package.json", "package-lock.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs", "instrumentation.ts", "instrumentation-client.ts", "sentry.server.config.ts", "sentry.edge.config.ts"]) {
    cpSync(resolve(entry), join(directory, entry), { recursive: true });
  }
  symlinkSync(resolve("node_modules"), join(directory, "node_modules"), "dir");
  const next = resolve("node_modules/next/dist/bin/next");
  if (authTest) {
    // Auth requests must not race the development server's manifest rewrites.
    // Build before listening, using only this fixture's source and local database.
    env.NODE_ENV = "production";
    await run([next, "build", "--webpack"], directory);
  }
  server = spawn(process.execPath, [next, authTest ? "start" : "dev", ...(!authTest ? ["--webpack"] : []), "--hostname", "127.0.0.1", "--port", port], { cwd: directory, env, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
  server.on("exit", code => {
    rmSync(directory, { recursive: true, force: true });
    process.exit(code ?? 0);
  });
} catch (error) {
  rmSync(directory, { recursive: true, force: true });
  throw error;
}
