import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Alerts Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays alert rules", async ({ page }) => {
    await page.goto("/dashboard/alerts");
    await expect(page.getByText("Rule 1").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Rule 2").first()).toBeVisible();
  });

  test("shows severity indicators", async ({ page }) => {
    await page.goto("/dashboard/alerts");
    await expect(page.getByText("warning").first()).toBeVisible({ timeout: 10000 });
  });

  test("shows alert history", async ({ page }) => {
    await page.goto("/dashboard/alerts");
    await expect(page.getByText(/High error rate detected/).first()).toBeVisible({ timeout: 10000 });
  });

  test("shows rule counts", async ({ page }) => {
    await page.goto("/dashboard/alerts");
    // Should show total rules count
    await expect(page.getByText("2").first()).toBeVisible({ timeout: 10000 });
  });
});
