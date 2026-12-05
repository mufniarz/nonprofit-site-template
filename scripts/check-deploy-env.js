#!/usr/bin/env node
"use strict";

// Deploy-time guard for project-specific Functions environment files.
//
//   node scripts/check-deploy-env.js display-nonprofit
//   node scripts/check-deploy-env.js mvp-nonprofit
//
// firebase-tools merges functions/.env with functions/.env.<projectId>, and the
// project file wins key-by-key. A missing key therefore falls through to
// whatever shared file exists — which is how a demo deploys with a client's
// sender. This script makes that impossible: a shared functions/.env must not
// exist, the project file must be complete, and the branch must be a template
// branch (so a demo deploy cannot pick up client branding).
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const root = path.join(__dirname, "..");
const projectId = process.argv[2];
const ALLOWED_BRANCHES = ["demo/generic", "feature/generic-demo"];

const REQUIRED_KEYS = [
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SHOP_EMAIL",
  "SMTP_FROM",
  "SMTP_FROM_NAME"
];

const failures = [];

function readEnv(file) {
  const env = {};
  const text = fs.readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) env[match[1]] = match[2].trim().replace(/^"|"$/g, "");
  }
  return env;
}

if (!projectId) {
  console.error("Usage: node scripts/check-deploy-env.js <project-id>");
  process.exit(2);
}

// 1. No shared fallback file.
const shared = path.join(root, "functions", ".env");
if (fs.existsSync(shared)) {
  failures.push(
    "functions/.env exists. Per-project env files only: delete it (its values belong in functions/.env.<project-id>)."
  );
}

// 2. Branch guard: never deploy client code to the demo project.
try {
  const branch = execSync("git rev-parse --abbrev-ref HEAD", {
    cwd: root,
    encoding: "utf8"
  }).trim();
  if (!ALLOWED_BRANCHES.includes(branch)) {
    failures.push(
      `Refusing to deploy from branch "${branch}". Allowed: ${ALLOWED_BRANCHES.join(", ")}.`
    );
  }
} catch (error) {
  failures.push(`Could not determine the current git branch: ${error.message}`);
}

// 3. The project file must exist and be complete.
const envFile = path.join(root, "functions", `.env.${projectId}`);
let env = {};
if (!fs.existsSync(envFile)) {
  failures.push(`Missing functions/.env.${projectId}.`);
} else {
  env = readEnv(envFile);
  for (const key of REQUIRED_KEYS) {
    const value = env[key];
    if (!value || /REPLACE_WITH|^re_x+$|example\.com$/i.test(value)) {
      failures.push(`functions/.env.${projectId} is missing a usable ${key}.`);
    }
  }
}

// 4. Demo-specific checks.
if (projectId === "display-nonprofit") {
  const demoTo = env.DEMO_RECEIPT_TO || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(demoTo)) {
    failures.push(
      "DEMO_RECEIPT_TO must be a valid address: demo builds send every customer email there."
    );
  }
  if (env.ENFORCE_APP_CHECK !== "false") {
    failures.push("ENFORCE_APP_CHECK must be false for the public demo.");
  }
  if (/d[ée]lices/i.test(env.SMTP_FROM_NAME || "")) {
    failures.push("SMTP_FROM_NAME still names the client brand.");
  }

  // The web config is a separate file; a half-filled one breaks the demo
  // silently (orders fail at App Check / Firestore init).
  const configPath = path.join(root, "public/js/firebase-config.js");
  const configSource = fs.readFileSync(configPath, "utf8");
  if (/REPLACE_WITH_/.test(configSource)) {
    failures.push(
      "public/js/firebase-config.js still contains REPLACE_WITH_* placeholders."
    );
  }
  const productionBlock = /const productionConfig = \{([\s\S]*?)\};/.exec(configSource);
  if (!productionBlock || !/projectId:\s*"display-nonprofit"/.test(productionBlock[1])) {
    failures.push("public/js/firebase-config.js productionConfig is not display-nonprofit.");
  }
}

if (failures.length) {
  console.error("Deploy env check failed:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`Deploy env OK for ${projectId} (functions/.env.${projectId}).`);
