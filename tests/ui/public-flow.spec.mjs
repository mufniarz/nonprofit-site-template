import { test, expect } from "@playwright/test";

test("public ordering flow completes end to end", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations.push(event.violatedDirective);
    });
  });

  await page.goto("/");
  await expect(page.locator(".hero-title")).toBeVisible();
  await page.goto("/menu");
  await expect(page.locator(".menu-item").first()).toBeVisible();
  await expect(page.locator(".menu-section").first()).toBeVisible();
  await expect(page.locator(".menu-section__title").first()).not.toBeEmpty();
  await page.locator("[data-add]").first().click();
  await expect(page.locator("[data-cart-drawer].is-open")).toBeVisible();
  await expect(page.locator(".cart-drawer__row")).toHaveCount(1);
  await page.locator("[data-cart-drawer-checkout]").click();
  await expect(page).toHaveURL(/\/order\/?$/);
  await expect(page.locator("[data-order-summary]")).toBeVisible();
  await page.locator("[data-order-continue]").click();
  await expect(page.locator("[data-order-form]")).toBeVisible();
  await page.locator('[data-order-form] [name="name"]').fill("Playwright Customer");
  await page.locator('[data-order-form] [name="phone"]').fill("639170009999");
  await page.locator("[data-order-submit]").click();
  await expect(page.locator("[data-order-success]")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-order-pickup]")).not.toBeEmpty();
  expect(pageErrors).toEqual([]);
  expect(await page.evaluate(() => window.__cspViolations || [])).toEqual([]);
});

test("menu category bar stays under the header while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/menu");
  await expect(page.locator(".menu-item").first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForTimeout(400);
  const positions = await page.evaluate(() => {
    const filter = document.querySelector(".filter-categories").getBoundingClientRect();
    const header = document.querySelector(".site-header").getBoundingClientRect();
    return {
      filterTop: Math.round(filter.top),
      headerBottom: Math.round(header.bottom),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    };
  });
  expect(Math.abs(positions.filterTop - positions.headerBottom)).toBeLessThanOrEqual(1);
  expect(positions.scrollWidth).toBeLessThanOrEqual(positions.innerWidth);
});

test("contact and 404 do not overflow on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/contact", "/nonexistent-page"]) {
    await page.goto(path);
    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    expect(widths.scrollWidth).toBeLessThanOrEqual(widths.innerWidth);
  }
});

test("public mobile header is compact", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/menu");
  const height = await page.evaluate(
    () => Math.round(document.querySelector(".site-header").getBoundingClientRect().height)
  );
  expect(height).toBeLessThan(150);
});
