import "server-only";
import { randomUUID } from "node:crypto";
import type { BillingAccount } from "@prisma/client";
import Stripe from "stripe";
import { billingUsage, paidQuantity } from "./billing-access";
import { EXTRA_AGENT_CENTS } from "./billing-config";
import { db } from "./db";
import { WorkspaceError } from "./workspace-access";

const expand = ["latest_invoice.confirmation_secret", "default_payment_method"];
const terminal = new Set(["free", "canceled", "incomplete_expired"]);

export function billingKeys() {
  const secret = process.env.STRIPE_SECRET_KEY;
  const publishable = process.env.STRIPE_PUBLISHABLE_KEY;
  const price = process.env.STRIPE_AGENT_PRICE_ID;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !publishable || !price || !webhookSecret) return null;
  const mode = secret.split("_")[1];
  if (!["test", "live"].includes(mode) || !publishable.startsWith(`pk_${mode}_`)) return null;
  return { secret, publishable, price, webhookSecret };
}

function stripeClient() {
  const keys = billingKeys();
  if (!keys) throw new WorkspaceError("Billing is not available right now.", 503);
  return { stripe: new Stripe(keys.secret, { maxNetworkRetries: 1, timeout: 10_000 }), price: keys.price, webhookSecret: keys.webhookSecret };
}

function objectId(value: string | { id: string } | null | undefined) {
  return typeof value === "string" ? value : value?.id;
}

function lineItem(subscription: Stripe.Subscription, price: string) {
  const [item] = subscription.items.data;
  if (subscription.items.data.length !== 1 || item.price.id !== price ||
    item.price.unit_amount !== EXTRA_AGENT_CENTS || item.price.currency !== "usd" ||
    item.price.recurring?.interval !== "month" || item.price.recurring.interval_count !== 1 ||
    item.price.recurring.usage_type !== "licensed") {
    throw new WorkspaceError("The subscription price is unavailable. Please contact support.", 409);
  }
  return item;
}

function latestInvoice(subscription: Stripe.Subscription) {
  return typeof subscription.latest_invoice === "object" ? subscription.latest_invoice : null;
}

function paymentSecret(subscription: Stripe.Subscription) {
  return latestInvoice(subscription)?.confirmation_secret?.client_secret ?? null;
}

function ownsSubscription(account: BillingAccount, subscription: Stripe.Subscription) {
  return objectId(subscription.customer) === account.stripeCustomerId &&
    (account.stripeSubscriptionId === subscription.id ||
      (!account.stripeSubscriptionId && Boolean(account.attemptId) && subscription.metadata.monologueAttempt === account.attemptId));
}

// Fetch current Stripe state for each delivery and use a local revision check to
// prevent older, concurrent reads from overwriting a newer projection.
async function reconcile(stripe: Stripe, price: string, userId: string, subscriptionId: string) {
  for (let retry = 0; retry < 4; retry++) {
    const account = await db.billingAccount.findUniqueOrThrow({ where: { userId } });
    const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand });
    if (!ownsSubscription(account, sub)) return null;
    const item = lineItem(sub, price);
    const invoice = latestInvoice(sub);
    const pendingUpdate = Boolean(sub.pending_update);
    const isPaid = invoice?.status === "paid" && !pendingUpdate && sub.status === "active";
    const card = typeof sub.default_payment_method === "object" ? sub.default_payment_method?.card : null;
    const updated = await db.billingAccount.updateMany({
      where: { userId, revision: account.revision },
      data: {
        stripeSubscriptionId: sub.id,
        status: sub.status,
        cancelAtPeriodEnd: sub.cancel_at_period_end,
        cardLast4: card?.last4 ?? account.cardLast4,
        revision: { increment: 1 },
        ...(isPaid && { quantity: item.quantity ?? 0, paidThrough: new Date(item.current_period_end * 1000) }),
        ...(sub.status !== "incomplete" && { attemptId: null, attemptQuantity: null }),
      },
    });
    if (updated.count) return sub;
  }
  throw new WorkspaceError("Billing is updating. Please try again.", 409);
}

type BillingUser = { id: string; email: string };

async function accountFor(stripe: Stripe, user: BillingUser) {
  let account = await db.billingAccount.upsert({ where: { userId: user.id }, create: { userId: user.id }, update: {} });
  if (!account.stripeCustomerId) {
    const customer = await stripe.customers.create(
      { email: user.email, metadata: { monologueOwner: user.id } },
      { idempotencyKey: `monologue-customer-${user.id}` },
    );
    await db.billingAccount.updateMany({
      where: { userId: user.id, stripeCustomerId: null },
      data: { stripeCustomerId: customer.id, revision: { increment: 1 } },
    });
    account = await db.billingAccount.findUniqueOrThrow({ where: { userId: user.id } });
  }
  return account;
}

export async function billingView(userId: string) {
  const [account, usage] = await Promise.all([
    db.billingAccount.findUnique({ where: { userId } }), billingUsage(userId),
  ]);
  return {
    ...usage,
    status: account?.status ?? "free",
    paid: paidQuantity(account),
    paidThrough: account?.paidThrough?.toISOString() ?? null,
    billedQuantity: account?.quantity ?? 0,
    purchaseQuantity: account?.attemptQuantity ?? usage.quantity,
    cancelAtPeriodEnd: account?.cancelAtPeriodEnd ?? false,
    cardLast4: account?.cardLast4 ?? null,
  };
}

export async function refreshBilling(userId: string) {
  const account = await db.billingAccount.findUnique({ where: { userId } });
  if (account?.stripeSubscriptionId) {
    const { stripe, price } = stripeClient();
    await reconcile(stripe, price, userId, account.stripeSubscriptionId);
  }
  return billingView(userId);
}

export async function startSubscription(user: BillingUser, quantity: number) {
  const { stripe, price } = stripeClient();
  const tracked = await db.billingAccount.findUnique({ where: { userId: user.id } });
  if (!tracked?.stripeSubscriptionId && !tracked?.attemptId && quantity !== (await billingUsage(user.id)).quantity) {
    throw new WorkspaceError("Your agent total changed. Refresh to review the new price.", 409);
  }
  let account = await accountFor(stripe, user);
  if (account.stripeSubscriptionId) {
    const sub = await reconcile(stripe, price, user.id, account.stripeSubscriptionId);
    if (sub?.status === "incomplete") {
      const item = lineItem(sub, price);
      if (item.quantity !== quantity) throw new WorkspaceError("Your current payment is for a different total. Refresh Subscription.", 409);
      const clientSecret = paymentSecret(sub);
      if (!clientSecret) throw new WorkspaceError("Payment is still being prepared. Try again shortly.", 409);
      return { clientSecret };
    }
    account = await db.billingAccount.findUniqueOrThrow({ where: { userId: user.id } });
  }
  if (!terminal.has(account.status)) throw new WorkspaceError("You already have a subscription. Refresh Subscription.", 409);
  if (!account.attemptId) {
    const usage = await billingUsage(user.id);
    if (quantity !== usage.quantity) throw new WorkspaceError("Your agent total changed. Refresh to review the new price.", 409);
    await db.billingAccount.updateMany({
      where: { userId: user.id, revision: account.revision, attemptId: null },
      data: {
        attemptId: randomUUID(), attemptQuantity: quantity, stripeSubscriptionId: null,
        quantity: 0, paidThrough: null, cancelAtPeriodEnd: false, revision: { increment: 1 },
      },
    });
    account = await db.billingAccount.findUniqueOrThrow({ where: { userId: user.id } });
  }
  if (!account.stripeCustomerId || !account.attemptId || account.attemptQuantity !== quantity) {
    throw new WorkspaceError("Your payment is already being updated. Refresh Subscription.", 409);
  }

  const sub = await stripe.subscriptions.create({
    customer: account.stripeCustomerId,
    items: [{ price, quantity }],
    payment_behavior: "default_incomplete",
    payment_settings: { payment_method_types: ["card"], save_default_payment_method: "on_subscription" },
    metadata: { monologueAttempt: account.attemptId },
    expand,
  }, { idempotencyKey: `monologue-subscription-${account.attemptId}` });
  const current = await reconcile(stripe, price, user.id, sub.id);
  if (current?.status === "active") return { clientSecret: null };
  const clientSecret = current && paymentSecret(current);
  if (!clientSecret) throw new WorkspaceError("Payment is still being prepared. Try again shortly.", 409);
  return { clientSecret };
}

async function existingSubscription(userId: string) {
  const config = stripeClient();
  const account = await db.billingAccount.findUnique({ where: { userId } });
  const sub = account?.stripeSubscriptionId
    ? await reconcile(config.stripe, config.price, userId, account.stripeSubscriptionId)
    : null;
  if (!account?.stripeCustomerId || !sub || terminal.has(sub.status) || sub.status === "incomplete") {
    throw new WorkspaceError("There is no active subscription to update.", 409);
  }
  return { ...config, sub, customer: account.stripeCustomerId };
}

export async function setCancellation(userId: string, cancel: boolean) {
  const { stripe, sub, price } = await existingSubscription(userId);
  if (cancel && sub.pending_update) {
    const invoice = latestInvoice(sub);
    if (invoice?.status === "open" && invoice.id) await stripe.invoices.voidInvoice(invoice.id);
  }
  await stripe.subscriptions.update(sub.id, { cancel_at_period_end: cancel });
  await reconcile(stripe, price, userId, sub.id);
}

export async function startCardUpdate(userId: string) {
  const { stripe, customer, sub } = await existingSubscription(userId);
  const setup = await stripe.setupIntents.create({
    customer, allowed_payment_method_types: ["card"], usage: "off_session", metadata: { monologueSubscription: sub.id },
  });
  if (!setup.client_secret) throw new WorkspaceError("Could not open the card form. Please try again.", 409);
  return { clientSecret: setup.client_secret };
}

export async function saveCardUpdate(userId: string, setupId: string) {
  const { stripe, customer, sub, price } = await existingSubscription(userId);
  const setup = await stripe.setupIntents.retrieve(setupId);
  const paymentMethod = objectId(setup.payment_method);
  if (setup.status !== "succeeded" || objectId(setup.customer) !== customer ||
      setup.metadata?.monologueSubscription !== sub.id || !paymentMethod) {
    throw new WorkspaceError("This card update could not be confirmed.", 409);
  }
  await stripe.subscriptions.update(sub.id, { default_payment_method: paymentMethod });
  await reconcile(stripe, price, userId, sub.id);
}

async function chargeOutstandingInvoice(stripe: Stripe, sub: Stripe.Subscription) {
  const invoice = latestInvoice(sub);
  if (!invoice || invoice.status !== "open" || !invoice.id) {
    throw new WorkspaceError("There is no outstanding payment.", 409);
  }
  try {
    await stripe.invoices.pay(invoice.id, { payment_method: objectId(sub.default_payment_method) });
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeCardError)) throw error;
  }
}

export async function retryInvoice(userId: string) {
  const { stripe, sub, price } = await existingSubscription(userId);
  await chargeOutstandingInvoice(stripe, sub);
  return pendingPayment(await reconcile(stripe, price, userId, sub.id));
}

function pendingPayment(sub: Stripe.Subscription | null) {
  const invoice = sub && latestInvoice(sub);
  return { clientSecret: invoice?.status === "open" && sub ? paymentSecret(sub) : null, pending: invoice?.status === "open" };
}

async function priceIncrease(stripe: Stripe, sub: Stripe.Subscription, item: Stripe.SubscriptionItem, quantity: number, at: number) {
  const invoice = await stripe.invoices.createPreview({
    subscription: sub.id,
    subscription_details: {
      items: [{ id: item.id, quantity }], proration_behavior: "always_invoice", proration_date: at,
    },
  });
  if (invoice.lines.has_more) throw new WorkspaceError("This invoice needs to be reviewed before upgrading.", 409);
  const prorations = invoice.lines.data.filter(line => line.parent?.subscription_item_details?.proration);
  // A preview also includes the next monthly renewal. Only the adjustment is
  // invoiced now for an unchanged renewal date.
  const adjustment = prorations.reduce((sum, line) => sum + line.amount +
    (line.taxes ?? []).filter(tax => tax.tax_behavior === "exclusive").reduce((taxes, tax) => taxes + tax.amount, 0), 0);
  return Math.max(0, adjustment + Math.min(0, invoice.starting_balance));
}

export async function quoteUpgrade(userId: string) {
  const { stripe, sub, price } = await existingSubscription(userId);
  const item = lineItem(sub, price);
  if (sub.pending_update) return pendingPayment(sub);
  const { quantity } = await billingUsage(userId);
  if (sub.status !== "active" || sub.cancel_at_period_end || quantity <= (item.quantity ?? 0)) {
    throw new WorkspaceError("There are no extra feeds to unlock right now.", 409);
  }
  const at = Math.floor(Date.now() / 1000);
  return { quantity, at, amount: await priceIncrease(stripe, sub, item, quantity, at) };
}

export async function upgradeQuantity(userId: string, quantity: number, at: number, amount: number) {
  const { stripe, sub, price } = await existingSubscription(userId);
  if (sub.pending_update) return pendingPayment(sub);
  const item = lineItem(sub, price);
  if (quantity === item.quantity) return { clientSecret: null, pending: false };
  const now = Date.now() / 1000;
  if (sub.status !== "active" || sub.cancel_at_period_end || quantity <= (item.quantity ?? 0) ||
    at < now - 300 || at > now || quantity !== (await billingUsage(userId)).quantity ||
    amount !== await priceIncrease(stripe, sub, item, quantity, at)) {
    throw new WorkspaceError("This quote changed. Review the total again before paying.", 409);
  }
  // Requests against the same invoice share a key. A voided upgrade leaves
  // a new latest invoice, so a fresh quote can start a new payment attempt.
  const billingReference = latestInvoice(sub)?.id ?? item.current_period_start;
  try {
    await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, quantity }], proration_date: at,
      proration_behavior: "always_invoice", payment_behavior: "pending_if_incomplete",
    }, { idempotencyKey: `monologue-upgrade-${sub.id}-${billingReference}-${item.quantity}-${quantity}` });
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeIdempotencyError)) throw error;
    const current = await reconcile(stripe, price, userId, sub.id);
    if (current && (current.pending_update || lineItem(current, price).quantity === quantity)) return pendingPayment(current);
    throw new WorkspaceError("This quote changed. Review the total again before paying.", 409);
  }
  return pendingPayment(await reconcile(stripe, price, userId, sub.id));
}

export async function receiveStripeEvent(payload: string, signature: string) {
  const { stripe, price, webhookSecret } = stripeClient();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
    throw new WorkspaceError("Stripe webhook signature is invalid.", 400);
  }
  let customer: string | undefined;
  let subscription: string | undefined;
  if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const invoice = event.data.object;
    customer = objectId(invoice.customer);
    subscription = objectId(invoice.parent?.subscription_details?.subscription);
  } else if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" ||
    event.type === "customer.subscription.deleted" || event.type === "customer.subscription.pending_update_applied" ||
    event.type === "customer.subscription.pending_update_expired") {
    customer = objectId(event.data.object.customer);
    subscription = event.data.object.id;
  }
  if (!customer || !subscription) return;
  const account = await db.billingAccount.findUnique({ where: { stripeCustomerId: customer } });
  if (account) await reconcile(stripe, price, account.userId, subscription);
}
