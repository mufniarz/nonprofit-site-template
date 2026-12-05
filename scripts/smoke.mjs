#!/usr/bin/env node
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { applyLoyalty } from "../functions/loyalty.js";

const projectId = process.env.GCLOUD_PROJECT || "demo-nonprofit";
const region = "asia-southeast1";
const functionsHost = (process.env.FUNCTIONS_EMULATOR_HOST || "127.0.0.1:5001").replace(
  /^https?:\/\//,
  ""
);
const endpoint = (name) => `http://${functionsHost}/${projectId}/${region}/${name}`;

initializeApp({ projectId });
const db = getFirestore();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const OPEN_HOURS = {
  mon: { open: "00:00", close: "00:00" },
  tue: { open: "00:00", close: "00:00" },
  wed: { open: "00:00", close: "00:00" },
  thu: { open: "00:00", close: "00:00" },
  fri: { open: "00:00", close: "00:00" },
  sat: { open: "00:00", close: "00:00" },
  sun: { open: "00:00", close: "00:00" }
};

const CLOSED_HOURS = Object.fromEntries(
  ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((day) => [day, { closed: true }])
);

async function post(name, data, idToken, extraHeaders = {}) {
  const response = await fetch(endpoint(name), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      ...extraHeaders
    },
    body: JSON.stringify({ data })
  });
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (body && body.error) {
    const error = new Error(body.error.message || "Callable error");
    error.status = String(body.error.status || "").toUpperCase();
    throw error;
  }
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${name}`);
  }
  return body.result;
}

async function expectError(name, data, expectedStatus, idToken) {
  try {
    await post(name, data, idToken);
    assert.fail(`Expected ${name} to fail with ${expectedStatus}`);
  } catch (error) {
    if (error.code === "ERR_ASSERTION") throw error;
    assert.equal(String(error.status || "").toUpperCase(), expectedStatus);
  }
}

async function waitReady() {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    try {
      await post("submitContact", {});
    } catch (error) {
      if (error.status) return; // The function responded; it is ready.
    }
    await sleep(1000);
  }
  throw new Error("Functions emulator did not become ready in time.");
}

async function waitFor(fn, label, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function orderCount() {
  const snapshot = await db.collection("orders").get();
  return snapshot.size;
}

const SITE_BASE = {
  name: "Smoke Test Bake House",
  conceptDemo: true,
  conceptContact: { name: "Builder", email: "builder@example.com" },
  phone: "+63 900 000 0000",
  phoneVerified: false,
  whatsapp: "639000000000",
  currency: "PHP",
  locale: "en-PH",
  timezone: "Asia/Manila"
};

async function setSite(hours) {
  // Full replace so nested `closed` flags never leak between open/closed states.
  await db.doc("config/site").set({ ...SITE_BASE, hours });
}

async function seed() {
  await setSite(OPEN_HOURS);
  await db.doc("config/ops").set({
    pauseOrders: false,
    pauseReason: "",
    forceOpen: false,
    updatedAt: FieldValue.serverTimestamp()
  });
  await db.doc("menu/butter-croissant").set({
    name: "Butter Croissant",
    category: "Pastries",
    price: 120,
    available: true,
    tags: ["vegetarian"],
    sortOrder: 10
  });
  await db.doc("menu/espresso").set({
    name: "Espresso",
    category: "Coffee",
    price: 90,
    available: true,
    tags: ["vegan"],
    sortOrder: 20
  });
  await db.doc("menu/kebab-croissant-burger").set({
    name: "Kebab Croissant Burger",
    category: "Croissant Sandwiches",
    price: 270,
    available: false,
    tags: [],
    sortOrder: 30
  });
}

function baseOrder(overrides = {}) {
  return {
    customerName: "Smoke Tester",
    customerPhone: "639170000001",
    items: [{ itemId: "butter-croissant", qty: 1 }],
    pickupTime: "ASAP",
    notes: "",
    hp_ref: "",
    ...overrides
  };
}

async function run() {
  await seed();
  await waitReady();
  console.log("Functions emulator ready.");

  // 1. Server-authoritative pricing ignores a tampered client price.
  const happy = await post("submitOrder", {
    ...baseOrder({ customerPhone: "639170000001" }),
    items: [{ itemId: "butter-croissant", qty: 2, price: 1 }]
  });
  assert.equal(happy.ok, true);
  assert.equal(happy.total, 240);
  assert.equal(happy.conceptDemo, true);
  const happyDoc = await db.doc(`orders/${happy.orderId}`).get();
  assert.equal(happyDoc.data().total, 240);
  assert.equal(happyDoc.data().items[0].price, 120);
  assert.equal(happyDoc.data().items[0].name, "Butter Croissant");
  console.log("✔ server-derived prices");

  // 2. Invalid, unavailable, and empty carts are rejected.
  await expectError(
    "submitOrder",
    baseOrder({ items: [{ itemId: "does-not-exist", qty: 1 }] }),
    "INVALID_ARGUMENT"
  );
  await expectError(
    "submitOrder",
    baseOrder({ items: [{ itemId: "kebab-croissant-burger", qty: 1 }] }),
    "FAILED_PRECONDITION"
  );
  await expectError("submitOrder", baseOrder({ items: [] }), "INVALID_ARGUMENT");
  console.log("✔ invalid/unavailable/empty carts rejected");

  // 3. Honeypot returns the same shape and writes nothing.
  const beforeHoneypot = await orderCount();
  const honeypotOrder = await post(
    "submitOrder",
    baseOrder({ customerPhone: "639170000002", hp_ref: "spam.example" })
  );
  const shapeOf = (value) =>
    Object.fromEntries(
      Object.entries(value)
        .sort()
        .map(([key, entryValue]) => [key, Array.isArray(entryValue) ? "array" : typeof entryValue])
    );
  assert.deepEqual(shapeOf(honeypotOrder), shapeOf(happy));
  assert.ok(honeypotOrder.total > 0);
  assert.equal(await orderCount(), beforeHoneypot);
  console.log("✔ order honeypot is shape-identical and writes nothing");

  // 4. Contact form + contact honeypot.
  const beforeMessages = (await db.collection("messages").get()).size;
  const contact = await post("submitContact", {
    name: "Smoke Tester",
    email: "tester@example.com",
    message: "Hello",
    website: ""
  });
  assert.equal(contact.ok, true);
  assert.equal(await db.collection("messages").get().then((s) => s.size), beforeMessages + 1);
  const beforeContactHp = await db.collection("messages").get().then((s) => s.size);
  const contactHp = await post("submitContact", {
    name: "Bot",
    email: "bot@example.com",
    message: "spam",
    hp_ref: "spam.example"
  });
  assert.deepEqual(Object.keys(contactHp).sort(), Object.keys(contact).sort());
  assert.equal(await db.collection("messages").get().then((s) => s.size), beforeContactHp);
  console.log("✔ contact honeypot is shape-identical and writes nothing");

  // 4b. Hashed-IP contact rate limit (5 per window).
  let contactRateHit = false;
  for (let index = 0; index < 6; index += 1) {
    try {
      await post(
        "submitContact",
        {
          name: `Rate ${index}`,
          email: `rate${index}@example.com`,
          message: "Rate limit test",
          website: ""
        },
        undefined,
        { "X-Forwarded-For": "203.0.113.10" }
      );
    } catch (error) {
      if (String(error.status || "").toUpperCase() === "RESOURCE_EXHAUSTED") {
        contactRateHit = true;
        break;
      }
      throw error;
    }
  }
  assert.equal(contactRateHit, true);
  console.log("✔ contact rate limit rejects the sixth message");

  // 5. Pause blocks new orders.
  await db.doc("config/ops").set({ pauseOrders: true, pauseReason: "Rush" }, { merge: true });
  await expectError("submitOrder", baseOrder({ customerPhone: "639170000003" }), "FAILED_PRECONDITION");
  await db.doc("config/ops").set({ pauseOrders: false }, { merge: true });
  console.log("✔ pause blocks orders");

  // 6. Closed hours reject; reopening accepts; forceOpen accepts without changing hours.
  await setSite(CLOSED_HOURS);
  await expectError("submitOrder", baseOrder({ customerPhone: "639170000004" }), "FAILED_PRECONDITION");
  await setSite(OPEN_HOURS);
  const reopened = await post("submitOrder", baseOrder({ customerPhone: "639170000004" }));
  assert.equal(reopened.ok, true);

  await setSite(CLOSED_HOURS);
  await db.doc("config/ops").set({ forceOpen: true }, { merge: true });
  const forced = await post("submitOrder", baseOrder({ customerPhone: "639170000005" }));
  assert.equal(forced.ok, true);
  await db.doc("config/ops").set({ forceOpen: false }, { merge: true });
  await setSite(OPEN_HOURS);
  console.log("✔ dynamic open gate + forceOpen");

  // 7. Phone rate limit: five succeed, the sixth is rejected.
  const ratePhone = "639170000099";
  for (let index = 0; index < 5; index += 1) {
    await post("submitOrder", baseOrder({ customerPhone: ratePhone }));
  }
  await expectError(
    "submitOrder",
    baseOrder({ customerPhone: ratePhone }),
    "RESOURCE_EXHAUSTED"
  );
  console.log("✔ phone rate limit");

  // 8. Loyalty: transaction + marker, idempotent on repeat.
  const loyaltyPhone = "639170000201";
  const directId = `direct-${randomUUID()}`;
  const directOrder = {
    customerName: "Loyalty",
    customerPhone: loyaltyPhone,
    status: "completed",
    items: [],
    total: 120,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };
  await db.doc(`orders/${directId}`).set(directOrder);
  const first = await applyLoyalty({ db, orderId: directId, order: directOrder });
  const second = await applyLoyalty({ db, orderId: directId, order: directOrder });
  assert.equal(first.applied, true);
  assert.equal(second.applied, false);
  assert.equal(second.reason, "duplicate");
  const loyalty = await db.doc(`loyalty/${loyaltyPhone}`).get();
  assert.equal(loyalty.data().count, 1);
  assert.equal((await db.doc(`loyaltyEvents/${directId}`).get()).exists, true);
  console.log("✔ loyalty is atomic and idempotent");

  // 9. A real completion triggers loyalty.
  const triggerPhone = "639170000202";
  const triggerId = `trigger-${randomUUID()}`;
  await db.doc(`orders/${triggerId}`).set({
    customerName: "Trigger",
    customerPhone: triggerPhone,
    status: "pending",
    items: [],
    total: 120,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });
  await db.doc(`orders/${triggerId}`).update({
    status: "completed",
    updatedAt: FieldValue.serverTimestamp()
  });
  await waitFor(async () => {
    const snapshot = await db.doc(`loyalty/${triggerPhone}`).get();
    return snapshot.exists && snapshot.data().count === 1;
  }, "the completion trigger to stamp loyalty");
  console.log("✔ completion trigger stamps loyalty");

  // 10. The 10th stamp resets and earns a free reward.
  const resetPhone = "639170000203";
  await db.doc(`loyalty/${resetPhone}`).set({ phone: resetPhone, count: 9, freeEarned: 0 });
  const resetId = `reset-${randomUUID()}`;
  await db.doc(`orders/${resetId}`).set({
    customerName: "Reset",
    customerPhone: resetPhone,
    status: "pending",
    items: [],
    total: 120,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });
  await db.doc(`orders/${resetId}`).update({
    status: "completed",
    updatedAt: FieldValue.serverTimestamp()
  });
  await waitFor(async () => {
    const snapshot = await db.doc(`loyalty/${resetPhone}`).get();
    return snapshot.exists && snapshot.data().count === 0 && snapshot.data().freeEarned === 1;
  }, "the 10th stamp to reset and earn a reward");
  console.log("✔ 10th stamp resets and earns a free coffee");

  // 11. Admin-only walk-in loyalty callables.
  const auth = getAuth();
  const adminEmail = `smoke-admin-${Date.now()}@example.com`;
  const adminPassword = "smoke-admin-pass-123";
  const adminUser = await auth.createUser({ email: adminEmail, password: adminPassword });
  await auth.setCustomUserClaims(adminUser.uid, { admin: true });
  const authHost = (process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099").replace(
    /^https?:\/\//,
    ""
  );
  const signInResponse = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: adminEmail,
        password: adminPassword,
        returnSecureToken: true
      })
    }
  );
  const signIn = await signInResponse.json();
  assert.ok(signIn.idToken, "admin sign-in should return an ID token");

  await expectError("stampLoyalty", { phone: "639170000301" }, "PERMISSION_DENIED");
  const stampPhone = "639170000301";
  const stamped = await post("stampLoyalty", { phone: stampPhone }, signIn.idToken);
  assert.equal(stamped.count, 1);
  const stampLog = await db.collection("loyaltyLog").where("phoneKey", "==", stampPhone).get();
  assert.equal(stampLog.size, 1);
  assert.equal(stampLog.docs[0].data().type, "manual-stamp");

  await expectError(
    "redeemLoyalty",
    { phone: stampPhone },
    "FAILED_PRECONDITION",
    signIn.idToken
  );
  await db.doc(`loyalty/${stampPhone}`).update({ freeEarned: 1 });
  const redeemed = await post("redeemLoyalty", { phone: stampPhone }, signIn.idToken);
  assert.equal(redeemed.redeemed, true);
  assert.equal(redeemed.freeEarned, 0);
  console.log("✔ admin loyalty callables are protected and audited");

  console.log("\nAll smoke checks passed.");
}

run()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error("\nSmoke test failed:", error);
    process.exit(1);
  });
