import { describe, expect, it } from "vitest";
import { GET as getLlmsTxt } from "@/app/llms.txt/route";
import { GET as getLlmsFullTxt } from "@/app/llms-full.txt/route";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { CATEGORIES, STATUSES } from "@/lib/constants";
import { PUBLIC_SITE_URL } from "@/lib/distribution-content";
import { LLMS_TXT_CONTENT_TYPE } from "@/lib/llms-txt";
import { MCP_URL } from "@/lib/setup-prompt";

const requiredLinks = [
  MCP_URL,
  `${PUBLIC_SITE_URL}/developers?ref=llms`,
  `${PUBLIC_SITE_URL}/agent-setup/SKILL.md`,
  `${PUBLIC_SITE_URL}/pricing?ref=llms`,
  `${PUBLIC_SITE_URL}/integrations/claude-code?ref=llms`,
  `${PUBLIC_SITE_URL}/integrations/codex?ref=llms`,
  `${PUBLIC_SITE_URL}/integrations/cursor?ref=llms`,
  `${PUBLIC_SITE_URL}/llms-full.txt`,
];

const overclaim = /\b(Monologue (verifies|proves|blocks|secures)|live-monitors|live monitoring|independently verified)\b/i;

describe("llms.txt discovery files", () => {
  it("serves a concise llms.txt index with the required links and quickstart", async () => {
    const response = getLlmsTxt();
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(LLMS_TXT_CONTENT_TYPE);
    expect(body.startsWith("# Monologue Agent Feed\n")).toBe(true);
    expect(body).toContain("> Monologue is one private feed where people see what their AI agents reported through MCP or REST.");
    expect(body).toContain("self-reported");
    for (const link of requiredLinks) expect(body).toContain(link);
    expect(body).toContain("actions:read actions:write");
    expect(body).toContain(`curl -X POST ${PUBLIC_SITE_URL}/api/actions`);
    expect(body).toContain('Authorization: Bearer <key>');
    expect(body).toContain("POST");
    expect(body).not.toMatch(overclaim);
  });

  it("serves the full developer reference with schema enums, tools, and auth", async () => {
    const response = getLlmsFullTxt();
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(LLMS_TXT_CONTENT_TYPE);
    expect(body).toContain(MCP_URL);
    expect(body).toContain(`${PUBLIC_SITE_URL}/api/actions`);
    expect(body).toContain("OAuth MCP");
    expect(body).toContain("Authorization: Bearer <key>");
    expect(body).toContain("actions:read");
    expect(body).toContain("actions:write");
    expect(body).toContain("report_action");
    expect(body).toContain("read_timeline");
    expect(body).toContain("externalId");
    expect(body).toContain("duplicate");
    expect(body).toContain("self-reported");
    expect(body).toContain("grokBotName");
    expect(body).toContain("nextCursor");
    expect(body).toContain("attention");
    expect(body).toContain("resolvesExternalId");
    expect(body).toContain("triageState");
    expect(body).toContain("needs_you");
    expect(body).toContain("`open`");
    for (const category of CATEGORIES) expect(body).toContain(category);
    for (const status of STATUSES) expect(body).toContain(status);
    expect(body).not.toMatch(overclaim);
  });

  it("documents REST POST fields without advertising MCP-only grokBotName", async () => {
    const body = await getLlmsFullTxt().text();
    const restPost = body.slice(body.indexOf("### POST "), body.indexOf("### GET "));
    const restGet = body.slice(body.indexOf("### GET "), body.indexOf("## Categories and statuses"));
    const reportAction = body.slice(body.indexOf("### report_action"), body.indexOf("### read_timeline"));
    const readTimeline = body.slice(body.indexOf("### read_timeline"), body.indexOf("## REST API"));

    expect(reportAction).toContain("`attention`");
    expect(reportAction).toContain("`resolvesExternalId`");
    expect(reportAction).toContain("`grokBotName`");
    expect(readTimeline).toContain("`open`");
    expect(readTimeline).toContain("`attention`");
    expect(readTimeline).toContain("`triageState`");
    expect(restPost).toContain("`attention`");
    expect(restPost).toContain("`resolvesExternalId`");
    expect(restPost).not.toContain("Optional fields match the MCP");
    expect(restPost).not.toContain("grokBotName");
    expect(restGet).toContain("`open`");
    expect(reportAction).toContain("MCP-only");
    expect(reportAction).toContain("returns `400` for `grokBotName`");
  });

  it("keeps both files in sync with the valid action categories and statuses", async () => {
    const short = await getLlmsTxt().text();
    const full = await getLlmsFullTxt().text();
    for (const category of CATEGORIES) {
      expect(full).toContain(`\`${category}\``);
    }
    for (const status of STATUSES) {
      expect(full).toContain(`\`${status}\``);
    }
    expect(full).toContain(CATEGORIES.join(", "));
    expect(full).toContain(STATUSES.join(", "));
    expect(short).toContain(`${PUBLIC_SITE_URL}/llms-full.txt`);
  });

  it("allows crawlers to fetch the discovery files and lists them in the sitemap", () => {
    const rules = robots().rules;
    const allow = Array.isArray(rules) ? rules.flatMap(rule => rule.allow ?? []) : [rules.allow ?? []].flat();
    const disallow = Array.isArray(rules) ? rules.flatMap(rule => rule.disallow ?? []) : [rules.disallow ?? []].flat();
    expect(allow).toEqual(expect.arrayContaining(["/llms.txt", "/llms-full.txt"]));
    expect(disallow).not.toContain("/llms.txt");
    expect(disallow).not.toContain("/llms-full.txt");
    const urls = sitemap().map(({ url }) => url);
    expect(urls).toContain(`${PUBLIC_SITE_URL}/llms.txt`);
    expect(urls).toContain(`${PUBLIC_SITE_URL}/llms-full.txt`);
  });
});
