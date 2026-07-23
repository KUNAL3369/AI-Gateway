import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Config Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays configuration sections", async ({ page }) => {
    await page.goto("/dashboard/config");
    await expect(page.getByText("server").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("providers").first()).toBeVisible();
  });

  test("shows config version history", async ({ page }) => {
    await page.goto("/dashboard/config");
    await expect(page.getByText("Updated rate limits").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Added Anthropic").first()).toBeVisible();
  });

  test("shows config editor", async ({ page }) => {
    await page.goto("/dashboard/config");
    await expect(page.getByText(/Configuration/i).first()).toBeVisible({ timeout: 10000 });
  });
});
