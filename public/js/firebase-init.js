// Spark-only init: Firestore + Auth. No Cloud Functions, Storage, App Check, or Remote Config.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import { getFirestore, connectFirestoreEmulator } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { firebaseConfig, useEmulators } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

if (useEmulators) {
  const host = typeof location !== "undefined" && location.hostname ? location.hostname : "127.0.0.1";
  connectFirestoreEmulator(db, host, 8081);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
}
