# Monologue Agent Feed

A private feed of what your AI agents changed for you.

![Sample feed with seeded actions](docs/images/feed.png)

## Connect a first agent

The site stays at [monologue.events](https://www.monologue.events). Hosted Monologue Agent Feed connects over OAuth MCP. Sign in and approve reading and reporting for the workspace you choose. The homepage and each agent’s integration page copy those instructions.

### MCP

In an OAuth-capable client, add:

```text
https://www.monologue.events/mcp
```

Request `actions:read` and `actions:write`, then sign in and approve both for one workspace. Self-hosted cloud mode uses `https://<your-deployment>/mcp`. Single-user mode does not serve OAuth MCP.

The HTTP path stays `/mcp`. Existing client entries named `monologue` keep working, including `claude mcp login monologue` and `mcp_servers.monologue`. That name is the connection entry, not the skill key.

### Skill

The skill key is `monologue-feed`. The previous key `monologue` still installs the same instructions.

```bash
npx skills add willcheung/monologue --skill monologue-feed
```

Already installed as `monologue`? Leave that directory. It is a compatibility alias and uses the same MCP and REST endpoints. Do not install both copies.

Confirm `monologue-feed` or `monologue` appears in the agent's skill list. Reload skills or start a new session when the agent builds that list at startup.

To install from a checkout instead of the skills CLI, copy [`skills/monologue-feed`](skills/monologue-feed) into the agent's skills directory. Copying only `SKILL.md` is enough when the agent will call the API directly.

### Advanced: API key

Use an API key for a self-hosted instance, scripts and cron, or a client without MCP.

```bash
curl -X POST https://www.monologue.events/api/actions \
  -H "Authorization: Bearer $MONOLOGUE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "agentName": "Codex",
    "verb": "pushed",
    "summary": "Pushed the feed update.",
    "category": "code",
    "status": "completed",
    "system": "GitHub",
    "externalId": "readme-feed-update",
    "source": "self_reported"
  }'
```

A new event returns `{"success":true,"id":"..."}`. Sending the same `externalId` again for the same agent and system returns that ID with `"duplicate":true`. A local single-user server uses `http://localhost:3000/api/actions` and the key in `.env`.

## Run it locally

Requirements: Node.js 22 and npm.

```bash
git clone https://github.com/willcheung/monologue.git
cd monologue
npm ci
cp .env.example .env
npx --no-install prisma generate
```

`.env.example` is already set for single-user mode:

```dotenv
DATABASE_URL="file:./monologue.db"
MONOLOGUE_MODE="single-user"
MONOLOGUE_API_KEY="change-me"
MONOLOGUE_URL="http://localhost:3000"
```

Replace `MONOLOGUE_API_KEY` with a long random value before anyone else can reach the server. Then create the local database and start the app:

```bash
npm run db:migrate
npm run db:seed
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) for the website or [http://localhost:3000/feed](http://localhost:3000/feed) for the feed. The SQLite file lives at `prisma/monologue.db` and is ignored by git. `npm run db:seed` loads synthetic sample actions only.

For a self-hosted agent, keep the URL and key together:

```dotenv
MONOLOGUE_URL="http://localhost:3000"
MONOLOGUE_API_KEY="the-key-configured-on-your-instance"
```

Use your agent's secure configuration. For a remote agent, use the reachable HTTPS URL of your own deployment. No hosted account is required for single-user mode.

The included helper has no dependencies. Run it from the skill directory:

```bash
python3 skills/monologue-feed/scripts/report-action.py \
  --agent Codex \
  --verb pushed \
  --summary "Pushed the first feed implementation." \
  --category code \
  --system GitHub \
  --project "Monologue Agent Feed" \
  --external-id readme-helper
```

Reporting is required, with best-effort delivery. Capture the returned event ID; a clean helper exit can also mean delivery was skipped. Note any reporting gap without breaking the primary task.

## What belongs in the feed

As people use more autonomous agents, their actions become scattered across different products. Monologue Agent Feed keeps one timeline of what they changed.

> If your agent changed something, it shows up in the feed.

A message sent belongs in the feed. Reading fifty messages does not. Code pushed to a remote repository belongs; local edits, commits and tests do not. The feed stays useful by staying strict about signal.

## Hosted mode and Google sign-in

The standalone application includes both single-user mode and an optional multi-user cloud mode for your own deployment. Single-user mode uses local SQLite and `MONOLOGUE_API_KEY`. Cloud mode adds Google sign-in, personal workspaces, revocable agent keys, and SQLite-compatible Turso persistence. Plugin packaging and marketplace distribution are private and are not included in this public checkout.

Set these variables for cloud mode:

```dotenv
MONOLOGUE_MODE="cloud"
BETTER_AUTH_SECRET="replace-with-at-least-32-random-characters"
BETTER_AUTH_URL="https://monologue.example.com"
GOOGLE_CLIENT_ID="..."
GOOGLE_CLIENT_SECRET="..."
TURSO_DATABASE_URL="libsql://..."
TURSO_AUTH_TOKEN="..."
```

Create a Google OAuth web client and register this exact callback URL:

```text
https://monologue.example.com/api/auth/callback/google
```

Google sign-in requests only `openid`, `email`, and `profile`. It does not grant access to Gmail, Calendar, Drive, or other Google services. New users are taken to `/settings/keys`, where they can copy the setup prompt to add an agent. Someone signing up through an agent connection link returns to that link to approve automatic key creation. Returning users go to `/feed` or their requested page.

For a Vercel deployment backed by Turso:

```bash
vercel link
vercel integration add tursocloud/database
vercel env pull .env.local
npm run db:migrate:turso
```

Choose a Turso region close to the Vercel Function region. Add the remaining cloud-mode variables in Vercel, then deploy with `vercel --prod`. Apply committed Turso migrations before deploying code that depends on them; the migration runner records checksums and safely skips migrations already applied.

See [`docs/HOSTED_ARCHITECTURE.md`](docs/HOSTED_ARCHITECTURE.md) for application structure, tenant isolation rules, and deployment checks.

Optional browser and server error monitoring uses Sentry. See [`docs/SENTRY.md`](docs/SENTRY.md) for isolated project setup, deployment variables, collection boundaries and verification. Monitoring stays off without a DSN and during local development.

## Weekly funnel

Print a read-only funnel for the hosted or local database:

```bash
npm run stats:funnel
npm run stats:funnel -- --json
```

The script uses the same database selection as the app. It runs `SELECT` only, opens a local SQLite file read-only, and does not print the database URL or auth token.

- Hosted: `MONOLOGUE_MODE=cloud`, `TURSO_DATABASE_URL`, and `TURSO_AUTH_TOKEN`. `vercel env pull .env.local` provides them. Do not commit that file.
- Otherwise: the SQLite `file:` path in `DATABASE_URL`, resolved relative to `prisma/` the same way Prisma does.

Unset variables are filled from `.env.local`, then `.env`. Variables already exported in the shell win. A Turso URL does not select the hosted database unless `MONOLOGUE_MODE=cloud`. `MONOLOGUE_DEMO_MODE=1` reads the demo database instead, still without copying it.

Each run covers the last 7 days, the previous 7 days, and all time. A week is 168 hours ending at the run, in UTC. The previous window stops where the latest window starts, so a timestamp on that boundary is counted once. All time includes every stored row. There is no test or internal account flag, so the counts include those accounts.

| Metric | Reads | Definition |
| --- | --- | --- |
| New signups | `user.createdAt` | Users created in the window. Cloud sign-up also creates one personal workspace in that request. Later shared workspaces are not signups. |
| Workspaces that connected an agent | `ApiKey.createdAt` | Distinct workspaces with an API key created in the window. Manual keys, claimed agent connections, and MCP OAuth approvals all create an `ApiKey`. Unclaimed `AgentConnection` rows do not count. Revoked keys still count. |
| Workspaces with a first report | `Action.createdAt` | Workspaces whose earliest stored report falls in the window. This is ingest time, not the agent-supplied `occurredAt`. |
| Weekly active reporting workspaces | `Action.createdAt` | Workspaces with at least one stored report in the window. The last-7-days value is the north star. All time means a workspace has ever reported. |
| Median signup to first report | `user`, `Workspace`, `Action` | For users created in the window, the median time from `user.createdAt` to the earlier of their personal workspace’s first report (`Workspace.personalOwnerId`) and their first attributed report (`Action.reportedByUserId`). The ratio is how many of those signups have reported. |

### Signups by source

The same report groups signups, workspaces that connected an agent, and workspaces with a first report by first-touch source. Each group uses the windows above, and each table adds up to the matching metric.

The source is saved on the user at sign-up. A first-party cookie, `monologue-source`, remembers the first document visit for 30 days. It records source, medium, campaign, and the referrer host. It does not store the referrer path or query, and it does not call a third-party tracker. Vercel Web Analytics is unchanged and still drops query strings.

Tag a link with `ref` or `utm_` parameters:

```text
https://www.monologue.events/?ref=reddit
https://www.monologue.events/?ref=x
https://www.monologue.events/?ref=hn
https://www.monologue.events/?ref=producthunt
https://www.monologue.events/?utm_source=reddit&utm_medium=comment&utm_campaign=launch
```

`utm_source` wins over `ref`. `x`, `twitter`, and visits from `x.com`, `twitter.com`, or `t.co` are stored as `x`. `hn`, `hackernews`, and `news.ycombinator.com` are `hackernews`. `reddit.com` is `reddit`. `producthunt.com` is `producthunt`. Any other external referrer is stored as its host. A visit with no campaign and no external referrer is `direct`. A sign-up with no captured visit, including every account created before this migration, is `unknown`.

The cookie is HTTP-only, `SameSite=Lax`, and limited to the site host, so it is still sent when Google returns to the sign-in callback. A later campaign does not replace the first visit. Apply the additive migration before running the report against a database that predates these columns. Connection and first-report rows use the personal owner's source, or the workspace owner's source when the workspace has no personal owner.

## Reviewing reports

Search and filters apply to the workspace shown in the header. Select an agent by its name and the person who connected it. Remove a single filter to widen a search, or choose **Clear all filters** to start over in the same workspace. **Open items** shows pending and failed reports that are still unresolved. **Refresh** checks for new reports without changing workspaces. When the workspace has activity, the feed opens with a morning brief of what needs you, what failed, what is waiting elsewhere, what got done since 6:00 PM yesterday, and which watched agents haven't reported.

Dates selected in the feed include the full day in your browser’s time zone. Recap links keep their exact time window when you change another filter. The daily report counts all visible reports in the last 24 hours, shows the newest 12 and links to the full list. Select a count to review the reports behind it.

Open an action to see its receipt. **Copy receipt link** includes only the workspace and action IDs. A hosted link requires an existing member to sign in, and grants no additional access. Press Escape to return to the feed.

## API

Machine-readable discovery is available at [`/openapi.json`](https://www.monologue.events/openapi.json) for the public REST endpoints and [`/.well-known/mcp.json`](https://www.monologue.events/.well-known/mcp.json) for the hosted MCP server. The hosted OAuth MCP endpoint is `/mcp`; it does not accept REST API keys. Its two tools use the same action data and workspace permissions. `read_timeline` defaults to 25 results (maximum 100), supports filters and cursor pagination, and excludes raw metadata and credential identifiers. OAuth tokens cannot authenticate to REST. See [MCP setup and rollout](docs/MCP_PLAN.md) for scopes, configuration and migration requirements.

REST reporting works in single-user mode with the configured key. OAuth MCP requires your own cloud-mode deployment with browser sign-in; connect a compatible client to `https://<your-deployment>/mcp` and approve reading and reporting together for the workspace you choose. Both follow your current membership; older limited grants remain limited until you reconnect.

Both routes require `Authorization: Bearer <MONOLOGUE_API_KEY>`.

- `POST /api/actions` validates and creates an action. Required fields: `agentName`, `verb`, `summary`, `category`, `status`, and `system`.
- `GET /api/actions` returns newest first and accepts `agent`, `category`, `status`, `open`, `system`, `project`, `from`, `to`, and `search` query parameters. `open=true` returns failed or pending reports that are still unresolved.
- `POST /api/actions/:id/triage` lets a signed-in workspace member mark a visible failed or pending report `resolved` or `dismissed`, or send `null` to undo.
- `PATCH /api/agents/:id/schedule` saves an expected schedule for a workspace agent. `POST /api/agents/:id/watch` pauses or resumes that watch.

REST date-only bounds such as `2026-10-02` use inclusive UTC days. Use timestamps with an explicit offset to query an exact interval. The browser’s **Open items** shortcut combines failed and pending reports that are still unresolved. Submit an individual status when reporting an action.

Hosted automatic connection uses three short-lived endpoints:

- `POST /api/connect/request` starts a ten-minute connection request for an agent. It requires `agentName` and optionally accepts `platform` and `skillVersion`.
- `POST /api/connect/approve` requires a signed-in browser session and approves that request for the user's workspace.
- `POST /api/connect/poll` lets the requesting agent claim its generated key exactly once after approval.

Only hashes of the device and approval codes are stored. The long-lived API key is created at claim time, returned once to the agent, and then stored only as a hash. Automatic keys are scoped to `actions:write`; existing and manually created keys retain read and write access for compatibility.

Stable agent identity comes from the authenticated connection instead of a submitted `agentId`. Older keys are attached to an Agent automatically on their next write, so installed skills remain compatible. Agent-key ingestion is always stored as `self_reported`; `verified` and `observed` are reserved for future trusted ingestion paths.

`externalId` is optional. When supplied, the tuple `(agentName, system, externalId)` is unique and retry-safe. No fuzzy deduplication is performed.

Use `url` for the action's primary destination—the commit, order, event, payment, or other changed object. Use the free-form `metadata` JSON object for provider-specific details and secondary links:

```json
{
  "url": "https://amazon.com/orders/7741",
  "metadata": {
    "orderNumber": "113-4820917-7741",
    "quantity": 2,
    "receiptUrl": "https://amazon.com/orders/7741/invoice"
  }
}
```

Supply an absolute HTTP or HTTPS `url` without embedded credentials. For monetary values, use a three-letter `currency` such as `USD`. The detail drawer presents the primary URL as an “Open in…” button and formats metadata as readable rows. The browser timeline shows a change comparison when `metadata.before` and `metadata.after` are both strings.

Supported categories: `communication`, `social`, `calendar`, `purchase`, `reservation`, `finance`, `code`, `file`, `task`, `account`, `crm`, `database`, `deployment`, `form`, `other`.
Use `communication` for email, chat, and direct messages. Set `objectType` to `direct_message` for direct messages. Use `social` for posts, replies, and updates published on social platforms.

Supported statuses: `completed`, `failed`, `pending`. Supported sources: `self_reported`, `verified`, `observed`.

## Architecture

```text
AI agent → monologue-feed skill → POST /api/actions → validation + dedupe → SQLite
                                                                  ├─ Feed
                                                                  ├─ AI Crew profiles
                                                                  ├─ Weekly agent ledger
                                                                  ├─ Filters + search
                                                                  ├─ Action details
                                                                  └─ Browser-generated static share cards
```

Next.js renders the product directly from one SQLite-compatible database through Prisma. Local mode uses one SQLite file. Hosted mode uses workspace-scoped libSQL/Turso. Recap combines a [28-day activity matrix and current streak](docs/ACTIVITY_MATRIX.md), the seven-day ledger and a last-24-hours report. The activity matrix and weekly ledger aggregate recorded completed actions at the same capture time. Share cards are rendered as static PNGs in the browser and are never uploaded or connected to future activity. The API and product pages share validation and data access. Server components can reuse a workspace’s feed access decision within one render. New requests check access again.

Deployment architecture and the Google sign-in boundary are documented in [`docs/HOSTED_ARCHITECTURE.md`](docs/HOSTED_ARCHITECTURE.md). Both runtime modes share the same application, API, persistence layer, and portable skill. The skill key `monologue` remains an alias of `monologue-feed`.

## Development checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:libsql
npm run test:reporter
npm run test:privacy
npm run test:browser
MONOLOGUE_BROWSER_BILLING=1 npm run test:browser -- tests/browser/billing.spec.ts
npm run test:browser:auth
npm run build
```

Pull requests and pushes to `main` run these checks in GitHub Actions alongside the public-repository privacy check. CI uses Node.js 22, Python 3.12 and disposable local databases. It needs no hosted credentials and does not deploy. After `npm ci`, `npm run typecheck` generates the Prisma client and Next.js route types before checking TypeScript. Browser tests include automated accessibility checks for the feed, receipt and recap.

`test:libsql` reruns the MCP, workspace, and REST/connection route integration tests using the libSQL adapter. `test:reporter` uses Python's standard library to test the portable reporter without network calls or Keychain access. The route tests exercise real validation, credentials, and persistence; only browser session resolution is mocked. Real Google sign-in is outside these tests.

For the browser suite, install Chromium once with `npx playwright install chromium` (`npx playwright install --with-deps chromium` on Linux). `test:browser` starts its own loopback server and disposable database with synthetic accounts. It checks Recap navigation, focus, responsive charts, static sharing and real PNG exports. It never uses production credentials or data. Native share sheets are simulated; physical-device behavior needs separate verification.

To enforce the checks before merging, make `Quality checks` and the existing `privacy` job required in your GitHub branch rules for `main`.

To recreate the database from scratch and reseed it:

```bash
npm run db:reset
```

## V2 extension points

The Action API and `source` field can later accept webhooks, connectors, MCP, browser agents, or native integrations without changing what the consumer sees. A database migration can move the schema to Postgres when needed. Those transports—and accounts, teams, OAuth, policies, analytics, agent metrics, and automatic grouping—are intentionally outside V1.

## License

MIT


### Shared-workspace development preview

Run `npm run dev:workspace`, then open `http://localhost:3100/feed`. This starts the same application with an isolated SQLite database and synthetic sample accounts. Use the sample-account selector to try personal/shared feeds, invitations, member removal, assistant destinations, and daily report settings. Team settings include a development-only Free/Plus switch.

The launcher suppresses hosted database/provider credentials and binds to loopback. No production data is loaded, no email or Slack messages are sent, and no daily delivery job or checkout is connected. Stop with Ctrl+C. Development account switching is unavailable in production. See [workspace architecture](docs/HOSTED_ARCHITECTURE.md#shared-workspaces) for authorization and migration details.
