import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Accounts Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays accounts list", async ({ page }) => {
    await page.goto("/dashboard/accounts");
    await expect(page.getByText("Production").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Development").first()).toBeVisible();
  });

  test("shows provider associations", async ({ page }) => {
    await page.goto("/dashboard/accounts");
    await expect(page.getByText("openai").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("anthropic").first()).toBeVisible();
  });

  test("shows account balances", async ({ page }) => {
    await page.goto("/dashboard/accounts");
    await expect(page.getByText(/500/).first()).toBeVisible({ timeout: 10000 });
  });
});
