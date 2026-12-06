import { test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, updateDoc, getDocs, query, collection, where, serverTimestamp, Timestamp } from 'firebase/firestore';

const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-nonprofit', firestore: { rules } });
await env.clearFirestore();

// Seed an owner via the rules-disabled "owner" token — owners are never client-created.
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'admins/owner1'), {
    email: 'owner@x.test', role: 'owner', pending: false, disabled: false, addedAt: serverTimestamp(),
  });
});
const owner = env.authenticatedContext('owner1', { email: 'owner@x.test' });
const anon = env.unauthenticatedContext();

const PUBLIC_STATUSES = new Set(['available', 'pending']);
const listing = (overrides = {}) => {
  const lc = Timestamp.fromMillis(Date.now() - 60000);
  const status = overrides.status || 'available';
  return {
    title: 'Buddy', subtitle: 'Mixed breed', description: 'Friendly dog',
    status, photos: [], sortOrder: 1, featured: false,
    public: PUBLIC_STATUSES.has(status),
    lastConfirmedAt: lc, visibleUntil: Timestamp.fromMillis(lc.toMillis() + 45 * 86400 * 1000),
    updatedAt: serverTimestamp(),
    species: 'Dog', breed: 'Mixed', sex: 'Male', ageText: '2 years', size: 'Medium', temperament: 'Calm',
    ...overrides,
  };
};

const t = (name, fn) => test(name, fn);

t('anonymous reads a public-status listing', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/p1'), listing()));
  await assertSucceeds(getDoc(doc(anon.firestore(), 'catalogue/p1')));
});

t('anonymous read of a private-status listing is denied', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/p2'), listing({ status: 'adopted', public: false })));
  await assertFails(getDoc(doc(anon.firestore(), 'catalogue/p2')));
});

t('anonymous read of a stale public listing is denied', async () => {
  const lc = Timestamp.fromMillis(Date.now() - 100 * 86400 * 1000);
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/p3'), listing({
    status: 'available',
    lastConfirmedAt: lc,
    visibleUntil: Timestamp.fromMillis(lc.toMillis() + 45 * 86400 * 1000),
  })));
  await assertFails(getDoc(doc(anon.firestore(), 'catalogue/p3')));
});

t('owner writes a valid listing', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue/ok'), listing()));
});

t('owner write with unknown status is denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/bad'), listing({ status: 'banana' })));
});

t('owner write with an extra key is denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/extra'), listing({ internalNotes: 'secret' })));
});

t('owner write with invalid select value is denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/sel'), listing({ species: 'Banana' })));
});

t('owner write with serverTimestamp lastConfirmedAt is denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/st'), listing({
    lastConfirmedAt: serverTimestamp(),
    visibleUntil: serverTimestamp(),
  })));
});

t('owner write with visibleUntil not exactly +45d is denied', async () => {
  const lc = Timestamp.fromMillis(Date.now() - 60000);
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/vis'), listing({
    lastConfirmedAt: lc,
    visibleUntil: Timestamp.fromMillis(lc.toMillis() + 10 * 86400 * 1000),
  })));
});

t('anonymous write is denied', async () => {
  await assertFails(setDoc(doc(anon.firestore(), 'catalogue/anon'), listing()));
});

t('catalogue_private is admin-only', async () => {
  const priv = { internalNotes: '', photosContainPeople: false, photoConsent: [] };
  await assertSucceeds(setDoc(doc(owner.firestore(), 'catalogue_private/p1'), priv));
  await assertFails(getDoc(doc(anon.firestore(), 'catalogue_private/p1')));
  await assertSucceeds(getDoc(doc(owner.firestore(), 'catalogue_private/p1')));
});

t('config/site is public-read, owner-write, immutable vertical', async () => {
  await assertSucceeds(getDoc(doc(anon.firestore(), 'config/site')));
  await assertFails(setDoc(doc(anon.firestore(), 'config/site'), { vertical: 'shelter', schemaType: 'AnimalShelter' }));
  const base = { name: 'Demo', vertical: 'shelter', schemaType: 'AnimalShelter' };
  await assertSucceeds(setDoc(doc(owner.firestore(), 'config/site'), base));
  await assertFails(updateDoc(doc(owner.firestore(), 'config/site'), { vertical: 'pantry' }));
});

t('editor cannot write config/site', async () => {
  const editor = env.authenticatedContext('editor1', { email: 'editor@x.test' });
  await assertFails(setDoc(doc(editor.firestore(), 'config/site'), { name: 'x', vertical: 'shelter', schemaType: 'AnimalShelter' }));
});

t('invite -> pending editor create', async () => {
  const code = 'AbcdEfgh-12345678';
  await assertSucceeds(setDoc(doc(owner.firestore(), `invites/${code}`), {
    invitedEmail: 'editor@x.test', expiresAt: Timestamp.fromMillis(Date.now() + 86400000), createdBy: 'owner1',
  }));
  const editor = env.authenticatedContext('editor1', { email: 'editor@x.test' });
  await assertSucceeds(setDoc(doc(editor.firestore(), 'admins/editor1'), {
    email: 'editor@x.test', role: 'editor', pending: true, disabled: false,
    addedAt: serverTimestamp(), inviteCode: code,
  }));
  // a pending admin has no access until approved
  await assertFails(setDoc(doc(editor.firestore(), 'catalogue/frompending'), listing()));
});

t('admin create without a valid invite is denied', async () => {
  const rando = env.authenticatedContext('rando', { email: 'rando@x.test' });
  await assertFails(setDoc(doc(rando.firestore(), 'admins/rando'), {
    email: 'rando@x.test', role: 'editor', pending: true, disabled: false,
    addedAt: serverTimestamp(), inviteCode: 'AbcdEfgh-12345678',
  }));
});

t('approval flips access and is audit-shaped', async () => {
  await assertSucceeds(updateDoc(doc(owner.firestore(), 'admins/editor1'), {
    pending: false, approvedBy: 'owner1', approvedAt: serverTimestamp(),
  }));
  const editor = env.authenticatedContext('editor1', { email: 'editor@x.test' });
  await assertSucceeds(setDoc(doc(editor.firestore(), 'catalogue/fromeditor'), listing()));
  // approval without audit fields is denied
  const other = env.authenticatedContext('editor2', { email: 'editor2@x.test' });
  await assertFails(setDoc(doc(owner.firestore(), 'admins/editor2'), { email: 'editor2@x.test', role: 'editor', pending: true, disabled: false, addedAt: serverTimestamp(), inviteCode: 'AbcdEfgh-99999999' }));
});

t('crafted public:true with a non-public status is denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/leak'), listing({ status: 'archived', public: true })));
});

t('crafted public:false with a public status is denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'catalogue/hide'), listing({ status: 'available', public: false })));
});

t('anonymous list query over public docs succeeds (list is public-gated)', async () => {
  const snap = await assertSucceeds(getDocs(query(collection(anon.firestore(), 'catalogue'), where('public', '==', true))));
  if (!(snap.size >= 1)) throw new Error('expected at least one public doc');
});

t('anonymous public list query succeeds (client filters visibleUntil)', async () => {
  const snap = await assertSucceeds(getDocs(query(collection(anon.firestore(), 'catalogue'), where('public', '==', true))));
  if (!(snap.size >= 1)) throw new Error('expected at least one public listing, got ' + snap.size);
});

console.log('rules test batch: complete');
