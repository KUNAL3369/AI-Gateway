import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Providers Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays provider list with status indicators", async ({ page }) => {
    await page.goto("/dashboard/providers");
    await expect(page.getByText("OpenAI").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Anthropic").first()).toBeVisible();
  });

  test("shows health metrics for each provider", async ({ page }) => {
    await page.goto("/dashboard/providers");
    await expect(page.getByText(/Requests:/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Error Rate:/i).first()).toBeVisible();
  });

  test("shows circuit breaker state", async ({ page }) => {
    await page.goto("/dashboard/providers");
    await expect(page.getByText(/closed/i).first()).toBeVisible({ timeout: 10000 });
  });
});
