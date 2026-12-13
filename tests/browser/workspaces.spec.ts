import { expect, test, type Page } from "@playwright/test";
import { reportingWorkspace } from "./reporting-workspace";

function row(page: Page, name: string) {
  return page.getByRole("list", { name: "Your workspaces" }).getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}

test("members can see who has access without owner controls, even on a narrow phone", async ({ page, context, baseURL, isMobile }) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 740 });
  await context.addCookies([{ name: "monologue-dev-user", value: "dev-maya", url: baseURL! }]);
  await page.goto("/workspaces");
  await page.evaluate(() => document.fonts.ready);
  const personal = row(page, "Personal");
  await expect(personal.getByRole("button")).toHaveCount(0);
  await expect(personal.getByRole("link", { name: "Personal", exact: true })).toHaveAttribute("href", "/feed?workspaceId=dev-maya-personal");
  const shared = row(page, "Studio team");
  await expect(shared.getByRole("button", { name: /Invite|More actions|Delete/ })).toHaveCount(0);
  const people = shared.getByRole("link", { name: "View members of Studio team" });
  await expect(people).toHaveAccessibleDescription("2 members have access to this workspace");
  await shared.getByRole("link", { name: "Studio team", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(people).toBeFocused();
  await expect(shared.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(shared.getByRole("tooltip")).toBeHidden();
  await expect(people).toBeFocused();
  if (isMobile) {
    const title = await page.locator(".product-header .brand strong").boundingBox();
    const add = await page.getByRole("link", { name: "Add agent" }).boundingBox();
    expect(title!.x + title!.width).toBeLessThanOrEqual(add!.x);
  }
  await people.click();
  await expect(page).toHaveURL("/settings/workspace?workspaceId=dev-studio");
  await expect(page.getByText("alex@example.test")).toBeVisible();
  await expect(page.getByRole("button", { name: /Invite teammate|Remove/ })).toHaveCount(0);
});

test("workspace names open the right feed and remember a successful selection", async ({ page, context }) => {
  await page.goto("/workspaces");
  const shared = row(page, "Studio team").getByRole("link", { name: "Studio team", exact: true });
  const selected = async () => (await context.cookies()).find(cookie => cookie.name === "monologue-workspace")?.value;
  await expect(shared).toHaveAttribute("href", "/feed?workspaceId=dev-studio");
  await expect(page.getByRole("list", { name: "Your workspaces" }).getByText(/^Open workspace/)).toHaveCount(0);
  const initial = await selected();
  await page.route("**/api/workspaces/select", route =>
    route.fulfill({ status: 503, json: { error: "Please try again." } }), { times: 1 });
  await shared.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Please try again.");
  await expect(page).toHaveURL("/workspaces");
  expect(await selected()).toBe(initial);

  await shared.click();
  await expect(page).toHaveURL("/feed?workspaceId=dev-studio");
  expect(await selected()).toBe("dev-studio");
  await page.goBack();
  await row(page, "Personal").getByRole("link", { name: "Personal", exact: true }).press("Enter");
  await expect(page).toHaveURL("/feed?workspaceId=dev-owner-personal");
  expect(await selected()).toBe("dev-owner-personal");
});

test("opening a workspace name in a new tab leaves the current selection alone", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "monologue-workspace", value: "dev-owner-personal", url: baseURL! }]);
  await page.goto("/workspaces");
  const shared = row(page, "Studio team").getByRole("link", { name: "Studio team", exact: true });
  const [tab] = await Promise.all([
    context.waitForEvent("page"),
    shared.click({ modifiers: ["ControlOrMeta"] }),
  ]);
  await expect(tab).toHaveURL("/feed?workspaceId=dev-studio");
  await expect(tab.getByRole("link", { name: "Agent feed", exact: true })).toHaveAttribute("href", "/feed?workspaceId=dev-studio");
  await expect(page).toHaveURL("/workspaces");
  expect((await context.cookies()).find(cookie => cookie.name === "monologue-workspace")?.value).toBe("dev-owner-personal");
});

test("a new workspace opens its own member page even if another tab switches workspaces", async ({ page, baseURL }, testInfo) => {
  const name = `New team ${testInfo.project.name} ${Date.now()}`;
  let workspaceId = "";
  await page.route("**/api/workspaces", async route => {
    const created = await route.fetch();
    expect(created.status()).toBe(201);
    workspaceId = (await created.json()).workspace.id;
    const switched = await page.request.post("/api/workspaces/select", { headers: { origin: baseURL! }, data: { workspaceId: "dev-studio" } });
    expect(switched.status()).toBe(200);
    const headers = created.headers();
    delete headers["set-cookie"];
    await route.fulfill({ response: created, headers });
  });
  await page.goto("/workspaces");
  await page.getByLabel("Workspace name").fill(name);
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await expect(page.getByRole("heading", { name: name + ".", exact: true })).toBeVisible();
  await expect(page).toHaveURL("/settings/workspace?workspaceId=" + workspaceId);
  await expect(page.getByLabel("Invite by email")).toBeEnabled();
  await expect(page.getByRole("link", { name: "Agent feed", exact: true })).toHaveAttribute("href", "/feed?workspaceId=" + workspaceId);
});

test("invite from a row reserves the right seat and keeps the manual link available", async ({ page, baseURL }, testInfo) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true, value: { writeText: async (text: string) => {
      if (sessionStorage.getItem("copied")) throw new Error("Clipboard permission denied");
      sessionStorage.setItem("copied", text);
    } },
  }));
  const name = `Invites ${testInfo.project.name} ${Date.now()}`;
  const { workspaceId } = await reportingWorkspace(page.request, baseURL!, name);
  const headers = { origin: baseURL!, "x-monologue-workspace": workspaceId };
  const reserved = await page.request.post("/api/workspaces/members", { headers, data: { email: "one@example.test" } });
  expect(reserved.status()).toBe(201);
  await page.goto("/workspaces");
  const target = row(page, name);
  const invite = target.getByRole("button", { name: "Invite to " + name });
  const people = target.getByRole("link", { name: "View members of " + name });
  await expect(people).toHaveAccessibleDescription("1 member has access to this workspace");
  await invite.click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("textbox", { name: "Invite by email" });
  await expect(input).toBeFocused();
  await input.fill("one@example.test");
  await input.press("Enter");
  await expect(dialog.getByRole("alert")).toContainText("already waiting");
  // Another tab switches the active workspace while this invitation is open.
  const switched = await page.request.post("/api/workspaces/select", { data: { workspaceId: "dev-studio" } });
  expect(switched.status()).toBe(200);
  await input.fill("two@example.test");
  await dialog.getByRole("button", { name: "Invite teammate" }).click();
  await expect(dialog.getByRole("status")).toContainText("Share this link");
  const url = dialog.getByRole("textbox", { name: "Invitation link" });
  await expect(url).toHaveValue(/^http:\/\/localhost:3101\/join\?token=.+/);
  await expect(url).toBeFocused();
  await dialog.getByRole("button", { name: "Copy link" }).click();
  await expect(dialog.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("copied"))).toBe(await url.inputValue());
  await dialog.getByRole("button", { name: "Copied" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Copy the selected link");
  await expect(dialog.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect(url).toBeFocused();
  expect(await url.evaluate((field: HTMLInputElement) => field.selectionEnd! - field.selectionStart!)).toBe((await url.inputValue()).length);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(invite).toBeFocused();
  await expect(people).toHaveAccessibleDescription("1 member has access to this workspace");
  await invite.click();
  await expect(dialog).toContainText("All three places are reserved");
  await expect(dialog.getByRole("button", { name: "Invite teammate" })).toHaveCount(0);
  await dialog.getByRole("link", { name: "Manage members" }).click();
  await expect(page).toHaveURL("/settings/workspace?workspaceId=" + workspaceId);
  await expect(page.getByText("two@example.test")).toBeVisible();
  const cancel = (email: string) => page.locator(".workspace-pending").filter({ hasText: email })
    .getByRole("button", { name: "Cancel invitation" }).click();
  await cancel("two@example.test");
  await expect(page.getByRole("button", { name: "Invite teammate" })).toBeEnabled();
  await page.getByLabel("Invite by email").fill("replacement@example.test");
  await page.getByRole("button", { name: "Invite teammate" }).click();
  await expect(page.getByLabel("Invitation link")).toBeVisible();
  await expect(page.getByText("replacement@example.test")).toBeVisible();

  const receipt = page.getByLabel("Invitation link");
  const activeLink = await receipt.inputValue();
  await cancel("one@example.test");
  await expect(page.getByLabel("Invite by email")).toBeEnabled();
  await expect(receipt).toHaveValue(activeLink);
  await page.getByLabel("Invite by email").fill("draft@example.test");
  await cancel("replacement@example.test");
  await expect(receipt).toHaveCount(0);
  await expect(page.getByLabel("Invite by email")).toHaveValue("draft@example.test");
});

test("same-named workspaces keep distinct labels and confirmation targets", async ({ page, baseURL }, testInfo) => {
  const name = `Studio ${testInfo.project.name} ${Date.now()}`;
  const first = await reportingWorkspace(page.request, baseURL!, name);
  const second = await reportingWorkspace(page.request, baseURL!, name);
  const label = (id: string) => name + " · …" + id.slice(-6);
  await page.goto("/workspaces");
  await expect(row(page, label(first.workspaceId)).getByRole("link", { name: label(first.workspaceId), exact: true }))
    .toHaveAttribute("href", "/feed?workspaceId=" + first.workspaceId);
  const secondLabel = label(second.workspaceId);
  const target = row(page, secondLabel);
  await expect(target.getByRole("link", { name: secondLabel, exact: true })).toHaveAttribute("href", "/feed?workspaceId=" + second.workspaceId);
  await target.getByRole("button", { name: "Invite to " + secondLabel }).click();
  await expect(page.getByRole("dialog")).toContainText(secondLabel);
  await page.keyboard.press("Escape");
  await target.getByRole("button", { name: "More actions for " + secondLabel }).click();
  await target.getByRole("button", { name: "Delete workspace" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(secondLabel);
  await expect(dialog).toHaveAccessibleDescription(secondLabel + " Deletion is permanent. This removes the workspace and all its reports for everyone. Agents will disconnect and invite links will stop working. This can’t be undone.");
  await dialog.getByRole("textbox").fill(name);
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(row(page, name)).toBeVisible();
  await expect(row(page, name).getByRole("link", { name: "View members of " + name }))
    .toHaveAttribute("href", "/settings/workspace?workspaceId=" + first.workspaceId);
  expect((await page.request.get("/api/actions", { headers: first.headers })).status()).toBe(200);
  expect((await page.request.get("/api/actions", { headers: second.headers })).status()).toBe(401);
});

test("workspace deletion requires an exact match, survives cancel and failure, and removes the selected row only", async ({ page, baseURL, isMobile }, testInfo) => {
  if (isMobile) await page.setViewportSize({ width: 320, height: 750 });
  const name = `Team ${testInfo.project.name} – Design ${Date.now()}`;
  const { workspaceId, headers } = await reportingWorkspace(page.request, baseURL!, name);
  await page.goto("/workspaces");
  const target = row(page, name);
  const more = target.getByRole("button", { name: "More actions for " + name });
  const remove = target.getByRole("button", { name: "Delete workspace" });
  const dialog = page.getByRole("dialog", { name: "Delete workspace?" });
  const submit = dialog.getByRole("button", { name: "Delete permanently" });
  const input = dialog.getByRole("textbox");
  let requests = 0;
  await page.route("**/api/workspaces", route => {
    if (route.request().method() !== "DELETE") return route.continue();
    expect(route.request().headers()["x-monologue-workspace"]).toBe(workspaceId);
    expect(route.request().postDataJSON()).toEqual({ confirmation: name });
    requests++;
    if (requests === 1) return route.fulfill({ status: 503, json: { error: "Please try again." } });
    return route.continue();
  });
  await more.click();
  await expect(remove).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(remove).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await page.getByRole("heading", { name: "Workspaces." }).click();
  await expect(remove).toHaveCount(0);
  await more.click();
  await remove.click();
  await expect(dialog).toContainText("Deletion is permanent");
  await expect(dialog).toContainText("can’t be undone");
  await expect(dialog).toContainText(name);
  await expect(input).toBeFocused();
  await expect(submit).toBeDisabled();
  await input.fill(name.toLowerCase());
  await input.press("Enter");
  await expect(submit).toBeDisabled();
  await input.fill(name);
  await expect(submit).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(more).toBeFocused();
  await more.click();
  await remove.click();
  await expect(input).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  expect(requests).toBe(0);

  await more.click();
  await remove.click();
  await input.fill(name);
  await submit.click();
  await expect(dialog.getByRole("alert")).toContainText("Please try again.");
  expect((await page.request.get("/api/actions", { headers })).status()).toBe(200);
  expect((await page.request.post("/api/workspaces/select", { data: { workspaceId: "dev-studio" } })).status()).toBe(200);
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await expect(target).toHaveCount(0);
  expect(requests).toBe(2);
  await expect(page.getByRole("status").filter({ hasText: "Deleted " + name })).toBeFocused();
  await page.getByLabel("Workspace name").pressSequentially("New team");
  await expect(page.getByLabel("Workspace name")).toHaveValue("New team");
  await expect(page.getByRole("link", { name: "Agent feed", exact: true })).toHaveAttribute("href", "/feed?workspaceId=dev-studio");
  expect((await page.request.get("/api/actions", { headers })).status()).toBe(401);
  await page.reload();
  await expect(target).toHaveCount(0);
  await expect(row(page, "Studio team")).toBeVisible();
  await expect(row(page, "Personal")).toBeVisible();
  await page.goto("/settings/workspace?workspaceId=" + workspaceId);
  await expect(page.getByText("alex@example.test")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
});
