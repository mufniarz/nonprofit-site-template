// Shared shell: loads config/site + config/ops and renders branding, hours, contact.
import { db } from "./firebase-init.js";
import { doc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import {
  isOpenNow, nextOpening, isTemporarilyClosed, whatsappLink, formatClock, isPlaceholder, escapeHtml,
} from "./lib.js";

let siteCache = null;
let opsCache = null;
let siteWatcherStarted = false;

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WEEK_LABELS = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

export async function loadSiteConfig(force = false) {
  if (siteCache && !force) return siteCache;
  try {
    const snap = await getDoc(doc(db, "config/site"));
    siteCache = snap.exists() ? snap.data() : null;
  } catch (e) { console.warn("Could not load config/site", e); siteCache = null; }
  return siteCache;
}
export async function loadOps(force = false) {
  if (opsCache && !force) return opsCache;
  try {
    const snap = await getDoc(doc(db, "config/ops"));
    opsCache = snap.exists() ? snap.data() : {};
  } catch (e) { console.warn("Could not load config/ops", e); opsCache = {}; }
  return opsCache;
}
export function getCachedSite() { return siteCache; }
export function getCachedOps() { return opsCache; }

function watchSiteConfig() {
  if (siteWatcherStarted) return;
  siteWatcherStarted = true;
  onSnapshot(doc(db, "config/site"), (snap) => {
    if (!snap.exists()) return;
    siteCache = { ...(siteCache || {}), ...snap.data() };
    applySiteContent(siteCache);
    window.dispatchEvent(new CustomEvent("site:changed", { detail: siteCache }));
  });
}

function setText(sel, value) {
  document.querySelectorAll(sel).forEach((el) => { el.textContent = value == null ? "" : String(value); });
}
function setHidden(sel, hidden) {
  document.querySelectorAll(sel).forEach((el) => { el.hidden = Boolean(hidden); });
}
function formatAddress(address) {
  if (!address) return "";
  return [address.street, address.city, address.region, address.postalCode].filter(Boolean).join(", ");
}
function safeHttpsUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try { const u = new URL(value.trim()); return u.protocol === "https:" ? u.href : null; } catch { return null; }
}

function renderHours(site) {
  const list = document.querySelector("[data-hours]");
  if (!list) return;
  list.innerHTML = "";
  for (const key of WEEK) {
    const day = site.hours ? site.hours[key] : null;
    const li = document.createElement("li");
    if (!day || day.closed === true) li.textContent = `${WEEK_LABELS[key]} — Closed`;
    else if (day.open && day.close) li.textContent = `${WEEK_LABELS[key]} — ${formatClock(day.open)} – ${formatClock(day.close)}`;
    else li.textContent = `${WEEK_LABELS[key]} — Hours unavailable`;
    list.appendChild(li);
  }
}

function updateOpenStatus(site) {
  const el = document.querySelector("[data-open-status]");
  if (!el) return;
  if (isTemporarilyClosed(site)) {
    const reason = site.temporaryClosure && site.temporaryClosure.reason;
    el.textContent = reason ? `● Temporarily closed — ${reason}` : "● Temporarily closed";
    el.classList.add("closed"); el.classList.remove("open");
    return;
  }
  if (!site.hours) { el.textContent = "● Hours unavailable"; el.classList.remove("open", "closed"); return; }
  const open = isOpenNow(site.hours, site.timezone);
  if (open) { el.textContent = "● Open now"; el.classList.add("open"); el.classList.remove("closed"); return; }
  const next = nextOpening(site.hours, site.timezone);
  el.textContent = next ? `● Closed — opens ${next.label} at ${next.formatted}` : "● Closed";
  el.classList.add("closed"); el.classList.remove("open");
}

function applyTheme(site) {
  const theme = site && site.theme;
  if (!theme) return;
  const map = { bg: "--bg", surface: "--surface", ink: "--ink", muted: "--muted", accent: "--accent", accentInk: "--accent-ink", line: "--line" };
  for (const [k, v] of Object.entries(map)) if (typeof theme[k] === "string" && theme[k].trim()) document.documentElement.style.setProperty(v, theme[k].trim());
  if (typeof theme.displayFont === "string" && theme.displayFont.trim()) document.documentElement.style.setProperty("--font-display", `"${theme.displayFont.trim()}", Georgia, serif`);
}

function applyContactPolicy(site) {
  const concept = Boolean(site.conceptDemo);
  const phoneUsable = !concept && site.phoneVerified === true && Boolean(site.phone);
  document.querySelectorAll("[data-site-phone]").forEach((el) => {
    el.textContent = site.phone || "";
    if (phoneUsable) { el.setAttribute("href", `tel:${String(site.phone).replace(/[^\d+]/g, "")}`); el.classList.remove("is-static"); }
    else { el.removeAttribute("href"); el.classList.add("is-static"); }
  });
  document.querySelectorAll("[data-whatsapp]").forEach((el) => {
    const usable = !concept && site.phoneVerified === true && Boolean(site.whatsapp);
    el.hidden = !usable;
    if (usable) el.setAttribute("href", whatsappLink(site.whatsapp, `Hi ${site.name}! I have a question.`));
  });
  document.querySelectorAll("[data-instagram]").forEach((el) => {
    const url = safeHttpsUrl(site.social && site.social.instagram);
    if (!concept && !isPlaceholder(url)) { el.setAttribute("href", url); el.classList.remove("is-static"); }
    else { el.removeAttribute("href"); el.classList.add("is-static"); }
  });
  document.querySelectorAll("[data-maps]").forEach((el) => {
    const url = safeHttpsUrl(site.social && site.social.mapsUrl);
    if (!concept && !isPlaceholder(url)) { el.hidden = false; el.setAttribute("href", url); el.classList.remove("is-static"); }
    else { el.hidden = true; el.removeAttribute("href"); }
  });
}

function applyConceptMode(site) {
  const concept = Boolean(site.conceptDemo);
  document.documentElement.classList.toggle("concept-mode", concept);
  setHidden("[data-concept-banner]", !concept);
  setHidden("[data-demo-note]", !concept);
}

function applySiteContent(site) {
  setText("[data-site-name]", site.name);
  setText("[data-site-tagline]", site.tagline);
  setText("[data-site-description]", site.description);
  setText("[data-site-address]", formatAddress(site.address));
  applyContactPolicy(site);
  applyConceptMode(site);
  renderHours(site);
  updateOpenStatus(site);
  const note = document.querySelector("[data-hours-note]");
  if (note) { note.hidden = site.hoursVerified === true; note.textContent = "Hours may vary — confirm with the organization."; }
}

function applySite(site) {
  applyTheme(site);
  applySiteContent(site);
  watchSiteConfig();
  window.setInterval(() => updateOpenStatus(siteCache || site), 60 * 1000);
  setText("[data-year]", new Date().getFullYear());
  setHidden("[data-site-error]", true);
}

export async function bootShell() {
  const site = await loadSiteConfig();
  if (!site) { setHidden("[data-site-error]", false); return null; }
  applySite(site);
  return site;
}

export { escapeHtml, formatClock };
