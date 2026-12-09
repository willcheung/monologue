import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

describe("monologue skill key alias", () => {
  it("keeps monologue as a complete alias of monologue-feed", async () => {
    const canonical = await readFile("skills/monologue-feed/SKILL.md", "utf8");
    const alias = await readFile("skills/monologue/SKILL.md", "utf8");
    expect(canonical.startsWith("---\nname: monologue-feed\n")).toBe(true);
    expect(alias.startsWith("---\nname: monologue\n")).toBe(true);
    expect(alias.replace("name: monologue\n", "name: monologue-feed\n")).toBe(canonical);
    expect(canonical).toContain("save the complete skill directory as `monologue-feed`");
    expect(canonical).toContain("An existing directory named `monologue` is the same skill");
    expect(canonical).toContain("/mcp");
    expect(canonical).toContain("/api/actions");
    expect(await readFile("skills/monologue/scripts/report-action.py")).toEqual(await readFile("skills/monologue-feed/scripts/report-action.py"));
  });
});
