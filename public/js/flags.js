import { fetchAndActivate, getValue } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-remote-config.js";
import { remoteConfig } from "./firebase-init.js";
import { useEmulators } from "./firebase-config.js";
import { defaultFlags } from "./flags-config.js";

let loaded = false;

export async function loadFlags() {
  if (useEmulators) {
    // Remote Config has no emulator; use the per-clone defaults immediately.
    loaded = true;
    return;
  }
  remoteConfig.settings.minimumFetchIntervalMillis = 60000;
  remoteConfig.defaultConfig = { ...defaultFlags };
  try {
    // Never let a slow/offline Remote Config fetch block the storefront.
    await Promise.race([
      fetchAndActivate(remoteConfig),
      new Promise((resolve) => window.setTimeout(resolve, 4000))
    ]);
  } catch (error) {
    console.warn("Remote Config unavailable — using per-clone defaults.", error);
  }
  loaded = true;
}

export function flag(name) {
  if (!loaded || useEmulators) return Boolean(defaultFlags[name]);
  try {
    return getValue(remoteConfig, name).asBoolean();
  } catch {
    return Boolean(defaultFlags[name]);
  }
}

export function applyFlags(root = document) {
  root.querySelectorAll("[data-flag]").forEach((element) => {
    const name = element.getAttribute("data-flag");
    element.hidden = !flag(name);
  });
  root.querySelectorAll("[data-order-link]").forEach((element) => {
    element.hidden = !flag("enable_ordering");
  });
}
