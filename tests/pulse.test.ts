import { describe, expect, it } from "vitest";
import {
  PULSE_MIN_ACTIONS,
  PULSE_MIN_WORKSPACES,
  PULSE_MIN_WORKSPACES_PER_ROW,
  normalizePulsePlatform,
  pulsePublicKeys,
  pulseSnapshotContainsPrivateData,
  pulseSnapshotFromFacts,
  samplePulseSnapshot,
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
  return Array.from({ length: count }, (_, index) => ({
    category: "communication",
    status: "completed",
    workspaceId: `ws-${index % PULSE_MIN_WORKSPACES}`,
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

  it("falls back to a labeled sample snapshot below the anonymity threshold", () => {
    const snapshot = pulseSnapshotFromFacts(facts(PULSE_MIN_ACTIONS - 1));
    expect(snapshot.source).toBe("sample");
    expect(snapshot).toEqual(samplePulseSnapshot());
    expect(pulseSnapshotFromFacts(facts(20, { workspaceId: "only-one" })).source).toBe("sample");
  });

  it("publishes live percentages only from safe enum fields after the threshold", () => {
    const liveFacts: PulseActionFact[] = [
      ...facts(300, { category: "communication", status: "completed", platform: "Claude Code" }),
      ...facts(120, { category: "code", status: "completed", platform: "Codex" }),
      ...facts(50, { category: "code", status: "failed", platform: "Codex" }),
      ...facts(40, { category: "deployment", status: "pending", platform: PRIVATE.platform }),
      ...facts(20, { category: "calendar", status: "completed", platform: "Grok Bot" }),
    ];
    expect(liveFacts.length).toBeGreaterThanOrEqual(PULSE_MIN_ACTIONS);
    const snapshot = pulseSnapshotFromFacts(liveFacts);
    expect(snapshot.source).toBe("live");
    expect(snapshot.categories[0]).toMatchObject({ id: "communication", label: "Communication", rank: 1 });
    expect(snapshot.categories.find(row => row.id === "code")?.failedPercent).toBeGreaterThan(0);
    expect(snapshot.platforms.map(row => row.label)).toEqual(expect.arrayContaining(["Claude Code", "Codex", "Other agents"]));
    expect(snapshot.platforms.some(row => row.label === "Grok Bot")).toBe(true);
    expect(pulseSnapshotContainsPrivateData(snapshot, Object.values(PRIVATE))).toBe(false);
    expect(JSON.stringify(snapshot)).not.toMatch(/ws-\d+/);
    expect(JSON.stringify(snapshot)).not.toContain("workspaceId");
  });

  it("omits rare categories and platforms that appear in too few workspaces", () => {
    const liveFacts: PulseActionFact[] = [
      ...facts(480, { category: "communication", platform: "Claude Code" }),
      ...Array.from({ length: 20 }, (_, index) => ({
        category: "finance",
        status: "completed",
        workspaceId: `rare-${index % (PULSE_MIN_WORKSPACES_PER_ROW - 1)}`,
        platform: "Instinct",
      })),
    ];
    const snapshot = pulseSnapshotFromFacts(liveFacts);
    expect(snapshot.source).toBe("live");
    expect(snapshot.categories.map(row => row.id)).toEqual(["communication"]);
    expect(snapshot.platforms.map(row => row.id)).toEqual(["claude-code"]);
  });

  it("maps unknown categories to other and never copies raw user text into labels", () => {
    const liveFacts = facts(PULSE_MIN_ACTIONS, { category: PRIVATE.summary, platform: PRIVATE.agentName });
    const snapshot = pulseSnapshotFromFacts(liveFacts);
    expect(snapshot.source).toBe("live");
    expect(snapshot.categories).toEqual([expect.objectContaining({ id: "other", label: "Other" })]);
    expect(snapshot.platforms).toEqual([expect.objectContaining({ id: "other", label: "Other agents" })]);
    expect(pulseSnapshotContainsPrivateData(snapshot, [PRIVATE.summary, PRIVATE.agentName])).toBe(false);
  });

  it("keeps sample rankings sorted by share", () => {
    const snapshot = samplePulseSnapshot();
    const shares = snapshot.categories.map(row => row.sharePercent);
    expect(shares).toEqual([...shares].sort((left, right) => right - left));
    expect(snapshot.categories.map(row => row.rank)).toEqual(snapshot.categories.map((_, index) => index + 1));
    expect(snapshot.categories.find(row => row.id === "other")?.rank).toBe(7);
  });

  it("keeps the public payload on an allowlist of aggregate fields", () => {
    const keys = pulsePublicKeys();
    const snapshot = samplePulseSnapshot();
    expect(Object.keys(snapshot).sort()).toEqual([...keys.snapshot].sort());
    for (const row of [...snapshot.categories, ...snapshot.platforms]) {
      for (const key of Object.keys(row)) expect(keys.row).toContain(key);
      for (const field of keys.privateFields) expect(row).not.toHaveProperty(field);
    }
    expect(PULSE_ACTION_GROUP_BY).toEqual(["category", "status", "workspaceId", "agentId"]);
    expect(PULSE_AGENT_SELECT).toEqual({ id: true, platform: true });
    expect(JSON.stringify(PULSE_AGENT_SELECT)).not.toMatch(/name|displayName|description/);
  });
});
