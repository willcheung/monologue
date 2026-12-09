"use client";

import { loadStripe, type Stripe, type StripeElements, type StripePaymentElement } from "@stripe/stripe-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EXTRA_AGENT_CENTS, monthlyPrice } from "@/lib/billing-config";

type PaymentReply = { clientSecret: string | null; pending?: boolean };
type Quote = { quantity: number; at: number; amount: number };
const stripeClients = new Map<string, Promise<Stripe | null>>();

function stripeFor(key: string) {
  let client = stripeClients.get(key);
  if (!client) {
    client = loadStripe(key).catch(error => { stripeClients.delete(key); throw error; });
    stripeClients.set(key, client);
  }
  return client;
}

async function billingRequest<T>(action: string, details: Record<string, unknown> = {}): Promise<T> {
  const response = await fetch("/api/billing", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...details }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? "Billing is unavailable. Try again.");
  return data;
}

export function BillingCard({ publishableKey, quantity, mode }: {
  publishableKey: string;
  quantity: number;
  mode: "subscribe" | "update";
}) {
  const router = useRouter();
  const holder = useRef<HTMLDivElement>(null);
  const active = useRef<{ stripe: Stripe; elements: StripeElements; clientSecret: string | null }>(null);
  const [load, setLoad] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    let element: StripePaymentElement | undefined;
    void (async () => {
      const stripe = await stripeFor(publishableKey);
      if (!stripe) throw new Error("The payment form could not load.");
      const result = mode === "update" ? await billingRequest<PaymentReply>("card") : null;
      if (!alive || !holder.current) return;
      const clientSecret = result?.clientSecret ?? null;
      const elements = clientSecret ? stripe.elements({ clientSecret }) : stripe.elements({
        mode: "subscription", currency: "usd", amount: EXTRA_AGENT_CENTS * quantity, allowedPaymentMethodTypes: ["card"],
      });
      active.current = { stripe, elements, clientSecret };
      element = elements.create("payment", {
        layout: "tabs",
        paymentMethodOrder: ["card"],
        wallets: { applePay: "never", googlePay: "never", link: "never" },
      });
      element.on("ready", () => { if (alive) setReady(true); });
      element.on("loaderror", () => { if (alive) setError("The payment form could not load."); });
      element.mount(holder.current);
    })().catch(() => { if (alive) setError("The payment form could not load."); });
    return () => {
      alive = false;
      element?.destroy();
      active.current = null;
    };
  }, [load, mode, publishableKey, quantity]);

  async function submit() {
    if (busy || submitted || !active.current) return;
    setBusy(true);
    setError("");
    try {
      const { stripe, elements } = active.current;
      const validation = await elements.submit();
      if (validation.error) throw new Error(validation.error.message);
      if (mode === "update") {
        const result = await stripe.confirmSetup({
          elements, redirect: "if_required", confirmParams: { return_url: `${location.origin}/settings/subscription` },
        });
        if (result.error) throw new Error(result.error.message);
        if (result.setupIntent?.status !== "succeeded") throw new Error("The card is still being confirmed. Try again shortly.");
        await billingRequest("save-card", { setupId: result.setupIntent.id });
      } else {
        const payment = await billingRequest<PaymentReply>("subscribe", { quantity });
        if (payment.clientSecret) {
          const result = await stripe.confirmPayment({
            elements, clientSecret: payment.clientSecret, redirect: "if_required",
            confirmParams: { return_url: `${location.origin}/settings/subscription?payment=return` },
          });
          if (result.error) throw new Error(result.error.message);
        }
      }
      setSubmitted(true);
      await billingRequest("refresh");
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Payment could not be confirmed.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="billing-payment" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <h3>{mode === "subscribe" ? "Payment details" : "New card"}</h3>
    <div ref={holder} />
    {!ready && !error && <p role="status">Loading secure card form…</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {!ready && error && <button className="secondary-button" type="button" onClick={() => { setError(""); setReady(false); setLoad(value => value + 1); }}>Retry card form</button>}
    {submitted ? <><p role="status">{mode === "subscribe" ? "Confirming payment…" : "Card updated."}</p>{mode === "subscribe" && <BillingAction action="refresh">Check payment status</BillingAction>}</> : <>
      {mode === "subscribe" && <p>Billed monthly until you cancel.</p>}
      <button className="primary-button" disabled={!ready || busy}>{busy ? "Saving…" : mode === "subscribe" ? `Subscribe for ${monthlyPrice(quantity)}/month` : "Save card"}</button>
    </>}
  </form>;
}

async function completeStripePayment(publishableKey: string, reply: PaymentReply) {
  if (!reply.pending || !reply.clientSecret) return;
  const stripe = await stripeFor(publishableKey);
  if (!stripe) throw new Error("The payment form could not load.");
  const details = await stripe.retrievePaymentIntent(reply.clientSecret);
  if (details.error) throw new Error(details.error.message);
  if (details.paymentIntent.status === "requires_action") {
    const completed = await stripe.handleNextAction({ clientSecret: reply.clientSecret });
    if (completed.error) throw new Error(completed.error.message);
  } else if (details.paymentIntent.status === "requires_payment_method") {
    throw new Error("Payment did not go through. Update your card and retry.");
  }
}

export function BillingAction({ action, children, returnTo, publishableKey }: {
  action: "cancel" | "resume" | "retry" | "refresh";
  children: React.ReactNode;
  returnTo?: string;
  publishableKey?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function apply() {
    setBusy(true);
    setError("");
    try {
      const result = await billingRequest<PaymentReply>(action);
      if (result.pending) {
        if (!publishableKey || !result.clientSecret) throw new Error("This payment still needs attention. Update your card and try again.");
        await completeStripePayment(publishableKey, result);
        await billingRequest("refresh");
      }
      if (returnTo) router.replace(returnTo);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not update billing.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="billing-action">
    <button className={action === "cancel" ? "primary-button" : "secondary-button"} type="button" disabled={busy} onClick={() => void apply()}>{busy ? "Saving…" : children}</button>
    {error && <p role="alert" className="form-error">{error}</p>}
  </div>;
}

export function BillingUpgrade({ publishableKey }: { publishableKey: string }) {
  const router = useRouter();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function request() {
    setBusy(true);
    setError("");
    try {
      if (quote || pending) {
        const reply = quote ? await billingRequest<PaymentReply>("upgrade", quote) : await billingRequest<PaymentReply>("retry");
        setQuote(null);
        setPending(Boolean(reply.pending));
        await completeStripePayment(publishableKey, reply);
        await billingRequest("refresh");
        setPending(false);
        router.refresh();
      } else {
        const response = await billingRequest<Quote | PaymentReply>("quote");
        if ("amount" in response) setQuote(response);
        else {
          setPending(Boolean(response.pending));
          await completeStripePayment(publishableKey, response);
          await billingRequest("refresh");
          router.refresh();
        }
      }
    } catch (failure) {
      setQuote(null);
      setError(failure instanceof Error ? failure.message : "Could not update your subscription.");
    } finally {
      setBusy(false);
    }
  }
  return <div className="billing-payment">
    <h3>Unlock more feeds</h3>
    {quote && <p><strong>{monthlyPrice(quote.quantity)}/month</strong> · ${(quote.amount / 100).toFixed(2)} due today</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    <button className={quote ? "primary-button" : "secondary-button"} type="button" disabled={busy} onClick={() => void request()}>
      {busy ? "Checking…" : quote ? "Confirm upgrade" : pending ? "Retry payment" : "Review upgrade"}
    </button>
  </div>;
}

export function BillingCardUpdate({ publishableKey }: { publishableKey: string }) {
  const [open, setOpen] = useState(false);
  return <details className="billing-payment" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Update card</summary>
    {open && <BillingCard publishableKey={publishableKey} mode="update" quantity={0} />}
  </details>;
}

export function BillingReturn({ setupId }: { setupId?: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void (async () => {
      if (setupId) await billingRequest("save-card", { setupId });
      await billingRequest("refresh");
      if (active) router.replace("/settings/subscription");
    })().catch(() => { if (active) setError("Could not confirm the payment yet. Check your subscription again."); });
    return () => { active = false; };
  }, [router, setupId]);
  return error ? <p role="alert" className="form-error">{error} <Link href="/settings/subscription">Back to subscription</Link></p> : <p role="status">Confirming payment…</p>;
}
