import { isCloudMode } from "./runtime";

export const INCLUDED_AGENTS = 3;
export const INCLUDED_WORKSPACES = 2;
export const EXTRA_AGENT_CENTS = 200;

export function billingEnabled() {
  return isCloudMode() && process.env.MONOLOGUE_BILLING_ENABLED === "1";
}

export function monthlyPrice(quantity: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(quantity * EXTRA_AGENT_CENTS / 100);
}
