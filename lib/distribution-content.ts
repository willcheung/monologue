import { SETUP_PROMPT } from "./setup-prompt";

export const PUBLIC_SITE_URL = "https://www.monologue.events";

export const INTEGRATIONS = [
  {
    slug: "cursor", name: "Grok Build (formerly Cursor)", method: "MCP and reporting skill",
    description: "Keep the code your Grok Build agent pushes and deploys in one private feed.",
    example: "Pushed the checkout fix to GitHub.",
    note: "Use Grok Build's supported MCP connection and install the portable reporting skill. Confirm monologue-feed is available in your agent session. The monologue key still installs the same skill.",
    commands: ["npx skills add willcheung/monologue --skill monologue-feed --agent cursor"],
  },
  {
    slug: "grok-bot", name: "Grok Bot", method: "MCP and reporting skill",
    description: "Keep a record of the work Grok Bot completes across your apps.",
    example: "Created a follow-up task and saved the link.",
    commands: [],
  },
  {
    slug: "muse", name: "Muse", method: "MCP and reporting skill",
    description: "Keep a record of emails sent, meetings changed, and purchases made by Muse.",
    example: "Sent the counteroffer to the dealer.",
    note: "Paste the prompt into Muse and connect over MCP when it offers a connector. If Muse has no MCP connector, use an API key for a self-hosted instance, scripts and cron, or a client without MCP. Monologue Agent Feed does not give Muse access to your email or shopping accounts.",
    commands: [],
  },
  {
    slug: "claude-code", name: "Claude Code", method: "MCP and reporting skill",
    description: "Keep GitHub pushes, pull requests, and deployments from Claude Code in one feed.",
    example: "Opened the pull request for the checkout fix.",
    note: "Paste the setup prompt into Claude Code, or install the portable skill below. Confirm the monologue-feed skill is available in your session. The monologue key still installs the same skill. One connection approval enables reading and reporting in your chosen workspace. Local edits and tests stay out of the feed.",
    commands: ["npx skills add willcheung/monologue --skill monologue-feed --agent claude-code"],
  },
  {
    slug: "openclaw", name: "OpenClaw", method: "MCP and reporting skill",
    description: "Keep a record of the messages, bookings, and other changes your OpenClaw agent reports.",
    example: "Booked the appointment and received a confirmation.",
    note: "Connect over MCP in the profile that will run your tasks, or install the portable skill below. If that runtime has no MCP, use an API key. Confirm monologue-feed is discoverable in any worker or scheduled agent run that needs it. The monologue key still installs the same skill. A ClawHub listing is a separate publication step, not required for this setup.",
    commands: ["npx skills add willcheung/monologue --skill monologue-feed --agent openclaw"],
  },
  {
    slug: "codex", name: "Codex", method: "MCP and reporting skill",
    description: "Find the code your Codex agent pushed and the releases it deployed, without digging through chats.",
    example: "Pushed the fix to GitHub and deployed the release to Vercel.",
    note: "Paste the setup prompt into Codex, or install the skill with the command below. Confirm monologue-feed appears in the available skills; monologue still works. Reload skills or start a new session if needed. A push and a deployment are separate actions. Local builds and dev-server restarts are not logged.",
    commands: ["npx skills add willcheung/monologue --skill monologue-feed --agent codex"],
  },
  {
    slug: "hermes", name: "Hermes", method: "MCP and reporting skill",
    description: "Give your Hermes agent a private place to report the things it changes for you.",
    example: "Published the listing and saved its URL.",
    note: "Paste the prompt into Hermes. Check that monologue-feed or monologue appears in the agent's available-skills list, including any delegated workers. Installing a file alone is not enough if the session cannot discover it.",
    commands: ["npx skills add willcheung/monologue --skill monologue-feed --agent hermes-agent"],
  },
] as const;

export function getIntegration(slug: string) {
  return INTEGRATIONS.find((integration) => integration.slug === slug);
}

const STARTER_BOUNDARY = "Keep your existing permissions and approval rules. Ask before any new access or commitment. Research and drafts stay in our chat. After an authorized external action or meaningful attempt, report its actual outcome to Monologue Agent Feed and include a result or receipt URL when available. Never invent an action, receipt, or successful outcome.";

export function getAgentStarters(setupPrompt = SETUP_PROMPT) { return [
  {
    slug: "personal-assistant", name: "Personal assistant", description: "Help with emails and calendar changes, with a record you can revisit.",
    prompt: `${setupPrompt}\n\nHelp me with emails and scheduling. First, tell me which apps you can already use, then ask what I want help with. Draft replies and proposed calendar changes for me to review. ${STARTER_BOUNDARY}`,
  },
  {
    slug: "shopping-helper", name: "Shopping helper", description: "Compare options first. Keep order and booking receipts after you approve a purchase.",
    prompt: `${setupPrompt}\n\nHelp me compare products, prices, and booking options. Ask what I need and my budget first. Do not buy, book, or start a subscription until I approve the specific item and total cost. ${STARTER_BOUNDARY}`,
  },
  {
    slug: "coding-agent", name: "Coding agent", description: "Keep pushes, pull requests, and shared deployments separate from local development.",
    prompt: `${setupPrompt}\n\nHelp me work on my software project. Ask which repository and task to work on. Local edits, commits, tests, builds, and dev-server restarts do not belong in the feed. Report a remote push, pull request change, or shared deployment as its own action, with the commit, pull request, or deployment URL when available. ${STARTER_BOUNDARY}`,
  },
] as const; }

export const AGENT_STARTERS = getAgentStarters();
