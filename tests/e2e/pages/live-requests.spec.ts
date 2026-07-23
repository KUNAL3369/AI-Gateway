import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Live Requests Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("shows live requests view with auto-scroll", async ({ page }) => {
    await page.goto("/dashboard/live");
    await expect(page.getByText("Auto-scroll").first()).toBeVisible({ timeout: 10000 });
  });

  test("shows connection status", async ({ page }) => {
    await page.goto("/dashboard/live");
    await expect(page.getByText("Disconnected").first()).toBeVisible({ timeout: 10000 });
  });
});
