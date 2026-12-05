import { test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, serverTimestamp, Timestamp } from 'firebase/firestore';

const rules = readFileSync('firestore.rules', 'utf8');

const env = await initializeTestEnvironment({ projectId: 'demo-nonprofit', firestore: { rules } });
await env.clearFirestore();
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'admins/owner1'), {
    email: 'owner@x.test', role: 'owner', pending: false, disabled: false, addedAt: serverTimestamp(),
  });
});
const owner = env.authenticatedContext('owner1', { email: 'owner@x.test' });
const anon = env.unauthenticatedContext();

const PACK = JSON.parse(readFileSync('verticals/pantry/catalogue.json', 'utf8'));
const isPublic = (status) => (PACK.statuses.find((s) => s.id === status) || {}).public === true;

const listing = (overrides = {}) => {
  const lc = Timestamp.fromMillis(Date.now() - 60000);
  const status = overrides.status || 'in_stock';
  return {
    title: 'Rice', subtitle: 'Staple', description: 'Sack of rice',
    status, photos: [], sortOrder: 1, featured: false,
    public: isPublic(status),
    lastConfirmedAt: lc, visibleUntil: Timestamp.fromMillis(lc.toMillis() + 45 * 86400 * 1000),
    updatedAt: serverTimestamp(),
    category: 'Grains', quantity: 50, unit: 'kg', pickupWindow: 'Sat 9-12', publicNotes: 'Bring your own bag',
    ...overrides,
  };
};

test('pantry: valid listing allowed (number quantity)', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/rice'), listing()));
});
test('pantry: quantity must be a number', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/badqty'), listing({ quantity: 'fifty' })));
});
test('pantry: shelter field (species) is rejected as an extra key', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/species'), listing({ species: 'Dog' })));
});
test('pantry: unknown status rejected', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/badstatus'), listing({ status: 'banana' })));
});
test('pantry: public statuses (in_stock, low) anon-readable; out is private', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/in'), listing({ status: 'in_stock' })));
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/low'), listing({ status: 'low' })));
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/out'), listing({ status: 'out' })));
  await assertSucceeds(getDoc(doc(anon.firestore(), 'catalogue/in')));
  await assertSucceeds(getDoc(doc(anon.firestore(), 'catalogue/low')));
  await assertFails(getDoc(doc(anon.firestore(), 'catalogue/out')));
});
console.log('pantry fixture: complete');
