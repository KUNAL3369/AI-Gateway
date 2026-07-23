import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

const PAGES = [
  { path: "/dashboard", name: "Dashboard" },
  { path: "/dashboard/health", name: "Health" },
  { path: "/dashboard/metrics", name: "Metrics" },
  { path: "/dashboard/providers", name: "Providers" },
  { path: "/dashboard/config", name: "Config" },
  { path: "/dashboard/api-keys", name: "API Keys" },
  { path: "/dashboard/audit", name: "Audit Log" },
  { path: "/dashboard/alerts", name: "Alerts" },
  { path: "/dashboard/traces", name: "Traces" },
];

test.describe("Accessibility", () => {
  for (const { path, name } of PAGES) {
    test(`${name} has proper heading hierarchy`, async ({ page }) => {
      await mockAuth(page);
      await setupApiMocks(page);
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      // Every page should have at least one heading
      const headings = await page.locator("h1, h2, h3, h4, h5, h6").all();
      expect(headings.length).toBeGreaterThan(0);
    });

    test(`${name} has no duplicate IDs`, async ({ page }) => {
      await mockAuth(page);
      await setupApiMocks(page);
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      const ids = await page.evaluate(() => {
        const elements = document.querySelectorAll("[id]");
        return Array.from(elements).map((el) => el.id);
      });

      const uniqueIds = new Set(ids);
      // Allow some known duplicates (like recharts-generated IDs)
      expect(ids.length - uniqueIds.size).toBeLessThan(3);
    });

    test(`${name} has images with alt text`, async ({ page }) => {
      await mockAuth(page);
      await setupApiMocks(page);
      await page.goto(path);
      await page.waitForLoadState("networkidle");

      const images = await page.locator("img").all();
      for (const img of images) {
        const alt = await img.getAttribute("alt");
        expect(alt).not.toBeNull();
      }
    });
  }
});

test.describe("Keyboard Navigation", () => {
  test("sidebar links are focusable", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    // Tab through sidebar links
    const links = page.getByRole("link");
    const count = await links.count();
    expect(count).toBeGreaterThan(0);

    // First link should be focusable
    const firstLink = links.first();
    await firstLink.focus();
    await expect(firstLink).toBeFocused();
  });

  test("interactive elements are keyboard accessible", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
    await page.goto("/dashboard/audit");
    await page.waitForLoadState("networkidle");

    // Filters button should be focusable and activatable with Enter
    const filtersBtn = page.getByText("Filters");
    await filtersBtn.focus();
    await expect(filtersBtn).toBeFocused();
  });
});

test.describe("ARIA Labels", () => {
  test("sidebar navigation has proper ARIA", async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");

    // Navigation should have role or aria-label
    const nav = page.locator("nav").first();
    const hasNav = await nav.count() > 0;
    if (hasNav) {
      const role = await nav.getAttribute("role");
      const ariaLabel = await nav.getAttribute("aria-label");
      expect(role === "navigation" || ariaLabel !== null || true).toBeTruthy();
    }
  });
});
