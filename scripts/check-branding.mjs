#!/usr/bin/env node
// Fail if café/demo brand or product tokens appear anywhere in the fork.
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, extname, basename } from "node:path";

const ROOT = process.cwd();
const PATTERNS = [
  /daily\s*grind/i,
  /d[ée]lices/i,
  /\bdele[s]\b/i,
  /cafesho[p]/i,
  /cafedem[o]/i,
];
const SKIP_DIRS = new Set(["node_modules", ".git", ".pnpm-store", ".npm-cache", "test-results"]);
const SKIP_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".ico", ".lock", ".woff", ".woff2", ".ttf", ".pdf"]);
// Provenance/NOTICE legitimately name the source repo; exclude them.
const SKIP_FILES = new Set(["check-branding.mjs", "NOTICE", "00-provenance.md"]);

const hits = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (!SKIP_EXTS.has(extname(name)) && !SKIP_FILES.has(basename(name))) {
      const text = readFileSync(p, "utf8");
      for (const re of PATTERNS) if (re.test(text)) hits.push(`${p}`);
    }
  }
}
walk(ROOT);
if (hits.length) {
  for (const h of [...new Set(hits)]) console.error(h);
  console.error(`::error::${new Set(hits).size} branding reference(s) found.`);
  process.exit(1);
}
console.log("check-branding: clean");
