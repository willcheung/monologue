import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { afterEach, describe, expect, it } from "vitest";
import {
  FUNNEL_SELECTS,
  WEEK_MS,
  assertSelectOnly,
  computeFunnel,
  formatDuration,
  formatFunnelReport,
  loadFunnelInput,
  openFunnelDatabase,
  parseTimestamp,
  selectFunnelDatabase,
  sqlitePathFromDatabaseUrl,
  type DatabaseEnv,
  type FunnelInput,
} from "@/lib/funnel-stats";

const now = new Date("2026-12-08T00:00:00.000Z");
const hour = 60 * 60 * 1000;
const at = (offset: number) => now.getTime() + offset;

const baseEnv = (overrides: Partial<DatabaseEnv> = {}): DatabaseEnv => ({
  demoMode: false,
  cloudMode: false,
  schemaDir: "/app/prisma",
  demoBundlePath: "/app/demo/monologue.db",
  demoWritablePath: "/tmp/monologue-preview.db",
  demoWritableExists: false,
  databaseUrl: "file:./monologue.db",
  ...overrides,
});

function input(overrides: Partial<FunnelInput> = {}): FunnelInput {
  return { users: [], apiKeys: [], actions: [], workspaces: [], ...overrides };
}

describe("funnel metric logic", () => {
  it("splits rolling windows on the 7-day boundary and keeps all-time rows", () => {
    const report = computeFunnel(input({
      users: [
        { id: "last-edge", createdAt: at(-WEEK_MS) },
        { id: "previous-edge", createdAt: at(-WEEK_MS) - 1 },
        { id: "previous-start", createdAt: at(-2 * WEEK_MS) },
        { id: "older", createdAt: at(-2 * WEEK_MS) - 1 },
        { id: "now", createdAt: at(0) },
        { id: "future", createdAt: at(1) },
      ],
    }), now, { source: "sqlite", description: "fixture" });

    expect(report.metrics.newSignups).toMatchObject({ last7Days: 2, previous7Days: 2, allTime: 6 });
    expect(report.metrics.bySource.signups).toEqual([{ source: "unknown", last7Days: 2, previous7Days: 2, allTime: 6 }]);
    expect(report.windows.previous7Days.endInclusive).toBe(false);
    expect(report.windows.last7Days.end).toBe(now.toISOString());
  });

  it("counts distinct workspaces for connections, first reports, and weekly activity", () => {
    const report = computeFunnel(input({
      apiKeys: [
        { workspaceId: "a", createdAt: at(-hour) },
        { workspaceId: "a", createdAt: at(-2 * hour) },
        { workspaceId: "b", createdAt: at(-8 * 24 * hour) },
        { workspaceId: "c", createdAt: at(-20 * 24 * hour) },
      ],
      actions: [
        { workspaceId: "a", reportedByUserId: null, createdAt: at(-10 * 24 * hour) },
        { workspaceId: "a", reportedByUserId: null, createdAt: at(-hour) },
        { workspaceId: "c", reportedByUserId: null, createdAt: at(-2 * hour) },
        { workspaceId: "d", reportedByUserId: null, createdAt: at(-30 * 24 * hour) },
      ],
    }), now, { source: "sqlite", description: "fixture" });

    expect(report.metrics.workspacesConnected).toMatchObject({ last7Days: 1, previous7Days: 1, allTime: 3 });
    expect(report.metrics.workspacesFirstReport).toMatchObject({ last7Days: 1, previous7Days: 1, allTime: 3 });
    expect(report.metrics.weeklyActiveReportingWorkspaces).toMatchObject({ last7Days: 2, previous7Days: 1, allTime: 3 });
    expect(report.northStar).toBe(2);
    expect(report.metrics.workspacesFirstReport.allTime).toBe(report.metrics.weeklyActiveReportingWorkspaces.allTime);
    expect(report.metrics.bySource.workspacesConnected).toEqual([{ source: "unknown", last7Days: 1, previous7Days: 1, allTime: 3 }]);
    expect(report.metrics.bySource.workspacesFirstReport).toEqual([{ source: "unknown", last7Days: 1, previous7Days: 1, allTime: 3 }]);
  });

  it("counts in-product share signups as their own source", () => {
    const report = computeFunnel(input({
      users: [
        { id: "share-new", createdAt: at(-hour), source: "share" },
        { id: "direct", createdAt: at(-2 * hour), source: "direct" },
      ],
      workspaces: [{ id: "personal-share", personalOwnerId: "share-new" }],
      apiKeys: [{ workspaceId: "personal-share", createdAt: at(-hour) }],
      actions: [{ workspaceId: "personal-share", reportedByUserId: null, createdAt: at(-hour) }],
    }), now, { source: "sqlite", description: "fixture" });

    expect(report.metrics.bySource.signups).toEqual([
      { source: "direct", last7Days: 1, previous7Days: 0, allTime: 1 },
      { source: "share", last7Days: 1, previous7Days: 0, allTime: 1 },
    ]);
    expect(report.metrics.bySource.workspacesConnected).toEqual([{ source: "share", last7Days: 1, previous7Days: 0, allTime: 1 }]);
    expect(report.metrics.bySource.workspacesFirstReport).toEqual([{ source: "share", last7Days: 1, previous7Days: 0, allTime: 1 }]);
    expect(report.metrics.bySource.definition).toContain("ref=share and utm_source=share are share");
  });

  it("splits signup, connection, and first report by first-touch source", () => {
    const report = computeFunnel(input({
      users: [
        { id: "reddit-new", createdAt: at(-hour), source: "reddit" },
        { id: "reddit-old", createdAt: at(-10 * 24 * hour), source: "Twitter" },
        { id: "direct", createdAt: at(-2 * hour), source: "direct" },
        { id: "legacy", createdAt: at(-40 * 24 * hour), source: null },
        { id: "hidden", createdAt: at(-hour), source: "person@example.test" },
      ],
      workspaces: [
        { id: "personal-reddit", personalOwnerId: "reddit-new" },
        { id: "personal-x", personalOwnerId: "reddit-old", ownerId: "direct" },
        { id: "shared", personalOwnerId: null, ownerId: "legacy" },
        { id: "unowned", personalOwnerId: null, ownerId: null },
      ],
      apiKeys: [
        { workspaceId: "personal-reddit", createdAt: at(-hour) },
        { workspaceId: "personal-reddit", createdAt: at(-2 * hour) },
        { workspaceId: "personal-x", createdAt: at(-8 * 24 * hour) },
        { workspaceId: "shared", createdAt: at(-2 * hour) },
        { workspaceId: "unowned", createdAt: at(-2 * hour) },
      ],
      actions: [
        { workspaceId: "personal-reddit", reportedByUserId: null, createdAt: at(-30 * 24 * hour) },
        { workspaceId: "personal-x", reportedByUserId: null, createdAt: at(-hour) },
        { workspaceId: "shared", reportedByUserId: null, createdAt: at(-3 * hour) },
      ],
    }), now, { source: "sqlite", description: "fixture" });

    expect(report.metrics.bySource.signups).toEqual([
      { source: "unknown", last7Days: 1, previous7Days: 0, allTime: 2 },
      { source: "direct", last7Days: 1, previous7Days: 0, allTime: 1 },
      { source: "reddit", last7Days: 1, previous7Days: 0, allTime: 1 },
      { source: "x", last7Days: 0, previous7Days: 1, allTime: 1 },
    ]);
    expect(report.metrics.bySource.workspacesConnected).toEqual([
      { source: "unknown", last7Days: 2, previous7Days: 0, allTime: 2 },
      { source: "reddit", last7Days: 1, previous7Days: 0, allTime: 1 },
      { source: "x", last7Days: 0, previous7Days: 1, allTime: 1 },
    ]);
    expect(report.metrics.bySource.workspacesFirstReport).toEqual([
      { source: "unknown", last7Days: 1, previous7Days: 0, allTime: 1 },
      { source: "x", last7Days: 1, previous7Days: 0, allTime: 1 },
      { source: "reddit", last7Days: 0, previous7Days: 0, allTime: 1 },
    ]);
    for (const [metric, rows] of [
      [report.metrics.newSignups, report.metrics.bySource.signups],
      [report.metrics.workspacesConnected, report.metrics.bySource.workspacesConnected],
      [report.metrics.workspacesFirstReport, report.metrics.bySource.workspacesFirstReport],
    ] as const) {
      expect(rows.reduce((total, row) => total + row.last7Days, 0)).toBe(metric.last7Days);
      expect(rows.reduce((total, row) => total + row.previous7Days, 0)).toBe(metric.previous7Days);
      expect(rows.reduce((total, row) => total + row.allTime, 0)).toBe(metric.allTime);
    }
    expect(formatFunnelReport(report)).not.toContain("example.test");
    expect(formatFunnelReport(report)).toContain("Signups by source");
    expect(formatFunnelReport(report)).toContain("Workspaces that connected an agent, by source");
    expect(formatFunnelReport(report)).toContain("Workspaces with a first report, by source");
  });

  it("measures signup cohorts through the personal workspace or the reporting user", () => {
    const report = computeFunnel(input({
      users: [
        { id: "u1", createdAt: at(-4 * hour) },
        { id: "u5", createdAt: at(-2 * hour) },
        { id: "u2", createdAt: at(-10 * 24 * hour) },
        { id: "u3", createdAt: at(-30 * 24 * hour) },
        { id: "u4", createdAt: at(-40 * 24 * hour) },
      ],
      workspaces: [
        { id: "personal-1", personalOwnerId: "u1" },
        { id: "personal-5", personalOwnerId: "u5" },
        { id: "personal-4", personalOwnerId: "u4" },
        { id: "shared", personalOwnerId: null },
      ],
      actions: [
        { workspaceId: "personal-1", reportedByUserId: null, createdAt: at(-hour) },
        { workspaceId: "personal-5", reportedByUserId: null, createdAt: at(-hour) },
        { workspaceId: "shared", reportedByUserId: "u3", createdAt: at(-28 * 24 * hour) },
        { workspaceId: "shared", reportedByUserId: "someone-else", createdAt: at(-39 * 24 * hour) },
      ],
    }), now, { source: "sqlite", description: "fixture" });

    const median = report.metrics.medianSignupToFirstReport;
    expect(median.last7Days).toEqual({ medianMs: 2 * hour, signups: 2, withFirstReport: 2 });
    expect(median.previous7Days).toEqual({ medianMs: null, signups: 1, withFirstReport: 0 });
    expect(median.allTime).toEqual({ medianMs: 3 * hour, signups: 5, withFirstReport: 3 });
  });

  it("keeps a negative duration when a stored report precedes the user row", () => {
    const report = computeFunnel(input({
      users: [{ id: "backfill", createdAt: at(-hour) }],
      actions: [{ workspaceId: "shared", reportedByUserId: "backfill", createdAt: at(-2 * hour) }],
    }), now, { source: "sqlite", description: "fixture" });

    expect(report.metrics.medianSignupToFirstReport.allTime.medianMs).toBe(-hour);
  });

  it("uses the earlier of a personal-workspace report and a later attributed report", () => {
    const report = computeFunnel(input({
      users: [{ id: "owner", createdAt: at(-10 * hour) }],
      workspaces: [{ id: "personal", personalOwnerId: "owner" }],
      actions: [
        { workspaceId: "personal", reportedByUserId: null, createdAt: at(-8 * hour) },
        { workspaceId: "shared", reportedByUserId: "owner", createdAt: at(-2 * hour) },
      ],
    }), now, { source: "sqlite", description: "fixture" });

    expect(report.metrics.medianSignupToFirstReport.allTime.medianMs).toBe(2 * hour);
  });
});

describe("funnel formatting and timestamps", () => {
  it("parses Prisma text, SQLite text, and numeric timestamps", () => {
    expect(parseTimestamp("2026-06-15T12:34:56.789+00:00")).toBe(Date.parse("2026-06-15T12:34:56.789Z"));
    expect(parseTimestamp("2026-12-08 23:36:43")).toBe(Date.parse("2026-12-08T23:36:43Z"));
    expect(parseTimestamp(1_781_526_896_789)).toBe(1_781_526_896_789);
    expect(parseTimestamp("1781526896")).toBe(1_781_526_896_000);
    expect(() => parseTimestamp("not-a-time")).toThrow(/Unreadable timestamp/);
  });

  it("formats durations and prints the north star without account identifiers", () => {
    expect(formatDuration(null)).toBe("n/a");
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(3 * hour)).toBe("3.0h");
    expect(formatDuration(3 * 24 * hour)).toBe("3.0d");
    const report = computeFunnel(input(), now, { source: "sqlite", description: "SQLite file /tmp/fixture.db from DATABASE_URL, opened read-only." });
    const text = formatFunnelReport(report);
    expect(text).toContain("North star, weekly active reporting workspaces in the last 7 days: 0");
    expect(text).toContain("New signups");
    expect(text).toContain("Signups by source\n(none)");
    expect(text).toContain("no test or internal account flag");
    expect(text).not.toContain("email");
  });
});

describe("database selection", () => {
  it("resolves SQLite paths the way Prisma does and ignores a hosted URL unless cloud mode is on", () => {
    expect(sqlitePathFromDatabaseUrl("file:./monologue.db", "/app/prisma")).toBe("/app/prisma/monologue.db");
    expect(sqlitePathFromDatabaseUrl("file:///tmp/x.db", "/app/prisma")).toBe("/tmp/x.db");

    const local = selectFunnelDatabase(baseEnv({
      tursoDatabaseUrl: "libsql://db.example.turso.io",
      tursoAuthToken: "synthetic-hosted-token",
    }));
    expect(local.connection).toEqual({ kind: "file", path: "/app/prisma/monologue.db" });
    expect(local.label.description).toContain("hosted database is not used");
    expect(local.label.description).not.toContain("synthetic-hosted-token");

    const hosted = selectFunnelDatabase(baseEnv({
      cloudMode: true,
      tursoDatabaseUrl: "libsql://db.example.turso.io",
      tursoAuthToken: "synthetic-hosted-token",
    }));
    expect(hosted.connection).toMatchObject({ kind: "libsql" });
    expect(hosted.label.description).not.toContain("synthetic-hosted-token");
    expect(hosted.label.description).not.toContain("db.example.turso.io");

    const hostedFile = selectFunnelDatabase(baseEnv({
      cloudMode: true,
      tursoDatabaseUrl: "file:/tmp/hosted-fixture.db",
      tursoAuthToken: "synthetic-hosted-token",
    }));
    expect(hostedFile.connection).toEqual({ kind: "file", path: "/tmp/hosted-fixture.db" });
    expect(hostedFile.label.description).not.toContain("synthetic-hosted-token");
  });

  it("refuses a missing hosted token without echoing the database URL", () => {
    const url = "libsql://db.example.turso.io?authToken=leaked-token-value";
    expect(() => selectFunnelDatabase(baseEnv({ cloudMode: true, tursoDatabaseUrl: url, tursoAuthToken: "  " }))).toThrow(/TURSO_AUTH_TOKEN/);
    try {
      selectFunnelDatabase(baseEnv({ cloudMode: true, tursoDatabaseUrl: url }));
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain("leaked-token-value");
      expect((error as Error).message).not.toContain("turso.io");
    }
  });

  it("prefers the demo database over hosted credentials and does not require copying it", () => {
    const demo = selectFunnelDatabase(baseEnv({
      demoMode: true,
      cloudMode: true,
      tursoDatabaseUrl: "libsql://db.example.turso.io",
      tursoAuthToken: "synthetic-hosted-token",
      demoWritableExists: false,
    }));
    expect(demo.connection).toEqual({ kind: "file", path: "/app/demo/monologue.db" });
    expect(demo.label.source).toBe("demo");

    const writable = selectFunnelDatabase(baseEnv({ demoMode: true, demoWritableExists: true }));
    expect(writable.connection).toEqual({ kind: "file", path: "/tmp/monologue-preview.db" });
  });

  it("accepts only the funnel SELECTs", () => {
    for (const sql of Object.values(FUNNEL_SELECTS)) expect(() => assertSelectOnly(sql)).not.toThrow();
    expect(() => assertSelectOnly('INSERT INTO "user" ("id") VALUES (\'x\')')).toThrow(/SELECT/);
    expect(() => assertSelectOnly(`${FUNNEL_SELECTS.users}; DROP TABLE "user"`)).toThrow(/SELECT/);
  });
});

const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("read-only funnel script", () => {
  it("blocks writes on a local database and does not create a missing file", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "monologue-funnel-"));
    directories.push(directory);
    const file = path.join(directory, "fixture.db");
    const setup = createClient({ url: `file:${file}` });
    await setup.execute('CREATE TABLE "user" ("id" TEXT PRIMARY KEY, "createdAt" DATETIME NOT NULL)');
    await setup.close();

    const client = await openFunnelDatabase({ kind: "file", path: file });
    await expect(client.execute('INSERT INTO "user" ("id", "createdAt") VALUES (\'x\', \'2026-01-01\')')).rejects.toThrow(/readonly/i);
    client.close();

    const missing = path.join(directory, "missing.db");
    await expect(openFunnelDatabase({ kind: "file", path: missing })).rejects.toThrow(/does not exist/);
    const { existsSync } = await import("node:fs");
    expect(existsSync(missing)).toBe(false);
  });

  it("explains a missing signup source column", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "monologue-funnel-"));
    directories.push(directory);
    const file = path.join(directory, "fixture.db");
    const setup = createClient({ url: `file:${file}` });
    await setup.execute('CREATE TABLE "user" ("id" TEXT PRIMARY KEY, "createdAt" DATETIME NOT NULL)');
    await setup.execute('CREATE TABLE "Workspace" ("id" TEXT PRIMARY KEY, "personalOwnerId" TEXT, "ownerId" TEXT)');
    await setup.execute('CREATE TABLE "ApiKey" ("workspaceId" TEXT NOT NULL, "createdAt" DATETIME NOT NULL)');
    await setup.execute('CREATE TABLE "Action" ("workspaceId" TEXT NOT NULL, "reportedByUserId" TEXT, "createdAt" DATETIME NOT NULL)');
    setup.close();
    const client = await openFunnelDatabase({ kind: "file", path: file });
    await expect(loadFunnelInput(client)).rejects.toThrow(/signup attribution migration/);
    client.close();
  });

  it("prints JSON from the local file when hosted variables are also present", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "monologue-funnel-"));
    directories.push(directory);
    const file = path.join(directory, "fixture.db");
    const createdAt = new Date(Date.now() - 2 * hour).toISOString().replace("Z", "+00:00");
    const setup = createClient({ url: `file:${file}` });
    await setup.execute('CREATE TABLE "user" ("id" TEXT PRIMARY KEY, "createdAt" DATETIME NOT NULL, "signupSource" TEXT)');
    await setup.execute('CREATE TABLE "Workspace" ("id" TEXT PRIMARY KEY, "personalOwnerId" TEXT, "ownerId" TEXT)');
    await setup.execute('CREATE TABLE "ApiKey" ("workspaceId" TEXT NOT NULL, "createdAt" DATETIME NOT NULL)');
    await setup.execute('CREATE TABLE "Action" ("workspaceId" TEXT NOT NULL, "reportedByUserId" TEXT, "createdAt" DATETIME NOT NULL)');
    await setup.execute({ sql: 'INSERT INTO "user" ("id", "createdAt", "signupSource") VALUES (?, ?, ?)', args: ["owner", createdAt, "reddit"] });
    await setup.execute({ sql: 'INSERT INTO "Workspace" ("id", "personalOwnerId") VALUES (?, ?)', args: ["personal", "owner"] });
    await setup.execute({ sql: 'INSERT INTO "ApiKey" ("workspaceId", "createdAt") VALUES (?, ?)', args: ["personal", createdAt] });
    await setup.execute({ sql: 'INSERT INTO "Action" ("workspaceId", "reportedByUserId", "createdAt") VALUES (?, ?, ?)', args: ["personal", "owner", createdAt] });
    setup.close();

    const token = "synthetic-token-not-used";
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/funnel-stats.ts", "--json"], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        MONOLOGUE_MODE: "single-user",
        MONOLOGUE_DEMO_MODE: "0",
        DATABASE_URL: `file:${file}`,
        TURSO_DATABASE_URL: "libsql://127.0.0.1:9",
        TURSO_AUTH_TOKEN: token,
      },
    });
    expect(result.status).toBe(0);
    const stdout = result.stdout ?? "";
    expect(stdout).not.toContain(token);
    expect(stdout).not.toContain("127.0.0.1");
    expect(result.stderr ?? "").not.toContain(token);
    const report = JSON.parse(stdout);
    expect(report.database.source).toBe("sqlite");
    expect(report.database.description).toContain("hosted database is not used");
    expect(report.metrics.newSignups.last7Days).toBe(1);
    expect(report.metrics.bySource.signups).toEqual([{ source: "reddit", last7Days: 1, previous7Days: 0, allTime: 1 }]);
    expect(report.metrics.bySource.workspacesConnected).toEqual([{ source: "reddit", last7Days: 1, previous7Days: 0, allTime: 1 }]);
    expect(report.metrics.bySource.workspacesFirstReport).toEqual([{ source: "reddit", last7Days: 1, previous7Days: 0, allTime: 1 }]);
    expect(report.metrics.workspacesConnected.last7Days).toBe(1);
    expect(report.metrics.weeklyActiveReportingWorkspaces.last7Days).toBe(1);
    expect(report.northStar).toBe(1);
    expect(report.metrics.medianSignupToFirstReport.last7Days.withFirstReport).toBe(1);
  });

  it("fails closed when cloud mode has no token and does not print the database URL", () => {
    const url = "libsql://db.example.turso.io?authToken=leaked-token-value";
    const result = spawnSync(process.execPath, ["--import", "tsx", "scripts/funnel-stats.ts"], {
      cwd: process.cwd(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        MONOLOGUE_MODE: "cloud",
        MONOLOGUE_DEMO_MODE: "0",
        TURSO_DATABASE_URL: url,
        TURSO_AUTH_TOKEN: "",
        DATABASE_URL: "",
      },
    });
    const stderr = result.stderr ?? "";
    expect(result.status).toBe(1);
    expect(stderr).toContain("TURSO_AUTH_TOKEN");
    expect(stderr).not.toContain("leaked-token-value");
    expect(stderr).not.toContain("turso.io");
    expect(result.stdout ?? "").not.toContain("leaked-token-value");
  });
});
