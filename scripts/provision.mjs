#!/usr/bin/env node
/**
 * provision.mjs — Admin SDK bootstrap for a new tenant.
 *
 * Owner #1 is created by the Admin SDK (scripts/seed.js → auth.createUser +
 * admins/{uid} with role "owner", pending false). This is the only bootstrap
 * path: the Firestore rules never allow a client to create an owner, so no
 * console/Admin-SDK write can be replaced by a client call.
 *
 * Requires Admin credentials (ADC or GOOGLE_APPLICATION_CREDENTIALS).
 *
 * Usage:
 *   node scripts/provision.mjs --project <id> --email <owner@org> [--vertical shelter]
 */
import { spawn } from "node:child_process";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    email: { type: "string" },
    vertical: { type: "string", default: "shelter" },
  },
});

if (!values.project || !values.email) {
  console.error("usage: node scripts/provision.mjs --project <id> --email <owner@org> [--vertical shelter]");
  process.exit(1);
}

const args = ["scripts/seed.js", "--project", values.project, "--admin-email", values.email, "--vertical", values.vertical];
const child = spawn(process.execPath, args, { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
