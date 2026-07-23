import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Metrics Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays metrics overview cards", async ({ page }) => {
    await page.goto("/dashboard/metrics");
    await expect(page.getByText("1,250").first()).toBeVisible({ timeout: 10000 });
  });

  test("shows success rate", async ({ page }) => {
    await page.goto("/dashboard/metrics");
    await expect(page.getByText(/98%/i).first()).toBeVisible({ timeout: 10000 });
  });

  test("shows model performance data", async ({ page }) => {
    await page.goto("/dashboard/metrics");
    await expect(page.getByText("gpt-4o").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("claude-3.5-sonnet").first()).toBeVisible();
  });
});
