// Firebase web configuration for the demo. The web API key is a public identifier,
// not a secret. Replace projectId/authDomain/apiKey/appId at demo deploy (phase 2).
const demoConfig = {
  apiKey: "AIzaSyAo2pPOh-NIYBg6SwsvwOU5-b80pbXbCg8", // replace at deploy
  authDomain: "display-shelter.firebaseapp.com",
  projectId: "display-shelter",
  messagingSenderId: "571972665800",
  appId: "1:571972665800:web:19a23b7c8f1f13b791c0fd",
};
const productionConfig = demoConfig;

const host = typeof location !== "undefined" && location.hostname ? location.hostname : "";
const isLocalHost =
  host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]" ||
  host === "0.0.0.0" || host.startsWith("192.168.") || host.startsWith("10.") ||
  /^172\.(1[6-9]|2\d|3[0-1])\./.test(host);

export const useEmulators = isLocalHost;
export const firebaseConfig = useEmulators ? demoConfig : productionConfig;
