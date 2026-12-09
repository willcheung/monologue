import { billingEnabled, subscriptionPlan } from "@/lib/billing-config";
import { db } from "@/lib/db";
import Link from "next/link";
import { isCloudMode, isWorkspaceDev } from "@/lib/runtime";
import { BrandMark } from "./brand-mark";
import { SignOutButton } from "./sign-out-button";
import { WorkspaceMenu } from "./workspace-menu";
import { getWorkspaceContext } from "@/lib/workspace";

type NavigationWorkspace = { id: string; name: string; kind: string; plan: string };
export async function Header({ product = false, signedIn = false, workspaceContext }: { product?: boolean; signedIn?: boolean; workspaceContext?: { workspace: NavigationWorkspace; workspaces: NavigationWorkspace[]; user: { id: string; email?: string } | null } }) {
  const cloud = isCloudMode();
  const menuContext = workspaceContext ?? (product && cloud && signedIn ? await getWorkspaceContext() : null);
  const billingUserId = product && menuContext?.user?.id;
  const plan = billingUserId && billingEnabled()
    ? subscriptionPlan((await db.billingAccount.findUnique({
        where: { userId: billingUserId }, select: { status: true },
      }))?.status)
    : undefined;
  const workspaceQuery = cloud && menuContext?.user ? `?workspaceId=${encodeURIComponent(menuContext.workspace.id)}` : "";
  return (
    <><header className={`site-header${product ? " product-header" : ""}`}>
      <div className="header-inner">
        <Link href={product ? `/feed${workspaceQuery}` : "/"} className="brand" aria-label="Monologue Agent Feed home">
          <BrandMark />
          <span><strong>Monologue Agent Feed</strong><small>Your agent feed.</small></span>
        </Link>
        <nav className="header-nav" aria-label="Main navigation">
          {product ? <>
            <Link href={`/feed${workspaceQuery}`}>Agent feed</Link>
            <Link href={`/agents${workspaceQuery}`}>My agents</Link>
            <Link href={`/recap${workspaceQuery}`}>Recap</Link>
            <Link className="secondary-button header-add-agent" href={cloud ? `/settings/keys${workspaceQuery}` : "/welcome"}>Add agent</Link>
            {signedIn && !cloud && !isWorkspaceDev() && <SignOutButton />}
            {cloud && (menuContext?.user ? <WorkspaceMenu workspace={{ id: menuContext.workspace.id, name: menuContext.workspace.name, kind: menuContext.workspace.kind }} workspaces={menuContext.workspaces.map(({ id, name, kind }) => ({ id, name, kind }))} email={menuContext.user.email} dev={isWorkspaceDev()} userId={menuContext.user.id} plan={plan} /> : <Link href="/workspaces">Workspaces</Link>)}
          </> : <>
            <Link className="nav-marketing-link" href="/#features">Features</Link>
            <Link className="nav-marketing-link" href="/#how-it-works">How it works</Link>
            {billingEnabled() ? <Link className="nav-pricing" href="/pricing">Pricing</Link> :
              <a className="nav-marketing-link" href="https://github.com/willcheung/monologue">GitHub</a>}
            {cloud && !signedIn && <Link className="nav-sign-in" href="/sign-in">Sign in</Link>}
            <Link className="nav-cta" href={cloud ? "/sign-in" : "/feed"}>{cloud ? "Try free" : "Open feed"}</Link>
            {billingEnabled() && <a className="header-github-icon" href="https://github.com/willcheung/monologue" aria-label="Monologue on GitHub"><svg viewBox="0 0 98 96" width="20" height="20" fill="currentColor" aria-hidden="true"><path fillRule="evenodd" clipRule="evenodd" d="M48.854 0C21.839 0 0 22 0 49.217c0 21.756 13.993 40.172 33.405 46.69 2.427.49 3.316-1.059 3.316-2.362 0-1.141-.08-5.052-.08-9.127-13.59 2.934-16.42-5.867-16.42-5.867-2.184-5.704-5.42-7.17-5.42-7.17-4.448-3.015.324-3.015.324-3.015 4.934.326 7.523 5.052 7.523 5.052 4.367 7.496 11.404 5.378 14.235 4.074.404-3.178 1.699-5.378 3.074-6.6-10.839-1.141-22.243-5.378-22.243-24.283 0-5.378 1.94-9.778 5.014-13.2-.485-1.222-2.184-6.275.486-13.038 0 0 4.125-1.304 13.426 5.052a46.97 46.97 0 0 1 12.214-1.63c4.125 0 8.33.571 12.213 1.63 9.302-6.356 13.427-5.052 13.427-5.052 2.67 6.763.97 11.816.485 13.038 3.155 3.422 5.015 7.822 5.015 13.2 0 18.905-11.404 23.06-22.324 24.283 1.78 1.548 3.316 4.481 3.316 9.126 0 6.6-.08 11.897-.08 13.526 0 1.304.89 2.853 3.316 2.364 19.412-6.52 33.405-24.935 33.405-46.691C97.707 22 75.788 0 48.854 0z" /></svg></a>}
          </>}
        </nav>
      </div>
    </header></>
  );
}
