import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Dashboard Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("renders the dashboard overview", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveTitle(/Gateway/i);
    // Should show overview metrics cards
    await expect(page.getByText(/Requests/i).first()).toBeVisible();
  });

  test("displays metric summary cards", async ({ page }) => {
    await page.goto("/dashboard");
    // Total requests metric card
    await expect(page.getByText("1,250").first()).toBeVisible({ timeout: 10000 });
    // Success rate metric
    await expect(page.getByText(/98%/i).first()).toBeVisible();
  });

  test("navigates to Health via sidebar", async ({ page }) => {
    await page.goto("/dashboard");
    await page.getByRole("link", { name: /Health/i }).click();
    await expect(page).toHaveURL(/health/);
  });

  test("navigates to Providers via sidebar", async ({ page }) => {
    await page.goto("/dashboard");
    await page.getByRole("link", { name: /Providers/i }).click();
    await expect(page).toHaveURL(/providers/);
  });

  test("navigates to Config via sidebar", async ({ page }) => {
    await page.goto("/dashboard");
    await page.getByRole("link", { name: /Config/i }).click();
    await expect(page).toHaveURL(/config/);
  });
});
