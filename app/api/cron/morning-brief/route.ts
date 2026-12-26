import { authorizeCronRequest } from "@/lib/cron-auth";
import { runMorningBriefCron } from "@/lib/morning-brief-cron";
import { workspaceJson } from "@/lib/workspace-http";

export const dynamic = "force-dynamic";

async function handle(request: Request) {
  const auth = authorizeCronRequest(request);
  if (!auth.ok) return workspaceJson({ error: auth.error }, auth.status);
  return workspaceJson(await runMorningBriefCron());
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
