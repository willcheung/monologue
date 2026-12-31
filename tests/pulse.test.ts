import { describe, expect, it } from "vitest";
import {
  emptyPulseSnapshot,
  formatPulseCount,
  normalizePulsePlatform,
  pulsePublicKeys,
  pulseSnapshotContainsPrivateData,
  pulseSnapshotFromFacts,
  type PulseActionFact,
} from "@/lib/pulse";
import { PULSE_ACTION_GROUP_BY, PULSE_AGENT_SELECT } from "@/lib/pulse-query";

const PRIVATE = {
  summary: "SECRET_SUMMARY_follow_up_with_Jane",
  url: "https://private.example/receipt/abc",
  objectName: "Private Object Name",
  agentName: "Custom User Bot Name",
  workspace: "Secret Workspace",
  email: "owner@secret.example",
  platform: "My Custom Bot 123",
};

function facts(count: number, overrides: Partial<PulseActionFact> = {}): PulseActionFact[] {
  return Array.from({ length: count }, () => ({
    category: "communication",
    status: "completed",
    platform: "Claude Code",
    ...overrides,
  }));
}

describe("pulse privacy and aggregation", () => {
  it("normalizes only known platform families and buckets everything else as other", () => {
    expect(normalizePulsePlatform("Grok Bot")).toBe("grok-bot");
    expect(normalizePulsePlatform("grokbot")).toBe("grok-bot");
    expect(normalizePulsePlatform("Claude")).toBe("claude-code");
    expect(normalizePulsePlatform("Grok Build (formerly Cursor)")).toBe("cursor");
    expect(normalizePulsePlatform("ChatGPT")).toBe("chatgpt");
    expect(normalizePulsePlatform(PRIVATE.platform)).toBe("other");
    expect(normalizePulsePlatform(PRIVATE.agentName)).toBe("other");
    expect(normalizePulsePlatform(null)).toBe("other");
  });

  it("returns an empty snapshot when there are no reported actions", () => {
    expect(pulseSnapshotFromFacts([])).toEqual(emptyPulseSnapshot());
    expect(pulseSnapshotFromFacts([{ category: "communication", status: "unknown", platform: "Claude Code" }]).source).toBe("empty");
  });

  it("publishes live percentages from a single reported action", () => {
    const snapshot = pulseSnapshotFromFacts(facts(1, { category: "code", status: "failed", platform: PRIVATE.platform }));
    expect(snapshot.source).toBe("live");
    expect(snapshot.totalActions).toBe(1);
    expect(snapshot.categories).toEqual([expect.objectContaining({ id: "code", sharePercent: 100, failedPercent: 100 })]);
    expect(snapshot.platforms).toEqual([expect.objectContaining({ id: "other", label: "Other agents" })]);
    expect(pulseSnapshotContainsPrivateData(snapshot, Object.values(PRIVATE))).toBe(false);
  });

  it("publishes live percentages only from safe enum fields", () => {
    const liveFacts: PulseActionFact[] = [
      ...facts(300, { category: "communication", status: "completed", platform: "Claude Code" }),
      ...facts(120, { category: "code", status: "completed", platform: "Codex" }),
      ...facts(50, { category: "code", status: "failed", platform: "Codex" }),
      ...facts(40, { category: "deployment", status: "pending", platform: PRIVATE.platform }),
      ...facts(20, { category: "calendar", status: "completed", platform: "Grok Bot" }),
    ];
    const snapshot = pulseSnapshotFromFacts(liveFacts);
    expect(snapshot.source).toBe("live");
    expect(snapshot.totalActions).toBe(530);
    expect(snapshot.categories[0]).toMatchObject({ id: "communication", label: "Communication", rank: 1 });
    expect(snapshot.categories.find(row => row.id === "code")?.failedPercent).toBeGreaterThan(0);
    expect(snapshot.categories.find(row => row.id === "deployment")?.pendingPercent).toBe(100);
    expect(snapshot.platforms.map(row => row.label)).toEqual(expect.arrayContaining(["Claude Code", "Codex", "Other agents"]));
    expect(snapshot.platforms.some(row => row.label === "Grok Bot")).toBe(true);
    expect(pulseSnapshotContainsPrivateData(snapshot, Object.values(PRIVATE))).toBe(false);
    expect(JSON.stringify(snapshot)).not.toContain("workspaceId");
    expect(formatPulseCount(1240)).toBe("1,240");
  });

  it.each([
    "X", "Twitter", "  X (formerly\tTwitter) ", "Twitter/X", "X/Twitter", " X.COM ", "twitter.com",
    "Buffer", "Threads", "Threads.net", "threads.com", "Substack", "  Substack\t NOTES  ", "LinkedIn", "linkedin.com",
    "Reddit", "YouTube", "Instagram", "TikTok", "Bluesky", "Mastodon", "Typefully", "Hypefury",
    "bsky", "bsky.app",
  ])("counts fallback %s reports as social", (system) => {
    const snapshot = pulseSnapshotFromFacts(facts(2, { system }));
    expect(snapshot).toMatchObject({ totalActions: 2, categories: [{ id: "social", label: "Social media", sharePercent: 100 }] });
  });

  it.each([
    "Gmail", "Slack", "iMessage", "Resend", "Outlook", "WhatsApp", "Discord", "Teams",
    "Twitter alerts to Slack", "x.com.example", "my bsky.app integration", "Unknown platform", undefined,
  ])("keeps %s reports under communication", (system) => {
    const snapshot = pulseSnapshotFromFacts(facts(1, { system }));
    expect(snapshot.categories).toEqual([expect.objectContaining({ id: "communication" })]);
  });

  it.each([
    "direct_message", " DM ", "private_message", "Direct-Message", " Private\tMessage ",
    "directMessage", "direct messages", "private messages", "dms",
  ])(
    "keeps LinkedIn messages under communication when objectType is %s",
    (objectType) => {
      const snapshot = pulseSnapshotFromFacts(facts(1, { system: "LinkedIn", objectType }));
      expect(snapshot.categories).toEqual([expect.objectContaining({ id: "communication" })]);
    },
  );

  it.each(["email", " EMAILS ", "newsletter"])(
    "keeps Substack reports under communication when objectType is %s",
    (objectType) => {
      const snapshot = pulseSnapshotFromFacts(facts(1, { system: "Substack", objectType }));
      expect(snapshot.categories).toEqual([expect.objectContaining({ id: "communication" })]);
    },
  );

  it.each([null, "post", "message", "direct_message_settings", "newsletter_post"])(
    "keeps the social fallback when objectType is %s",
    (objectType) => {
      const snapshot = pulseSnapshotFromFacts(facts(1, { system: "Twitter/X", objectType }));
      expect(snapshot.categories).toEqual([expect.objectContaining({ id: "social" })]);
    },
  );

  it("honors native categories even when the system suggests a different category", () => {
    const snapshot = pulseSnapshotFromFacts([
      ...facts(1, { category: "social", system: "LinkedIn", objectType: "dm" }),
      ...facts(1, { category: "task", system: "Threads" }),
    ]);
    expect(snapshot.categories.map(row => row.id)).toEqual(["social", "task"]);
  });

  it("maps unknown categories to other and never copies raw user text into labels", () => {
    const snapshot = pulseSnapshotFromFacts(facts(3, { category: PRIVATE.summary, platform: PRIVATE.agentName }));
    expect(snapshot.source).toBe("live");
    expect(snapshot.categories).toEqual([expect.objectContaining({ id: "other", label: "Other" })]);
    expect(snapshot.platforms).toEqual([expect.objectContaining({ id: "other", label: "Other agents" })]);
    expect(pulseSnapshotContainsPrivateData(snapshot, [PRIVATE.summary, PRIVATE.agentName])).toBe(false);
  });

  it("keeps the public payload on an allowlist of aggregate fields", () => {
    const keys = pulsePublicKeys();
    const snapshot = pulseSnapshotFromFacts(facts(2));
    expect(Object.keys(snapshot).sort()).toEqual([...keys.snapshot].sort());
    for (const row of [...snapshot.categories, ...snapshot.platforms]) {
      for (const key of Object.keys(row)) expect(keys.row).toContain(key);
      for (const field of keys.privateFields) expect(row).not.toHaveProperty(field);
    }
    expect(PULSE_ACTION_GROUP_BY).toEqual(["category", "status", "agentId", "system", "objectType"]);
    expect(PULSE_AGENT_SELECT).toEqual({ id: true, platform: true });
    expect(JSON.stringify(PULSE_AGENT_SELECT)).not.toMatch(/name|displayName|description/);
    expect(JSON.stringify(PULSE_ACTION_GROUP_BY)).not.toMatch(/summary|url|workspaceId|agentName/);
  });
});
