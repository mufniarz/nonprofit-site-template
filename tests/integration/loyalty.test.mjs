import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, getApps, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { applyLoyalty, manualStamp, redeemReward } from "../../functions/loyalty.js";

const projectId = process.env.GCLOUD_PROJECT || "demo-nonprofit";
let app;
let db;

before(() => {
  app = getApps().length ? getApps()[0] : initializeApp({ projectId });
  db = getFirestore(app);
});

after(async () => {
  if (app) await deleteApp(app);
});

function order(phone, status = "completed") {
  return {
    customerName: "Loyalty Test",
    customerPhone: phone,
    status,
    total: 120
  };
}

test("applyLoyalty is idempotent and atomic", async () => {
  const orderId = `loyalty-${randomUUID()}`;
  const phone = "639171110001";
  const payload = order(phone, "completed");

  const first = await applyLoyalty({ db, orderId, order: payload });
  assert.equal(first.applied, true);
  assert.equal(first.count, 1);

  const second = await applyLoyalty({ db, orderId, order: payload });
  assert.equal(second.applied, false);
  assert.equal(second.reason, "duplicate");

  const loyalty = await db.doc(`loyalty/${phone}`).get();
  assert.equal(loyalty.exists, true);
  assert.equal(loyalty.data().count, 1);
  assert.equal(loyalty.data().freeEarned, 0);

  const marker = await db.doc(`loyaltyEvents/${orderId}`).get();
  assert.equal(marker.exists, true);
});

test("the 10th stamp resets the count and earns a free coffee", async () => {
  const phone = "639171110002";
  await db.doc(`loyalty/${phone}`).set({ phone, count: 9, freeEarned: 0 });
  const orderId = `loyalty-${randomUUID()}`;

  const result = await applyLoyalty({
    db,
    orderId,
    order: order(phone, "completed")
  });
  assert.equal(result.applied, true);

  const loyalty = await db.doc(`loyalty/${phone}`).get();
  assert.equal(loyalty.data().count, 0);
  assert.equal(loyalty.data().freeEarned, 1);
});

test("not-completed and missing-phone orders do nothing", async () => {
  const notCompleted = await applyLoyalty({
    db,
    orderId: `loyalty-${randomUUID()}`,
    order: order("639171110003", "pending")
  });
  assert.equal(notCompleted.applied, false);
  assert.equal(notCompleted.reason, "not-completed");

  const noPhone = await applyLoyalty({
    db,
    orderId: `loyalty-${randomUUID()}`,
    order: order("", "completed")
  });
  assert.equal(noPhone.applied, false);
  assert.equal(noPhone.reason, "no-phone");
});

test("manual stamp creates a card and writes an audit log", async () => {
  const phone = "639171110004";
  const result = await manualStamp({ db, phone, staffUid: "staff-1" });
  assert.equal(result.count, 1);
  assert.equal(result.freeEarned, 0);

  const card = await db.doc(`loyalty/${phone}`).get();
  assert.equal(card.exists, true);
  assert.equal(card.data().count, 1);

  const logs = await db.collection("loyaltyLog").where("phoneKey", "==", phone).get();
  assert.equal(logs.size, 1);
  assert.equal(logs.docs[0].data().type, "manual-stamp");
  assert.equal(logs.docs[0].data().staffUid, "staff-1");
});

test("the 10th manual stamp earns a free coffee", async () => {
  const phone = "639171110005";
  await db.doc(`loyalty/${phone}`).set({ phone, count: 9, freeEarned: 0 });
  const result = await manualStamp({ db, phone, staffUid: "staff-1" });
  assert.equal(result.count, 0);
  assert.equal(result.freeEarned, 1);
});

test("redeem decrements a free coffee and logs it", async () => {
  const phone = "639171110006";
  await db.doc(`loyalty/${phone}`).set({ phone, count: 3, freeEarned: 1 });
  const result = await redeemReward({ db, phone, staffUid: "staff-2" });
  assert.equal(result.redeemed, true);
  assert.equal(result.freeEarned, 0);

  const card = await db.doc(`loyalty/${phone}`).get();
  assert.equal(card.data().freeEarned, 0);
  assert.equal(card.data().count, 3);

  const logs = await db.collection("loyaltyLog").where("phoneKey", "==", phone).get();
  assert.equal(logs.size, 1);
  assert.equal(logs.docs[0].data().type, "redeem");
});

test("redeem without a reward does nothing", async () => {
  const phone = "639171110007";
  await db.doc(`loyalty/${phone}`).set({ phone, count: 4, freeEarned: 0 });
  const result = await redeemReward({ db, phone, staffUid: "staff-2" });
  assert.equal(result.redeemed, false);
  assert.equal(result.reason, "no-reward");

  const logs = await db.collection("loyaltyLog").where("phoneKey", "==", phone).get();
  assert.equal(logs.size, 0);
});
