// The smoke test: one happy path through the real app, in a real browser, against the real API
// and a real database. It answers one question the other tests can't: do the pieces work
// together, the way a person uses them? Not a suite; the rules and the edge cases are tested
// closer to the code (README, "Testing and CI").
//
// Everything is found the way a screen reader finds it: by role and by label or name
// (getByRole, getByLabel). No CSS classes and no test ids, so a test that passes also says the
// control has a name, and restyling a page doesn't break it.
//
// Run with `npm run test:e2e` (playwright.config.ts has what it needs).

import { expect, test, type Page } from "@playwright/test";

// Seed's local account (src/Db/Users/LocalAccount.cs): Member in Acme Corporation, Admin in
// Globex Industries. The audit log needs audit.view, which only the Admin role has, so the
// test works in Globex.
const email = "admin@example.com";
const password = "LocalDevOnly!Admin1";
const tenant = "Globex Industries";

// Names made in this run end with this, so a run doesn't depend on what earlier runs left.
const run = Date.now().toString(36);

// The number on the dashboard's Customers card.
async function customerCount(page: Page): Promise<number> {
  const card = page.getByRole("listitem").filter({
    has: page.getByRole("heading", { name: "Customers", exact: true }),
  });
  await expect(card.getByRole("paragraph").first()).toHaveText(/^[\d,]+$/);
  const text = await card.getByRole("paragraph").first().innerText();
  return Number(text.replaceAll(",", ""));
}

// What the browser refused under the Content-Security-Policy (the dev server sends the
// deployed policy plus its own needs: src/csp.ts). Chromium reports each refusal in the
// console; each test ends by checking there were none.
function policyViolations(page: Page): string[] {
  const violations: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) {
      violations.push(message.text());
    }
  });
  return violations;
}

async function signOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
}

test("sign in, add and edit a customer, see it in the audit log and on the dashboard", async ({
  page,
}) => {
  const violations = policyViolations(page);
  const name = `Smoke Test ${run}`;

  await test.step("a signed-out visitor is sent to sign in, and back afterwards", async () => {
    await page.goto("/customers");
    await expect(page).toHaveURL(/\/sign-in\?returnUrl=%2Fcustomers$/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Customers", level: 1 }),
    ).toBeVisible();
  });

  await test.step(`switch to ${tenant}`, async () => {
    // A sign-in starts in the tenant used last, so it may be this one already.
    const switcher = page.getByRole("button", { name: /^Tenant:/ });
    if ((await switcher.innerText()).includes(tenant)) {
      return;
    }

    await switcher.click();
    await page.getByRole("button", { name: tenant, exact: true }).click();
    await expect(
      page.getByRole("button", { name: `Tenant: ${tenant}` }),
    ).toBeVisible();
  });

  let before = 0;
  await test.step("the dashboard has a number of customers", async () => {
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard", level: 1 }),
    ).toBeVisible();
    before = await customerCount(page);
  });

  await test.step("add a customer", async () => {
    await page.getByRole("link", { name: "Customers", exact: true }).click();
    await page.getByRole("link", { name: "New customer" }).click();
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Email (optional)").fill(`smoke.${run}@example.com`);
    await page.getByRole("button", { name: "Add customer" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Customer added." }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  });

  await test.step("find it in the list, and edit it", async () => {
    await page.getByRole("link", { name: "All customers" }).click();
    await page.getByRole("searchbox", { name: "Search customers" }).fill(name);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(
      page.getByText(`1 customer starting with "${name}"`),
    ).toBeVisible();
    await page.getByRole("link", { name, exact: true }).click();

    await page.getByLabel("Phone (optional)").fill("+1 555 0100");
    await page.getByLabel("Notes (optional)").fill("Edited by the smoke test.");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Saved." }),
    ).toBeVisible();

    // The customer's own history has the change, with what the fields became.
    const history = page.getByRole("region", { name: "History" });
    await expect(history.getByRole("listitem")).toHaveCount(2);
    await expect(history.getByText("+1 555 0100")).toBeVisible();
  });

  await test.step("the audit log has both entries, newest first", async () => {
    await page.getByRole("link", { name: "Audit log" }).click();
    await expect(
      page.getByRole("heading", { name: "Audit log", level: 1 }),
    ).toBeVisible();
    const rows = page.getByRole("row").filter({ hasText: name });
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Local Admin");
    await expect(rows.first()).toContainText(/changed/i);
    await expect(rows.last()).toContainText(/added/i);
  });

  await test.step("the dashboard counts one more customer", async () => {
    await page.getByRole("link", { name: "Dashboard" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard", level: 1 }),
    ).toBeVisible();
    await expect.poll(() => customerCount(page)).toBe(before + 1);
  });

  await test.step("delete it again, so runs don't pile up customers", async () => {
    await page.getByRole("link", { name: "Customers", exact: true }).click();
    await page.getByRole("searchbox", { name: "Search customers" }).fill(name);
    await page.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name, exact: true }).click();
    await page.getByRole("button", { name: "Delete customer" }).click();
    const confirm = page
      .getByRole("group")
      .filter({ hasText: `Delete ${name}?` });
    await confirm.getByRole("button", { name: /^Delete/ }).click();
    await expect(
      page.getByRole("status").filter({ hasText: `Deleted: ${name}` }),
    ).toBeVisible();
  });

  await test.step("change your name on the profile page, and see it at once", async () => {
    const account = page.getByRole("button", { name: /^Account:/ });
    await account.click();
    await page.getByRole("button", { name: "Profile" }).click();
    await expect(
      page.getByRole("heading", { name: "Profile", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").getByText(email, { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Your tenants" })
        .getByRole("listitem")
        .filter({ hasText: tenant }),
    ).toContainText("Admin");

    // A new name, then the old one back, so the audit step above still finds "Local Admin"
    // on the next run. The user menu shows each without a reload.
    for (const displayName of [`Local Admin ${run}`, "Local Admin"]) {
      await page.getByLabel("Display name").fill(displayName);
      await page.getByRole("button", { name: "Save name" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Name saved." }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: `Account: ${displayName}` }),
      ).toBeVisible();
    }
  });

  await test.step("rename the tenant in Settings, and see the switcher follow", async () => {
    await page.getByRole("link", { name: "Settings" }).click();
    await expect(
      page.getByRole("heading", { name: "Settings", level: 1 }),
    ).toBeVisible();

    // A new name, then the old one back, so the next run finds the tenant by its name.
    for (const name of [`${tenant} ${run}`, tenant]) {
      await page.getByLabel("Tenant name").fill(name);
      await page.getByRole("button", { name: "Save name" }).click();
      await expect(
        page.getByRole("status").filter({ hasText: "Name saved." }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: `Tenant: ${name}` }),
      ).toBeVisible();
    }
  });

  await test.step("sign out", async () => {
    await signOut(page);
    await page.goto("/customers");
    await expect(page).toHaveURL(/\/sign-in/);
  });

  expect(violations).toEqual([]);
});

test("try the demo, change something, sign out, and the sandbox is gone", async ({
  page,
}) => {
  const violations = policyViolations(page);
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  // "Try the demo" is only there with sandboxes on (Demo:SandboxesEnabled). They are in
  // Development, which is what this test runs against; a fork that turns them off skips this.
  const info = await page.request.get("/api/auth/sign-in-info");
  test.skip((await info.json()).demo === null, "Demo sandboxes are off.");

  const tryDemo = page.getByRole("button", { name: "Try the demo" });
  let original = "";
  const renamed = `Renamed ${run}`;

  await test.step("one click, and the visitor is in their own sandbox", async () => {
    await tryDemo.click();
    await expect(
      page.getByRole("heading", { name: "Dashboard", level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Tenant: Demo" }),
    ).toBeVisible();
  });

  await test.step("rename the first customer", async () => {
    await page.getByRole("link", { name: "Customers", exact: true }).click();
    const first = page.getByRole("rowheader").first().getByRole("link");
    original = await first.innerText();
    await first.click();
    await page.getByLabel("Name").fill(renamed);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Saved." }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: renamed, level: 1 }),
    ).toBeVisible();
  });

  await test.step("signing out ends it: the pages are behind sign-in again", async () => {
    await signOut(page);
    await page.goto("/customers");
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  });

  await test.step("a new demo is a new sandbox, without the change", async () => {
    // Signing out set the old sandbox to expire at once (SandboxStore.EndAsync). Nobody can
    // get back into it: a demo account has no password. What a visitor can see of that is
    // this: the next demo starts from the sample data again.
    await tryDemo.click();
    await expect(
      page.getByRole("heading", { name: "Dashboard", level: 1 }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Customers", exact: true }).click();
    await expect(
      page.getByRole("link", { name: original, exact: true }),
    ).toBeVisible();

    await page
      .getByRole("searchbox", { name: "Search customers" })
      .fill(renamed);
    await page.getByRole("button", { name: "Search" }).click();
    await expect(
      page.getByRole("link", { name: renamed, exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: original, exact: true }),
    ).toHaveCount(0);
  });

  await test.step("sign out of that one too", async () => {
    await signOut(page);
  });

  expect(violations).toEqual([]);
});
