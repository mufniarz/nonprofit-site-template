#!/usr/bin/env node
"use strict";
// Seed a tenant: config/site, config/ops, catalogue, catalogue_private, and the
// first owner (admins/{uid}, no custom claims). Admin SDK bypasses rules.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");

const flag = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : null; };
const projectId = flag("--project") || process.env.GCLOUD_PROJECT;
const adminEmail = flag("--admin-email");
const vertical = flag("--vertical") || "shelter";
const onEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
if (!projectId) { console.error("Pass --project <id> (or set GCLOUD_PROJECT)."); process.exit(1); }

const credential = process.env.GOOGLE_ACCESS_TOKEN
  ? { getAccessToken: async () => ({ access_token: process.env.GOOGLE_ACCESS_TOKEN, expires_in: 3600 }) }
  : undefined;
initializeApp({ projectId, ...(credential ? { credential } : {}) });
const db = getFirestore();
const auth = getAuth();

async function seedContent() {
  const site = JSON.parse(fs.readFileSync(path.join(__dirname, "../seed/site-config.json"), "utf8"));
  const items = JSON.parse(fs.readFileSync(path.join(__dirname, "../seed/catalogue.json"), "utf8"));
  const theme = JSON.parse(fs.readFileSync(path.join(__dirname, "../seed/theme.json"), "utf8"));
  const pack = JSON.parse(fs.readFileSync(path.join(__dirname, "../verticals", vertical, "catalogue.json"), "utf8"));
  const PUBLIC = new Set(pack.statuses.filter((s) => s.public).map((s) => s.id));
  const now = Timestamp.fromMillis(Date.now() - 60_000);
  const visibleUntil = Timestamp.fromMillis(now.toMillis() + 45 * 86400 * 1000);

  await db.doc("config/site").set({ ...site, theme });
  console.log("✔ config/site written");

  await db.doc("config/ops").set({ paused: false, temporaryClosure: { active: false, reason: "", until: "" } });
  console.log("✔ config/ops written");

  const existing = await db.collection("catalogue").get();
  const seedIds = new Set(items.map((i) => i.id));
  const stale = existing.docs.filter((d) => !seedIds.has(d.id));
  const batch = db.batch();
  for (const item of items) {
    const { id, ...fields } = item;
    batch.set(db.collection("catalogue").doc(id), {
      ...fields,
      public: PUBLIC.has(fields.status),
      lastConfirmedAt: now,
      visibleUntil,
      updatedAt: FieldValue.serverTimestamp(),
    });
    batch.set(db.collection("catalogue_private").doc(id), {
      internalNotes: "", photosContainPeople: false, photoConsent: [],
    });
  }
  for (const d of stale) batch.delete(d.ref);
  await batch.commit();
  console.log(`✔ ${items.length} catalogue items + private docs written${stale.length ? `, ${stale.length} stale removed` : ""}`);
}

async function seedOwner() {
  if (!adminEmail) return;
  const password = crypto.randomBytes(12).toString("base64url");
  let user;
  try {
    user = await auth.getUserByEmail(adminEmail);
    console.log(`✔ owner user already exists: ${adminEmail}`);
  } catch (e) {
    if (!e || e.code !== "auth/user-not-found") throw e;
    user = await auth.createUser({ email: adminEmail, password, displayName: "Owner" });
    console.log(`✔ owner user created: ${adminEmail}  (temp password ${password} — copy now, shown once)`);
  }
  await db.doc(`admins/${user.uid}`).set({
    email: adminEmail, role: "owner", pending: false, disabled: false,
    addedAt: FieldValue.serverTimestamp(),
  });
  console.log(`✔ admins/${user.uid} = owner`);
}

(async () => {
  await seedContent();
  await seedOwner();
  console.log("Done.");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
