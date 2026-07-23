import { test, expect } from "@playwright/test";
import { setupApiMocks, mockAuth } from "../fixtures/mock-api";

test.describe("Health Page", () => {
  test.beforeEach(async ({ page }) => {
    await mockAuth(page);
    await setupApiMocks(page);
  });

  test("displays health overview with status", async ({ page }) => {
    await page.goto("/dashboard/health");
    await expect(page.getByText("OK").first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Gateway Server/i).first()).toBeVisible();
  });

  test("shows all subsystem statuses", async ({ page }) => {
    await page.goto("/dashboard/health");
    await expect(page.getByText("Provider Registry")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Event Bus")).toBeVisible();
    await expect(page.getByText("Circuit Breakers")).toBeVisible();
    await expect(page.getByText("Memory")).toBeVisible();
    await expect(page.getByText("CPU")).toBeVisible();
  });

  test("shows memory and CPU metrics", async ({ page }) => {
    await page.goto("/dashboard/health");
    await expect(page.getByText(/Heap:/i).first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/Load:/i).first()).toBeVisible();
  });

  test("shows uptime", async ({ page }) => {
    await page.goto("/dashboard/health");
    await expect(page.getByText(/Uptime/i).first()).toBeVisible({ timeout: 10000 });
  });
});
