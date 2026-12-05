#!/usr/bin/env node
"use strict";

// Production preflight: fails while concept-only protection is still present.
// Run manually before any real deploy:  pnpm preflight:production
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const failures = [];

const urlFlagIndex = process.argv.indexOf("--url");
const deployedUrl = urlFlagIndex > -1 ? process.argv[urlFlagIndex + 1] : null;

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

try {
  const firebaseJson = read("firebase.json");
  if (/X-Robots-Tag/i.test(firebaseJson)) {
    failures.push("firebase.json still contains the X-Robots-Tag noindex header.");
  }
  if (/"\/concept"/.test(firebaseJson)) {
    failures.push("firebase.json still rewrites /concept (remove it in production).");
  }
  for (const header of ["Content-Security-Policy", "X-Content-Type-Options", "X-Frame-Options"]) {
    if (!firebaseJson.includes(header)) {
      failures.push(`firebase.json is missing the ${header} header.`);
    }
  }
  const functionsConfig = read("functions/config.js");
  if (/ALLOWED_ORIGINS\s*=\s*true/.test(functionsConfig)) {
    failures.push("functions/config.js still has ALLOWED_ORIGINS = true.");
  }
} catch (error) {
  failures.push(`Could not read firebase.json or functions/config.js: ${error.message}`);
}

try {
  const appConfig = require("../functions/config.js");
  const origins = appConfig.ALLOWED_ORIGINS;
  if (!Array.isArray(origins) || !origins.length) {
    failures.push("functions/config.js ALLOWED_ORIGINS is not a non-empty origin array.");
  } else if (origins.some((origin) => /localhost|127\.0\.0\.1|0\.0\.0\.0/.test(origin))) {
    failures.push("functions/config.js ALLOWED_ORIGINS still contains a local origin.");
  }

  const clientConfig = read("public/js/firebase-config.js");
  const regionMatch = clientConfig.match(/functionsRegion\s*=\s*"([^"]+)"/);
  if (!regionMatch) {
    failures.push("public/js/firebase-config.js has no functionsRegion.");
  } else if (regionMatch[1] !== appConfig.REGION) {
    failures.push(
      `functionsRegion (${regionMatch[1]}) does not match functions/config.js REGION (${appConfig.REGION}).`
    );
  }

  const firebaserc = JSON.parse(read(".firebaserc"));
  const defaultProject = firebaserc.projects && firebaserc.projects.default;
  const productionProject = clientConfig.match(/projectId:\s*"([^"]+)"/g)?.at(-1)?.match(/"([^"]+)"/)?.[1];
  if (defaultProject && productionProject && defaultProject !== productionProject) {
    failures.push(
      `.firebaserc default project (${defaultProject}) does not match productionConfig projectId (${productionProject}).`
    );
  }
} catch (error) {
  failures.push(`Could not validate project/origin config: ${error.message}`);
}

for (const file of ["public/sitemap.xml", "public/robots.txt"]) {
  try {
    const text = read(file);
    if (/REPLACE_DOMAIN/i.test(text)) {
      failures.push(`${file} still contains REPLACE_DOMAIN.`);
    }
  } catch (error) {
    failures.push(`Could not read ${file}: ${error.message}`);
  }
}
for (const page of ["index.html", "menu.html", "order.html", "contact.html"]) {
  try {
    const html = read(path.join("public", page));
    if (/REPLACE_DOMAIN/i.test(html)) {
      failures.push(`${page} still contains REPLACE_DOMAIN.`);
    }
  } catch {
    failures.push(`Could not read public/${page}.`);
  }
}

try {
  const robots = read("public/robots.txt");
  if (/^\s*Disallow:\s*\/\s*$/m.test(robots)) {
    failures.push("public/robots.txt still disallows the whole site (Disallow: /).");
  }
  if (!/^\s*Sitemap:\s*https:\/\//mi.test(robots)) {
    failures.push("public/robots.txt does not point at a production sitemap.");
  }
} catch {
  failures.push("Could not read public/robots.txt.");
}

if (fs.existsSync(path.join(root, "public", "concept.html"))) {
  failures.push("public/concept.html still exists (delete it in production).");
}


for (const page of ["index.html", "menu.html", "order.html", "contact.html"]) {
  try {
    const html = read(path.join("public", page));
    if (/noindex/i.test(html)) {
      failures.push(`${page} still has a noindex robots meta tag.`);
    }
  } catch {
    failures.push(`Could not read public/${page}.`);
  }
}

try {
  const site = JSON.parse(read("seed/site-config.json"));
  if (site.conceptDemo !== false) {
    failures.push("seed/site-config.json still has conceptDemo: true.");
  }
  if (site.phoneVerified !== true) {
    failures.push("seed/site-config.json still has phoneVerified: false.");
  }
  if (site.hoursVerified !== true) {
    failures.push("seed/site-config.json still has hoursVerified: false.");
  }
  if (site.conceptContact) {
    failures.push("seed/site-config.json still contains conceptContact; remove builder PII in production.");
  }
} catch {
  failures.push("Could not read or parse seed/site-config.json.");
}

async function checkDeployed(url) {
  try {
    const home = await fetch(url, { redirect: "follow" });
    const header = home.headers.get("x-robots-tag") || "";
    if (/noindex/i.test(header)) {
      failures.push(`${url} still serves an X-Robots-Tag noindex header.`);
    }
    const html = await home.text();
    if (/noindex/i.test(html)) {
      failures.push(`${url} still serves a noindex robots meta tag.`);
    }

    const robotsResponse = await fetch(new URL("/robots.txt", url));
    const robotsText = await robotsResponse.text();
    if (/^\s*Disallow:\s*\/\s*$/m.test(robotsText)) {
      failures.push(`${url}/robots.txt still disallows the whole site.`);
    }

    const conceptResponse = await fetch(new URL("/concept", url), { redirect: "manual" });
    if (conceptResponse.status === 200) {
      failures.push(`${url}/concept still returns 200 (remove the concept page in production).`);
    }
  } catch (error) {
    failures.push(`Could not check ${url}: ${error.message}`);
  }
}

async function main() {
  if (deployedUrl) await checkDeployed(deployedUrl);
  if (failures.length) {
    console.error("Production preflight FAILED:\n");
    for (const failure of failures) console.error(`  ✖ ${failure}`);
    console.error("\nSee docs/06-concept-to-production.md. Concept builds are expected to fail this.");
    process.exit(1);
  }
  console.log("Production preflight passed: no concept-only protection remains.");
}

main().catch((error) => {
  console.error("Production preflight crashed:", error);
  process.exit(1);
});
