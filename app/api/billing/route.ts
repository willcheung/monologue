import { z } from "zod";
import { billingEnabled } from "@/lib/billing-config";
import {
  quoteUpgrade, refreshBilling, retryInvoice, saveCardUpdate, setCancellation,
  startCardUpdate, startSubscription, upgradeQuantity,
} from "@/lib/stripe-billing";
import { getWorkspaceContext } from "@/lib/workspace";
import { requireSameOrigin, workspaceFailure, workspaceJson } from "@/lib/workspace-http";
import { WorkspaceError } from "@/lib/workspace-access";

const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("subscribe"), quantity: z.number().int().positive() }),
  z.strictObject({ action: z.enum(["cancel", "resume", "refresh", "card", "retry", "quote"]) }),
  z.strictObject({ action: z.literal("save-card"), setupId: z.string().regex(/^seti_[a-zA-Z0-9]+$/).max(200) }),
  z.strictObject({ action: z.literal("upgrade"), quantity: z.number().int().positive(), at: z.number().int().positive(), amount: z.number().int().nonnegative() }),
]);

export async function POST(request: Request) {
  if (!billingEnabled()) return workspaceJson({ error: "Billing is unavailable." }, 404);
  try {
    requireSameOrigin(request);
    const context = await getWorkspaceContext();
    if (!context?.user) return workspaceJson({ error: "Sign in to manage your subscription." }, 401);
    // Billing belongs to the signed-in user, never to a workspace selected by a member.
    const user = context.user;
    const parsed = command.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return workspaceJson({ error: "Choose a valid billing action." }, 400);
    const data = parsed.data;
    switch (data.action) {
      case "subscribe": return workspaceJson(await startSubscription(user, data.quantity));
      case "refresh": return workspaceJson(await refreshBilling(user.id));
      case "cancel":
      case "resume":
        await setCancellation(user.id, data.action === "cancel");
        return workspaceJson({ success: true });
      case "card": return workspaceJson(await startCardUpdate(user.id));
      case "save-card":
        await saveCardUpdate(user.id, data.setupId);
        return workspaceJson({ success: true });
      case "quote": return workspaceJson(await quoteUpgrade(user.id));
      case "upgrade": return workspaceJson(await upgradeQuantity(user.id, data.quantity, data.at, data.amount));
      case "retry": return workspaceJson(await retryInvoice(user.id));
    }
  } catch (error) {
    if (error instanceof WorkspaceError) return workspaceFailure(error);
    // Stripe exceptions can contain client secrets and payment information.
    console.error("Stripe billing request failed");
    return workspaceJson({ error: "Billing is temporarily unavailable. Please try again." }, 503);
  }
}
