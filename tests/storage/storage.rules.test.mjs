import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { initializeApp as initializeAdminApp, deleteApp as deleteAdminApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { initializeApp, deleteApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  signInWithEmailAndPassword
} from "firebase/auth";
import {
  connectStorageEmulator,
  deleteObject,
  getDownloadURL,
  getStorage,
  ref,
  uploadBytes
} from "firebase/storage";

const projectId = process.env.GCLOUD_PROJECT || "demo-nonprofit";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;

const adminApp = initializeAdminApp({ projectId }, "storage-rules-admin");
const adminAuth = getAdminAuth(adminApp);
const users = {};

function clientApp(name) {
  return initializeApp(
    {
      projectId,
      apiKey: "demo-key",
      authDomain: `${projectId}.firebaseapp.com`,
      storageBucket: `${projectId}.appspot.com`
    },
    name
  );
}

async function signedInUser(name, email, password, claims = {}) {
  const app = clientApp(name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost}`, { disableWarnings: true });
  const storage = getStorage(app);
  connectStorageEmulator(storage, "127.0.0.1", 9199);
  await signInWithEmailAndPassword(auth, email, password);
  return { app, storage, claims };
}

async function upload(storage, path) {
  const objectRef = ref(storage, path);
  await uploadBytes(objectRef, new Blob(["fake-png"], { type: "image/png" }));
  return objectRef;
}

before(async () => {
  for (const [key, email] of [
    ["admin", "storage-test-admin@example.com"],
    ["user", "storage-test-user@example.com"]
  ]) {
    let user;
    try {
      user = await adminAuth.getUserByEmail(email);
    } catch {
      user = await adminAuth.createUser({ email, password: "storage-test-pass" });
    }
    await adminAuth.setCustomUserClaims(user.uid, key === "admin" ? { admin: true } : {});
    users[key] = user;
  }
});

after(async () => {
  for (const user of Object.values(users)) {
    await adminAuth.deleteUser(user.uid).catch(() => {});
  }
  await deleteAdminApp(adminApp).catch(() => {});
});

test("admin can upload, read, and delete a menu image", async () => {
  const { app, storage } = await signedInUser(
    "storage-admin-client",
    "storage-test-admin@example.com",
    "storage-test-pass"
  );
  const path = `menu/rules-test/${Date.now()}.png`;
  const objectRef = await upload(storage, path);
  const url = await getDownloadURL(objectRef);
  assert.ok(url.includes("menu%2Frules-test") || url.includes("menu/rules-test"));
  await deleteObject(objectRef);
  await deleteApp(app).catch(() => {});
});

test("anonymous upload is denied", async () => {
  const app = clientApp("storage-anon-client");
  const storage = getStorage(app);
  connectStorageEmulator(storage, "127.0.0.1", 9199);
  await assert.rejects(upload(storage, `menu/rules-test/anon-${Date.now()}.png`), /unauthorized/i);
  await deleteApp(app).catch(() => {});
});

test("non-admin upload is denied", async () => {
  const { app, storage } = await signedInUser(
    "storage-user-client",
    "storage-test-user@example.com",
    "storage-test-pass"
  );
  await assert.rejects(upload(storage, `menu/rules-test/user-${Date.now()}.png`), /unauthorized/i);
  await deleteApp(app).catch(() => {});
});
