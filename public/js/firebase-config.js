// Per-deployment Firebase web configuration.
//
// Local development (localhost / private LAN IPs) uses the emulator project so the
// Firebase emulator suite works without touching production data.
// Deployed hosts use the project below. Replace these values per client.
//
// The Firebase web API key is a public identifier, not a secret.
// `REPLACE_WITH*` placeholders are rejected by scripts/check-deploy-env.js.

const demoConfig = {
  apiKey: "AIzaSyAo2pPOh-NIYBg6SwsvwOU5-b80pbXbCg8",
  authDomain: "display-nonprofit.firebaseapp.com",
  projectId: "display-nonprofit",
  storageBucket: "display-nonprofit.firebasestorage.app",
  messagingSenderId: "571972665800",
  appId: "1:571972665800:web:19a23b7c8f1f13b791c0fd",
  measurementId: "G-R7LY3YG0W1",
  appCheckSiteKey: null,
};

const productionConfig = {
  apiKey: "AIzaSyAo2pPOh-NIYBg6SwsvwOU5-b80pbXbCg8",
  authDomain: "display-nonprofit.firebaseapp.com",
  projectId: "display-nonprofit",
  storageBucket: "display-nonprofit.firebasestorage.app",
  messagingSenderId: "571972665800",
  appId: "1:571972665800:web:19a23b7c8f1f13b791c0fd",
  measurementId: "G-R7LY3YG0W1",
  appCheckSiteKey: null,
};

const host =
  typeof location !== "undefined" && location.hostname ? location.hostname : "";

const isLocalHost =
  host === "localhost" ||
  host === "127.0.0.1" ||
  host === "::1" ||
  host === "[::1]" ||
  host === "0.0.0.0" ||
  host.startsWith("192.168.") ||
  host.startsWith("10.") ||
  /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

export const useEmulators = isLocalHost;
export const appCheckSiteKey = productionConfig.appCheckSiteKey;
// The public demo runs without App Check: reCAPTCHA friction on a sales demo
// costs more conversions than it prevents abuse, and email is fixed-recipient.
export const appCheckEnabled = false;
export const firebaseConfig = useEmulators ? demoConfig : productionConfig;

// Keep in sync with functions/config.js REGION.
export const functionsRegion = "asia-southeast1";
