// Schema-driven, Spark-only admin dashboard: Listings / Settings / Admins.
// Adminship = the admins/{uid} doc (no custom claims, no Cloud Functions).
import { db, auth, storage, app } from "./firebase-init.js";
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import {
  doc, getDoc, setDoc, updateDoc, deleteDoc, collection, onSnapshot, serverTimestamp, Timestamp, writeBatch,
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-storage.js";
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

function show(section) {
  ["boot", "signin", "join", "pending", "denied", "dashboard"].forEach((s) => {
    const el = $(`[data-admin-${s}]`);
    if (el) el.hidden = s !== section;
  });
}

function setView(view) {
  state.view = view;
  const title = $("[data-admin-view-title]");
  if (title) title.textContent = view.charAt(0).toUpperCase() + view.slice(1);
  $$("[data-admin-view]").forEach((el) => { el.hidden = el.getAttribute("data-admin-view") !== view; });
  $$("[data-admin-tab]").forEach((el) => {
    const on = el.getAttribute("data-admin-tab") === view;
    el.classList.toggle("active", on);
    el.setAttribute("aria-selected", on ? "true" : "false");
  });
  $$("[data-owner-only]").forEach((el) => { if (!el.hasAttribute("data-admin-view")) el.hidden = !isOwner(); });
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
  const list = $("[data-listing-list]");
  if (!list) return;
  const active = state.items.filter((i) => i.status !== "archived");
  const archived = state.items.filter((i) => i.status === "archived");
  const rows = (arr) => arr.map((i) => listingRowHtml(PACK, i)).join("");
  const empty = `<p class="muted">${escapeHtml(PACK.emptyState?.title || "No listings yet.")}</p>`;
  list.innerHTML =
    `<div class="menu-admin" data-listing-active>${rows(active) || empty}</div>` +
    (archived.length
      ? `<h2 class="archived-heading">Archived</h2><div class="menu-admin" data-listing-archived-list>${rows(archived)}</div>`
      : "");
}

async function reorderListings(draggedId, targetId) {
  if (!draggedId || draggedId === targetId) return;
  const items = [...state.items];
  const from = items.findIndex((i) => i.id === draggedId);
  const to = items.findIndex((i) => i.id === targetId);
  if (from < 0 || to < 0) return;
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  const batch = writeBatch(db);
  items.forEach((item, index) => batch.update(doc(db, "catalogue", item.id), { sortOrder: (index + 1) * 10 }));
  await batch.commit();
}

function openListingModal(id) {
  const modal = $("[data-listing-modal]");
  const form = $("[data-listing-form]");
  if (!modal || !form) return;
  state.editingId = id || null;
  const item = id ? (state.items.find((i) => i.id === id) || {}) : {};
  const priv = id ? (state.privateDocs.get(id) || {}) : {};
  $("[data-listing-form-title]").textContent = id ? "Edit listing" : "New listing";
  $("[data-listing-fields]").innerHTML = listingFormHtml(PACK, item);
  $("[data-listing-private-fields]").innerHTML = privateFormHtml(PACK, priv) +
    `<label class="inline"><input type="checkbox" name="photosContainPeople"${priv.photosContainPeople ? " checked" : ""} /> Photos contain identifiable people</label>`;
  $("[data-listing-consent]").hidden = !priv.photosContainPeople;
  $("[data-listing-consent]").textContent = priv.photosContainPeople
    ? "Consent is required for each photo of a person (recorded in the private notes)." : "";
  clearFormErrors();
  if (!modal.open) modal.showModal();
}

function closeListingModal() {
  const modal = $("[data-listing-modal]");
  if (modal && modal.open) modal.close();
  state.editingId = null;
}

function showFormErrors(errors) {
  const box = $("[data-form-errors]");
  if (!box) return;
  box.innerHTML = errors.map((e) => `<li>${escapeHtml(e)}</li>`).join("");
  box.hidden = false;
}

function clearFormErrors() {
  const box = $("[data-form-errors]");
  if (box) { box.innerHTML = ""; box.hidden = true; }
}

async function saveListing(event) {
  event.preventDefault();
  const values = formValues(event.target);
  const errors = validateListing(PACK, values);
  if (errors.length) { showFormErrors(errors); return; }
  clearFormErrors();
  const btn = event.target.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const payload = buildListingPayload(PACK, values);
    // rules require timestamps, not integer ms
    payload.lastConfirmedAt = Timestamp.fromMillis(payload.lastConfirmedAt);
    payload.visibleUntil = Timestamp.fromMillis(payload.visibleUntil);
    payload.updatedAt = serverTimestamp();
    const priv = buildPrivatePayload(PACK, values, state.privateDocs.get(state.editingId) || {});
    const ref = state.editingId ? doc(db, "catalogue", state.editingId) : doc(collection(db, "catalogue"));
    await setDoc(ref, payload);
    await setDoc(doc(db, "catalogue_private", ref.id), priv);
    state.editingId = null;
    closeListingModal();
    renderListings();
  } catch (err) {
    showFormErrors(["Could not save: " + (err && err.message ? err.message : "unknown error")]);
  } finally {
    if (btn) btn.disabled = false;
  }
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

async function addEditor(event) {
  event.preventDefault();
  const form = event.target;
  const email = (form.querySelector("[name=email]").value || "").trim().toLowerCase();
  const status = $("[data-add-editor-status]");
  if (!email) return;
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    await setDoc(doc(collection(db, "adminRequests")), {
      email, requestedBy: state.user.uid, createdAt: serverTimestamp(),
    });
    if (status) { status.textContent = `Added ${email}. A set-password email is on its way.`; status.hidden = false; status.classList.remove("error"); status.classList.add("ok"); }
    form.reset();
  } catch (err) {
    if (status) { status.textContent = "Could not add: " + (err && err.message ? err.message : "unknown error"); status.hidden = false; status.classList.add("error"); }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function approveAdmin(uid) {
  await updateDoc(doc(db, "admins", uid), { pending: false, approvedBy: state.user.uid, approvedAt: serverTimestamp() });
  await setDoc(doc(db, "auditLog", `approve_${uid}_${Date.now()}`), {
    eventAt: serverTimestamp(), actor: state.user.uid, event: "approve", target: uid, detail: "approved",
  });
}

async function uploadListingPhoto(input) {
  const file = input.files && input.files[0];
  input.value = "";
  const status = $("[data-photo-status]");
  if (!file) return;
  if (!file.type.startsWith("image/")) { if (status) status.textContent = "Choose an image file."; return; }
  if (file.size > 5 * 1024 * 1024) { if (status) status.textContent = "That image is too large (max 5 MB)."; return; }
  if (status) status.textContent = "Uploading…";
  try {
    const id = state.editingId || "new-" + Date.now();
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const imageRef = ref(storage, `listings/${id}/${Date.now()}.${ext}`);
    await uploadBytes(imageRef, file, { contentType: file.type });
    const url = await getDownloadURL(imageRef);
    const ta = $("#f-photos");
    if (ta) ta.value = (ta.value ? ta.value.trim() + "\n" : "") + url;
    if (status) status.textContent = "Photo uploaded. Save the listing to publish it.";
  } catch (err) {
    if (status) status.textContent = "Upload failed: " + (err && err.message ? err.message : "unknown error");
  }
}

async function signUp(event) {
  event.preventDefault();
  const v = formValues(event.target);
  const errEl = $("[data-auth-error]");
  try {
    await createUserWithEmailAndPassword(auth, v.email, v.password);
    if (errEl) errEl.hidden = true;
  } catch (err) {
    if (errEl) { errEl.textContent = err?.message || "Could not create account."; errEl.hidden = false; }
  }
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
  $("[data-show-signup]")?.addEventListener("click", () => {
    $("[data-admin-form]").hidden = true; $("[data-signup-form]").hidden = false;
  });
  $("[data-show-signin]")?.addEventListener("click", () => {
    $("[data-signup-form]").hidden = true; $("[data-admin-form]").hidden = false;
  });
  $("[data-signup-form]")?.addEventListener("submit", signUp);
  document.addEventListener("change", (event) => {
    const input = event.target.closest("[data-listing-photo-upload]");
    if (input) uploadListingPhoto(input);
  });
  const listEl = $("[data-listing-list]");
  let draggingId = null;
  listEl?.addEventListener("dragstart", (event) => {
    const handle = event.target.closest("[data-drag-handle]");
    if (!handle) return;
    draggingId = handle.getAttribute("data-drag-handle");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", draggingId);
  });
  listEl?.addEventListener("dragover", (event) => {
    const row = event.target.closest(".menu-row");
    if (!row) return;
    event.preventDefault();
    row.classList.add("drag-over");
  });
  listEl?.addEventListener("dragleave", (event) => {
    event.target.closest(".menu-row")?.classList.remove("drag-over");
  });
  listEl?.addEventListener("drop", async (event) => {
    const row = event.target.closest(".menu-row");
    if (!row) return;
    event.preventDefault();
    row.classList.remove("drag-over");
    try { await reorderListings(draggingId, row.getAttribute("data-id")); } catch (err) { alert("Could not reorder: " + (err && err.message ? err.message : "error")); }
    draggingId = null;
  });
  listEl?.addEventListener("dragend", () => {
    draggingId = null;
    listEl.querySelectorAll(".drag-over").forEach((row) => row.classList.remove("drag-over"));
  });
  $$("[data-admin-signout]").forEach((el) => el.addEventListener("click", () => signOut(auth)));
  $$("[data-admin-tab]").forEach((el) => el.addEventListener("click", () => setView(el.getAttribute("data-admin-tab"))));
  $("[data-listing-new]")?.addEventListener("click", () => openListingModal(null));
  $("[data-listing-form]")?.addEventListener("submit", saveListing);
  $("[data-listing-cancel]")?.addEventListener("click", closeListingModal);
  $("[data-listing-modal]")?.addEventListener("close", closeListingModal);
  $("[data-listing-list]")?.addEventListener("click", (event) => {
    const edit = event.target.closest("[data-edit]");
    const del = event.target.closest("[data-delete]");
    if (edit) openListingModal(edit.getAttribute("data-edit"));
    if (del) deleteListing(del.getAttribute("data-delete"));
  });
  $("[data-settings-form]")?.addEventListener("submit", saveSettings);
  $("[data-add-editor-form]")?.addEventListener("submit", addEditor);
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
    if (!state.adminDoc) { show("denied"); return; }
    if (state.adminDoc.pending === true) { show("pending"); return; }
    if (state.adminDoc.disabled === true || !isAdmin()) { show("denied"); return; }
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
  onSnapshot(doc(db, "config/site"), (snap) => {
    state.site = snap.exists() ? snap.data() : {};
    const brand = document.querySelector(".site-header .brand[data-site-name]");
    if (brand && state.site.name) brand.textContent = state.site.name;
    renderSettings();
  });
  onSnapshot(collection(db, "admins"), (snap) => { state.admins = snap.docs.map((d) => ({ id: d.id, ...d.data() })); renderAdmins(); });
}

start();
