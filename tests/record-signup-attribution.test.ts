import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { migrateFixture } from "./helpers/migrate-fixture";
import { SIGNUP_ATTRIBUTION_COOKIE, encodeSignupTouch } from "@/lib/signup-attribution";

const fixture = vi.hoisted(() => ({ db: undefined as unknown as PrismaClient }));
vi.mock("@/lib/db", () => ({ get db() { return fixture.db; } }));

import { rememberSignupSource } from "@/lib/record-signup-attribution";

let directory: string;

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), "monologue-attribution-"));
  const url = `file:${join(directory, "attribution.db")}`;
  await migrateFixture(url);
  fixture.db = new PrismaClient({ datasourceUrl: url });
  await fixture.db.user.create({ data: { id: "new", name: "New", email: "new@example.test" } });
  await fixture.db.user.create({ data: { id: "bare", name: "Bare", email: "bare@example.test" } });
}, 30_000);

afterAll(async () => {
  await fixture.db?.$disconnect();
  if (directory) rmSync(directory, { recursive: true, force: true });
});

describe("stored signup attribution", () => {
  it("writes the first touch once and records a missing visit as unknown", async () => {
    const cookie = `${SIGNUP_ATTRIBUTION_COOKIE}=${encodeSignupTouch({ source: "reddit", medium: "referral", campaign: "launch", referrerHost: "reddit.com" })}`;
    await rememberSignupSource("new", cookie);
    await rememberSignupSource("new", `${SIGNUP_ATTRIBUTION_COOKIE}=${encodeSignupTouch({ source: "x", medium: "social", campaign: "later", referrerHost: "t.co" })}`);
    await rememberSignupSource("bare", null);
    const stored = await fixture.db.user.findMany({ orderBy: { id: "asc" }, select: { id: true, signupSource: true, signupMedium: true, signupCampaign: true, signupReferrerHost: true } });
    expect(stored).toEqual([
      { id: "bare", signupSource: "unknown", signupMedium: null, signupCampaign: null, signupReferrerHost: null },
      { id: "new", signupSource: "reddit", signupMedium: "referral", signupCampaign: "launch", signupReferrerHost: "reddit.com" },
    ]);
  });

  it("does not fail sign-up when attribution cannot be stored", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const real = fixture.db;
    fixture.db = { user: { updateMany: async () => { throw new Error("database locked"); } } } as unknown as PrismaClient;
    try {
      await expect(rememberSignupSource("new", null)).resolves.toBeUndefined();
      expect(error).toHaveBeenCalledWith("Signup attribution was not stored");
    } finally {
      fixture.db = real;
      error.mockRestore();
    }
  });
});
