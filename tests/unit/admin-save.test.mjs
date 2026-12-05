import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildListingPayload, validateListing, parsePhotoUrls,
  canHardDelete, hasLiveConsentClock, onPhotoRemoved, RETENTION_MS,
} from '../../public/js/admin-save.js';

const shelter = JSON.parse(readFileSync('verticals/shelter/catalogue.json', 'utf8'));
const pantry = JSON.parse(readFileSync('verticals/pantry/catalogue.json', 'utf8'));
const now = 1_800_000_000_000;

test('mixed-timestamp: visibleUntil == lastConfirmedAt + 45d exactly (integer ms)', () => {
  const p = buildListingPayload(shelter, { title: 'Buddy', species: 'Dog' }, now);
  assert.equal(p.lastConfirmedAt, now - 60_000);
  assert.equal(p.visibleUntil, p.lastConfirmedAt + 45 * 86400 * 1000);
});
test('mixed-timestamp: skew margin is 60s', () => {
  const p = buildListingPayload(shelter, { title: 'x', species: 'Dog' }, now);
  assert.equal(now - p.lastConfirmedAt, 60_000);
});
test('number field is coerced; empty becomes 0', () => {
  const p = buildListingPayload(pantry, { title: 'Rice', quantity: '50' }, now);
  assert.equal(p.quantity, 50);
  assert.equal(typeof p.quantity, 'number');
  const e = buildListingPayload(pantry, { title: 'Rice', quantity: '' }, now);
  assert.equal(e.quantity, 0);
});
test('validateListing requires title and required fields', () => {
  const errs = validateListing(shelter, { title: '', species: '' });
  assert.ok(errs.some((e) => /Title/.test(e)));
  assert.ok(errs.some((e) => /Species/.test(e)));
});
test('validateListing rejects an invalid select value', () => {
  const errs = validateListing(shelter, { title: 'x', species: 'Banana' });
  assert.ok(errs.some((e) => /Species/.test(e)));
});
test('validateListing rejects an unknown status', () => {
  const errs = validateListing(shelter, { title: 'x', species: 'Dog', status: 'banana' });
  assert.ok(errs.some((e) => /status/i.test(e)));
});
test('parsePhotoUrls splits lines and trims', () => {
  const photos = parsePhotoUrls('https://a/1.jpg\n  https://a/2.jpg  \n\n');
  assert.deepEqual(photos, [{ url: 'https://a/1.jpg', alt: '' }, { url: 'https://a/2.jpg', alt: '' }]);
});

test('consent: entry with no removal date has a live clock', () => {
  assert.equal(hasLiveConsentClock({ photoRemovedAt: null }, now), true);
});
test('consent: entry within 12 months blocks hard delete', () => {
  const removed = now - RETENTION_MS + 86400_000; // 11 months + 1 day ago
  assert.equal(canHardDelete({ photoConsent: [{ photoRemovedAt: removed }] }, now), false);
});
test('consent: entry past 12 months allows hard delete', () => {
  const removed = now - RETENTION_MS - 86400_000; // 13 months ago
  assert.equal(canHardDelete({ photoConsent: [{ photoRemovedAt: removed }] }, now), true);
});
test('onPhotoRemoved stamps the matching entry only', () => {
  const doc = { photoConsent: [
    { photoUrl: 'https://a/1.jpg' },
    { photoUrl: 'https://a/2.jpg' },
  ] };
  const next = onPhotoRemoved(doc, 'https://a/1.jpg', now);
  assert.equal(next.photoConsent[0].photoRemovedAt, now);
  assert.equal(next.photoConsent[1].photoRemovedAt, undefined);
});
test('onPhotoRemoved does not re-stamp an already-stamped entry', () => {
  const doc = { photoConsent: [{ photoUrl: 'https://a/1.jpg', photoRemovedAt: 123 }] };
  const next = onPhotoRemoved(doc, 'https://a/1.jpg', now);
  assert.equal(next.photoConsent[0].photoRemovedAt, 123);
});
