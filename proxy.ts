import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  SIGNUP_ATTRIBUTION_COOKIE,
  SIGNUP_ATTRIBUTION_MAX_AGE,
  encodeSignupTouch,
  landingDecision,
} from "@/lib/signup-attribution";

export function proxy(request: NextRequest) {
  const decision = landingDecision({
    method: request.method,
    url: request.url,
    referrer: request.headers.get("referer"),
    cookieHeader: request.headers.get("cookie"),
    fetchDest: request.headers.get("sec-fetch-dest"),
    fetchMode: request.headers.get("sec-fetch-mode"),
    purpose: request.headers.get("purpose") ?? request.headers.get("sec-purpose"),
    prefetch: request.headers.has("next-router-prefetch") || request.headers.has("next-router-segment-prefetch"),
    rsc: request.headers.has("rsc"),
  });
  if (!decision.touch) return NextResponse.next();
  const response = NextResponse.next();
  response.cookies.set({
    name: SIGNUP_ATTRIBUTION_COOKIE,
    value: encodeSignupTouch(decision.touch),
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: SIGNUP_ATTRIBUTION_MAX_AGE,
  });
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!api|mcp|oauth|_next/static|_next/image|.*\\..*).*)"],
};
