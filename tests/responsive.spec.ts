import { expect, test } from "@playwright/test";

const ROUTES = ["/", "/dashboard", "/markets", "/trade", "/swap", "/wallets", "/analytics", "/earn", "/alerts"];
const WIDTHS = [375, 768, 1280, 1440];

test.describe("responsive layout", () => {
  for (const width of WIDTHS) {
    test(`no horizontal scroll at ${width}px on key routes`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      const failures: string[] = [];

      for (const route of ROUTES) {
        await page.goto(route, { waitUntil: "load" });
        // Dev-mode CSS compilation can be slow with parallel workers; wait for the
        // layout variables to exist and for client-side market data to settle.
        await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue("--gap").trim() !== "");
        await page.waitForTimeout(1_000);
        let metrics = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          client: document.documentElement.clientWidth,
          bodyScroll: document.body.scrollWidth,
        }));
        if (metrics.scroll > metrics.client + 1 || metrics.bodyScroll > metrics.client + 1) {
          // One re-measure after fonts/images settle avoids false positives in dev mode.
          await page.waitForTimeout(1_000);
          metrics = await page.evaluate(() => ({
            scroll: document.documentElement.scrollWidth,
            client: document.documentElement.clientWidth,
            bodyScroll: document.body.scrollWidth,
          }));
        }
        if (metrics.scroll > metrics.client + 1 || metrics.bodyScroll > metrics.client + 1) {
          failures.push(`${route}: document=${metrics.scroll}/${metrics.client}, body=${metrics.bodyScroll}`);
        }
      }

      await context.close();
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
});
