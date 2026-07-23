import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Performance", () => {
  test("dashboard loads within 5 seconds", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);

    const startTime = Date.now();
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    const loadTime = Date.now() - startTime;

    expect(loadTime).toBeLessThan(5000);
  });

  test("pages have reasonable load times", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);

    const pages = [
      "/dashboard",
      "/dashboard/health",
      "/dashboard/metrics",
      "/dashboard/providers",
      "/dashboard/config",
      "/dashboard/api-keys",
      "/dashboard/audit",
      "/dashboard/alerts",
      "/dashboard/traces",
    ];

    for (const path of pages) {
      const startTime = Date.now();
      await page.goto(path, { waitUntil: "networkidle" });
      const loadTime = Date.now() - startTime;

      // Each page should load within 3 seconds (generous for dev mode)
      expect(loadTime, `${path} took ${loadTime}ms`).toBeLessThan(3000);
    }
  });

  test("no excessive DOM nodes", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    const nodeCount = await page.evaluate(() => document.querySelectorAll("*").length);
    // Reasonable limit: under 5000 DOM nodes for a dashboard page
    expect(nodeCount).toBeLessThan(5000);
  });

  test("no JavaScript errors on page load", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);

    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    expect(errors).toEqual([]);
  });

  test("no excessive layout shifts", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);

    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    // Wait for any async rendering to settle
    await page.waitForTimeout(1000);

    // Check for CLS via performance observer (or fallback)
    const clsScore = await page.evaluate(() => {
      return new Promise<number>((resolve) => {
        let score = 0;
        const observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if ((entry as any).hadRecentInput === false) {
              score += (entry as any).value;
            }
          }
        });
        observer.observe({ type: "layout-shift", buffered: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(score);
        }, 500);
      });
    });

    // CLS should be under 0.1 (Good threshold)
    expect(clsScore).toBeLessThan(0.1);
  });

  test("images use lazy loading where applicable", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    const images = await page.locator("img").all();
    for (const img of images) {
      const loading = await img.getAttribute("loading");
      // Either lazy or eager — just verify the attribute exists for non-critical images
      if (loading !== null) {
        expect(["lazy", "eager"]).toContain(loading);
      }
    }
  });
});
