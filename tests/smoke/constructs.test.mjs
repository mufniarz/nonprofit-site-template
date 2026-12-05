import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { doc, setDoc, updateDoc, serverTimestamp, Timestamp } from 'firebase/firestore';

const rules = readFileSync(new URL('./constructs.rules', import.meta.url), 'utf8');
const env = await initializeTestEnvironment({ projectId: 'demo-nonprofit', firestore: { rules } });
await env.clearFirestore();

const owner = env.authenticatedContext('owner1', { email: 'owner@x.test' });
const fs = owner.firestore();

// Seed the admin doc (create rule allows self-creation with matching email)
await assertSucceeds(setDoc(doc(fs, 'admins/owner1'), { email: 'owner@x.test', pending: false, disabled: false }));

const now = Date.now();
const base = {
  title: 'T'.repeat(120),
  code: 'Abc-123_',
  expiresAt: Timestamp.fromMillis(now - 60000),
  visibleUntil: Timestamp.fromMillis(now - 60000 + 45 * 86400 * 1000),
};

// 1. valid write (all constructs satisfied)
await assertSucceeds(setDoc(doc(fs, 'smoke/good'), base));
// 2. invalid code charset (matches)
await assertFails(setDoc(doc(fs, 'smoke/badcode'), { ...base, code: 'bad code!' }));
// 3. expiresAt beyond 7d (duration.value(7,'d'))
await assertFails(setDoc(doc(fs, 'smoke/badexp'), {
  ...base,
  expiresAt: Timestamp.fromMillis(now + 8 * 86400 * 1000),
  visibleUntil: Timestamp.fromMillis(now + 8 * 86400 * 1000 + 45 * 86400 * 1000),
}));
// 4. visibleUntil not exactly +45d (duration.value(45,'d') equality)
await assertFails(setDoc(doc(fs, 'smoke/badvis'), { ...base, visibleUntil: Timestamp.fromMillis(now) }));
// 5. extra key (hasOnly)
await assertFails(setDoc(doc(fs, 'smoke/badkey'), { ...base, extra: 1 }));
// 6. title too long (size cap)
await assertFails(setDoc(doc(fs, 'smoke/badtitle'), { ...base, title: 'T'.repeat(121) }));
// 7. anonymous write denied (null-auth fail closed)
await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), 'smoke/anon'), base));

// 8. diff().affectedKeys().hasOnly() — allowed transition
await assertSucceeds(setDoc(doc(fs, 'transition/t1'), { state: 'a', by: 'x', at: serverTimestamp() }));
await assertSucceeds(updateDoc(doc(fs, 'transition/t1'), { state: 'b', by: 'owner1', at: serverTimestamp() }));
// 9. transition adding a foreign key denied
await assertFails(updateDoc(doc(fs, 'transition/t1'), { state: 'c', by: 'owner1', at: serverTimestamp(), extra: 1 }));

console.log('constructs smoke: ALL PASS');
