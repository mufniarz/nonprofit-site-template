import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc
} from "firebase/firestore";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const [host, portText] = emulatorHost.split(":");
const port = Number(portText || 8080);

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: process.env.GCLOUD_PROJECT || "demo-nonprofit",
    firestore: {
      host,
      port,
      rules: readFileSync("firestore.rules", "utf8")
    }
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

async function seed() {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "config/site"), { name: "Test shop", phoneVerified: false });
    await setDoc(doc(db, "config/ops"), { pauseOrders: false, forceOpen: false });
    await setDoc(doc(db, "menu", "coffee"), { name: "Coffee", price: 100, available: true });
    await setDoc(doc(db, "orders", "pending1"), {
      status: "pending",
      customerName: "A",
      customerPhone: "639171234567"
    });
    await setDoc(doc(db, "orders", "pending2"), {
      status: "pending",
      customerName: "B",
      customerPhone: "639171234568"
    });
    await setDoc(doc(db, "orders", "completed1"), {
      status: "completed",
      customerName: "C",
      customerPhone: "639171234569"
    });
    await setDoc(doc(db, "loyalty", "639171234567"), { count: 2, freeEarned: 0 });
    await setDoc(doc(db, "messages", "m1"), { name: "A", email: "a@example.com", message: "Hi" });
  });
}

const adminDb = () => testEnv.authenticatedContext("admin-1", { admin: true }).firestore();
const userDb = () => testEnv.authenticatedContext("user-1", {}).firestore();
const anonDb = () => testEnv.unauthenticatedContext().firestore();

test("public can read config and menu", async () => {
  await seed();
  await assertSucceeds(getDoc(doc(anonDb(), "config/site")));
  await assertSucceeds(getDoc(doc(anonDb(), "config/ops")));
  await assertSucceeds(getDoc(doc(anonDb(), "menu/coffee")));
});

test("public cannot write config or menu", async () => {
  await seed();
  await assertFails(setDoc(doc(anonDb(), "config/site"), { name: "Hacked" }));
  await assertFails(setDoc(doc(anonDb(), "menu/coffee"), { price: 1 }));
  await assertFails(setDoc(doc(userDb(), "menu/coffee"), { price: 1 }, { merge: true }));
});

test("admin can mark messages read but not edit content", async () => {
  await seed();
  await assertSucceeds(
    updateDoc(doc(adminDb(), "messages/m1"), {
      read: true
    })
  );
  await assertFails(
    updateDoc(doc(adminDb(), "messages/m1"), {
      read: true,
      message: "changed"
    })
  );
  await assertFails(
    updateDoc(doc(userDb(), "messages/m1"), {
      read: true
    })
  );
});

test("orders are admin-read only and client-create denied", async () => {
  await seed();
  await assertFails(getDoc(doc(anonDb(), "orders/pending1")));
  await assertFails(getDoc(doc(userDb(), "orders/pending1")));
  await assertSucceeds(getDoc(doc(adminDb(), "orders/pending1")));
  await assertFails(
    setDoc(doc(anonDb(), "orders/new1"), { customerName: "x", status: "pending" })
  );
});

test("admin can make legal order transitions", async () => {
  await seed();
  await assertSucceeds(
    updateDoc(doc(adminDb(), "orders/pending1"), {
      status: "preparing",
      updatedAt: new Date()
    })
  );
  await assertSucceeds(
    updateDoc(doc(adminDb(), "orders/pending1"), {
      status: "ready",
      updatedAt: new Date()
    })
  );
  await assertSucceeds(
    updateDoc(doc(adminDb(), "orders/pending1"), {
      status: "completed",
      updatedAt: new Date()
    })
  );
  await assertSucceeds(
    updateDoc(doc(adminDb(), "orders/pending2"), {
      status: "completed",
      updatedAt: new Date()
    })
  );
});

test("admin can cancel an order only with a reason", async () => {
  await seed();
  await assertFails(
    updateDoc(doc(adminDb(), "orders/pending2"), {
      status: "cancelled",
      updatedAt: new Date()
    })
  );
  await assertSucceeds(
    updateDoc(doc(adminDb(), "orders/pending2"), {
      status: "cancelled",
      cancelReason: "Sold out",
      cancelledAt: new Date(),
      updatedAt: new Date()
    })
  );
  const snapshot = await getDoc(doc(adminDb(), "orders/pending2"));
  assert.equal(snapshot.data().status, "cancelled");
  assert.equal(snapshot.data().cancelReason, "Sold out");
});

test("a cancelled order cannot be reopened", async () => {
  await seed();
  await assertSucceeds(
    updateDoc(doc(adminDb(), "orders/pending2"), {
      status: "cancelled",
      cancelReason: "Sold out",
      cancelledAt: new Date(),
      updatedAt: new Date()
    })
  );
  await assertFails(
    updateDoc(doc(adminDb(), "orders/pending2"), {
      status: "preparing",
      updatedAt: new Date()
    })
  );
});

test("pending -> ready is denied", async () => {
  await seed();
  await assertFails(
    updateDoc(doc(adminDb(), "orders/pending1"), {
      status: "ready",
      updatedAt: new Date()
    })
  );
});

test("completed orders cannot go backwards", async () => {
  await seed();
  await assertFails(
    updateDoc(doc(adminDb(), "orders/completed1"), {
      status: "preparing",
      updatedAt: new Date()
    })
  );
});

test("order updates cannot change other fields", async () => {
  await seed();
  await assertFails(
    updateDoc(doc(adminDb(), "orders/pending1"), {
      status: "preparing",
      updatedAt: new Date(),
      customerName: "Hacked"
    })
  );
});

test("loyalty is admin-read and never client-writable", async () => {
  await seed();
  await assertFails(getDoc(doc(anonDb(), "loyalty/639171234567")));
  await assertFails(getDoc(doc(userDb(), "loyalty/639171234567")));
  await assertSucceeds(getDoc(doc(adminDb(), "loyalty/639171234567")));
  await assertFails(
    setDoc(doc(adminDb(), "loyalty/639171234567"), { count: 10 }, { merge: true })
  );
});

test("messages and internal collections are closed to clients", async () => {
  await seed();
  await assertSucceeds(getDoc(doc(adminDb(), "messages/m1")));
  await assertFails(getDoc(doc(anonDb(), "messages/m1")));
  await assertFails(setDoc(doc(anonDb(), "messages/m2"), { name: "x" }));
  await assertFails(getDoc(doc(adminDb(), "rateLimits/phone_639171234567")));
  await assertFails(getDoc(doc(adminDb(), "loyaltyEvents/order1")));
});

test("admin can write config/ops but not menu price as another user", async () => {
  await seed();
  await assertSucceeds(
    setDoc(doc(adminDb(), "config/ops"), { pauseOrders: true }, { merge: true })
  );
  await assertFails(
    setDoc(doc(userDb(), "config/ops"), { pauseOrders: true }, { merge: true })
  );
});

test("admin can update menu availability and price", async () => {
  await seed();
  await assertSucceeds(
    updateDoc(doc(adminDb(), "menu/coffee"), { available: false, price: 120 })
  );
});
