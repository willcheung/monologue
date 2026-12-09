import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { isCloudMode } from "../lib/runtime";
import {
  computeFunnel,
  formatFunnelReport,
  loadFunnelInput,
  openFunnelDatabase,
  selectFunnelDatabase,
  type FunnelConnection,
} from "../lib/funnel-stats";

const usage = `Usage: npm run stats:funnel -- [--json]

Print signup, connection, first-report, and weekly active reporting counts, plus a first-touch source breakdown.
Reads the database the app already uses. SELECT only. Add --json for JSON.`;

function loadEnvFile(file: string) {
  if (!existsSync(file)) return;
  for (const rawLine of readFileSync(file, "utf8").split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const stripped = line.startsWith("export ") ? line.slice("export ".length).trim() : line;
    const eq = stripped.indexOf("=");
    if (eq <= 0) continue;
    const key = stripped.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
    let value = stripped.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function redact(message: string, secrets: string[]) {
  return secrets.filter((secret) => secret.length >= 12).reduce((output, secret) => output.split(secret).join("[redacted]"), message);
}

function fail(error: unknown, secrets: string[]): never {
  const message = error instanceof Error ? error.message : "Funnel stats failed";
  console.error(redact(message, secrets));
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage);
    return;
  }
  const unknown = args.filter((arg) => arg !== "--json");
  if (unknown.length) fail(new Error(`${usage}\n\nUnknown argument: ${unknown[0]}`), []);

  loadEnvFile(path.join(process.cwd(), ".env.local"));
  loadEnvFile(path.join(process.cwd(), ".env"));

  const secrets = [process.env.TURSO_AUTH_TOKEN ?? "", process.env.TURSO_DATABASE_URL ?? ""].filter(Boolean);
  let connection: FunnelConnection | undefined;
  try {
    const selected = selectFunnelDatabase({
      demoMode: process.env.MONOLOGUE_DEMO_MODE === "1",
      cloudMode: isCloudMode(),
      tursoDatabaseUrl: process.env.TURSO_DATABASE_URL,
      tursoAuthToken: process.env.TURSO_AUTH_TOKEN,
      databaseUrl: process.env.DATABASE_URL,
      schemaDir: path.join(process.cwd(), "prisma"),
      demoBundlePath: path.join(process.cwd(), "demo", "monologue.db"),
      demoWritablePath: path.join(tmpdir(), "monologue-preview.db"),
      demoWritableExists: existsSync(path.join(tmpdir(), "monologue-preview.db")),
    });
    connection = selected.connection;
    if (connection.kind === "libsql") secrets.push(connection.url, connection.authToken);
    const client = await openFunnelDatabase(connection);
    try {
      const input = await loadFunnelInput(client);
      const report = computeFunnel(input, new Date(), selected.label);
      console.log(args.includes("--json") ? JSON.stringify(report, null, 2) : formatFunnelReport(report));
    } finally {
      client.close();
    }
  } catch (error) {
    fail(error, secrets);
  }
}

await main();
