#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

function flag(name) {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : null;
}

const projectId = flag("--project") || process.env.GCLOUD_PROJECT;
const dryRun = process.argv.includes("--dry-run");

if (!projectId) {
  console.error("Pass --project <id> (or set GCLOUD_PROJECT).");
  process.exit(1);
}

initializeApp({ projectId });
const db = getFirestore();

// Photos uploaded through the admin are stored on menu documents, not in the
// seed file. Preserve them when a reseeded item keeps the same id or name.
// Client branches can supply aliases in seed/image-aliases.json.
function loadImageAliases() {
  const file = path.join(__dirname, "../seed/image-aliases.json");
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    console.warn("Could not read seed/image-aliases.json:", error.message);
    return {};
  }
}

const IMAGE_ALIASES = loadImageAliases();

function menuPath() {
  const requested = flag("--menu");
  return requested
    ? path.resolve(requested)
    : path.join(__dirname, "../seed/menu.json");
}

function normalizeName(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

(async () => {
  const menu = JSON.parse(fs.readFileSync(menuPath(), "utf8"));
  const existingSnapshot = await db.collection("menu").get();
  const existingById = new Map();
  const existingByName = new Map();
  for (const doc of existingSnapshot.docs) {
    const data = doc.data();
    existingById.set(doc.id, data);
    existingByName.set(normalizeName(data.name), data);
  }

  const seedIds = new Set(menu.map((item) => item.id));
  const stale = existingSnapshot.docs.filter((doc) => !seedIds.has(doc.id));
  const preserved = [];
  const batch = db.batch();

  for (const item of menu) {
    const { id, ...fields } = item;
    if (!fields.imageUrl) {
      const current = existingById.get(id);
      const sameName = existingByName.get(normalizeName(fields.name));
      const alias = existingByName.get(normalizeName(IMAGE_ALIASES[id]));
      const imageUrl =
        (current && current.imageUrl) ||
        (sameName && sameName.imageUrl) ||
        (alias && alias.imageUrl);
      if (imageUrl) {
        fields.imageUrl = imageUrl;
        preserved.push(id);
      }
    }
    batch.set(db.collection("menu").doc(id), fields);
  }

  for (const doc of stale) batch.delete(doc.ref);

  console.log(`Project: ${projectId}`);
  console.log(`Seed items: ${menu.length}`);
  console.log(
    `Stale items to delete: ${stale.length}${stale.length ? ` (${stale.map((doc) => doc.id).join(", ")})` : ""}`,
  );
  console.log(
    `Photos preserved: ${preserved.length ? preserved.join(", ") : "none"}`,
  );
  if (dryRun) {
    console.log("Dry run: no Firestore changes written.");
    process.exit(0);
  }
  await batch.commit();
  console.log("✔ Menu replaced.");
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
