import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixtures = vi.hoisted(() => ({ cloud: vi.fn(), findMany: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ db: { apiKey: { findMany: fixtures.findMany } } }));
vi.mock("@/lib/runtime", () => ({ isCloudMode: fixtures.cloud }));
import { listReportingConnections } from "@/lib/feed-readiness";

beforeEach(() => { vi.clearAllMocks(); fixtures.cloud.mockReturnValue(true); fixtures.findMany.mockResolvedValue([]); });
afterEach(() => { vi.unstubAllEnvs(); });

describe("reporting connection lookup", () => {
  it("uses the configured local key without reading workspace grants", async () => {
    fixtures.cloud.mockReturnValue(false);
    vi.stubEnv("MONOLOGUE_API_KEY", "local-test-key");
    expect(await listReportingConnections("local")).toEqual([{ name: "Your API key", kind: "rest" }]);
    vi.stubEnv("MONOLOGUE_API_KEY", "");
    expect(await listReportingConnections("local")).toEqual([]);
    expect(fixtures.findMany).not.toHaveBeenCalled();
  });

  it("loads only the requested workspace's unrevoked keys", async () => {
    expect(await listReportingConnections("studio")).toEqual([]);
    expect(fixtures.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { workspaceId: "studio", revokedAt: null } }));
  });
});
