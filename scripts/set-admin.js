#!/usr/bin/env node
"use strict";

const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

function flag(name) {
  const index = process.argv.indexOf(name);
  return index > -1 ? process.argv[index + 1] : null;
}

const projectId = flag("--project") || process.env.GCLOUD_PROJECT;
const email = flag("--email");

if (!projectId || !email) {
  console.error("Usage: node scripts/set-admin.js --project <id> --email <owner@shop.ph>");
  process.exit(1);
}

initializeApp({ projectId });
const auth = getAuth();

(async () => {
  const user = await auth.getUserByEmail(email);
  await auth.setCustomUserClaims(user.uid, { admin: true });
  console.log(`✔ admin claim set for ${email} (uid ${user.uid})`);
  console.log("Sign out and back in on /admin so the new claim is in the ID token.");
  process.exit(0);
})().catch((error) => {
  if (error && error.code === "auth/user-not-found") {
    console.error(`No Auth user exists for ${email} in project ${projectId}.`);
    console.error(
      "Create it in Firebase Console → Authentication → Users (Email/Password), then rerun this command."
    );
  } else {
    console.error(error);
  }
  process.exit(1);
});
