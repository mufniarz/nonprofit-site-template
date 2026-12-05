#!/usr/bin/env node
// License allowlist over installed packages.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ALLOW = new Set(["MIT","MIT-0","Apache-2.0","BSD-2-Clause","BSD-3-Clause","ISC","0BSD","BlueOak-1.0.0","OFL-1.1","CC0-1.0"]);
const ROOT = process.cwd();
const BASES = ["node_modules", "functions/node_modules"];
const exists = (p) => { try { statSync(p); return true; } catch { return false; } };

const problems = [];
for (const base of BASES) {
  const dir = join(ROOT, base);
  if (!exists(dir)) continue;
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".")) continue;
    const names = entry.startsWith("@") ? readdirSync(join(dir, entry)).map((s) => `${entry}/${s}`) : [entry];
    for (const name of names) {
      const pj = join(dir, name, "package.json");
      if (!exists(pj)) continue;
      let lic = "UNKNOWN";
      try {
        const j = JSON.parse(readFileSync(pj, "utf8"));
        lic = typeof j.license === "string" ? j.license
          : (j.license && j.license.type) || (j.licenses && j.licenses.map((x) => x.type).join("|")) || "UNKNOWN";
      } catch {}
      for (const l of String(lic).split("|")) if (!ALLOW.has(l.trim())) problems.push(`${name}: ${l}`);
    }
  }
}
if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`::error::${problems.length} non-allowlisted license(s).`);
  process.exit(1);
}
console.log("check-licenses: clean");
