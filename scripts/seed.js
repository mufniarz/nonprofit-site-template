#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");

function flag(name) {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : null;
}

function has(name) {
  return process.argv.includes(name);
}

const projectId = flag("--project") || process.env.GCLOUD_PROJECT;
const adminEmail = flag("--admin-email");
const forceOpen = has("--force-open");
const productionLike = has("--production-like");
const onEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

if (!projectId) {
  console.error("Pass --project <id> (or set GCLOUD_PROJECT).");
  process.exit(1);
}
if (forceOpen && !onEmulator) {
  console.error(
    "Refusing --force-open outside the emulator. Set config/ops.forceOpen manually only for the emulator."
  );
  process.exit(1);
}
if (productionLike && !onEmulator) {
  console.error("Refusing --production-like outside the emulator.");
  process.exit(1);
}
if (adminEmail && !onEmulator) {
  console.error(
    "Refusing to create an admin account outside the emulator. Create the owner in the Firebase Console, then run scripts/set-admin.js."
  );
  process.exit(1);
}

initializeApp({ projectId });
const db = getFirestore();
const auth = getAuth();

function menuPath() {
  // Client branches seed their own menu file; the template uses seed/menu.json.
  const requested = flag("--menu");
  return requested
    ? path.resolve(requested)
    : path.join(__dirname, "../seed/menu.json");
}

async function seedContent() {
  const site = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../seed/site-config.json"), "utf8")
  );
  const menu = JSON.parse(fs.readFileSync(menuPath(), "utf8"));
  const theme = JSON.parse(
    fs.readFileSync(path.join(__dirname, "../seed/theme.json"), "utf8")
  );
  const siteWithTheme = productionLike
    ? { ...site, theme, conceptDemo: false }
    : { ...site, theme };

  // Replace (not merge) site config: a merge would leave stale nested fields
  // such as `closed: true` behind when hours change.
  await db.doc("config/site").set(siteWithTheme);
  console.log(
    `✔ config/site written${productionLike ? " (production-like: conceptDemo=false)" : ""}`
  );

  const opsRef = db.doc("config/ops");
  const opsSnapshot = await opsRef.get();
  if (!opsSnapshot.exists) {
    await opsRef.set({
      pauseOrders: false,
      pauseReason: "",
      forceOpen: Boolean(onEmulator && forceOpen),
      updatedAt: FieldValue.serverTimestamp()
    });
    console.log("✔ config/ops created");
  } else {
    // Never leave a stale force-open override after a reseed. Pause is kept.
    await opsRef.set(
      { forceOpen: Boolean(onEmulator && forceOpen), updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
    console.log(
      `✔ config/ops.forceOpen = ${Boolean(onEmulator && forceOpen)} (pause state left unchanged)`
    );
  }

  const existingMenu = await db.collection("menu").get();
  const seedIds = new Set(menu.map((item) => item.id));
  const staleMenu = existingMenu.docs.filter((doc) => !seedIds.has(doc.id));
  const batch = db.batch();
  for (const item of menu) {
    const { id, ...rest } = item;
    batch.set(db.collection("menu").doc(id), rest, { merge: true });
  }
  for (const doc of staleMenu) batch.delete(doc.ref);
  await batch.commit();
  console.log(
    `✔ ${menu.length} menu items written${staleMenu.length ? `, ${staleMenu.length} stale item(s) removed` : ""}`
  );
}

async function seedAdmin() {
  if (!adminEmail) return;
  const password = crypto.randomBytes(12).toString("base64url");
  let user;
  try {
    user = await auth.getUserByEmail(adminEmail);
    console.log(`✔ admin user already exists: ${adminEmail} (password unchanged)`);
  } catch (error) {
    if (!error || error.code !== "auth/user-not-found") throw error;
    user = await auth.createUser({
      email: adminEmail,
      password,
      displayName: "Demo owner"
    });
    console.log(`✔ admin user created: ${adminEmail}`);
    console.log("");
    console.log("  Temporary password (shown once, not stored):");
    console.log(`  ${password}`);
    console.log("");
    console.log("  Copy it now. Sign in at /admin, then change it in the console if needed.");
  }
  await auth.setCustomUserClaims(user.uid, { admin: true });
  console.log(`✔ admin claim set for ${adminEmail} (uid ${user.uid})`);
}

(async () => {
  await seedContent();
  await seedAdmin();
  console.log("Done.");
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
