import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

export function cronSecretConfigured(environment: NodeJS.ProcessEnv = process.env) {
  return Boolean(environment.CRON_SECRET);
}

export function authorizeCronRequest(request: Request, environment: NodeJS.ProcessEnv = process.env) {
  const secret = environment.CRON_SECRET;
  if (!secret) return { ok: false as const, status: 503 as const, error: "Cron is not configured." };
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  const matched = timingSafeEqual(digest(token), digest(secret));
  if (!token || !matched) return { ok: false as const, status: 401 as const, error: "Unauthorized" };
  return { ok: true as const };
}
