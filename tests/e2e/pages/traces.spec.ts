import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Traces Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays trace list", async ({ page }) => {
    await page.goto("/dashboard/traces");
    await expect(page.getByText("trace-0001").first()).toBeVisible({ timeout: 10000 });
  });

  test("shows provider names", async ({ page }) => {
    await page.goto("/dashboard/traces");
    await expect(page.getByText("openai").first()).toBeVisible({ timeout: 10000 });
  });

  test("shows status filter dropdown", async ({ page }) => {
    await page.goto("/dashboard/traces");
    const select = page.getByDisplayValue("All").first();
    await expect(select).toBeVisible({ timeout: 10000 });
  });

  test("filters by ERROR status", async ({ page }) => {
    await page.goto("/dashboard/traces");
    const select = page.getByDisplayValue("All").first();
    await select.selectOption("ERROR");
    await expect(page.getByText("anthropic").first()).toBeVisible();
  });
});
