import { isCloudMode } from "./runtime";

export const INCLUDED_AGENTS = 3;
export const INCLUDED_WORKSPACES = 2;
export const EXTRA_AGENT_CENTS = 200;

export function billingEnabled() {
  return isCloudMode() && process.env.MONOLOGUE_BILLING_ENABLED === "1";
}

export type SubscriptionPlan = "Free" | "Plus";

export function subscriptionPlan(status?: string): SubscriptionPlan {
  return status && ["active", "past_due", "unpaid"].includes(status) ? "Plus" : "Free";
}

export function monthlyPrice(quantity: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(quantity * EXTRA_AGENT_CENTS / 100);
}
