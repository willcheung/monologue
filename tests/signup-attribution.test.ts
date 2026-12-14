import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { proxy, config } from "../proxy";
import {
  SIGNUP_ATTRIBUTION_COOKIE,
  attributionFromCookieHeader,
  cookieHeaderFromAuthContext,
  encodeSignupTouch,
  landingDecision,
  resolveLanding,
  type LandingRequest,
} from "@/lib/signup-attribution";

const landing = (url: string, referrer: string | null = null) => resolveLanding(new URL(url), referrer);

function request(url: string, headers: Record<string, string> = {}): LandingRequest {
  return {
    method: "GET",
    url,
    referrer: headers.referer ?? null,
    cookieHeader: headers.cookie ?? null,
    fetchDest: headers["sec-fetch-dest"] ?? "document",
    fetchMode: headers["sec-fetch-mode"] ?? "navigate",
    purpose: headers.purpose ?? null,
    prefetch: headers.prefetch === "1",
    rsc: headers.rsc === "1",
  };
}

describe("signup landing attribution", () => {
  it("prefers utm parameters, then ref, then a known referrer host", () => {
    expect(landing("https://www.monologue.events/?utm_source=reddit&ref=hn")).toMatchObject({ source: "reddit", medium: null });
    expect(landing("https://www.monologue.events/?utm_source=%40%40%40&ref=reddit")).toMatchObject({ source: "reddit", medium: "referral" });
    expect(landing("https://www.monologue.events/?utm_source=twitter&utm_medium=social&utm_campaign=launch%20week", "https://t.co/abc123")).toEqual({
      source: "x",
      medium: "social",
      campaign: "launch-week",
      referrerHost: "t.co",
    });
    expect(landing("https://monologue.events/?ref=hn", "https://www.reddit.com/r/sideproject/comments/abc?secret=1")).toEqual({
      source: "hackernews",
      medium: "referral",
      campaign: null,
      referrerHost: "reddit.com",
    });
    expect(landing("https://monologue.events/", "https://old.reddit.com/r/sideproject/comments/abc")).toMatchObject({ source: "reddit", referrerHost: "old.reddit.com" });
    expect(landing("https://monologue.events/", "https://news.ycombinator.com/item?id=1")).toMatchObject({ source: "hackernews", referrerHost: "news.ycombinator.com" });
    expect(landing("https://monologue.events/", "https://www.producthunt.com/posts/monologue")).toMatchObject({ source: "producthunt", referrerHost: "producthunt.com" });
    expect(landing("https://monologue.events/", "https://x.com/someone/status/1")).toMatchObject({ source: "x", referrerHost: "x.com" });
    expect(landing("https://monologue.events/", "https://mobile.twitter.com/someone/status/1")).toMatchObject({ source: "x", referrerHost: "mobile.twitter.com" });
  });

  it("records in-product share cards as share and keeps the card kind on campaign", () => {
    expect(landing("https://www.monologue.events/integrations?ref=share&utm_content=activity", "https://x.com/someone/status/1")).toEqual({
      source: "share",
      medium: "referral",
      campaign: "activity",
      referrerHost: "x.com",
    });
    expect(landing("https://www.monologue.events/integrations?utm_source=Share&utm_content=recap")).toEqual({
      source: "share",
      medium: null,
      campaign: "recap",
      referrerHost: null,
    });
    expect(landing("https://www.monologue.events/integrations?ref=share&utm_content=profile&utm_campaign=launch")).toMatchObject({
      source: "share",
      campaign: "launch",
    });
    expect(landing("https://www.monologue.events/?utm_source=reddit&ref=share&utm_content=activity")).toMatchObject({
      source: "reddit",
      campaign: null,
    });
    const touch = landing("https://www.monologue.events/integrations?ref=share&utm_content=profile");
    expect(attributionFromCookieHeader(`${SIGNUP_ATTRIBUTION_COOKIE}=${encodeSignupTouch(touch)}`)).toEqual(touch);
  });

  it("keeps only the referrer host for an untagged external visit", () => {
    const touch = landing("https://monologue.events/sign-in", "https://news.example.com/user/private?token=secret");
    expect(touch).toEqual({ source: "news.example.com", medium: "referral", campaign: null, referrerHost: "news.example.com" });
    expect(JSON.stringify(touch)).not.toContain("private");
    expect(JSON.stringify(touch)).not.toContain("secret");
  });

  it("records direct when there is no campaign and no external referrer", () => {
    expect(landing("https://www.monologue.events/")).toEqual({ source: "direct", medium: "none", campaign: null, referrerHost: null });
    expect(landing("https://www.monologue.events/sign-in", "https://monologue.events/?ref=reddit")).toMatchObject({ source: "direct" });
    expect(landing("https://monologue.events/settings/keys", "https://accounts.google.com/o/oauth2/v2/auth?user=hidden")).toMatchObject({ source: "direct" });
    expect(JSON.stringify(landing("https://monologue.events/", "https://accounts.google.com/o/oauth2/v2/auth?user=hidden"))).not.toContain("hidden");
  });

  it("records unknown when a tag is present but unreadable and no referrer remains", () => {
    expect(landing("https://monologue.events/?utm_source=person%40example.test&utm_campaign=launch")).toMatchObject({
      source: "unknown",
      campaign: "launch",
    });
  });

  it("keeps the first visit and ignores prefetch or non-page requests", () => {
    const first = landingDecision(request("https://monologue.events/"));
    expect(first.touch?.source).toBe("direct");
    const cookie = `${SIGNUP_ATTRIBUTION_COOKIE}=${encodeSignupTouch(first.touch!)}`;
    expect(landingDecision(request("https://monologue.events/?ref=reddit", { cookie })).touch).toBeNull();
    expect(attributionFromCookieHeader(cookie)?.source).toBe("direct");
    expect(landingDecision(request("https://monologue.events/?ref=reddit", { purpose: "prefetch" })).touch).toBeNull();
    expect(landingDecision(request("https://monologue.events/?ref=reddit", { rsc: "1", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" })).touch).toBeNull();
    expect(landingDecision(request("https://monologue.events/api/auth/callback/google", { referer: "https://accounts.google.com/" })).touch).toBeNull();
    expect(landingDecision(request("https://monologue.events/?ref=Show%20HN")).touch).toMatchObject({ source: "hackernews", medium: "referral" });
  });

  it("reads the attribution cookie from the auth callback", () => {
    const value = encodeSignupTouch({ source: "reddit", medium: "referral", campaign: null, referrerHost: "reddit.com" });
    const cookie = `other=1; ${SIGNUP_ATTRIBUTION_COOKIE}=${value}`;
    expect(cookieHeaderFromAuthContext({ request: new Request("https://monologue.events/api/auth/callback/google", { headers: { cookie } }) })).toBe(cookie);
    expect(attributionFromCookieHeader(cookie)).toEqual({ source: "reddit", medium: "referral", campaign: null, referrerHost: "reddit.com" });
  });
});

describe("attribution proxy", () => {
  it("sets a first-party cookie on the first document visit and leaves a later visit unchanged", () => {
    const response = proxy(new NextRequest("https://www.monologue.events/?ref=reddit", {
      headers: { referer: "https://www.reddit.com/r/sideproject/comments/abc?secret=1", "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" },
    }));
    const setCookie = response.headers.getSetCookie().join("\n");
    expect(setCookie).toContain(`${SIGNUP_ATTRIBUTION_COOKIE}=`);
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=lax");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("Path=/");
    expect(setCookie).not.toContain("Domain=");
    expect(setCookie).not.toContain("sideproject");
    expect(setCookie).not.toContain("secret");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const cookie = response.cookies.get(SIGNUP_ATTRIBUTION_COOKIE)?.value;
    expect(attributionFromCookieHeader(`${SIGNUP_ATTRIBUTION_COOKIE}=${cookie}`)?.source).toBe("reddit");

    const again = proxy(new NextRequest("https://www.monologue.events/?utm_source=producthunt", {
      headers: { cookie: `${SIGNUP_ATTRIBUTION_COOKIE}=${cookie}`, "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" },
    }));
    expect(again.headers.getSetCookie().join("\n")).not.toContain(SIGNUP_ATTRIBUTION_COOKIE);
    expect(again.headers.get("cache-control")).toBeNull();
  });

  it("omits Secure on an http origin and skips the matcher for agent and static paths", async () => {
    const local = proxy(new NextRequest("http://localhost:3000/?ref=x", {
      headers: { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate" },
    }));
    expect(local.headers.getSetCookie().join("\n")).not.toContain("Secure");
    const { unstable_doesMiddlewareMatch } = await import("next/experimental/testing/server");
    expect(unstable_doesMiddlewareMatch({ config, url: "/" })).toBe(true);
    expect(unstable_doesMiddlewareMatch({ config, url: "/sign-in?ref=reddit" })).toBe(true);
    expect(unstable_doesMiddlewareMatch({ config, url: "/api/auth/callback/google" })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: "/mcp" })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: "/oauth/token" })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: "/_next/static/chunk.js" })).toBe(false);
    expect(unstable_doesMiddlewareMatch({ config, url: "/favicon.ico" })).toBe(false);
  });
});
