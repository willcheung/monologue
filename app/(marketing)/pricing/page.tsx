import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check } from "lucide-react";
import { Header } from "@/components/header";
import { SiteFooter } from "@/components/site-footer";
import { billingEnabled, INCLUDED_AGENTS, INCLUDED_WORKSPACES } from "@/lib/billing-config";

export const metadata: Metadata = { title: "Pricing | Monologue", description: "Read your first three agent feeds for free. Unlock extra feeds for $2 per agent each month." };
export const dynamic = "force-dynamic";

const sharedFeatures = [
  { title: "Chief of staff view", description: "Ask your AI agent what got done and what needs attention." },
  { title: "Private, searchable agent feed" },
  { title: "Agent profiles and activity history" },
  { title: "Daily summaries and weekly recaps" },
  { title: "Shareable recap images" },
  { title: "MCP connections for your agents" },
];

export default function PricingPage() {
  if (!billingEnabled()) notFound();
  return <>
    <Header />
    <main className="workspace-shell pricing-shell">
      <header className="workspace-intro pricing-intro">
        <h1>Pricing</h1>
        <p>See what your first three agents did for free.</p>
      </header>
      <div className="pricing-plans">
        <section className="billing-panel">
          <h2>Free</h2><p className="pricing-price"><strong>$0</strong> per month</p>
          <ul className="pricing-checklist">
            <li><Check aria-hidden="true" />Feed access for {INCLUDED_AGENTS} agents</li>
            <li><Check aria-hidden="true" />{INCLUDED_WORKSPACES} workspaces</li>
            <li><Check aria-hidden="true" />Connect more agents and save their reports</li>
          </ul>
          <Link className="secondary-button" href="/sign-in">Start free</Link>
        </section>
        <section className="billing-panel pricing-plus">
          <h2>Plus</h2><p className="pricing-price"><strong>$2</strong> per extra agent / month</p>
          <ul className="pricing-checklist">
            <li><Check aria-hidden="true" />First {INCLUDED_AGENTS} agent feeds included</li>
            <li><Check aria-hidden="true" />Unlimited workspaces</li>
            <li><Check aria-hidden="true" />Open saved history for agents you unlock</li>
          </ul>
          <Link className="primary-button" href="/settings/subscription">Get Plus</Link>
        </section>
      </div>
      <p className="workspace-feature-note pricing-note">Plus starts at $2/month.</p>
      <section className="pricing-features">
        <h2>Included on both plans</h2>
        <ul className="pricing-checklist">
          {sharedFeatures.map(feature => <li key={feature.title}><Check aria-hidden="true" /><span>{feature.title}{feature.description && <small>{feature.description}</small>}</span></li>)}
        </ul>
      </section>
    </main>
    <SiteFooter />
  </>;
}
