#!/usr/bin/env node
// Render infra/firestore.rules.tpl -> firestore.rules from a vertical pack.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const vertical = process.argv[2];
if (!vertical) { console.error('Usage: node scripts/render-rules.mjs <vertical>'); process.exit(1); }

const pack = JSON.parse(readFileSync(join(root, 'verticals', vertical, 'catalogue.json'), 'utf8'));
const tpl = readFileSync(join(root, 'infra', 'firestore.rules.tpl'), 'utf8');

const coreKeys = ['title','subtitle','description','status','photos','sortOrder','featured','public','lastConfirmedAt','visibleUntil','updatedAt'];
const publicKeys = pack.publicFields.map((f) => f.key);
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"');
const list = (a) => `[${a.map((x) => `'${esc(x)}'`).join(', ')}]`;
const statuses = pack.statuses.map((s) => s.id);
const publicStatuses = pack.statuses.filter((s) => s.public).map((s) => s.id);

const checks = pack.publicFields.length
  ? pack.publicFields.map((f) => {
      const k = `request.resource.data.${f.key}`;
      switch (f.type) {
        case 'text':
        case 'textarea': return `${k} is string && ${k}.size() <= ${f.maxLength || 500}`;
        case 'select': return `${k} is string && ${k} in ${list(f.options || [])}`;
        case 'number': return `${k} is number`;
        case 'date': return `${k} is timestamp`;
        case 'boolean': return `${k} is bool`;
        default: return `${k} is string`;
      }
    }).join(' && ')
  : 'true';

const out = tpl
  .replace(/__PUBLIC_CATALOGUE_KEYS__/g, list([...coreKeys, ...publicKeys]))
  .replace(/__STATUSES__/g, list(statuses))
  .replace(/__PUBLIC_STATUSES__/g, list(publicStatuses))
  .replace(/__PUBLIC_FIELD_CHECKS__/g, checks);

writeFileSync(join(root, 'firestore.rules'), out);
// Emit the pack schema for the frontend renderer (single source of truth).
writeFileSync(join(root, 'public', 'js', 'pack.js'), `export const PACK = ${JSON.stringify(pack, null, 2)};\n`);
console.log(`rendered firestore.rules (${vertical}): ${statuses.length} statuses, ${publicKeys.length} public fields, ${publicStatuses.length} public statuses`);
