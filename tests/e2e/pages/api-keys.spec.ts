import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("API Keys Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("renders API key management title", async ({ page }) => {
    await page.goto("/dashboard/api-keys");
    await expect(page.getByText("API Key Management")).toBeVisible({ timeout: 10000 });
  });

  test("shows existing keys with scopes", async ({ page }) => {
    await page.goto("/dashboard/api-keys");
    await expect(page.getByText(/Production Key/).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Staging Key/).first()).toBeVisible();
    await expect(page.getByText(/CI\/CD Key/).first()).toBeVisible();
  });

  test("shows scope badges", async ({ page }) => {
    await page.goto("/dashboard/api-keys");
    await expect(page.getByText(/Scopes: admin/).first()).toBeVisible({ timeout: 10000 });
  });

  test("shows Create Key button", async ({ page }) => {
    await page.goto("/dashboard/api-keys");
    await expect(page.getByText("Create Key")).toBeVisible({ timeout: 10000 });
  });

  test("shows key status indicators", async ({ page }) => {
    await page.goto("/dashboard/api-keys");
    await expect(page.getByText("Active").first()).toBeVisible({ timeout: 10000 });
  });
});
