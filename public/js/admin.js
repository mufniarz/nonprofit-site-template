// Schema-driven, Spark-only admin dashboard: Listings / Settings / Admins.
// Adminship = the admins/{uid} doc (no custom claims, no Cloud Functions).
import { db, auth } from "./firebase-init.js";
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, onSnapshot, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { PACK } from "./pack.js";
import { escapeHtml } from "./catalogue.js";
import { listingFormHtml, privateFormHtml, listingRowHtml } from "./admin-form.js";
import {
  buildListingPayload, validateListing, buildPrivatePayload, canHardDelete,
} from "./admin-save.js";

const state = { user: null, adminDoc: null, view: "listings", items: [], privateDocs: new Map(), editingId: null, admins: [], site: null };
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const isAdmin = () => state.adminDoc && state.adminDoc.pending !== true && state.adminDoc.disabled !== true;
const isOwner = () => isAdmin() && state.adminDoc.role === "owner";

function show(section) { ["signin", "denied", "dashboard"].forEach((s) => $(`[data-admin-${s}]`).hidden = s !== section); }

function setView(view) {
  state.view = view;
  $$("[data-admin-view]").forEach((el) => { el.hidden = el.getAttribute("data-admin-view") !== view; });
  $$("[data-admin-tab]").forEach((el) => {
    const on = el.getAttribute("data-admin-tab") === view;
    el.classList.toggle("active", on);
    el.setAttribute("aria-selected", on ? "true" : "false");
  });
  $$("[data-owner-only]").forEach((el) => { el.hidden = !isOwner(); });
}

function generateCode() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  let s = ""; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function formValues(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === "checkbox") out[el.name] = el.checked;
    else if (el.type === "number") out[el.name] = el.value;
    else out[el.name] = el.value;
  }
  return out;
}

function renderListings() {
  const form = $("[data-listing-form]");
  const list = $("[data-listing-list]");
  if (!form || !list) return;
  const editing = state.editingId != null;
  form.hidden = !editing;
  list.hidden = editing;
  $("[data-listing-new-row]").hidden = editing;
  if (editing) {
    const item = state.items.find((i) => i.id === state.editingId) || {};
    const priv = state.privateDocs.get(state.editingId) || {};
    $("[data-listing-form-title]").textContent = item.id ? "Edit listing" : "New listing";
    $("[data-listing-fields]").innerHTML = listingFormHtml(PACK, item);
    $("[data-listing-private-fields]").innerHTML = privateFormHtml(PACK, priv) +
      `<label class="inline"><input type="checkbox" name="photosContainPeople"${priv.photosContainPeople ? " checked" : ""} /> Photos contain identifiable people</label>`;
    $("[data-listing-consent]").hidden = !priv.photosContainPeople;
    $("[data-listing-consent]").textContent = priv.photosContainPeople
      ? "Consent is required for each photo of a person (recorded in the private notes)." : "";
  } else {
    list.innerHTML = state.items.map((i) => listingRowHtml(PACK, i)).join("")
      || `<p class="muted">${escapeHtml(PACK.emptyState?.title || "No listings yet.")}</p>`;
  }
}

async function saveListing(event) {
  event.preventDefault();
  const values = formValues(event.target);
  const errors = validateListing(PACK, values);
  if (errors.length) { alert(errors.join("\n")); return; }
  const payload = buildListingPayload(PACK, values);
  payload.updatedAt = serverTimestamp();
  const priv = buildPrivatePayload(PACK, values, state.privateDocs.get(state.editingId) || {});
  const ref = state.editingId ? doc(db, "catalogue", state.editingId) : doc(collection(db, "catalogue"));
  await setDoc(ref, payload);
  await setDoc(doc(db, "catalogue_private", ref.id), priv);
  state.editingId = null;
  renderListings();
}

async function deleteListing(id) {
  const priv = state.privateDocs.get(id) || {};
  if (!canHardDelete(priv)) {
    await updateDoc(doc(db, "catalogue", id), { status: "archived" });
    alert("This listing has photo-consent records; it was archived (not deleted) to preserve the retention clock.");
  } else {
    await deleteDoc(doc(db, "catalogue", id));
    await deleteDoc(doc(db, "catalogue_private", id));
  }
}

function renderSettings() {
  const s = state.site || {};
  const a = s.address || {};
  $("[data-settings-fields]").innerHTML = `
    <label>Name<input name="name" value="${escapeHtml(s.name || "")}" maxlength="120" /></label>
    <label>Tagline<input name="tagline" value="${escapeHtml(s.tagline || "")}" maxlength="160" /></label>
    <label>Description<textarea name="description" maxlength="2000">${escapeHtml(s.description || "")}</textarea></label>
    <label>Phone<input name="phone" value="${escapeHtml(s.phone || "")}" maxlength="40" /></label>
    <label>Email<input name="email" value="${escapeHtml(s.email || "")}" maxlength="120" /></label>
    <label>Street<input name="street" value="${escapeHtml(a.street || "")}" maxlength="160" /></label>
    <label>City<input name="city" value="${escapeHtml(a.city || "")}" maxlength="80" /></label>
    <label>Region<input name="region" value="${escapeHtml(a.region || "")}" maxlength="80" /></label>`;
}

async function saveSettings(event) {
  event.preventDefault();
  const v = formValues(event.target);
  const a = state.site?.address || {};
  await updateDoc(doc(db, "config/site"), {
    name: v.name, tagline: v.tagline, description: v.description,
    phone: v.phone || null, email: v.email || null,
    address: { street: v.street, city: v.city, region: v.region, postalCode: a.postalCode || "", country: a.country || "PH" },
  });
  alert("Saved.");
}

function renderAdmins() {
  const list = $("[data-admins-list]");
  if (!list) return;
  list.innerHTML = state.admins.map((x) => `
    <div class="listing-row">
      <span class="listing-row__badge">${escapeHtml(x.role || "editor")}</span>
      <span class="listing-row__title">${escapeHtml(x.email || "")}</span>
      <span class="listing-row__subtitle">${x.pending ? "pending" : x.disabled ? "disabled" : "active"}</span>
      ${x.pending ? `<button type="button" data-approve="${escapeHtml(x.id)}">Approve</button>` : ""}
      ${!x.pending ? `<button type="button" data-toggle-disable="${escapeHtml(x.id)}" class="danger-text">${x.disabled ? "Enable" : "Disable"}</button>` : ""}
    </div>`).join("") || `<p class="muted">No admins.</p>`;
}

async function inviteAdmin(event) {
  event.preventDefault();
  const email = $("[data-invite-email]").value.trim().toLowerCase();
  if (!email) return;
  const code = generateCode();
  await setDoc(doc(db, "invites", code), {
    invitedEmail: email,
    expiresAt: new Date(Date.now() + 7 * 86400_000 - 300_000),
    createdBy: state.user.uid,
  });
  $("[data-invite-code]").textContent = code;
  $("[data-invite-result]").hidden = false;
}

async function approveAdmin(uid) {
  await updateDoc(doc(db, "admins", uid), { pending: false, approvedBy: state.user.uid, approvedAt: serverTimestamp() });
  await setDoc(doc(db, "auditLog", `approve_${uid}_${Date.now()}`), {
    eventAt: serverTimestamp(), actor: state.user.uid, event: "approve", target: uid, detail: "approved",
  });
}

async function toggleDisable(x) {
  if (x.disabled) await updateDoc(doc(db, "admins", x.id), { disabled: false, enabledBy: state.user.uid, enabledAt: serverTimestamp() });
  else await updateDoc(doc(db, "admins", x.id), { disabled: true, disabledBy: state.user.uid, disabledAt: serverTimestamp() });
}

function start() {
  $("[data-admin-form]")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const v = formValues(event.target);
    try { await signInWithEmailAndPassword(auth, v.email, v.password); }
    catch (err) { const el = $("[data-auth-error]"); el.textContent = err?.message || "Sign-in failed."; el.hidden = false; }
  });
  $$("[data-admin-signout]").forEach((el) => el.addEventListener("click", () => signOut(auth)));
  $$("[data-admin-tab]").forEach((el) => el.addEventListener("click", () => setView(el.getAttribute("data-admin-tab"))));
  $("[data-listing-new]")?.addEventListener("click", () => { state.editingId = null; renderListings(); });
  $("[data-listing-form]")?.addEventListener("submit", saveListing);
  $("[data-listing-cancel]")?.addEventListener("click", () => { state.editingId = null; renderListings(); });
  $("[data-listing-list]")?.addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit]");
    const del = event.target.closest("[data-delete]");
    if (edit) { state.editingId = edit.getAttribute("data-edit"); renderListings(); }
    if (del) deleteListing(del.getAttribute("data-delete"));
  });
  $("[data-settings-form]")?.addEventListener("submit", saveSettings);
  $("[data-invite-form]")?.addEventListener("submit", inviteAdmin);
  $("[data-admins-list]")?.addEventListener("click", (event) => {
    const approve = event.target.closest("[data-approve]");
    const toggle = event.target.closest("[data-toggle-disable]");
    if (approve) approveAdmin(approve.getAttribute("data-approve"));
    if (toggle) { const x = state.admins.find((a) => a.id === toggle.getAttribute("data-toggle-disable")); if (x) toggleDisable(x); }
  });

  onAuthStateChanged(auth, async (user) => {
    state.user = user;
    if (!user) { show("signin"); return; }
    const snap = await getDoc(doc(db, "admins", user.uid));
    state.adminDoc = snap.exists() ? snap.data() : null;
    if (!isAdmin()) { show("denied"); return; }
    show("dashboard");
    setView("listings");
    wireData();
  });
}

function wireData() {
  onSnapshot(collection(db, "catalogue"), (snap) => {
    state.items = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
    renderListings();
  });
  onSnapshot(collection(db, "catalogue_private"), (snap) => {
    state.privateDocs = new Map(snap.docs.map((d) => [d.id, d.data()]));
    renderListings();
  });
  onSnapshot(doc(db, "config/site"), (snap) => { state.site = snap.exists() ? snap.data() : {}; renderSettings(); });
  onSnapshot(collection(db, "admins"), (snap) => { state.admins = snap.docs.map((d) => ({ id: d.id, ...d.data() })); renderAdmins(); });
}

start();
