// Firebase web configuration for the nonprofit demo (display-shelter).
// The web API key is a public identifier, not a secret.
const demoConfig = {
  apiKey: "AIzaSyBFaVXPidGUswg5qQWngqFwLx-J2Z_5U0U",
  authDomain: "display-shelter.firebaseapp.com",
  projectId: "display-shelter",
  messagingSenderId: "793238507423",
  appId: "1:793238507423:web:c4d7a5cd6b84fdd35ab7aa",
};
const productionConfig = demoConfig;

const host = typeof location !== "undefined" && location.hostname ? location.hostname : "";
const isLocalHost =
  host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" ||
  host === "0.0.0.0" || host.startsWith("192.168.") || host.startsWith("10.") ||
  /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

export const useEmulators = isLocalHost;
export const firebaseConfig = useEmulators ? demoConfig : productionConfig;
