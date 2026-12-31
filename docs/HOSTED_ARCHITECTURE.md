# Monologue Agent Feed deployment architecture

This document is the source of truth for where Monologue Agent Feed code belongs and how the open-source and hosted versions stay together.

## Application capabilities

Implemented in the application:

- public website at `/` and product feed at `/feed`
- public sample feed at `/demo`, rendered from a static fixture with no session and no database access
- public anonymized pulse index at `/pulse`, with live category and platform percentages only after a minimum workspace and action threshold, otherwise a labeled sample preview
- single-user and cloud runtime modes
- workspace-scoped actions and deduplication
- hashed, revocable cloud agent keys
- Better Auth browser sessions and Google sign-in
- first-touch signup source on the user, from `utm_` parameters, `ref`, or the referrer host
- first-run onboarding and agent-key management
- short-lived, no-copy agent connection approval
- stable agent identity with optional platform and skill-version metadata
- read-and-write automatic agent keys with backward-compatible legacy keys
- local SQLite and hosted libSQL/Turso database connections
- public agent setup page at `/agent-setup` and raw skill at `/agent-setup/SKILL.md`
- server-owned self-reported provenance for agent-key ingestion
- stable Action-to-Agent relationships with historical backfill
- private AI Crew list and agent track-record pages
- private weekly agent ledger, active-agent roster, and browser-generated static share cards
- workspace-scoped 28-day recorded activity matrix and privacy-controlled static PNG sharing ([aggregate contract](ACTIVITY_MATRIX.md))
- optional OAuth MCP reporting and timeline reading under one workspace-scoped connection approval
- personal and shared workspaces, member invitations, workspace selection, and person attribution
- private daily workspace summaries and contextual prompts for agent-generated briefings
- expected agent schedules, a silence watchdog, and a morning email that starts on for new workspaces

## Repository policy

`willcheung/monologue` remains the single canonical repository for:

- the public marketing website
- the hosted web product
- the action ingestion API
- local and hosted persistence code
- the portable monologue-feed skill (`monologue` remains a compatibility alias)
- reusable product and technical documentation and tests

Keep distribution strategy, product sizing, roadmaps, channel status, publisher checklists, and release evidence in ignored `private/` files. All plugin packaging, manifests, build scripts, package tests and marketplace guides are private as well. Public source and documentation support the standalone, self-hosted application and portable skill. Public build and test commands must work without private files. The hosted service uses the shared application code; private distribution wrappers reuse the canonical skill without duplicating the application.

Do not create separate marketing, cloud-app, or skill repositories. A separate private operations repository may be created later only if infrastructure-as-code, incident material, or privileged operational tooling develops an independent ownership and release lifecycle. It must not duplicate application code.

## Code placement

| Change | Location |
| --- | --- |
| Public website and landing pages | `app/(marketing)/` |
| Sign-in and authentication screens | `app/(auth)/` |
| Feed, onboarding, and settings pages | `app/(product)/` |
| HTTP route handlers | `app/api/` |
| Reusable visual components | `components/` |
| Authentication and authorization logic | `lib/auth.ts`, `lib/auth-client.ts` |
| Workspace resolution and access checks | `lib/workspace.ts` |
| Agent API-key creation and verification | `lib/api-keys.ts` |
| Action validation and queries | `lib/action-schema.ts`, `lib/actions.ts` |
| Weekly ledger aggregation | `lib/ledger.ts`, `lib/weekly-ledger.ts` |
| Public pulse aggregation | `lib/pulse.ts`, `lib/pulse-query.ts` |
| 28-day activity aggregation | `lib/activity.ts`, `lib/workspace-activity.ts` |
| Database connection selection | `lib/db.ts` |
| First-touch signup source | `lib/signup-attribution.ts`, `proxy.ts`, nullable `user` columns |
| Models and committed migrations | `prisma/` |
| Agent-facing installation package | `skills/monologue-feed/` (alias: `skills/monologue/`) |
| Private plugin manifests, wrappers, builders and package checks | ignored `private/` |
| Automated behavior checks | `tests/` |
| Human-facing technical decisions | `docs/` |

Route groups organize code without appearing in public URLs. The application routes are:

```text
/                    marketing homepage
/demo                public sample feed (static fixture, no session, no database)
/pulse               public anonymized index of self-reported action categories and platform families
/privacy             hosted-service privacy policy
/terms               hosted-service terms of service
/integrations        public agent setup hub
/integrations/[slug] public platform-specific setup guide
/templates           public starter prompts for existing agents
/sitemap.xml         public-page discovery only
/openapi.json        OpenAPI 3.1 specification for public agent REST endpoints
/llms.txt            short agent discovery index
/llms-full.txt       complete developer and agent reference
/robots.txt          crawl rules for public pages
/sign-in             create an account or return to Monologue Agent Feed
/welcome             optional agent setup guide
/connect             approve a short-lived agent connection
/feed                authenticated action feed
/agents              authenticated selected-workspace agent roster
/agents/[agentId]    authenticated private agent profile and track record
/recap               authenticated private 28-day activity, weekly recap and daily summary
/settings/keys       add agents and create API keys
/workspaces          list and select workspaces, create shared workspaces, invite or delete as owner
/settings/workspaces redirect to /workspaces
/settings/workspace  selected workspace: invite and manage members
/settings/reports    morning email settings for personal and shared workspaces
/join                accept an email-bound workspace invitation
/reports             redirect to Recap’s daily summary
/api/agents/[agentId]/schedule  signed-in expected schedule for a workspace agent
/api/agents/[agentId]/watch     signed-in pause or resume for a watched agent
/api/cron/morning-brief         hourly morning email, authorized by CRON_SECRET
/api/auth/*           browser authentication
/api/actions          agent ingestion and authenticated action reads
/api/actions/[id]/triage  signed-in resolve, dismiss, or undo for a workspace report
/api/connect/*        request, approve, and claim an automatic agent connection
/mcp                 OAuth MCP reporting and private timeline reading
/oauth/*             MCP registration, consent, token exchange and revocation
/.well-known/*       MCP OAuth discovery and MCP discovery metadata
```

## Runtime modes

One application supports two explicit modes:

### Single-user mode

- local SQLite database file
- one environment-provided ingestion key
- no hosted account requirement
- optional development seed data

### Cloud mode

- hosted SQLite-compatible libSQL/Turso database
- browser sessions for people
- hashed, workspace-scoped API keys for agents
- no automatic seed data
- every query scoped to the authenticated workspace

The application must fail closed if cloud authentication or workspace resolution is unavailable. Preview deployments must never connect to the production database. Database selection follows the explicit runtime mode; the presence of Turso variables alone must never make a local or preview runtime use the hosted database.

## Authentication boundary

People and agents use different credentials:

- People access the website with a secure browser session.
- Agents call `/api/actions` with a revocable workspace API key.
- OAuth MCP clients call `/mcp` with resource-bound tokens and explicitly approved read/write scopes. OAuth tokens and REST keys are not interchangeable.

A browser session must never double as an agent credential. A global `MONOLOGUE_API_KEY` remains appropriate only for single-user mode.

In cloud mode, an existing valid browser session redirects `/` to `/feed` and
`/sign-in` to its validated internal `next` destination (default `/feed`). The
destination retains its own workspace, invitation and consent checks. Anonymous
visitors keep the public homepage and sign-in form. These entry-page session
checks do not refresh sessions during server rendering.

## Google sign-in

The initial hosted sign-in method is **Continue with Google**, implemented with Better Auth's Google provider. In product language this can be called Google sign-in. It is OAuth/OIDC social authentication, not enterprise SAML SSO.

The authorization flow is:

1. The user selects **Continue with Google** on `/sign-in`.
2. Better Auth starts the provider flow and validates its state.
3. Google returns to `/api/auth/callback/google`.
4. A new user is sent to `/settings/keys`, unless they arrived through an agent approval link; a returning user is sent to `/feed` or their requested page.
5. On first use, Monologue Agent Feed creates one personal workspace owned by that user.

Request only the identity scopes needed to sign in:

```text
openid
email
profile
```

Do not request Gmail, Calendar, Drive, contacts, offline access, or refresh-token consent during sign-in. Future Google product integrations must use separate, explicit connection flows so users can understand the additional access being granted.

Expected environment variables:

```dotenv
BETTER_AUTH_SECRET="a-high-entropy-secret"
BETTER_AUTH_URL="http://localhost:3000"
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
```

Expected Google OAuth redirect URIs:

```text
http://localhost:3000/api/auth/callback/google
https://staging.example.com/api/auth/callback/google
https://monologue.example.com/api/auth/callback/google
```

Replace the example domains with your own deployment origins. Redirect URIs must match exactly, including scheme, host, path, and trailing-slash behavior. Use separate OAuth clients for local/staging and production when practical so credentials and consent configuration remain isolated.

Workspace selection is based on explicit membership. Enterprise SSO and Google Workspace domain restrictions remain outside this implementation.

## Optional provisioned-account password sign-in

Set `MONOLOGUE_PASSWORD_SIGN_IN=1` in cloud mode to offer email/password alongside
Google. Apply committed migrations first: Better Auth uses the `rateLimit` table
for shared throttling across instances (five email login attempts per minute per
client IP, including successful logins). The option defaults off and does not
change single-user mode. Existing deployments retain their Google configuration.

Password login uses Better Auth's password hashes, origin/CSRF checks and browser
sessions. Public password signup is disabled and email verification is required.
Unknown auth paths are rejected before persistent throttling. Supported auth
routes use a finite path set from the provider; expired buckets are pruned at
most once per minute per process with a 24-hour retention period. Public password
change and reset routes are disabled in this mode so credential rotation remains
an operator task.

Only separately provisioned, verified identities with a provider credential can
sign in. An existing Google identity does not acquire a password by entering its
email. Keep the provider's verified-email account-linking protections; do not
broaden trusted providers or allow different-email linking for this path.

Provisioning, mailbox verification and password recovery/rotation are controlled
operator tasks; there is no public password enrollment or reset UI. Never turn on
public signup temporarily for provisioning. Credentials and synthetic data must
be isolated from customer workspaces. Rotation must revoke the identity's browser
sessions and agent grants as well as replace the password hash. Turning the login
option off blocks new password logins but does not revoke existing access.

The form carries the validated internal `next` URL through the provider login so
OAuth state, PKCE challenge, resource, scopes and callback reach the existing
consent flow unchanged. Password login grants no agent permissions by itself.

On Vercel the password-enabled configuration trusts only the platform-overwritten
`x-vercel-forwarded-for` IP header. Self-hosted deployments must restrict origin
access to a trusted reverse proxy and overwrite forwarded client-IP headers.
Confirm rate-limit behavior through the actual host before enabling the option.

Run `npm run test:browser:auth` for real local cloud-session login and OAuth checks
against a fresh local libSQL database, without development account impersonation.
These checks do not establish Google callback or hosted-client compatibility.

## Hosted data ownership

The hosted data model adds `Workspace`, `Agent`, and `ApiKey` records and places `workspaceId` on every `Action`. An Agent is the stable identity behind one or more connections; its display name, platform, skill version, and connecting user are server-owned context rather than trusted action fields.

Security invariants:

- Resolve workspace membership from the authenticated session, never from a client-provided workspace ID alone.
- Resolve agent workspace access from the API key record.
- Derive agent identity from an associated Agent record when present. Legacy keys without one remain payload-compatible.
- Default new connections to `actions:write actions:read` in one user-approved workspace. Read and write access both follow the connecting user’s current membership; preserve existing limited grants until reconnection.
- Preserve existing and manual key scopes so current integrations do not break.
- Store only an API-key hash and a non-secret display prefix; show the raw key once.
- Include `workspaceId` in action deduplication and relevant indexes.
- Scope action lists, searches, filter options, counts, and detail lookups to the workspace.
- Resolve explicit product links against current membership. Sign-in returns to the requested page with its recognized query parameters. A copied receipt link contains only the workspace and action IDs. Inaccessible workspaces return 404, and an inaccessible receipt reveals no details.
- Keep browser feed filters and pagination in the displayed workspace, even when a second tab changes the workspace cookie. Browser lists expose only the string `before` and `after` comparison from action metadata. The selected receipt can show the full metadata.
- Server components may share a feed access decision during one request. Check access independently for each API request, mutation and activity read transaction.
- Do not seed demo records into customer workspaces.

`/pulse` is a public, unauthenticated aggregate. It is not a workspace action read. The query groups only `category`, `status`, `agentId`, `system`, and `objectType`, then maps `Agent.platform` through a known-family allowlist. Reports marked `communication` with a normalized system name on the social publishing allowlist count as `social` regardless of report date, except when `objectType` identifies a direct or private message. System names and object types are used internally and excluded from the public payload. Summaries, URLs, object names, workspace names, user emails, agent display names, and custom platform strings never enter the public payload. When the database has at least one reported action, the page shows live anonymized percentages and the total reported-action count. It does not show workspace or user counts. If there are no actions, or the query fails, the page shows an empty state and never substitutes sample numbers. The homepage may show a compact preview of the top four live categories and a link to `/pulse`, and omits that strip when there is no live data. Results are cached for one hour. Workspace report settings currently control morning email only; a public-pulse opt-out would need a later additive migration and settings control.

## Sign-up and installation flow

1. A visitor clicks **Start your agent feed**.
2. They continue with Google.
3. Monologue Agent Feed creates their personal workspace.
4. `/settings/keys` presents the shared client chooser before manual API-key options.
5. The agent creates a short-lived connection request and gives the user an approval link.
6. The signed-in user approves the named agent. The browser never receives or displays its API key.
7. Monologue Agent Feed creates a stable Agent identity and a read-and-write key. The agent claims that key once and stores it in its own secure secret store.
8. The first reported action appears in `/feed`. Until it does, a live connection shows that the agent is waiting to report, rather than the connect prompt.

Manual key creation remains in `/settings/keys` for connectors that cannot complete the automatic flow. Connection requests store only hashed device and approval codes, expire after ten minutes, and create the long-lived key only when the approved agent claims it.

OAuth-capable MCP clients can instead connect `/mcp` through their secure connection settings. The user signs in and approves the permissions shown; no key is displayed. The shared client chooser is the human-facing setup entry across the site. It generates client-specific connection instructions while reusing the same canonical portable skill, existing OAuth MCP and secure API fallback. The homepage and empty states use the same compact copy/menu control as the setup pages, preserving the configured instance and validated workspace. The chooser adds no new grant scopes or readiness storage.

API evolution must remain additive. Older skills may omit platform and version data, and the action endpoint must continue accepting the existing V1 payload. Workspace, connected agent, reporting key, and user attribution should be inferred on the server whenever possible so multiplayer changes never require reinstalling an agent skill.

Personal remains the default. Shared workspaces extend this flow through explicit invitations; enterprise authentication and live billing are outside the current development implementation.

### OAuth MCP connections

The optional `/mcp` endpoint exposes `report_action` (`actions:write`) and `read_timeline` (`actions:read`) using the same action schema and persistence. The standard connection approval covers reading and reporting, including other agents' reports in that workspace; it never upgrades existing write-only grants. Timeline reads are filtered, paginated and workspace-scoped, with raw metadata and credential identifiers excluded. Each tool checks its permission, and token refresh cannot broaden a grant.

It adds OAuth discovery, dynamic client registration, URL-based Client ID Metadata Documents (CIMD), PKCE code exchange and rotating resource-bound tokens in this app; browser sign-in remains separate from agent tokens. Token/code/client secrets are stored as hashes. Each grant uses an existing `ApiKey` row for workspace/Agent attribution, approved scopes and shared revocation, without exposing a REST key. New `McpOAuthClient`, `McpOAuthCode` and `McpOAuthToken` tables are additive; read access needs no further migration. The endpoint defaults off behind `MONOLOGUE_MCP_ENABLED`; see [MCP plan and rollout checks](MCP_PLAN.md) before enabling it.

A Grok Bot connection uses one workspace approval. A first report with valid Bot metadata through its Cursor connector creates that Bot’s profile in the approved workspace. A digest scoped to the workspace, approving user, and Bot conversation identifies the profile across reports. The first digest stays on `Agent.grokBotIdentity`. Later reports stamp that digest onto action metadata so a still-active older grant can resolve to the same profile after reconnect, without creating a duplicate Agent. When a grant is renewed and the conversation identity is new, Monologue reuses the previously registered Grok Bot profile with the same normalized name in that workspace and connecting user, but only if that profile has not already reported through the current grant. Distinct Bots stay separate even when they share a name. A new report with a changed Bot name updates the existing profile and clears any prior Monologue Agent Feed display name. Unchanged names, missing names, and retries preserve the current display name. OAuth scopes, workspace access and revocation follow the original grant. Reads create no profiles, and historical reports retain their attribution.

OAuth and API-key reconnects look up a live `Agent` in the same workspace and connecting user by trimmed, case-insensitive name before creating a row. Those paths do not supply a platform, so they may reuse a same-named agent on any platform. Device-flow connections keep the stricter platform rule: a supplied platform matches that platform or a platform-less agent, and a platform-less connection reuses only agents with no platform. Soft-deleted agents stay deleted; a later connection creates a new profile. Workspace write locking keeps concurrent reconnects from inserting duplicate agents.

Public native OAuth clients can vary the port of a registered HTTP localhost, 127.0.0.1 or [::1] callback, as required by RFC 8252/9700. Host, path and query stay byte-for-byte equal; HTTPS, remote and confidential-client callbacks retain exact matching. Metadata URL fetching never follows this callback exception: only public HTTPS metadata addresses remain eligible. Authorization codes store the exact requested callback including port, and token exchange must use that same string.

### Native OAuth completion

For validated loopback HTTP callbacks, consent keeps the Monologue Agent Feed page open and
hands the unchanged OAuth response to a separate client callback window. A
same-origin, no-store status check confirms the existing authorization-code
exchange before showing success. The callback window is closed when possible.
Popup-blocked or interrupted handoffs offer a direct user-initiated continuation;
no hidden fetch/iframe relay, new credentials, scopes, tables or services are added.
Remote HTTPS clients retain their normal full-page OAuth redirect.

`/oauth/complete` is a reloadable connection receipt. Its non-secret connection ID
never authorizes anything. Both the page and `/api/connect/oauth-status` require
the granting user's browser session and current workspace membership. Responses
contain only display information and state, never codes, tokens or hashes.
Approved-but-unexchanged, expired and revoked grants must not display success.
Connected confirms token exchange, not skill installation or a completed report.
The agent separately verifies skill/tool discovery and reports only real actions.
Consent failures return a recoverable message instead of a generic application
exception. Polling is bounded and does not reissue or replay authorization codes.

### URL-based OAuth client metadata

CIMD clients use their public HTTPS metadata URL as the client ID. The authorization flow fetches and validates that document before presenting consent and again before issuing a code. The document must identify the exact requested client ID, a client name and valid callbacks. Only public-client authentication (`none`) is supported for CIMD; existing DCR confidential-client methods remain available. Client names are self-declared, not verified brands.

Metadata fetching is bounded to five seconds including DNS, 32 KiB and eight concurrent loads per process. It permits HTTPS on port 443, requires a non-root path, rejects credentials, query strings, fragments and dot segments, and never follows redirects. All DNS answers must be public; a validated address is pinned to a fresh TLS socket with normal hostname/certificate verification. Private, loopback, link-local, mapped IPv6, transition, multicast and reserved ranges are rejected. Response bodies must be uncompressed JSON. Additional metadata (including logo and key URLs) is not fetched.

Authorization metadata and consent transactions retry explicit SQLite write-lock failures at most three times with bounded backoff. Each failed transaction rolls back before retry, so a successful approval still creates one grant and one code. Token exchange and refresh retain their existing replay protections and are not automatically retried by this wrapper.

Documents are fetched afresh on each authorization validation rather than cached. Invalid or unavailable metadata fails closed; previously stored callback data is not a fallback for new authorizations. The existing client table stores validated snapshots only after callback/resource validation, with the same hourly new-client bound as DCR. Existing code/token bindings, grant scopes, refresh rotation and revocation remain unchanged. Token exchange, refresh and revocation use stored records without remote metadata retrieval, so outages do not prevent revocation. No schema migration, new permission or second service is required.

## Onboarding verification

The shared onboarding checks use the existing Vitest suite and a disposable local
SQLite database. A loopback HTTP harness exercises the production OAuth/MCP route
handlers with an independent SDK client; an opt-in native lane runs the generated
Claude Code and Codex configuration commands in temporary profiles. A separate
opt-in real-agent lane checks installed skill discovery after process restart,
creates a disposable task and independently matches its receipt to a persisted
report. That lane uses preconfigured test credentials. An interactive install
lane separately consumes the actual website clipboard, lets the real client
install the skill, completes native OAuth through the local consent screen, and
checks reporting after restart in another project. Google sign-in remains a
separate dedicated-account check. These tests add no production route or
authentication behavior. See [onboarding verification](ONBOARDING_TESTS.md)
for commands, isolation and coverage boundaries.

## Weekly operator funnel

`npm run stats:funnel` prints a read-only signup, connection, first-report, and weekly active reporting funnel for the last 7 days, the previous 7 days, and all time, with those signup, connection, and first-report counts split by first-touch source. It uses the app’s database selection (`MONOLOGUE_MODE=cloud` with `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`, otherwise the SQLite `DATABASE_URL`) and runs `SELECT` only. Metric definitions and the exact columns are in the [README weekly funnel section](../README.md#weekly-funnel). The schema has no test or internal account flag, so the counts include those rows. Apply the additive signup-attribution migration before using the source columns.

## Change and release workflow

- Keep `main` deployable.
- Develop hosted work on focused branches and merge through reviewed pull requests.
- Use a separate database and OAuth configuration for stable staging.
- Run lint, typecheck, tests, and a production build before merging.
- Commit schema migrations with the code that depends on them.
- Deploy production from `main` only after its database migration succeeds.
- Pull the linked Vercel environment and run `npm run db:migrate:turso` before deploying code that depends on a new schema. The runner records checksums in `_monologue_migrations` and refuses edited migrations.
- Tag meaningful open-source releases; the skill ships from the same tag as the compatible API.

Setup-guide content and starter prompts share one static catalog in `lib/distribution-content.ts`; they do not introduce platform-specific credentials, reporting schemas, or extra deployments. Share-card exports omit agent names and app details unless selected in the preview; accompanying text links only to the public setup hub. Search crawl rules supplement, never replace, route authorization.

Plugin packaging and publisher operations stay in ignored `private/`; generated archives stay ignored in `dist/`. Neither is part of the open-source installation or required by public checks.

## Optional web analytics

Vercel Web Analytics is off by default, including for self-hosted installations on Vercel. To opt in, enable Web Analytics for the Vercel project, set `MONOLOGUE_WEB_ANALYTICS=1` in its Production environment, and redeploy. Tracked page URLs omit query strings, fragments, and private agent IDs.

## Signup source

Hosted sign-up stores the visitor's first document visit on the user: source, medium, campaign, and referrer host. The visit is kept in the first-party `monologue-source` cookie for 30 days and copied onto the user when the account is created. `utm_source` wins, then `ref`, then the external referrer host. Direct visits are stored as `direct`. A sign-up with no captured visit is `unknown`, which is also how accounts from before this migration appear. The cookie is HTTP-only and `SameSite=Lax`, so the Google callback can still read it. It does not store a path, query string, or fingerprint, and it does not load a third-party tracker. Web Analytics stays a separate, query-stripped measurement. Link tags and the funnel breakdown are in the [README weekly funnel section](../README.md#weekly-funnel).

The migration only adds nullable columns. Run it before deploying the code that reads them.

## When a new repository is justified

A new repository requires all three:

1. an independent owner or access boundary
2. an independent release lifecycle
3. no duplication of Monologue Agent Feed application or domain logic

If all three are not true, the code belongs here.


## Shared workspaces

Each person has one personal workspace identified by unique personalOwnerId and can own or join multiple shared workspaces. Existing owner workspaces are backfilled without moving actions or credentials. Browser workspace selection is an HTTP-only cookie; resolve ownership or membership on every request. Requests bound to a displayed workspace use a checked workspace header or explicit consent field so changing another tab cannot silently reroute a mutation. Agent credentials remain fixed to their selected workspace regardless of browser selection.

Owners manage invitations, members, and report settings. Members see the shared feed and connect/manage their own assistants. Personal workspaces cannot accept members. Invitations store hashed tokens, expire after seven days, and require the authenticated user's verified email to match the invited address. Pending invitations reserve seats. Seat checks acquire a transactional workspace write lock before counting reservations. All shared workspaces are capped at three people including the owner, regardless of any stored plan label. The server and client UI share one limit; invite creation and acceptance both enforce it. Cancelled or expired invitations and removed members release their places. Billing and higher limits remain deferred. No general tool-permission or execution-approval system is added.

Removing a member revokes their workspace credentials and approved connection claims while preserving action history and original person attribution. REST/MCP credentials and OAuth code/refresh exchange check current membership. Same-named assistants are resolved by workspace and connecting person. Retry deduplication uses stable agent identity when present; legacy name-based uniqueness applies only to actions without an agent ID.

Recap shows the selected workspace's 28-day activity matrix and current streak, seven-day ledger and last 24 hours on the same page, with original person attribution in shared workspaces. The daily report aggregates all visible rows by person and status and reads the newest 12 summaries in the same transaction. Links to the full list and individual totals use the same 24-hour window, ending just before the capture time. The feed’s `attention` filter, labeled Open items, includes pending and failed reports that are still unresolved. The reporting API still accepts only `completed`, `pending` and `failed`. Optional `attention: needs_you` marks a pending report as waiting on the user. Optional `resolvesExternalId` closes an earlier open pending report from the same agent and system.

New personal and shared workspaces start with the morning email on at 9:00 AM America/New_York. Owners can turn it off at `/settings/reports`. Existing workspaces keep any saved preference, and workspaces that never saved settings stay off. Delivery uses the existing Resend sender when `RESEND_API_KEY` and `MONOLOGUE_EMAIL_FROM` are configured. An hourly Vercel cron calls `/api/cron/morning-brief`. The route fails closed unless `CRON_SECRET` is set, and it accepts only `Authorization: Bearer <CRON_SECRET>`. The email leads with overnight activity since 6:00 PM yesterday in the workspace time zone, lists those reported items in compact rows, shows a few overnight completions with a link to the rest when more arrived, and collapses older untriaged open items into a separate backlog count. A morning with only older open items still sends so the backlog stays visible; a truly quiet morning with no overnight reports, no open items, and no silence alerts is skipped. Overdue watched agents are computed on read from the expected schedule, last report, grace period, and time zone. Copy says an agent hasn't reported; it does not claim the agent failed to run. Apply the additive `20261221000000_silence_watchdog` migration before enabling the cron.

Recap generates copyable weekly briefing, project catch-up and coordination-check prompts for the displayed workspace and the same seven calendar days, including timezone and daylight-saving boundaries. Every prompt includes this instance's MCP setup, reuses an existing connection when available, and uses the same combined read-and-write setup prompt if missing. The agent handles connection setup through its supported secure flow; the UI has no separate connection checklist and does not preflight a browser account's connection inventory. Disabled MCP instructs the agent to stop and ask for instance setup. Each prompt requests paginated read_timeline results, scoped report links and a distinction between reported facts and inferences. Supporting links carry an explicit workspace ID resolved against current membership. Older `/reports` links forward their workspace to Recap’s daily section, where membership is checked before any report query. Recap also checks explicit workspace links against current membership. Old weekly-briefing feed links redirect to Recap. Prompt copying does not authorize reading or execute work.

## Isolated workspace development

Run `npm run dev:workspace` to migrate and seed `prisma/workspace-dev.db` and start a loopback-only app at `http://localhost:3100/feed`. The launcher provides its own local configuration, suppresses inherited hosted credentials, and never copies customer data. Seed data is synthetic and confined to that database. Sample people and a shared project let contributors test joining, privacy, daily summaries and contextual briefing prompts without external services.

Development impersonation requires NODE_ENV=development, MONOLOGUE_WORKSPACE_DEV=1, a loopback HTTP auth origin, a file database, no hosted database credentials, and no Vercel deployment marker. It returns unavailable in production. Real cloud deployment continues to require browser authentication and hosted environment configuration. The development server binds only to 127.0.0.1 and should not be exposed publicly.

My agents lists only the displayed workspace’s roster, including teammates’ assistants in shared workspaces. Resolve explicit workspace destinations against authenticated membership before loading agents or their counts; personal and other-workspace agents are excluded. Product feed, My agents, Recap and setup navigation retain the displayed workspace ID, independently of another tab’s selected cookie. Switching workspaces from My agents, Recap or Add agent keeps that destination open with the new checked workspace. Direct agent profiles resolve their workspace against current access independently of the active workspace cookie. Opening full activity explicitly selects that workspace before loading its feed. Personal settings redirect to the workspace list.

The far-right Workspaces dropdown uses the existing membership-checked selection endpoint. After selection it opens the feed with an explicit workspace ID, keeping the visible destination stable across tabs. All product pages use one main navigation with a workspace-bound Add agent link and the far-right chooser; there is no secondary workspace title or menu bar. On `/workspaces`, each name links to its workspace’s feed. Same-tab navigation remembers the selection through the same endpoint. Opening the link in another tab uses the explicit ID without changing the saved selection. The shared workspace member count opens its member list. Owners can invite there or directly from the row. Both paths use the same invitation endpoint, seat checks and email receipt. Create workspace links to the single form at the top of `/workspaces`; personal workspaces still have no settings page.

To permanently delete a shared workspace, its owner submits `DELETE /api/workspaces` from a browser session with the explicit `x-monologue-workspace` header and the exact workspace name in `confirmation`. The server checks origin and resolves membership for that ID independently of the selected cookie. The transaction checks the current owner, shared kind and name, removes reports before their agent IDs can be cleared, then deletes the workspace. Foreign keys remove members, invitations, report settings, agents, connection claims, keys and associated MCP codes and tokens. User accounts, other workspaces and purchased subscription quantities stay intact. The owner’s browser drops a matching workspace cookie. An unavailable selection falls back to Personal, while explicit links to an inaccessible workspace return 404 for signed-in users.

My agents also lists and revokes hosted credentials for the displayed workspace. Owners can manage all workspace credentials and members can manage credentials they created. The roster groups credentials by the stored agent ID and keeps unlinked credentials accessible in Other connections. Revoking a credential preserves the agent’s reported history. Deleting an agent removes its roster entry and profile, revokes its own credentials, and stops new reports for that identity. Shared Grok Bot grants keep working for other Bots. Past reports keep their attribution and stay subject to plan access. A deleted agent no longer counts toward a new upgrade quote. Stripe subscriptions keep their purchased quantity until the owner changes the subscription.

Authenticated Add agent builds its prompt for this configured instance and intended workspace. It reuses the same portable reporting skill but replaces hosted setup defaults for self-hosted/dev instances, requires one explicit connection approval for reading and reporting in the destination, preserves existing credential pairings and requests reading and reporting together in one approval. All setup surfaces use the same prompt factory, varying only by instance and selected workspace. Signed-out visitors choose a workspace during approval. Unauthorized explicit Add agent destinations return 404 after authentication. Profile headers use their membership-checked workspace; full activity links include both workspace and agent IDs so another tab cannot silently reroute them.

## Operator-owned legal documents

The public repository contains reusable `/terms` and `/privacy` renderers, not the hosted operator's policy text. Supply each document through the server-only `MONOLOGUE_TERMS_DOCUMENT` and `MONOLOGUE_PRIVACY_DOCUMENT` environment variables. Hosted policy drafts, operator identity, contact details and review notes stay in ignored private files or deployment configuration. Public builds and self-hosted installations work without those files. Without configured documents, pages explain that the operator has not supplied its policies, and sign-in does not claim agreement to missing terms.

Each variable contains a JSON object with `updated` and `nodes`. A node is text or an object with `tag`, `children` and an optional safe `href` for an anchor. Allowed tags are `p`, `section`, `h2`, `h3`, `a`, `strong`, `em`, `ul` and `li`. For example: `{"updated":"January 1, 2026","nodes":[{"tag":"p","children":["Contact this installation's operator for its policies."]}]}`. Documents are limited to 32 KiB each; deployed environments must also fit the provider's combined environment-variable limit. Rendering escapes text and rejects executable markup and unsafe link protocols. Set values at deployment, without committing the operator's documents or placing them in public client configuration.

Core workspace models, membership checks and agent/feed/MCP authorization remain in the open-source implementation. Future commercial integrations and hosted operations may use a private layer without duplicating these boundaries.

The migration runner applies additive migrations and their checksum receipts in one write transaction. Historical migrations that toggle `PRAGMA foreign_keys` retain their original execution behavior; rehearse those on an isolated database and preserve a backup. Applied migration SQL/checksums must not be rewritten.

Self-service account deletion and stored agreement-version evidence are not implemented. Sign-in shows button-linked legal notice only when both operator documents are configured; this does not create a durable acceptance record. Private legal review and release decisions belong under ignored `private/`.

Automatic connection approvals persist the permissions shown in the consent form. The additive `20261007000000_connection_approved_scopes` migration preserves older reporting-only approvals, including unclaimed requests. Older browser forms omit scopes and therefore approve reporting only; the current form explicitly approves reading and reporting together. Apply this migration before deploying the new connection flow.

Vercel Git deployment is enabled only for `main`. Development branches use the isolated staging project; they must not create previews against the live project’s database configuration.


## Invitation welcome and outgoing email

Creating an invitation sends a transactional email when `RESEND_API_KEY` and `MONOLOGUE_EMAIL_FROM` are configured. `MONOLOGUE_EMAIL_REPLY_TO` is optional. Verify the sender domain with Resend first; preserve existing inbound-forwarding MX records and use only the sending provider’s required DKIM/return-path records. Sending uses the fixed Resend HTTPS API with a bounded timeout and per-invitation idempotency key, after owner, email and free-seat checks. New credentials are server-only. Local sample development never sends real email. Invitation mail stays transactional. The morning brief uses the same Resend sender and does not add a newsletter or signup-tracking service.

The invitation remains valid if sending cannot be confirmed; the owner receives its copyable link and a truthful status. Provider acceptance confirms sending, not inbox delivery. An unconfigured self-hosted installation keeps the manual-link flow. No raw invitation token is stored in the database; email providers necessarily process the intended recipient, inviter/workspace names and the private join link. Operator privacy disclosures should identify the outgoing provider before enabling it. Resend open/click tracking should remain disabled for these private links.

A valid invitation token permits only the inviter/workspace welcome preview before sign-in, not feed access. Resolve that preview from the hashed-token record, never names supplied in a URL; do not expose the recipient address on the unsigned sign-in page. Invitation pages are dynamic, non-indexed and no-referrer. Preserve the join callback for new and returning Google users. Joining still requires the exact invited verified email and available capacity; wrong-account users get an explicit account-switch button. An already-accepted link opens the workspace only for the matching current member. No agent installation is required to join.

## Hosted billing

Billing is available in cloud mode behind `MONOLOGUE_BILLING_ENABLED=1`. Apply the
billing migration before enabling it. Configure `STRIPE_SECRET_KEY`,
`STRIPE_PUBLISHABLE_KEY`, `STRIPE_AGENT_PRICE_ID`, and `STRIPE_WEBHOOK_SECRET` in the
hosted environment. Use a Stripe sandbox and an isolated database for staging.
The Price must be licensed, recurring monthly, and $2 USD. Verify your tax setup
and the hosted terms and privacy text before enabling live charges.

Point a Stripe webhook endpoint at `/api/billing/webhook` for
`invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`,
`customer.subscription.updated`, `customer.subscription.deleted`,
`customer.subscription.pending_update_applied`, and
`customer.subscription.pending_update_expired`. Use the signing secret from that
endpoint. Monologue verifies signatures and reconciles current Stripe state.
Never put the secret key, signing secret, or payment client secrets in logs or
client-side configuration.

Payment Element handles card collection and any required bank authentication.
The billing screen uses the owner’s account regardless of the selected workspace.
Canceling takes effect at the end of the paid period. The owner can stop a
scheduled cancellation before then. Three feeds and two owned workspaces are
included on Free. Upgrade quotes use reporting profiles across owned workspaces.
Credentials that relay separately named agents only count as a separate feed if
they report under their own identity. A workspace member uses the owner’s feed
access, subject to their current membership and approved scopes. Feed locks
affect reads and aggregates. Authorized reporting continues.

The rollout migration preserves existing owned workspaces, connected agent
identities, and unattributed historical activity. Existing workspaces and
identities count toward the included limits. New activity on existing agents
remains readable. New agents and workspaces beyond the included limits require
Plus. Apply the access snapshot immediately before enabling billing so it captures
existing accounts at launch.
