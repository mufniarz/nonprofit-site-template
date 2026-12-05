import { initializeApp } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app.js";
import {
  getFirestore,
  connectFirestoreEmulator
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  getFunctions,
  connectFunctionsEmulator
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-functions.js";
import { getRemoteConfig } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-remote-config.js";
import {
  getStorage,
  connectStorageEmulator
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-storage.js";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-app-check.js";
import {
  firebaseConfig,
  useEmulators,
  functionsRegion,
  appCheckSiteKey,
  appCheckEnabled
} from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const appCheck =
  !useEmulators && appCheckEnabled && appCheckSiteKey
    ? initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true
      })
    : null;
export const db = getFirestore(app);
export const auth = getAuth(app);
export const functions = getFunctions(app, functionsRegion);
export const remoteConfig = getRemoteConfig(app);
export const storage = getStorage(app);

if (useEmulators) {
  const host =
    typeof location !== "undefined" && location.hostname
      ? location.hostname
      : "127.0.0.1";
  connectFirestoreEmulator(db, host, 8080);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFunctionsEmulator(functions, host, 5001);
  connectStorageEmulator(storage, host, 9199);
}
