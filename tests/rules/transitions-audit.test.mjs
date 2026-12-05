import { test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, getDoc, updateDoc, serverTimestamp, Timestamp } from 'firebase/firestore';

const rules = readFileSync(new URL('../../firestore.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-nonprofit', firestore: { rules } });
await env.clearFirestore();

// Seed owner (Admin SDK), then bootstrap an approved editor via the invite flow.
await env.withSecurityRulesDisabled(async (ctx) => {
  await setDoc(doc(ctx.firestore(), 'admins/owner1'), {
    email: 'owner@x.test', role: 'owner', pending: false, disabled: false, addedAt: serverTimestamp(),
  });
});
const owner = env.authenticatedContext('owner1', { email: 'owner@x.test' });
const editor = env.authenticatedContext('editor1', { email: 'editor@x.test' });
const anon = env.unauthenticatedContext();
const code = 'AbcdEfgh-12345678';
await assertSucceeds(setDoc(doc(owner.firestore(), `invites/${code}`), {
  invitedEmail: 'editor@x.test', expiresAt: Timestamp.fromMillis(Date.now() + 86400000), createdBy: 'owner1',
}));
await assertSucceeds(setDoc(doc(editor.firestore(), 'admins/editor1'), {
  email: 'editor@x.test', role: 'editor', pending: true, disabled: false, addedAt: serverTimestamp(), inviteCode: code,
}));
await assertSucceeds(updateDoc(doc(owner.firestore(), 'admins/editor1'), {
  pending: false, approvedBy: 'owner1', approvedAt: serverTimestamp(),
}));

test('config/site merge update allowed', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'config/site'), { name: 'Demo', vertical: 'shelter', schemaType: 'AnimalShelter' }));
  await assertSucceeds(updateDoc(doc(owner.firestore(), 'config/site'), { name: 'Renamed' }));
});
test('config/site update with an extra key denied', async () => {
  await assertFails(updateDoc(doc(owner.firestore(), 'config/site'), { extra: 1 }));
});
test('config/site set without vertical denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'config/site'), { name: 'x' }));
});

test('disable with audit fields allowed and revokes access', async () => {
  await assertSucceeds(updateDoc(doc(owner.firestore(), 'admins/editor1'), {
    disabled: true, disabledBy: 'owner1', disabledAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(editor.firestore(), 'catalogue/denied'), { title: 'x' }));
});
test('enable with audit fields restores access', async () => {
  await assertSucceeds(updateDoc(doc(owner.firestore(), 'admins/editor1'), {
    disabled: false, enabledBy: 'owner1', enabledAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(doc(editor.firestore(), 'catalogue/allowed'), {
    title: 'T', subtitle: '', description: '', status: 'available', photos: [], sortOrder: 1, featured: false, public: true,
    lastConfirmedAt: Timestamp.fromMillis(Date.now() - 60000),
    visibleUntil: Timestamp.fromMillis(Date.now() - 60000 + 45 * 86400 * 1000),
    updatedAt: serverTimestamp(),
    species: 'Dog', breed: 'B', sex: 'Male', ageText: '1y', size: 'Small', temperament: 'Calm',
  }));
});
test('disable without audit fields denied', async () => {
  await assertFails(updateDoc(doc(owner.firestore(), 'admins/editor1'), { disabled: true }));
});

test('pending cannot go false -> true', async () => {
  await assertFails(updateDoc(doc(owner.firestore(), 'admins/editor1'), { pending: true }));
});

test('directory enumeration denied (editor reads owner)', async () => {
  await assertFails(getDoc(doc(editor.firestore(), 'admins/owner1')));
});
test('owner can read any admin doc', async () => {
  await assertSucceeds(getDoc(doc(owner.firestore(), 'admins/editor1')));
});

test('auditLog: owner create + read allowed', async () => {
  await assertSucceeds(setDoc(doc(owner.firestore(), 'auditLog/e1'), {
    eventAt: serverTimestamp(), actor: 'owner1', event: 'approve', target: 'editor1', detail: 'approved',
  }));
  await assertSucceeds(getDoc(doc(owner.firestore(), 'auditLog/e1')));
});
test('auditLog: editor create denied', async () => {
  await assertFails(setDoc(doc(editor.firestore(), 'auditLog/e2'), {
    eventAt: serverTimestamp(), actor: 'editor1', event: 'approve', target: 'editor1', detail: 'x',
  }));
});
test('auditLog: editor read denied', async () => {
  await assertFails(getDoc(doc(editor.firestore(), 'auditLog/e1')));
});
test('auditLog: update and delete denied', async () => {
  await assertFails(updateDoc(doc(owner.firestore(), 'auditLog/e1'), { detail: 'changed' }));
  await assertFails(setDoc(doc(owner.firestore(), 'auditLog/e1'), { eventAt: serverTimestamp(), actor: 'owner1', event: 'approve', target: 'editor1', detail: 'overwrite' }));
});
test('auditLog: target must be a uid', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'auditLog/e3'), {
    eventAt: serverTimestamp(), actor: 'owner1', event: 'approve', target: 'bad target!', detail: 'x',
  }));
});
test('auditLog: detail over cap denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'auditLog/e4'), {
    eventAt: serverTimestamp(), actor: 'owner1', event: 'approve', target: 'editor1', detail: 'x'.repeat(2001),
  }));
});

test('invite: non-owner create denied', async () => {
  await assertFails(setDoc(doc(editor.firestore(), 'invites/other'), {
    invitedEmail: 'x@x.test', expiresAt: Timestamp.fromMillis(Date.now() + 86400000), createdBy: 'editor1',
  }));
});
test('invite: expiresAt beyond 7 days denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'invites/long'), {
    invitedEmail: 'x@x.test', expiresAt: Timestamp.fromMillis(Date.now() + 8 * 86400000), createdBy: 'owner1',
  }));
});
test('invite: extra field denied', async () => {
  await assertFails(setDoc(doc(owner.firestore(), 'invites/extra'), {
    invitedEmail: 'x@x.test', expiresAt: Timestamp.fromMillis(Date.now() + 86400000), createdBy: 'owner1', extra: 1,
  }));
});

test('internal/* is admin-only', async () => {
  await assertFails(getDoc(doc(anon.firestore(), 'internal/site')));
  await assertSucceeds(setDoc(doc(owner.firestore(), 'internal/site'), { provisionedAt: serverTimestamp() }));
  await assertSucceeds(getDoc(doc(owner.firestore(), 'internal/site')));
  await assertFails(setDoc(doc(editor.firestore(), 'internal/site'), { provisionedAt: serverTimestamp() }));
});

test('role change with audit fields allowed', async () => {
  await assertSucceeds(updateDoc(doc(owner.firestore(), 'admins/editor1'), {
    role: 'owner', roleChangedBy: 'owner1', roleChangedAt: serverTimestamp(),
  }));
});
test('role change without audit fields denied', async () => {
  await assertFails(updateDoc(doc(owner.firestore(), 'admins/editor1'), { role: 'editor' }));
});
test('role outside owner/editor denied', async () => {
  await assertFails(updateDoc(doc(owner.firestore(), 'admins/editor1'), {
    role: 'superuser', roleChangedBy: 'owner1', roleChangedAt: serverTimestamp(),
  }));
});

console.log('transitions/audit batch: complete');
