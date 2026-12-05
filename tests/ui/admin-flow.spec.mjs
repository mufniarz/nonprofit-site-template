import { test, expect } from "@playwright/test";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const projectId = "demo-nonprofit";
const adminEmail = "playwright-admin@example.com";
const adminPassword = "playwright-admin-pass";
if (process.env.USE_LIVE !== "1") {
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
}

let adminApp;
let db;
let adminUser;

test.beforeAll(async () => {
  adminApp = initializeApp({ projectId }, "playwright-admin-app");
  const auth = getAuth(adminApp);
  try {
    adminUser = await auth.getUserByEmail(adminEmail);
  } catch {
    adminUser = await auth.createUser({ email: adminEmail, password: adminPassword });
  }
  await auth.setCustomUserClaims(adminUser.uid, { admin: true });
  db = getFirestore(adminApp);
  await db.doc("menu/ui-image-test").set({
    name: "Admin UI Image",
    category: "Pastries",
    price: 99,
    description: "Playwright image fixture",
    tags: ["vegetarian"],
    available: true,
    sortOrder: 999,
    imageUrl: null
  });
  await db.doc("orders/ui-cancel-test").set({
    customerName: "Admin UI Cancel",
    customerPhone: "639170008888",
    customerPhoneKey: "639170008888",
    customerEmail: null,
    items: [{ itemId: "butter-croissant", name: "Butter Croissant", price: 120, qty: 1 }],
    total: 120,
    pickupTime: "ASAP",
    notes: "",
    status: "pending",
    conceptDemo: true,
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now()
  });
  await db.doc("messages/ui-message-test").set({
    name: "Admin UI Message",
    email: "message@example.com",
    message: "Can you cater an event?",
    conceptDemo: true,
    read: false,
    createdAt: Timestamp.now()
  });
});

test.afterAll(async () => {
  if (db) {
    await db.doc("menu/ui-image-test").delete().catch(() => {});
    await db.doc("orders/ui-cancel-test").delete().catch(() => {});
    await db.doc("messages/ui-message-test").delete().catch(() => {});
  }
  if (adminUser) await getAuth(adminApp).deleteUser(adminUser.uid).catch(() => {});
  if (adminApp) await deleteApp(adminApp).catch(() => {});
});

test("admin can sign in, cancel with reason, mark messages read, and manage an image", async ({
  page
}) => {
  await page.goto("/admin");
  await page.locator('[data-admin-form] [name="email"]').fill(adminEmail);
  await page.locator('[data-admin-form] [name="password"]').fill(adminPassword);
  await page.locator("[data-admin-form] button[type=submit]").click();
  await expect(page.locator("[data-admin-dashboard]")).toBeVisible({ timeout: 20_000 });

  // Cancellation dialog requires a reason and records it.
  const orderCard = page.locator(".order-card").filter({ hasText: "Admin UI Cancel" });
  await expect(orderCard).toBeVisible();
  await orderCard.locator(".order-more summary").click();
  await orderCard.locator("[data-cancel-order]").click();
  await expect(page.locator("dialog[data-cancel-modal]")).toBeVisible();
  await page.locator('dialog[data-cancel-modal] textarea[name="reason"]').fill("Kitchen closed");
  await page.locator("dialog[data-cancel-modal] button[type=submit]").click();
  await expect(orderCard).toHaveClass(/status-cancelled/);
  await expect(orderCard).toContainText("Cancelled: Kitchen closed");
  await expect(page.locator('[data-cancel-modal] button[type="submit"]')).toBeEnabled();

  // Message read state is persisted and visible.
  await page.locator('[data-admin-tab="messages"]').click();
  const messageCard = page.locator(".message-card").filter({ hasText: "Admin UI Message" });
  await expect(messageCard).toBeVisible();
  await messageCard.locator("[data-message-read]").click();
  await expect(messageCard).toHaveClass(/\bread\b/);

  // Edit a menu item, then upload/delete an image through the menu row.
  await page.locator('[data-admin-tab="menu"]').click();
  const menuRow = page.locator(".menu-row").filter({ hasText: "Admin UI Image" });
  await expect(menuRow).toBeVisible();
  // Menu editing is locked by default; unlock before changing anything.
  await expect(menuRow.locator("[data-menu-edit]")).toBeDisabled();
  await expect(menuRow.locator('input[data-menu-price]')).toBeDisabled();
  await page.locator("[data-menu-unlock]").click();
  await expect(menuRow.locator("[data-menu-edit]")).toBeEnabled();
  const inlinePrice = menuRow.locator('input[data-menu-price]');
  await expect(inlinePrice).toBeEnabled();
  await inlinePrice.fill("");
  await inlinePrice.blur();
  await expect(inlinePrice).toHaveValue("99");
  await expect(page.locator("[data-admin-error]")).toContainText("whole number");
  await menuRow.locator("[data-menu-edit]").click();
  await expect(page.locator("dialog[data-menu-edit-modal]")).toBeVisible();
  await page.locator('dialog[data-menu-edit-modal] input[name="price"]').fill("123");
  await page.locator('dialog[data-menu-edit-modal] button[type="submit"]').click();
  await expect(menuRow.locator('input[data-menu-price]')).toHaveValue("123");
  await menuRow.locator('input[data-menu-image]').setInputFiles("tests/ui/fixture.png");
  await expect(menuRow.locator(".menu-thumb")).toBeVisible({ timeout: 20_000 });
  await menuRow.locator("[data-menu-image-remove]").click();
  await expect(menuRow.locator("img.menu-thumb")).toHaveCount(0);
  await expect(menuRow.locator(".menu-thumb--empty")).toBeVisible();

  // Email health surfaces the actual SMTP state, never a blank "Check" state.
  await page.locator('[data-admin-tab="store"]').click();
  await page.locator("[data-email-test]").click();
  const emailStatus = page.locator("[data-email-health]");
  await expect(emailStatus).not.toHaveText("Checking…");
  await expect(emailStatus).toHaveText(/SMTP|Invalid/i);

  // A config/site snapshot from another save must not wipe unsaved Store edits.
  const nameInput = page.locator('[data-site-content-form] input[name="name"]');
  await nameInput.fill("Unsaved Store Name");
  await page.locator("[data-closure-save]").click();
  await expect(nameInput).toHaveValue("Unsaved Store Name");

  // Reopening a closed day must replace the hours map, not merge a stale
  // `closed: true` flag back into it.
  const monday = page.locator('[data-day="mon"]');
  const mondayClosed = monday.locator("[data-day-closed]");
  await expect(mondayClosed).toBeChecked();
  await mondayClosed.uncheck();
  await monday.locator("[data-day-open]").fill("08:00");
  await monday.locator("[data-day-close]").fill("17:00");
  await page.locator('[data-site-content-form] button[type="submit"]').click();
  await expect(page.locator("[data-admin-notice-text]")).toHaveText("Site content saved.");
  await expect(monday.locator("[data-day-closed]")).not.toBeChecked();
  await expect(monday.locator("[data-day-open]")).toHaveValue("08:00");
  await expect(monday.locator("[data-day-close]")).toHaveValue("17:00");
});
