#!/usr/bin/env node
// Fail if café-specific infrastructure leaks into the fork. (The fork is now
// Blaze and legitimately uses Cloud Functions + Storage, so generic Firebase
// feature names are allowed; café project ids / URLs are not.)
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = process.cwd();
// Character-class obfuscation keeps this file from matching its own patterns.
const PATTERNS = [
  /display-cafesho[p]/i,
  /cafesho[p]-demo/i,
  /firebasestorag[e]\.googleapis\.com/i,
  /-cafesho[p]\.cloudfunctions\.net/i,
];
const SKIP_DIRS = new Set(["node_modules", ".git", ".pnpm-store", ".npm-cache", "test-results"]);
const SKIP_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico", ".lock", ".woff", ".woff2", ".ttf", ".pdf"]);

const hits = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (!SKIP_EXTS.has(extname(name))) {
      const text = readFileSync(p, "utf8");
      for (const re of PATTERNS) if (re.test(text)) hits.push(`${p}: ${re}`);
    }
  }
}
walk(ROOT);
if (hits.length) {
  for (const h of hits) console.error(h);
  console.error(`::error::${hits.length} café-only dependency reference(s) found.`);
  process.exit(1);
}
console.log("check-deps: clean");
