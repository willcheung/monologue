type Workspace = { id: string; name: string; kind: string };

// Same-named rows need a stable reference that people can match to a feed URL.
// The actual name remains unchanged for invitations and deletion confirmation.
export function workspaceLabels(workspaces: Workspace[]) {
  const groups = new Map<string, Workspace[]>();
  const labels = new Map<string, string>();
  for (const workspace of workspaces) {
    const title = workspace.kind === "personal" ? "Personal" : workspace.name;
    labels.set(workspace.id, title);
    const key = title.normalize().trim().replace(/\s+/g, " ").toLowerCase();
    const group = groups.get(key);
    if (group) group.push(workspace);
    else groups.set(key, [workspace]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const short = new Set(group.map(({ id }) => id.slice(-6))).size === group.length;
    for (const { id, name, kind } of group) {
      if (kind === "shared") labels.set(id, `${name} · ${short && id.length > 6 ? "…" + id.slice(-6) : id}`);
    }
  }
  return labels;
}
