import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { BillingAction, BillingCard, BillingCardUpdate, BillingReturn, BillingUpgrade } from "@/components/subscription-controls";
import { Header } from "@/components/header";
import { billingEnabled, INCLUDED_AGENTS, INCLUDED_WORKSPACES, monthlyPrice, subscriptionPlan } from "@/lib/billing-config";
import { billingKeys, billingView } from "@/lib/stripe-billing";
import { getWorkspaceContext } from "@/lib/workspace";

export const dynamic = "force-dynamic";

function dateLabel(iso: string) {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(iso));
}

export default async function SubscriptionPage({ searchParams }: {
  searchParams: Promise<{ view?: string; payment?: string; setup_intent?: string }>;
}) {
  if (!billingEnabled()) notFound();
  const context = await getWorkspaceContext();
  if (!context?.user) redirect("/sign-in?next=%2Fsettings%2Fsubscription");
  const [billing, search] = await Promise.all([billingView(context.user.id), searchParams]);
  const keys = billingKeys();
  const active = billing.paid > 0;
  const plan = subscriptionPlan(billing.status);
  const canManage = plan === "Plus";
  const hasExtraIncludedAccess = billing.includedAgents > INCLUDED_AGENTS || billing.includedWorkspaces > INCLUDED_WORKSPACES;
  const scheduled = billing.cancelAtPeriodEnd;
  const cancelReview = search.view === "cancel" && canManage && !scheduled;
  const date = billing.paidThrough ? dateLabel(billing.paidThrough) : null;
  const pastDue = ["past_due", "unpaid"].includes(billing.status) || (billing.status === "active" && !active);
  const hasEnded = billing.status === "canceled";
  const setup = typeof search.setup_intent === "string" && /^seti_[\da-zA-Z]+$/.test(search.setup_intent)
    ? search.setup_intent : undefined;

  return <>
    <Header product signedIn workspaceContext={context} />
    <main className="workspace-shell workspace-settings-shell billing-shell">
      <header className="workspace-intro workspace-page-heading">
        <h1>{cancelReview ? "Cancel subscription." : "Subscription."}</h1>
        <p><strong>Current plan: {plan}</strong></p>
        <p>Billing for the workspaces you own.</p>
      </header>
      {!keys && <p className="form-error">Billing is temporarily unavailable.</p>}
      {(search.payment === "return" || setup) && <BillingReturn setupId={setup} />}
      {cancelReview ? <section className="billing-panel">
        <h2>What happens when you cancel</h2>
        <p>{active && date ? `You keep Plus through ${date}. Your subscription will stop renewing.` : "Future renewals stop. Any outstanding invoice stays unpaid until it is settled."}</p>
        <ul>
          <li>Your account keeps {billing.includedAgents} included agent feeds and {billing.includedWorkspaces} owned workspaces.</li>
          <li>Extra feeds and workspaces lock when paid access ends. Connected agents can still send reports.</li>
        </ul>
        <div className="billing-actions">
          {keys && <BillingAction action="cancel" returnTo="/settings/subscription">{active ? "Cancel at period end" : "Confirm cancellation"}</BillingAction>}
          <Link className="secondary-button" href="/settings/subscription">Keep subscription</Link>
        </div>
      </section> : canManage ? <section className="billing-panel">
        <div className="billing-heading"><h2>Plus subscription</h2><span className="workspace-plan">{scheduled ? "Cancellation scheduled" : pastDue ? "Payment due" : "Active"}</span></div>
        <dl className="billing-lines">
          <div><dt>Agent feeds</dt><dd>{billing.includedAgents} included · {billing.billedQuantity} paid</dd></div>
          <div><dt>Monthly total</dt><dd>{monthlyPrice(billing.billedQuantity)} / month</dd></div>
          {date && <div><dt>{scheduled ? "Access ends" : pastDue ? "Paid through" : "Next payment"}</dt><dd>{date}</dd></div>}
          <div><dt>Payment method</dt><dd>{billing.cardLast4 ? `Card ending in ${billing.cardLast4}` : "Card on file"}</dd></div>
        </dl>
        {pastDue && <p>{active ? "Your renewal is awaiting payment." : "Your extra feeds and workspaces are locked until the renewal is paid."}</p>}
        {keys && <BillingCardUpdate publishableKey={keys.publishable} />}
        <div className="billing-actions">
          {keys && pastDue && <BillingAction action="retry" publishableKey={keys.publishable}>Retry payment</BillingAction>}
          {keys && scheduled && <BillingAction action="resume">Resume subscription</BillingAction>}
          {!scheduled && <Link href="/settings/subscription?view=cancel">Cancel subscription</Link>}
        </div>
        {keys && active && !pastDue && !scheduled && billing.quantity > billing.billedQuantity && <BillingUpgrade publishableKey={keys.publishable} />}
      </section> : <>
        <p className="workspace-feature-note">{hasEnded && date ? `Plus ended on ${date}. ` : ""}{billing.includedAgents} included agent feeds · {Math.min(billing.workspaces, billing.includedWorkspaces)} of {billing.includedWorkspaces} workspaces used</p>
        {hasExtraIncludedAccess && <p className="workspace-feature-note">We kept access to the agent feeds and workspaces you already had when billing launched.</p>}
        <section className="billing-panel">
          <h2>Upgrade to Plus</h2>
          <dl className="billing-lines">
            <div><dt>Included agent feeds</dt><dd>{billing.includedAgents} · Free</dd></div>
            <div><dt>Extra agent feeds</dt><dd>{billing.purchaseQuantity} × $2/month</dd></div>
            <div><dt>Workspaces</dt><dd>Unlimited</dd></div>
            <div><dt>Monthly total</dt><dd><strong>{monthlyPrice(billing.purchaseQuantity)} / month</strong></dd></div>
          </dl>
          {keys && <BillingCard key={billing.purchaseQuantity} publishableKey={keys.publishable} mode="subscribe" quantity={billing.purchaseQuantity} />}
        </section>
      </>}
      <p className="workspace-feature-note"><Link href="/agents">Back to My agents</Link></p>
    </main>
  </>;
}
