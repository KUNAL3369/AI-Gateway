import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Audit Log Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays audit entries in table", async ({ page }) => {
    await page.goto("/dashboard/audit");
    await expect(page.getByText("api_key.create").first()).toBeVisible({ timeout: 10000 });
  });

  test("shows filter button", async ({ page }) => {
    await page.goto("/dashboard/audit");
    await expect(page.getByText("Filters")).toBeVisible({ timeout: 10000 });
  });

  test("toggles filter dropdown", async ({ page }) => {
    await page.goto("/dashboard/audit");
    await page.getByText("Filters").click();
    await expect(page.getByText("All Results")).toBeVisible();
    await expect(page.getByText("Success")).toBeVisible();
    await expect(page.getByText("Failure")).toBeVisible();
  });

  test("shows export buttons", async ({ page }) => {
    await page.goto("/dashboard/audit");
    await expect(page.getByText("JSON")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("CSV")).toBeVisible();
  });
});
