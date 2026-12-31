import { describe, expect, it } from "vitest";
import { agentNamesMatch, normalizeAgentName, platformsCompatible } from "@/lib/agent-names";

describe("agent identity names", () => {
  it("normalizes trimmed, spaced, and differently cased names", () => {
    expect(normalizeAgentName("  Monologue CEO  ")).toBe("monologue ceo");
    expect(agentNamesMatch("Monologue CEO", " monologue   ceo ")).toBe(true);
    expect(agentNamesMatch("Monologue CEO", "Research Desk")).toBe(false);
  });

  it("treats a missing platform as compatible and compares known platforms case-insensitively", () => {
    expect(platformsCompatible(null, "Codex")).toBe(true);
    expect(platformsCompatible("Codex", null)).toBe(true);
    expect(platformsCompatible("Codex", "codex")).toBe(true);
    expect(platformsCompatible("Codex", "Claude Code")).toBe(false);
    expect(platformsCompatible("Codex", null, "none")).toBe(false);
    expect(platformsCompatible(null, null, "none")).toBe(true);
  });
});
