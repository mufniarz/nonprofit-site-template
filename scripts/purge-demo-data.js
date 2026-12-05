#!/usr/bin/env node
"use strict";

// Purges demo data from the public demo project.
//
//   node scripts/purge-demo-data.js --dry-run
//   node scripts/purge-demo-data.js --older-than 30 --apply
//
// The demo collects visitor names, phones, and emails, so it must not retain
// them forever. The concept page promises deletion on request; this script is
// the mechanism behind that promise. It refuses to run against a client
// project so it can never delete real order history.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");

function flag(name) {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : null;
}

const apply = process.argv.includes("--apply");
const dryRun = !apply;
const olderThanDays = Number(flag("--older-than") || 30);
const projectId = flag("--project") || process.env.GCLOUD_PROJECT || "display-nonprofit";

const DEMO_PROJECTS = ["display-nonprofit"];
const COLLECTIONS = ["orders", "messages", "loyalty", "loyaltyEvents", "loyaltyLog", "rateLimits"];
const TIMESTAMP_FIELDS = ["createdAt", "updatedAt"];

if (!Number.isFinite(olderThanDays) || olderThanDays < 1) {
  console.error("--older-than must be a positive number of days.");
  process.exit(2);
}
if (!DEMO_PROJECTS.includes(projectId)) {
  console.error(
    `Refusing to purge "${projectId}": this script only deletes demo data (${DEMO_PROJECTS.join(", ")}).`
  );
  process.exit(2);
}

initializeApp({ projectId });
const db = getFirestore();
const cutoff = Timestamp.fromMillis(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);

(async () => {
  let total = 0;
  for (const name of COLLECTIONS) {
    const snapshot = await db.collection(name).get();
    const stale = snapshot.docs.filter((doc) => {
      const data = doc.data();
      return TIMESTAMP_FIELDS.some((field) => {
        const value = data[field];
        return value && typeof value.toMillis === "function" && value.toMillis() < cutoff.toMillis();
      });
    });
    total += stale.length;
    console.log(`${name}: ${snapshot.size} docs, ${stale.length} older than ${olderThanDays}d`);
    if (!apply || stale.length === 0) continue;
    for (let index = 0; index < stale.length; index += 400) {
      const batch = db.batch();
      stale.slice(index, index + 400).forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }
  }

  if (dryRun) {
    console.log(`\nDry run: ${total} documents would be deleted from ${projectId}.`);
    console.log("Re-run with --apply to delete them.");
  } else {
    console.log(`\nDeleted ${total} documents from ${projectId}.`);
  }
})();
