<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Monologue Agent Feed repository rules

Read [`docs/HOSTED_ARCHITECTURE.md`](docs/HOSTED_ARCHITECTURE.md) before changing routes, authentication, persistence, tenancy, deployment configuration, or repository structure.
Read [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md) before changing product copy, page layout, components, typography, color, or interaction design.

- This repository is the source of truth for the public website, hosted product, ingestion API, database schema, and portable monologue-feed skill. Do not create a second implementation or a cloud-only fork.
- Keep product routes in `app/`, reusable UI in `components/`, domain and server logic in `lib/`, database models and migrations in `prisma/`, the agent integration in `skills/monologue-feed/` (compatibility alias: `skills/monologue/`), and automated checks in `tests/`.
- Keep browser session authentication separate from agent ingestion keys.
- In hosted mode, every action read and write must be scoped to a workspace. Never accept a workspace ID from an untrusted payload as authorization.
- Google sign-in is authentication only. Request identity scopes only; Gmail, Calendar, Drive, and other Google API access require separate future integrations and explicit consent.
- Never commit secrets, database files, generated build output, raw API keys, OAuth client secrets, or production data.
- Keep distribution strategy, product sizing, roadmaps, channel status, publisher checklists, real marketplace submissions, reviewer details, private QA notes and demo URLs in ignored `private/` files. All plugin packaging, marketplace manifests, builders, package tests, and publisher guides also belong under ignored `private/`. Public source and documentation support the standalone, self-hosted application and portable skill, and must build and test without private files. Keep the shared application implementation in one repository; private wrappers reuse it without duplicating it. Run `npm run test:privacy` before pushing; never force-add ignored release material.
- SQLite remains the local persistence layer. The planned hosted database is SQLite-compatible libSQL/Turso so both modes can share one schema.
- Prefer one application and one deployment. A new repository requires a concrete ownership or release boundary documented in the architecture guide first.
- Put validation, scopes, tenancy, retry and pagination regressions at the REST/MCP boundaries. Add browser tests under `tests/browser/` for navigation, focus and rendering bugs that protocol tests cannot catch. Before merging a UI change, run `npm run test:browser` alongside the existing checks; use only its disposable fixtures, never production credentials or data.

## Skills for development and marketing

- Use the installed gstack skills for relevant planning, engineering review, design review, test coverage audits and QA. Match the workflow to the scope of the change, and prefer API/MCP checks for business behavior; use browser checks for navigation, focus and rendering.
- Use Corey Haines's `marketingskills` collection for marketing work, including website copy, integration descriptions and marketplace listings. Start from existing product context, use `copywriting` for drafts and `copy-editing` for review; use `directory-submissions` for listing strategy and `launch` for launch work when relevant.
- Keep Monologue Agent Feed's marketing context at ignored `private/product-marketing.md`, and read it before marketing tasks if it exists. This location overrides skills' default `.agents/product-marketing.md` path. Keep strategy and marketplace drafts under ignored `private/` as required above; use verified product behavior and evidence for claims.
