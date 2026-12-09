import { billingEnabled } from "@/lib/billing-config";
import { receiveStripeEvent } from "@/lib/stripe-billing";
import { WorkspaceError } from "@/lib/workspace-access";
import { workspaceJson } from "@/lib/workspace-http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!billingEnabled()) return workspaceJson({ error: "Billing is unavailable." }, 404);
  const signature = request.headers.get("stripe-signature");
  if (!signature) return workspaceJson({ error: "Stripe signature is required." }, 400);
  try {
    await receiveStripeEvent(await request.text(), signature);
    return workspaceJson({ received: true });
  } catch (error) {
    if (error instanceof WorkspaceError && error.status === 400) {
      return workspaceJson({ error: error.message }, 400);
    }
    console.error("Stripe webhook could not be reconciled");
    return workspaceJson({ error: "Stripe event could not be processed." }, 503);
  }
}
