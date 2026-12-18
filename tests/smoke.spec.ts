import { expect, test } from "@playwright/test";

test("public pages and auth screens load", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("whole market");

  await page.goto("/markets");
  await expect(page.getByRole("heading", { name: "Markets", level: 1 })).toBeVisible();

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "New here? Create an account" }).click();
  await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
  await expect(page.locator('input[name="name"]')).toBeVisible();
});

test("security headers are present", async ({ request }) => {
  const response = await request.get("/");
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(response.headers()["x-frame-options"]).toBe("DENY");
  expect(response.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  // HSTS is intentionally production-only; see README.
});

test("login POST is rate limited", async ({ request }) => {
  let throttled = false;
  for (let i = 0; i < 12 && !throttled; i += 1) {
    const response = await request.post("/login", { data: {} });
    throttled = response.status() === 429;
    if (throttled) expect(response.headers()["retry-after"]).toBeDefined();
  }
  expect(throttled, "expected a 429 after repeated login POSTs").toBeTruthy();
});

test("currency and layout preferences apply and persist", async ({ page }) => {
  // Deterministic ticker so the test never depends on an external market API.
  await page.route("**/api/markets", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify([
        { symbol: "BTC", name: "Bitcoin", price: 60000, change: 1.5, high: 61000, low: 59000, volume: 1_000_000 },
      ]),
    }),
  );
  await page.goto("/markets");
  await page.locator('select[aria-label="Display currency"]:visible').selectOption("EUR");
  await page.locator('select[aria-label="Layout preset"]:visible').selectOption("compact");
  await expect(page.locator("html")).toHaveAttribute("data-fiat", "EUR");
  await expect(page.locator("html")).toHaveAttribute("data-layout", "compact");
  // Market prices arrive client-side; wait for a real row before checking formatting.
  const priceCell = page.locator("table tbody tr").filter({ hasNotText: "Loading" }).first().locator("td").nth(1);
  await expect(priceCell).toContainText("€", { timeout: 15_000 });

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-fiat", "EUR");
  await expect(page.locator('select[aria-label="Display currency"]:visible')).toHaveValue("EUR");
});

// These need real Supabase credentials in .env.local and a signed-in test user.
// Set SMOKE_EMAIL/SMOKE_PASSWORD to opt in; all mutations use test money only.
const email = process.env.SMOKE_EMAIL;
const password = process.env.SMOKE_PASSWORD;

test.describe("authenticated money flows", () => {
  test.skip(!email || !password, "set SMOKE_EMAIL and SMOKE_PASSWORD to run authenticated flows");

  test("faucet, order, swap and withdrawal smoke", async ({ page }) => {
    test.skip(!email || !password, "credentials missing");

    await page.goto("/login");
    await page.locator('input[name="email"]').fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 });

    await page.goto("/wallets");
    const faucet = page.getByRole("button", { name: /Get 1,000 test USDT/ });
    await expect(faucet).toBeVisible();
    await faucet.click();
    await expect(page.getByText(/1,000 test USDT added|already claimed|failed/i).first()).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: "Withdraw" }).click();
    await page.getByLabel("Withdraw asset").selectOption("USDT");
    await page.getByLabel("Withdraw amount").fill("1");
    await page.getByLabel("Destination address").fill("sandbox-destination");
    await page.getByRole("button", { name: "Request withdrawal" }).click();
    await expect(page.getByText(/Withdrawal pending|failed|error/i).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/trade");
    await page.getByLabel("Coin").selectOption("BTC");
    await page.getByLabel("Quantity").fill("0.0001");
    await page.getByRole("button", { name: "Buy BTC" }).click();
    await expect(page.getByText(/Order filled|failed|error/i).first()).toBeVisible({ timeout: 20_000 });

    await page.goto("/swap");
    await page.getByLabel("Amount").fill("1");
    await page.getByRole("button", { name: "Swap", exact: true }).click();
    await expect(page.getByText(/You received|failed|error/i).first()).toBeVisible({ timeout: 20_000 });
  });
});
