import { expect, test } from "@playwright/test";

test.skip(process.env.MONOLOGUE_BROWSER_BILLING !== "1", "Requires the isolated billing UI fixture");

// Navigating to a free plan can load the widget before a payment is attempted.
// Every billing scenario uses the fixture, including the account-switch test.
test.beforeEach(async ({ page }) => {
  await page.route("https://js.stripe.com/**", route => route.fulfill({
    contentType: "application/javascript",
    body: `window.Stripe = () => ({
      _registerWrapper() {},
      elements: () => ({
        submit: async () => ({}),
        create: () => {
          let ready;
          let field;
          return {
            on(type, handler) { if (type === 'ready') ready = handler; },
            mount(target) {
              field = document.createElement('p');
              field.textContent = 'Stripe card widget fixture';
              target.appendChild(field);
              ready?.();
            },
            destroy() { field?.remove(); },
          };
        },
      }),
      confirmPayment: async () => ({paymentIntent: {status: 'succeeded'}}),
    });
    window.Stripe.version = "endive";`,
  }));
});

test("opens Subscription from Workspaces and shows the signed-in account's plan", async ({ page, context, baseURL }) => {
  await page.goto("/agents?workspaceId=dev-studio");
  const openWorkspaces = page.getByRole("button", { name: "Workspaces", exact: true });
  const chooser = page.getByRole("region", { name: "Workspace chooser" });
  await openWorkspaces.click();
  await chooser.getByRole("link", { name: "Subscription Plus plan" }).click();
  await expect(page).toHaveURL("/settings/subscription");
  await expect(page.getByText("Current plan: Plus", { exact: true })).toBeVisible();

  // Maya is a member in Alex's workspace and has her own Free plan.
  await context.addCookies([{ name: "monologue-dev-user", value: "dev-maya", url: baseURL! }]);
  await page.goto("/agents?workspaceId=dev-studio");
  await openWorkspaces.click();
  await chooser.getByRole("link", { name: "Subscription Free plan" }).click();
  await expect(page).toHaveURL("/settings/subscription");
  await expect(page.getByText("Current plan: Free", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to My agents", exact: true })).toHaveCount(0);
});

test("shows Pricing in the public header and renders active subscription and cancellation review", async ({ page }) => {
  await page.goto("/pricing");
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation.getByRole("link", { name: "Pricing", exact: true })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Monologue on GitHub" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Included on both plans" })).toBeVisible();
  await expect(page.getByRole("contentinfo")).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));

  await page.getByRole("link", { name: "Get Plus" }).click();
  await expect(page.getByRole("heading", { name: "Plus subscription" })).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByText("Card ending in 4242")).toBeVisible();
  await expect(navigation.getByRole("link", { name: "Pricing", exact: true })).toHaveCount(0);

  await page.getByRole("link", { name: "Cancel subscription" }).click();
  await expect(page.getByRole("heading", { name: "Cancel subscription." })).toBeVisible();
  await expect(page.getByText("Your account keeps 3 included agent feeds and 2 owned workspaces.")).toBeVisible();
  await page.getByRole("link", { name: "Keep subscription" }).click();
  await expect(page.getByRole("heading", { name: "Plus subscription" })).toBeVisible();
});


test("uses Stripe’s card widget and submits without leaving Subscription", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "monologue-dev-user", value: "dev-maya", url: baseURL! }]);
  const requests: string[] = [];
  await page.route("**/api/billing", route => {
    const data = route.request().postDataJSON();
    requests.push(data.action);
    if (data.action === "subscribe") {
      expect(data.quantity).toBe(1);
      return route.fulfill({ json: { clientSecret: "pi_local_secret_fixture" } });
    }
    expect(data.action).toBe("refresh");
    return route.fulfill({ json: { status: "active" } });
  });
  await page.goto("/settings/subscription");
  await expect(page.getByText("Stripe card widget fixture")).toBeVisible();
  await page.getByRole("button", { name: "Subscribe for $2/month" }).click();
  await expect(page.getByText("Confirming payment…")).toBeVisible();
  await expect(page).toHaveURL("/settings/subscription");
  expect(requests).toEqual(["subscribe", "refresh"]);
});
