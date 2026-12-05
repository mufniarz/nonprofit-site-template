import { db } from "./firebase-init.js";
import { doc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { loadFlags, applyFlags } from "./flags.js";
import { getCart, cartCount } from "./cart.js";
import { initCartDrawer } from "./cart-ui.js";
import {
  isOpenNow,
  nextOpening,
  isTemporarilyClosed,
  isAcceptingOrders,
  whatsappLink,
  formatClock,
  isPlaceholder,
  escapeHtml
} from "./lib.js";

let siteCache = null;
let opsCache = null;
let siteWatcherStarted = false;

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WEEK_LABELS = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun"
};

export async function loadSiteConfig(force = false) {
  if (siteCache && !force) return siteCache;
  try {
    const snapshot = await getDoc(doc(db, "config/site"));
    siteCache = snapshot.exists() ? snapshot.data() : null;
  } catch (error) {
    console.warn("Could not load config/site", error);
    siteCache = null;
  }
  return siteCache;
}

export async function loadOps(force = false) {
  if (opsCache && !force) return opsCache;
  try {
    const snapshot = await getDoc(doc(db, "config/ops"));
    opsCache = snapshot.exists() ? snapshot.data() : {};
  } catch (error) {
    console.warn("Could not load config/ops", error);
    opsCache = {};
  }
  return opsCache;
}

export function getCachedSite() {
  return siteCache;
}

export function getCachedOps() {
  return opsCache;
}

function watchSiteConfig() {
  if (siteWatcherStarted) return;
  siteWatcherStarted = true;
  onSnapshot(
    doc(db, "config/site"),
    (snapshot) => {
      if (!snapshot.exists()) return;
      siteCache = { ...(siteCache || {}), ...snapshot.data() };
      applySiteContent(siteCache);
      window.dispatchEvent(new CustomEvent("site:changed", { detail: siteCache }));
    },
    (error) => console.warn("Could not watch config/site", error)
  );
}

function setText(selector, value) {
  document.querySelectorAll(selector).forEach((element) => {
    element.textContent = value == null ? "" : String(value);
  });
}

function setHidden(selector, hidden) {
  document.querySelectorAll(selector).forEach((element) => {
    element.hidden = Boolean(hidden);
  });
}

function formatAddress(address) {
  if (!address) return "";
  return [address.street, address.city, address.region, address.postalCode]
    .filter(Boolean)
    .join(", ");
}

function renderHours(site) {
  const list = document.querySelector("[data-hours]");
  if (!list) return;
  list.innerHTML = "";
  for (const key of WEEK) {
    const day = site.hours ? site.hours[key] : null;
    const item = document.createElement("li");
    if (!day || day.closed === true) {
      item.textContent = `${WEEK_LABELS[key]} — Closed`;
    } else if (day.open && day.close) {
      item.textContent = `${WEEK_LABELS[key]} — ${formatClock(day.open)} – ${formatClock(day.close)}`;
    } else {
      item.textContent = `${WEEK_LABELS[key]} — Hours unavailable`;
    }
    list.appendChild(item);
  }
}

function updateOpenStatus(site) {
  const element = document.querySelector("[data-open-status]");
  if (!element) return;
  if (isTemporarilyClosed(site)) {
    const reason = site.temporaryClosure && site.temporaryClosure.reason;
    element.textContent = reason
      ? `● Temporarily closed — ${reason}`
      : "● Temporarily closed";
    element.classList.add("closed");
    element.classList.remove("open");
    return;
  }
  if (!site.hours) {
    element.textContent = "● Hours unavailable";
    element.classList.remove("open", "closed");
    return;
  }
  const open = isOpenNow(site.hours, site.timezone);
  if (open) {
    element.textContent = "● Open now";
    element.classList.add("open");
    element.classList.remove("closed");
    return;
  }
  const next = nextOpening(site.hours, site.timezone);
  element.textContent = next
    ? `● Closed — opens ${next.label} at ${next.formatted}`
    : "● Closed";
  element.classList.add("closed");
  element.classList.remove("open");
}

function applyTheme(site) {
  const theme = site && site.theme;
  if (!theme) return;
  const root = document.documentElement;
  const variables = {
    bg: "--bg",
    surface: "--surface",
    ink: "--ink",
    muted: "--muted",
    accent: "--accent",
    accentInk: "--accent-ink",
    line: "--line"
  };
  for (const [key, cssVariable] of Object.entries(variables)) {
    if (typeof theme[key] === "string" && theme[key].trim()) {
      root.style.setProperty(cssVariable, theme[key].trim());
    }
  }
  if (typeof theme.displayFont === "string" && theme.displayFont.trim()) {
    root.style.setProperty(
      "--font-display",
      `"${theme.displayFont.trim()}", Georgia, serif`
    );
  }
}

function safeHttpsUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function applyContactPolicy(site) {
  const concept = Boolean(site.conceptDemo);
  const phoneUsable =
    !concept && site.phoneVerified === true && Boolean(site.phone);

  document.querySelectorAll("[data-site-phone]").forEach((element) => {
    element.textContent = site.phone || "";
    if (phoneUsable) {
      element.setAttribute("href", `tel:${String(site.phone).replace(/[^\d+]/g, "")}`);
      element.classList.remove("is-static");
    } else {
      element.removeAttribute("href");
      element.classList.add("is-static");
    }
  });

  const phoneNote = document.querySelector("[data-phone-note]");
  if (phoneNote) {
    if (concept) {
      phoneNote.textContent = "Contact links are disabled on this demo.";
      phoneNote.hidden = false;
    } else if (!site.phoneVerified) {
      phoneNote.textContent = "Phone unconfirmed — verify with the owner before launch.";
      phoneNote.hidden = false;
    } else {
      phoneNote.hidden = true;
    }
  }

  const whatsappUsable =
    !concept && site.phoneVerified === true && Boolean(site.whatsapp);
  document.querySelectorAll("[data-whatsapp]").forEach((element) => {
    element.hidden = !whatsappUsable;
    if (whatsappUsable) {
      element.setAttribute(
        "href",
        whatsappLink(site.whatsapp, `Hi ${site.name}! I have a question.`)
      );
    }
  });

  const reviewUrl = safeHttpsUrl(site.social && site.social.googleReviewUrl);
  const reviewUsable = !concept && !isPlaceholder(reviewUrl);
  document.querySelectorAll("[data-google-review]").forEach((element) => {
    element.hidden = !reviewUsable;
    if (reviewUsable) element.setAttribute("href", reviewUrl);
  });

  const instagram = safeHttpsUrl(site.social && site.social.instagram);
  const instagramUsable = !concept && !isPlaceholder(instagram);
  document.querySelectorAll("[data-instagram]").forEach((element) => {
    if (instagramUsable) {
      element.setAttribute("href", instagram);
      element.classList.remove("is-static");
    } else {
      element.removeAttribute("href");
      element.classList.add("is-static");
    }
  });

  const mapsUrl = safeHttpsUrl(site.social && site.social.mapsUrl);
  const mapsUsable = !concept && !isPlaceholder(mapsUrl);
  document.querySelectorAll("[data-maps]").forEach((element) => {
    if (mapsUsable) {
      element.hidden = false;
      element.setAttribute("href", mapsUrl);
      element.classList.remove("is-static");
    } else {
      // Concept mode: address stays visible as text; no map link leaves the page.
      element.hidden = true;
      element.removeAttribute("href");
    }
  });
}

function applyConceptMode(site) {
  const concept = Boolean(site.conceptDemo);
  document.documentElement.classList.toggle("concept-mode", concept);
  setHidden("[data-concept-banner]", !concept);
  setHidden("[data-loyalty-example]", !concept);
  setHidden("[data-concept-only]", !concept);
  setHidden("[data-production-only]", concept);

  if (concept) {
    document.querySelectorAll("[data-concept-hide]").forEach((element) => {
      element.hidden = true;
    });
  }

  document.querySelectorAll("[data-order-link]").forEach((element) => {
    if (concept) element.textContent = "Order (demo)";
  });
  document.querySelectorAll("[data-order-cta]").forEach((element) => {
    element.textContent = concept ? "See the demo ordering flow" : "Order for pickup";
  });

  const contactEmail = site.conceptContact && site.conceptContact.email;
  const contactUsable = !isPlaceholder(contactEmail);
  document.querySelectorAll("[data-concept-email]").forEach((element) => {
    if (contactUsable) {
      element.textContent = contactEmail;
      element.setAttribute("href", `mailto:${contactEmail}`);
    } else {
      element.textContent = "Contact details coming soon";
      element.removeAttribute("href");
    }
  });
  setText("[data-concept-name]", (site.conceptContact && site.conceptContact.name) || "");

  if (concept) {
    // Static HTML must never expose a live action in concept mode.
    document.querySelectorAll("[data-concept-banner]").forEach((element) => {
      element.hidden = false;
    });
  }
}

function updateStickyOffset() {
  const header = document.querySelector(".site-header");
  if (!header) return;
  const banner = document.querySelector(".concept-banner");
  const bannerHeight = banner && !banner.hidden ? banner.offsetHeight : 0;
  document.documentElement.style.setProperty(
    "--sticky-filter-top",
    `${header.offsetHeight + bannerHeight}px`
  );
}

function watchStickyOffset() {
  updateStickyOffset();
  window.addEventListener("resize", updateStickyOffset);
  const header = document.querySelector(".site-header");
  if (header && "ResizeObserver" in window) {
    new ResizeObserver(updateStickyOffset).observe(header);
  }
}

function applySiteContent(site) {
  setText("[data-site-name]", site.name);
  setText("[data-site-tagline]", site.tagline);
  setText("[data-site-description]", site.description);
  setText("[data-site-address]", formatAddress(site.address));
  setText("[data-site-price-range]", site.priceRange);
  applyContactPolicy(site);
  applyConceptMode(site);
  renderHours(site);
  updateOpenStatus(site);

  const hoursNote = document.querySelector("[data-hours-note]");
  if (hoursNote) {
    hoursNote.hidden = site.hoursVerified === true;
    hoursNote.textContent = "Hours may vary — confirm with the shop.";
  }
}

function applySite(site) {
  applyTheme(site);
  initCartDrawer(site);
  watchStickyOffset();
  applySiteContent(site);
  watchSiteConfig();
  window.setInterval(() => updateOpenStatus(siteCache || site), 60 * 1000);
  setText("[data-year]", new Date().getFullYear());
  setHidden("[data-site-error]", true);
}

function updateCartBadge() {
  const n = cartCount(getCart());
  document.querySelectorAll("[data-cart-count]").forEach((element) => {
    element.textContent = String(n);
    element.hidden = n === 0;
  });
}

function initCartBadge() {
  updateCartBadge();
  window.addEventListener("cart:changed", updateCartBadge);
}

function showSiteError() {
  setHidden("[data-site-error]", false);
}

export async function bootShell() {
  await loadFlags();
  applyFlags();
  initCartBadge();

  const site = await loadSiteConfig();
  if (!site) {
    showSiteError();
    return null;
  }
  applySite(site);
  return site;
}

export { isAcceptingOrders, formatClock, escapeHtml };
