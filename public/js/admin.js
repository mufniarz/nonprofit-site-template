import { db, auth, functions, storage } from "./firebase-init.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  setDoc,
  updateDoc,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import {
  getIdTokenResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-functions.js";
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-storage.js";
import { bootShell, escapeHtml } from "./site.js";
import { formatMoney, normalizePhone, ORDER_TRANSITIONS } from "./lib.js";

const state = {
  site: null,
  dashboardStarted: false,
  unsubscribers: [],
  pauseFormDirty: false,
  orders: [],
  ordersLoaded: false,
  knownOrderIds: new Set(),
  orderRange: "today",
  statusFilter: "all",
  orderSearch: "",
  olderOrders: [],
  latestCursor: null,
  olderCursor: null,
  hasMore: false,
  loadingOlder: false,
  menuItems: [],
  menuLocked: true,
  siteFormDirty: false,
  closureDirty: false,
  addingMenuItem: false,
  draggingMenuId: null,
  noticeTimer: null,
  loyaltyPhone: "",
  audioContext: null,
  soundEnabled: true,
  cancelOrderId: null
};

const stampLoyaltyCall = httpsCallable(functions, "stampLoyalty");
const redeemLoyaltyCall = httpsCallable(functions, "redeemLoyalty");
const checkEmailCall = httpsCallable(functions, "checkEmail");
const sendTestEmailCall = httpsCallable(functions, "sendTestEmail");

const DAYS = [
  ["mon", "Mon"],
  ["tue", "Tue"],
  ["wed", "Wed"],
  ["thu", "Thu"],
  ["fri", "Fri"],
  ["sat", "Sat"],
  ["sun", "Sun"]
];

function money(value) {
  return formatMoney(value, state.site);
}

function setSection(name) {
  const sections = {
    signin: document.querySelector("[data-admin-signin]"),
    denied: document.querySelector("[data-admin-denied]"),
    dashboard: document.querySelector("[data-admin-dashboard]")
  };
  Object.entries(sections).forEach(([key, element]) => {
    if (element) element.hidden = key !== name;
  });
  const boot = document.querySelector("[data-admin-boot]");
  if (boot) boot.hidden = true;
}

function showAuthError(message) {
  const element = document.querySelector("[data-auth-error]");
  if (!element) return;
  element.textContent = message;
  element.hidden = false;
}

function showGlobalError(message) {
  const element = document.querySelector("[data-admin-error]");
  if (!element) return;
  element.textContent = message;
  element.hidden = false;
  window.setTimeout(() => {
    element.hidden = true;
  }, 6000);
}

function showNotice(message, persistent = false) {
  const notice = document.querySelector("[data-admin-notice]");
  const text = document.querySelector("[data-admin-notice-text]");
  if (!notice || !text) return;
  text.textContent = message;
  notice.hidden = false;
  window.clearTimeout(state.noticeTimer);
  if (!persistent) {
    state.noticeTimer = window.setTimeout(() => {
      notice.hidden = true;
    }, 8000);
  }
}

function primeAudio() {
  if (state.audioContext) {
    if (state.audioContext.state === "suspended") state.audioContext.resume();
    return;
  }
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    state.audioContext = new AudioContext();
  } catch {
    state.audioContext = null;
  }
}

function playOrderChime() {
  if (!state.soundEnabled) return;
  primeAudio();
  const context = state.audioContext;
  if (!context) return;
  const start = context.currentTime;
  [880, 1174.66].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + index * 0.16);
    gain.gain.exponentialRampToValueAtTime(0.12, start + index * 0.16 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + index * 0.16 + 0.14);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start + index * 0.16);
    oscillator.stop(start + index * 0.16 + 0.16);
  });
}

function toDate(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate();
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function localDateKey(date) {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: state.site ? state.site.timezone : "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function dayLabel(date) {
  try {
    return new Intl.DateTimeFormat(state.site ? state.site.locale : "en-PH", {
      timeZone: state.site ? state.site.timezone : "Asia/Manila",
      weekday: "long",
      month: "short",
      day: "numeric"
    }).format(date);
  } catch {
    return date.toDateString();
  }
}

function stamp(value) {
  const date = toDate(value);
  if (!date) return "—";
  try {
    return new Intl.DateTimeFormat(state.site ? state.site.locale : "en-PH", {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(date);
  } catch {
    return "—";
  }
}

function statusLabel(status) {
  return (
    {
      pending: "New",
      preparing: "Preparing",
      ready: "Ready",
      completed: "Completed",
      cancelled: "Cancelled"
    }[status] || status
  );
}

function allOrders() {
  const seen = new Set();
  const merged = [];
  for (const order of [...state.orders, ...state.olderOrders]) {
    if (seen.has(order.id)) continue;
    seen.add(order.id);
    merged.push(order);
  }
  return merged.sort(
    (a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0)
  );
}

function filteredOrders() {
  const now = Date.now();
  const todayKey = localDateKey(new Date(now));
  const yesterdayKey = localDateKey(new Date(now - 24 * 60 * 60 * 1000));
  const weekCutoff = now - 7 * 24 * 60 * 60 * 1000;

  const search = state.orderSearch.trim().toLowerCase();
  return allOrders()
    .filter((order) => {
      if (state.statusFilter !== "all" && order.status !== state.statusFilter) return false;
      if (search) {
        const haystack = `${order.customerName || ""} ${order.customerPhone || ""} ${
          order.id || ""
        }`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      const date = toDate(order.createdAt);
      if (!date) return state.orderRange === "all";
      if (state.orderRange === "today") return localDateKey(date) === todayKey;
      if (state.orderRange === "yesterday") return localDateKey(date) === yesterdayKey;
      if (state.orderRange === "week") return date.getTime() >= weekCutoff;
      return true;
    })
    .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0));
}

function renderOrderCard(order) {
  const next = ORDER_TRANSITIONS[order.status] || [];
  const primary = next.find((status) => status !== "cancelled");
  const secondary = next
    .filter((status) => status !== "cancelled" && status !== primary);
  const canCancel = next.includes("cancelled");
  const lines = (Array.isArray(order.items) ? order.items : [])
    .map(
      (line) =>
        `<li>${Number(line.qty)}× ${escapeHtml(line.name)} — ${money(
          Number(line.price) * Number(line.qty)
        )}</li>`
    )
    .join("");

  const primaryButton = primary
    ? `<button type="button" class="btn small" data-order-id="${escapeHtml(
        order.id
      )}" data-next-status="${escapeHtml(primary)}">Mark ${statusLabel(primary)}</button>`
    : "";
  const secondaryButtons = secondary
    .map(
      (status) =>
        `<button type="button" class="btn small ghost" data-order-id="${escapeHtml(
          order.id
        )}" data-next-status="${escapeHtml(status)}">Mark ${statusLabel(status)}</button>`
    )
    .join("");
  const cancelButton = canCancel
    ? `<button type="button" class="btn small ghost danger-text" data-cancel-order="${escapeHtml(
        order.id
      )}">Cancel order</button>`
    : "";
  const more = secondaryButtons || cancelButton
    ? `<details class="order-more"><summary>More</summary><div>${secondaryButtons}${cancelButton}</div></details>`
    : "";

  return `
    <article class="order-card status-${escapeHtml(order.status)}">
      <header>
        <strong>${escapeHtml(order.customerName || "Customer")}</strong>
        <span class="badge">${escapeHtml(statusLabel(order.status))}</span>
        <span class="muted small">${escapeHtml(stamp(order.createdAt))}</span>
      </header>
      <p class="small">
        Pickup: <strong>${escapeHtml(order.pickupTime || "ASAP")}</strong>
        · Phone: <a href="tel:${escapeHtml(
          String(order.customerPhone || "").replace(/[^\d+]/g, "")
        )}">${escapeHtml(order.customerPhone || "—")}</a>
      </p>
      <ul>${lines}</ul>
      <footer>
        <span>Total: <strong>${money(order.total)}</strong></span>
        ${order.customerEmail ? `<span>Email: ${escapeHtml(order.customerEmail)}</span>` : ""}
        ${order.notes ? `<span>Notes: ${escapeHtml(order.notes)}</span>` : ""}
        ${order.status === "cancelled" && order.cancelReason
          ? `<span>Cancelled: ${escapeHtml(order.cancelReason)}</span>`
          : ""}
      </footer>
      ${
        primaryButton || more
          ? `<div class="actions">${primaryButton}${more}</div>`
          : ""
      }
    </article>`;
}

function renderOrders() {
  const container = document.querySelector("[data-orders]");
  if (!container) return;

  document.querySelectorAll("[data-order-ranges] [data-range]").forEach((button) => {
    button.classList.toggle("active", button.getAttribute("data-range") === state.orderRange);
  });
  const statusFilter = document.querySelector("[data-order-status-filter]");
  if (statusFilter) statusFilter.value = state.statusFilter;

  const orders = filteredOrders();
  const searchInput = document.querySelector("[data-order-search]");
  if (searchInput && searchInput.value !== state.orderSearch) {
    searchInput.value = state.orderSearch;
  }
  const moreButton = document.querySelector("[data-order-more]");
  if (moreButton) {
    moreButton.hidden = !state.hasMore;
    moreButton.disabled = state.loadingOlder;
    moreButton.textContent = state.loadingOlder ? "Loading…" : "Load older orders";
  }
  if (!orders.length) {
    container.innerHTML =
      state.orders.length === 0
        ? '<p class="empty">No orders yet.</p>'
        : '<p class="empty">No orders in this range.</p>';
    return;
  }

  const groups = new Map();
  for (const order of orders) {
    const date = toDate(order.createdAt) || new Date(0);
    const key = localDateKey(date);
    if (!groups.has(key)) groups.set(key, { date, orders: [] });
    groups.get(key).orders.push(order);
  }

  const days = Array.from(groups.values()).sort((a, b) => b.date - a.date);
  container.innerHTML = days
    .map((day) => {
      const activeOrders = day.orders.filter((order) => order.status !== "cancelled");
      const total = activeOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
      const count = activeOrders.length;
      const cancelled = day.orders.length - count;
      return `
        <section class="order-day">
          <header class="order-day__head">
            <h3>${escapeHtml(dayLabel(day.date))}</h3>
            <span>${count} order${count === 1 ? "" : "s"} · ${money(total)}${
              cancelled ? ` · ${cancelled} cancelled` : ""
            }</span>
          </header>
          ${day.orders.map(renderOrderCard).join("")}
        </section>`;
    })
    .join("");
}

function handleOrdersSnapshot(snapshot) {
  const wasLoaded = state.ordersLoaded;
  const orders = snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
  const newPending = wasLoaded
    ? orders.filter(
        (order) => order.status === "pending" && !state.knownOrderIds.has(order.id)
      )
    : [];

  state.orders = orders;
  state.ordersLoaded = true;
  state.knownOrderIds = new Set(orders.map((order) => order.id));
  state.latestCursor = snapshot.docs[snapshot.docs.length - 1] || null;
  if (!state.olderOrders.length) state.hasMore = orders.length >= 200;
  renderOrders();
  updateOrderBadge();

  const limitNote = document.querySelector("[data-order-limit-note]");
  if (limitNote) {
    const total = allOrders().length;
    limitNote.hidden = total < 200;
    limitNote.textContent = `Showing ${total} loaded orders. Use “Load older orders” for more.`;
  }

  if (newPending.length) {
    playOrderChime();
    const first = newPending[0];
    showNotice(
      newPending.length === 1
        ? `New order: ${first.customerName || "Customer"} · ${money(first.total)}`
        : `${newPending.length} new orders received`,
      true
    );
  }
}

function resizeMenuImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const objectUrl = URL.createObjectURL(file);
    image.onload = () => {
      const max = 1200;
      const scale = Math.min(1, max / Math.max(image.width, image.height));
      const width = Math.max(1, Math.round(image.width * scale));
      const height = Math.max(1, Math.round(image.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error("Could not process the image."));
        return;
      }
      context.drawImage(image, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(objectUrl);
          if (blob) resolve(blob);
          else reject(new Error("Could not process the image."));
        },
        "image/jpeg",
        0.82
      );
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("That file is not a readable image."));
    };
    image.src = objectUrl;
  });
}

function applyMenuLock() {
  const view = document.querySelector('[data-admin-view="menu"]');
  if (!view) return;
  const locked = state.menuLocked;
  view.querySelectorAll("[data-menu-available], [data-menu-price], [data-menu-edit], [data-menu-image], [data-menu-image-remove], [data-menu-delete], [data-menu-up], [data-menu-down]").forEach((control) => {
    control.disabled = locked;
  });
  view.querySelectorAll(".menu-photo, .menu-photo-remove").forEach((control) => {
    control.classList.toggle("is-disabled", locked);
    control.setAttribute("aria-disabled", String(locked));
    control.style.pointerEvents = locked ? "none" : "";
  });
  view.querySelectorAll("[data-drag-handle]").forEach((handle) => {
    handle.draggable = !locked;
    handle.classList.toggle("is-disabled", locked);
  });
  view.querySelectorAll("[data-add-item-form] input, [data-add-item-form] textarea, [data-add-item-form] button, [data-add-item-form] select").forEach((control) => {
    control.disabled = locked;
  });
  const status = document.querySelector("[data-menu-lock-status]");
  const copy = document.querySelector("[data-menu-lock-copy]");
  const unlock = document.querySelector("[data-menu-unlock]");
  const lock = document.querySelector("[data-menu-lock]");
  if (status) status.textContent = locked ? "Locked" : "Editing enabled";
  if (copy) {
    copy.textContent = locked
      ? "Menu editing is locked to prevent accidental changes."
      : "Editing is on. Changes save immediately and go live.";
  }
  if (unlock) unlock.hidden = !locked;
  if (lock) lock.hidden = locked;
}

function setMenuLocked(locked, { silent = false } = {}) {
  state.menuLocked = Boolean(locked);
  applyMenuLock();
  if (!silent) showNotice(state.menuLocked ? "Menu locked." : "Menu editing unlocked.");
}

function renderMenu(snapshot) {
  const container = document.querySelector("[data-menu-admin]");
  if (!container) return;
  state.menuItems = snapshot.docs
    .map((entry) => ({ id: entry.id, ...entry.data() }))
    .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));

  if (!state.menuItems.length) {
    container.innerHTML = '<p class="empty">No menu items yet. Run the seed script.</p>';
    return;
  }

  container.innerHTML = state.menuItems
    .map((item) => {
      const hasImage = Boolean(item.imageUrl);
      const tags = (Array.isArray(item.tags) ? item.tags : [])
        .map((tag) => escapeHtml(tag))
        .join(" · ");
      const meta = [item.category || "Uncategorized", tags].filter(Boolean).join(" · ");
      const initial = String(item.name || "?").trim().charAt(0).toUpperCase();
      return `
      <div class="menu-row ${item.available === false ? "sold-out" : ""}" data-menu-row="${escapeHtml(
        item.id
      )}">
        <span class="drag-handle" draggable="true" data-drag-handle="${escapeHtml(
          item.id
        )}" title="Drag to reorder" aria-hidden="true">⠿</span>
        <div class="menu-media">
          ${
            hasImage
              ? `<img class="menu-thumb" src="${escapeHtml(
                  item.imageUrl
                )}" alt="" loading="eager" />`
              : `<div class="menu-thumb menu-thumb--empty" aria-hidden="true">${escapeHtml(
                  initial
                )}</div>`
          }
          ${
            hasImage
              ? `<button type="button" class="menu-photo-remove" data-menu-image-remove="${escapeHtml(
                  item.id
                )}" title="Remove photo" aria-label="Remove photo for ${escapeHtml(
                  item.name || "item"
                )}">×</button>`
              : ""
          }
        </div>
        <div class="menu-identity">
          <div class="name">${escapeHtml(item.name || item.id)}</div>
          <div class="menu-row__meta">${escapeHtml(meta)}</div>
        </div>
        <label class="switch">
          <input type="checkbox" data-menu-available="${escapeHtml(item.id)}" ${
        item.available === false ? "" : "checked"
      } />
          <span class="switch__track" aria-hidden="true"></span>
          <span class="switch__label">${item.available === false ? "Sold out" : "Available"}</span>
        </label>
        <label class="price-field">
          <span>PHP</span>
          <input type="number" min="0" step="1" value="${Number(item.price || 0)}"
            data-menu-price="${escapeHtml(item.id)}" aria-label="Price for ${escapeHtml(
        item.name || item.id
      )}" />
        </label>
        <div class="menu-row__actions">
          <button type="button" class="btn ghost small" data-menu-edit="${escapeHtml(
            item.id
          )}" title="Edit ${escapeHtml(item.name || "item")}">Edit</button>
          <label class="btn ghost small menu-photo" title="Upload photo">Photo
            <input type="file" accept="image/*" data-menu-image="${escapeHtml(
              item.id
            )}" hidden />
          </label>
          <div class="menu-reorder" aria-label="Reorder ${escapeHtml(item.name || "item")}">
            <button type="button" class="icon-btn" data-menu-up="${escapeHtml(
              item.id
            )}" aria-label="Move ${escapeHtml(item.name || "item")} up">↑</button>
            <button type="button" class="icon-btn" data-menu-down="${escapeHtml(
              item.id
            )}" aria-label="Move ${escapeHtml(item.name || "item")} down">↓</button>
          </div>
          <button type="button" class="btn ghost small danger-text" data-menu-delete="${escapeHtml(
            item.id
          )}" title="Delete ${escapeHtml(item.name || "item")}">Delete</button>
        </div>
      </div>`;
    })
    .join("");
  applyMenuLock();
}

function renderMessages(snapshot) {
  const container = document.querySelector("[data-messages]");
  if (!container) return;
  const unread = snapshot.docs.filter((entry) => entry.data().read !== true).length;
  const badge = document.querySelector("[data-messages-unread]");
  if (badge) {
    badge.textContent = `${unread} unread`;
    badge.hidden = unread === 0;
  }
  if (snapshot.empty) {
    container.innerHTML = '<p class="empty">No messages yet.</p>';
    return;
  }
  container.innerHTML = snapshot.docs
    .map((entry) => {
      const message = entry.data();
      const isRead = message.read === true;
      return `
        <article class="message-card ${isRead ? "read" : ""}">
          <header>
            <strong>${escapeHtml(message.name || "Someone")}</strong>
            <span class="small muted">${escapeHtml(stamp(message.createdAt))}</span>
          </header>
          <p>${escapeHtml(message.message || "")}</p>
          <div class="message-card__foot">
            <a class="small" href="mailto:${escapeHtml(message.email || "")}?subject=${encodeURIComponent(
        "Re: your message to the shop"
      )}">Reply to ${escapeHtml(message.email || "")}</a>
            <button class="btn ghost small" type="button" data-message-read="${escapeHtml(
              entry.id
            )}" data-read="${isRead ? "false" : "true"}">${isRead ? "Mark unread" : "Mark read"}</button>
          </div>
        </article>`;
    })
    .join("");
}

function renderOps(ops) {
  const toggle = document.querySelector("[data-pause-toggle]");
  const reason = document.querySelector("[data-pause-reason]");
  const forceNote = document.querySelector("[data-force-open-note]");
  const status = document.querySelector("[data-pause-status]");
  if (toggle) toggle.checked = ops.pauseOrders === true;
  if (reason && !state.pauseFormDirty) reason.value = ops.pauseReason || "";
  if (forceNote) forceNote.hidden = ops.forceOpen !== true;
  if (status) {
    status.textContent = ops.pauseOrders === true ? "Paused" : "Accepting orders";
    status.classList.toggle("paused", ops.pauseOrders === true);
    status.classList.toggle("open", ops.pauseOrders !== true);
  }
}

async function writeMenuOrder(items) {
  const batch = writeBatch(db);
  items.forEach((item, index) => {
    batch.update(doc(db, "menu", item.id), { sortOrder: (index + 1) * 10 });
  });
  await batch.commit();
}

async function moveMenu(itemId, direction) {
  const items = [...state.menuItems];
  const index = items.findIndex((item) => item.id === itemId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return;
  [items[index], items[target]] = [items[target], items[index]];
  await writeMenuOrder(items);
}

async function dropMenu(draggedId, targetId) {
  if (!draggedId || draggedId === targetId) return;
  const items = [...state.menuItems];
  const from = items.findIndex((item) => item.id === draggedId);
  const to = items.findIndex((item) => item.id === targetId);
  if (from < 0 || to < 0) return;
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  await writeMenuOrder(items);
}

function toLocalDateTimeInput(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function renderHoursEditor() {
  const editor = document.querySelector("[data-hours-editor]");
  if (!editor) return;
  const hours = (state.site && state.site.hours) || {};
  editor.innerHTML = DAYS.map(([key, label]) => {
    const entry = hours[key] || { closed: true };
    const closed = entry.closed === true || !entry.open || !entry.close;
    return `
      <div class="hours-row" data-day="${key}">
        <strong>${label}</strong>
        <label class="inline-check"><input type="checkbox" data-day-closed ${
          closed ? "checked" : ""
        } /> Closed</label>
        <input type="time" data-day-open value="${closed ? "" : entry.open}" ${
      closed ? "disabled" : ""
    } aria-label="${label} opening time" />
        <span>–</span>
        <input type="time" data-day-close value="${closed ? "" : entry.close}" ${
      closed ? "disabled" : ""
    } aria-label="${label} closing time" />
      </div>`;
  }).join("");
}

function renderSiteContent() {
  const form = document.querySelector("[data-site-content-form]");
  if (!form || !state.site) return;
  const address = state.site.address || {};
  form.elements.name.value = state.site.name || "";
  form.elements.tagline.value = state.site.tagline || "";
  form.elements.street.value = address.street || "";
  form.elements.city.value = address.city || "";
  form.elements.region.value = address.region || "";
  form.elements.postalCode.value = address.postalCode || "";
  renderHoursEditor();
}

function renderClosure() {
  const toggle = document.querySelector("[data-closure-toggle]");
  const reason = document.querySelector("[data-closure-reason]");
  const until = document.querySelector("[data-closure-until]");
  if (!toggle || !reason || !until) return;
  const closure = (state.site && state.site.temporaryClosure) || {};
  toggle.checked = closure.active === true;
  reason.value = closure.reason || "";
  until.value = toLocalDateTimeInput(closure.until);
}

async function lookupLoyalty(phone) {
  const result = document.querySelector("[data-loyalty-result]");
  const actions = document.querySelector("[data-loyalty-actions]");
  const stampButton = document.querySelector("[data-loyalty-stamp]");
  const redeem = document.querySelector("[data-loyalty-redeem]");
  if (!result || !actions || !stampButton || !redeem) return;

  const phoneKey = normalizePhone(phone);
  state.loyaltyPhone = phone;
  if (phoneKey.length < 7) {
    result.textContent = "Enter a valid phone number.";
    actions.hidden = true;
    return;
  }

  try {
    const snapshot = await getDoc(doc(db, "loyalty", phoneKey));
    actions.hidden = false;
    stampButton.disabled = false;
    if (!snapshot.exists()) {
      result.textContent =
        "No stamp card yet for that number. Add a stamp to create one.";
      redeem.disabled = true;
      return;
    }
    const data = snapshot.data();
    const count = Number(data.count || 0);
    const free = Number(data.freeEarned || 0);
    result.textContent = `${count}/10 stamps · ${free} free coffee${
      free === 1 ? "" : "s"
    } available. Last updated ${stamp(data.lastUpdated)}.`;
    redeem.disabled = free < 1;
  } catch (error) {
    result.textContent = `Could not look up loyalty: ${error.message}`;
    actions.hidden = true;
  }
}

const ADMIN_VIEWS = ["orders", "menu", "store", "loyalty", "messages"];
const ADMIN_TITLES = {
  orders: "Orders",
  menu: "Menu",
  store: "Store",
  loyalty: "Loyalty",
  messages: "Messages"
};

function setAdminView(name, updateHash = true) {
  const view = ADMIN_VIEWS.includes(name) ? name : "orders";
  if (view !== "menu" && !state.menuLocked) setMenuLocked(true, { silent: true });
  document.querySelectorAll("[data-admin-view]").forEach((section) => {
    section.hidden = section.getAttribute("data-admin-view") !== view;
  });
  document.querySelectorAll("[data-admin-tab]").forEach((tab) => {
    const active = tab.getAttribute("data-admin-tab") === view;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });
  const title = document.querySelector("[data-admin-view-title]");
  if (title) title.textContent = ADMIN_TITLES[view];
  if (updateHash && window.location.hash !== `#${view}`) {
    history.replaceState(null, "", `#${view}`);
  }
  window.scrollTo({ top: 0, behavior: "auto" });
}

function updateOrderBadge() {
  const pending = state.orders.filter((order) => order.status === "pending").length;
  const badge = document.querySelector("[data-orders-badge]");
  if (!badge) return;
  badge.textContent = String(pending);
  badge.hidden = pending === 0;
}

async function loadOlderOrders() {
  if (state.loadingOlder) return;
  const cursor = state.olderCursor || state.latestCursor;
  if (!cursor) return;
  state.loadingOlder = true;
  renderOrders();
  try {
    const snapshot = await getDocs(
      query(
        collection(db, "orders"),
        orderBy("createdAt", "desc"),
        startAfter(cursor),
        limit(100)
      )
    );
    const known = new Set(allOrders().map((order) => order.id));
    const fresh = snapshot.docs
      .map((entry) => ({ id: entry.id, ...entry.data() }))
      .filter((order) => !known.has(order.id));
    state.olderOrders.push(...fresh);
    state.olderCursor = snapshot.docs[snapshot.docs.length - 1] || cursor;
    state.hasMore = snapshot.size === 100;
  } catch (error) {
    showGlobalError(`Could not load older orders: ${error.message}`);
  } finally {
    state.loadingOlder = false;
    renderOrders();
  }
}

function startDashboard() {
  if (state.dashboardStarted) return;
  state.dashboardStarted = true;

  const initialView = ADMIN_VIEWS.includes(window.location.hash.slice(1))
    ? window.location.hash.slice(1)
    : "orders";
  setAdminView(initialView, false);
  applyMenuLock();
  document.querySelectorAll("[data-admin-tab]").forEach((tab) => {
    tab.addEventListener("click", () => {
      setAdminView(tab.getAttribute("data-admin-tab"));
    });
  });
  document.querySelector("[data-menu-unlock]")?.addEventListener("click", () => {
    setMenuLocked(false);
  });
  document.querySelector("[data-menu-lock]")?.addEventListener("click", () => {
    setMenuLocked(true);
  });
  window.addEventListener("hashchange", () => {
    setAdminView(window.location.hash.slice(1), false);
  });
  document.querySelector("[data-admin-notice-view]")?.addEventListener("click", () => {
    setAdminView("orders");
    const notice = document.querySelector("[data-admin-notice]");
    if (notice) notice.hidden = true;
  });

  state.unsubscribers.push(
    onSnapshot(
      query(collection(db, "orders"), orderBy("createdAt", "desc"), limit(200)),
      handleOrdersSnapshot,
      (error) => showGlobalError(`Could not load orders: ${error.message}`)
    )
  );

  state.unsubscribers.push(
    onSnapshot(
      collection(db, "menu"),
      renderMenu,
      (error) => showGlobalError(`Could not load menu: ${error.message}`)
    )
  );

  state.unsubscribers.push(
    onSnapshot(
      query(collection(db, "messages"), orderBy("createdAt", "desc"), limit(20)),
      renderMessages,
      (error) => showGlobalError(`Could not load messages: ${error.message}`)
    )
  );

  state.unsubscribers.push(
    onSnapshot(
      doc(db, "config/ops"),
      (snapshot) => renderOps(snapshot.exists() ? snapshot.data() : {}),
      (error) => showGlobalError(`Could not load ordering state: ${error.message}`)
    )
  );

  state.unsubscribers.push(
    onSnapshot(
      doc(db, "config/site"),
      (snapshot) => {
        if (!snapshot.exists()) return;
        state.site = { ...(state.site || {}), ...snapshot.data() };
        if (!state.closureDirty) renderClosure();
        if (!state.siteFormDirty) renderSiteContent();
      },
      (error) => showGlobalError(`Could not load site settings: ${error.message}`)
    )
  );

  document.querySelector("[data-order-ranges]")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-range]");
    if (!button) return;
    state.orderRange = button.getAttribute("data-range");
    renderOrders();
  });

  document.querySelector("[data-order-status-filter]")?.addEventListener("change", (event) => {
    state.statusFilter = event.target.value;
    renderOrders();
  });

  document.querySelector("[data-order-search]")?.addEventListener("input", (event) => {
    state.orderSearch = event.target.value;
    renderOrders();
  });

  document.querySelector("[data-order-more]")?.addEventListener("click", loadOlderOrders);

  document.querySelector("[data-messages]")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-message-read]");
    if (!button) return;
    button.disabled = true;
    try {
      await updateDoc(doc(db, "messages", button.getAttribute("data-message-read")), {
        read: button.getAttribute("data-read") === "true"
      });
    } catch (error) {
      showGlobalError(`Could not update the message: ${error.message}`);
      button.disabled = false;
    }
  });

  document.querySelector("[data-orders]")?.addEventListener("click", async (event) => {
    const cancelButton = event.target.closest("[data-cancel-order]");
    if (cancelButton) {
      state.cancelOrderId = cancelButton.getAttribute("data-cancel-order");
      const modal = document.querySelector("[data-cancel-modal]");
      const form = document.querySelector("[data-cancel-form]");
      if (modal && form) {
        form.reset();
        form.querySelector('button[type="submit"]').disabled = false;
        modal.showModal();
        form.querySelector("textarea")?.focus();
      }
      return;
    }
    const button = event.target.closest("[data-next-status]");
    if (!button) return;
    const orderId = button.getAttribute("data-order-id");
    const next = button.getAttribute("data-next-status");
    button.disabled = true;
    try {
      await updateDoc(doc(db, "orders", orderId), {
        status: next,
        updatedAt: serverTimestamp()
      });
    } catch (error) {
      showGlobalError(`Could not update the order: ${error.message}`);
      button.disabled = false;
    }
  });

  const menuContainer = document.querySelector("[data-menu-admin]");
  if (menuContainer) {
    menuContainer.addEventListener("change", async (event) => {
      const imageInput = event.target.closest("[data-menu-image]");
      if (imageInput) {
        const file = imageInput.files && imageInput.files[0];
        imageInput.value = "";
        if (!file) return;
        if (!file.type.startsWith("image/")) {
          showGlobalError("Choose an image file.");
          return;
        }
        if (file.size > 12 * 1024 * 1024) {
          showGlobalError("That image is too large. Choose one under 12 MB.");
          return;
        }
        const itemId = imageInput.getAttribute("data-menu-image");
        const previous = state.menuItems.find((entry) => entry.id === itemId);
        try {
          const blob = await resizeMenuImage(file);
          const imageRef = ref(storage, `menu/${itemId}/${Date.now()}.jpg`);
          await uploadBytes(imageRef, blob, { contentType: "image/jpeg" });
          const url = await getDownloadURL(imageRef);
          await updateDoc(doc(db, "menu", itemId), { imageUrl: url });
          if (previous && previous.imageUrl && previous.imageUrl !== url) {
            deleteObject(ref(storage, previous.imageUrl)).catch((error) =>
              console.warn("Could not remove the previous menu image", error)
            );
          }
          showNotice("Menu photo updated.");
        } catch (error) {
          showGlobalError(`Could not upload the photo: ${error.message}`);
        }
        return;
      }
      const available = event.target.closest("[data-menu-available]");
      const price = event.target.closest("[data-menu-price]");
      try {
        if (available) {
          await updateDoc(doc(db, "menu", available.getAttribute("data-menu-available")), {
            available: available.checked
          });
        } else if (price) {
          const itemId = price.getAttribute("data-menu-price");
          const item = state.menuItems.find((entry) => entry.id === itemId);
          const raw = String(price.value).trim();
          const value = raw === "" ? NaN : Number(raw);
          if (!Number.isInteger(value) || value < 0) {
            showGlobalError("Price must be a whole number of zero or more.");
            price.value = Number((item && item.price) || 0);
            return;
          }
          await updateDoc(doc(db, "menu", itemId), { price: value });
        }
      } catch (error) {
        if (available) {
          const item = state.menuItems.find(
            (entry) => entry.id === available.getAttribute("data-menu-available")
          );
          available.checked = !item || item.available !== false;
        }
        if (price) {
          const item = state.menuItems.find(
            (entry) => entry.id === price.getAttribute("data-menu-price")
          );
          price.value = Number((item && item.price) || 0);
        }
        showGlobalError(`Could not update the menu: ${error.message}`);
      }
    });

    menuContainer.addEventListener("click", async (event) => {
      const up = event.target.closest("[data-menu-up]");
      const down = event.target.closest("[data-menu-down]");
      const edit = event.target.closest("[data-menu-edit]");
      const remove = event.target.closest("[data-menu-delete]");
      const removeImage = event.target.closest("[data-menu-image-remove]");
      try {
        if (edit) {
          const id = edit.getAttribute("data-menu-edit");
          const item = state.menuItems.find((entry) => entry.id === id);
          const modal = document.querySelector("[data-menu-edit-modal]");
          const form = document.querySelector("[data-menu-edit-form]");
          if (item && modal && form) {
            form.elements.id.value = item.id;
            form.elements.name.value = item.name || "";
            form.elements.category.value = item.category || "";
            form.elements.price.value = Number(item.price || 0);
            form.elements.description.value = item.description || "";
            form.elements.tags.value = (Array.isArray(item.tags) ? item.tags : []).join(", ");
            form.elements.available.checked = item.available !== false;
            modal.showModal();
            form.elements.name.focus();
          }
          return;
        }
        if (up) await moveMenu(up.getAttribute("data-menu-up"), -1);
        else if (down) await moveMenu(down.getAttribute("data-menu-down"), 1);
        else if (removeImage) {
          const id = removeImage.getAttribute("data-menu-image-remove");
          const item = state.menuItems.find((entry) => entry.id === id);
          // Clear the document reference first; otherwise a failed Firestore
          // write leaves a card pointing at an image that no longer exists.
          await updateDoc(doc(db, "menu", id), { imageUrl: null });
          if (item && item.imageUrl) {
            try {
              await deleteObject(ref(storage, item.imageUrl));
            } catch (error) {
              if (error.code !== "storage/object-not-found") {
                console.warn("Could not remove the orphaned menu image", error);
              }
            }
          }
          showNotice("Menu photo removed.");
        } else if (remove) {
          const id = remove.getAttribute("data-menu-delete");
          const item = state.menuItems.find((entry) => entry.id === id);
          if (!confirm(`Delete ${item ? item.name : "this item"}?`)) return;
          await deleteDoc(doc(db, "menu", id));
          if (item && item.imageUrl) {
            try {
              await deleteObject(ref(storage, item.imageUrl));
            } catch (error) {
              if (error.code !== "storage/object-not-found") {
                console.warn("Could not remove the orphaned item photo", error);
              }
            }
          }
          showNotice(`Deleted ${item ? item.name : "menu item"}.`);
        }
      } catch (error) {
        showGlobalError(`Could not update the menu: ${error.message}`);
      }
    });

    menuContainer.addEventListener("dragstart", (event) => {
      const handle = event.target.closest("[data-drag-handle]");
      if (!handle) return;
      state.draggingMenuId = handle.getAttribute("data-drag-handle");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", state.draggingMenuId);
    });
    menuContainer.addEventListener("dragover", (event) => {
      const row = event.target.closest("[data-menu-row]");
      if (!row) return;
      event.preventDefault();
      row.classList.add("drag-over");
    });
    menuContainer.addEventListener("dragleave", (event) => {
      event.target.closest("[data-menu-row]")?.classList.remove("drag-over");
    });
    menuContainer.addEventListener("drop", async (event) => {
      const row = event.target.closest("[data-menu-row]");
      if (!row) return;
      event.preventDefault();
      row.classList.remove("drag-over");
      const targetId = row.getAttribute("data-menu-row");
      try {
        await dropMenu(state.draggingMenuId, targetId);
      } catch (error) {
        showGlobalError(`Could not reorder the menu: ${error.message}`);
      }
      state.draggingMenuId = null;
    });
    menuContainer.addEventListener("dragend", () => {
      state.draggingMenuId = null;
      menuContainer.querySelectorAll(".drag-over").forEach((row) => {
        row.classList.remove("drag-over");
      });
    });
  }

  const addForm = document.querySelector("[data-add-item-form]");
  if (addForm) {
    addForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.addingMenuItem) return;
      const data = new FormData(addForm);
      const name = String(data.get("name") || "").trim();
      const category = String(data.get("category") || "").trim();
      const price = Number(data.get("price"));
      const description = String(data.get("description") || "").trim();
      const tags = String(data.get("tags") || "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      const available = data.get("available") === "on";
      if (!name || !category || !Number.isInteger(price) || price < 0) {
        showGlobalError("Name, category, and a whole-number price are required.");
        return;
      }
      const maxSort = state.menuItems.reduce(
        (max, item) => Math.max(max, Number(item.sortOrder || 0)),
        0
      );
      const submit = addForm.querySelector('button[type="submit"]');
      state.addingMenuItem = true;
      if (submit) submit.disabled = true;
      try {
        await addDoc(collection(db, "menu"), {
          name,
          category,
          price,
          description,
          tags,
          available,
          sortOrder: maxSort + 10
        });
        addForm.reset();
        addForm.querySelector('[name="available"]').checked = true;
        showNotice(`Added ${name}.`);
      } catch (error) {
        showGlobalError(`Could not add the menu item: ${error.message}`);
      } finally {
        state.addingMenuItem = false;
        if (submit) submit.disabled = false;
      }
    });
  }

  const pauseToggle = document.querySelector("[data-pause-toggle]");
  if (pauseToggle) {
    pauseToggle.addEventListener("change", async () => {
      try {
        await setDoc(
          doc(db, "config/ops"),
          {
            pauseOrders: pauseToggle.checked,
            updatedAt: serverTimestamp()
          },
          { merge: true }
        );
      } catch (error) {
        showGlobalError(`Could not change ordering state: ${error.message}`);
        pauseToggle.checked = !pauseToggle.checked;
      }
    });
  }

  const pauseReason = document.querySelector("[data-pause-reason]");
  if (pauseReason) {
    pauseReason.addEventListener("input", () => {
      state.pauseFormDirty = true;
    });
    pauseReason.addEventListener("blur", async () => {
      try {
        await setDoc(
          doc(db, "config/ops"),
          { pauseReason: pauseReason.value.slice(0, 200), updatedAt: serverTimestamp() },
          { merge: true }
        );
        state.pauseFormDirty = false;
      } catch (error) {
        showGlobalError(`Could not save the pause message: ${error.message}`);
      }
    });
  }

  const menuEditModal = document.querySelector("[data-menu-edit-modal]");
  const menuEditForm = document.querySelector("[data-menu-edit-form]");
  if (menuEditModal && menuEditForm) {
    menuEditForm.querySelector("[data-menu-edit-close]")?.addEventListener("click", () => {
      menuEditModal.close();
    });
    menuEditForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(menuEditForm);
      const id = String(data.get("id") || "");
      const name = String(data.get("name") || "").trim();
      const category = String(data.get("category") || "").trim();
      const price = Number(data.get("price"));
      if (!id || !name || !category || !Number.isFinite(price) || price < 0) {
        showGlobalError("Name, category, and a valid price are required.");
        return;
      }
      const tags = String(data.get("tags") || "")
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean);
      const submit = menuEditForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        await updateDoc(doc(db, "menu", id), {
          name,
          category,
          price,
          description: String(data.get("description") || "").trim(),
          tags,
          available: data.get("available") === "on"
        });
        menuEditModal.close();
        showNotice(`Updated ${name}.`);
      } catch (error) {
        showGlobalError(`Could not update the menu item: ${error.message}`);
      } finally {
        if (submit) submit.disabled = false;
      }
    });
  }

  const cancelModal = document.querySelector("[data-cancel-modal]");
  const cancelForm = document.querySelector("[data-cancel-form]");
  if (cancelModal && cancelForm) {
    cancelForm.querySelector("[data-cancel-close]")?.addEventListener("click", () => {
      cancelModal.close();
    });
    cancelForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const reason = String(new FormData(cancelForm).get("reason") || "").trim().slice(0, 300);
      if (!reason || !state.cancelOrderId) {
        showGlobalError("Enter a cancellation reason.");
        return;
      }
      const submit = cancelForm.querySelector('button[type="submit"]');
      if (submit) submit.disabled = true;
      try {
        await updateDoc(doc(db, "orders", state.cancelOrderId), {
          status: "cancelled",
          cancelReason: reason,
          cancelledAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        cancelModal.close();
        state.cancelOrderId = null;
        showNotice("Order cancelled.");
      } catch (error) {
        showGlobalError(`Could not cancel the order: ${error.message}`);
      } finally {
        if (submit) submit.disabled = false;
      }
    });
    cancelForm.querySelector("[data-cancel-close]")?.addEventListener("click", () => {
      cancelForm.querySelector('button[type="submit"]').disabled = false;
    });
  }

  const emailTest = document.querySelector("[data-email-test]");
  if (emailTest) {
    emailTest.addEventListener("click", async () => {
      const status = document.querySelector("[data-email-health]");
      if (!status) return;
      emailTest.disabled = true;
      status.className = "small";
      status.textContent = "Checking…";
      try {
        const response = await checkEmailCall();
        const result = response.data || {};
        if (result.ok) {
          status.className = "small ok";
          status.textContent = "SMTP authentication passed. Inbox delivery is not verified.";
        } else {
          status.className = "small failed";
          status.textContent = result.error || "SMTP check failed.";
        }
      } catch (error) {
        status.className = "small failed";
        status.textContent = error.message;
      } finally {
        emailTest.disabled = false;
      }
    });
  }

  const emailSend = document.querySelector("[data-email-send]");
  if (emailSend) {
    emailSend.addEventListener("click", async () => {
      const status = document.querySelector("[data-email-health]");
      if (!status) return;
      emailSend.disabled = true;
      status.className = "small";
      status.textContent = "Sending test…";
      try {
        const response = await sendTestEmailCall();
        const result = response.data || {};
        if (result.ok) {
          status.className = "small ok";
          status.textContent = `Test email accepted for ${(result.accepted || []).join(", ") || "the shop inbox"}. Check inbox and spam.`;
        } else {
          status.className = "small failed";
          status.textContent = result.error || "Test email failed.";
        }
      } catch (error) {
        status.className = "small failed";
        status.textContent = error.message;
      } finally {
        emailSend.disabled = false;
      }
    });
  }

  const closureToggle = document.querySelector("[data-closure-toggle]");
  const closureReason = document.querySelector("[data-closure-reason]");
  const closureUntil = document.querySelector("[data-closure-until]");
  if (closureToggle && closureReason && closureUntil) {
    const markClosureDirty = () => {
      state.closureDirty = true;
    };
    closureToggle.addEventListener("change", markClosureDirty);
    closureReason.addEventListener("input", markClosureDirty);
    closureUntil.addEventListener("input", markClosureDirty);
  }
  document.querySelector("[data-closure-save]")?.addEventListener("click", async () => {
    const toggle = document.querySelector("[data-closure-toggle]");
    const reason = document.querySelector("[data-closure-reason]");
    const until = document.querySelector("[data-closure-until]");
    if (!toggle || !reason || !until) return;
    let untilIso = "";
    if (until.value) {
      const parsed = new Date(until.value);
      if (Number.isNaN(parsed.getTime())) {
        showGlobalError("Enter a valid reopen time or leave it blank.");
        return;
      }
      if (toggle.checked && parsed.getTime() <= Date.now()) {
        showGlobalError("The reopen time must be in the future.");
        return;
      }
      untilIso = parsed.toISOString();
    }
    try {
      await setDoc(
        doc(db, "config/site"),
        {
          temporaryClosure: {
            active: toggle.checked,
            reason: reason.value.trim().slice(0, 120),
            until: untilIso
          }
        },
        { merge: true }
      );
      state.closureDirty = false;
      showNotice(toggle.checked ? "Temporary closure saved." : "Temporary closure cleared.");
    } catch (error) {
      showGlobalError(`Could not save the temporary closure: ${error.message}`);
    }
  });

  const siteContentForm = document.querySelector("[data-site-content-form]");
  if (siteContentForm) {
    const markSiteDirty = () => {
      state.siteFormDirty = true;
    };
    siteContentForm.addEventListener("input", markSiteDirty);
    siteContentForm.addEventListener("change", markSiteDirty);
    const editor = siteContentForm.querySelector("[data-hours-editor]");
    editor?.addEventListener("change", (event) => {
      if (!event.target.matches("[data-day-closed]")) return;
      const row = event.target.closest("[data-day]");
      row.querySelectorAll("input[type=time]").forEach((input) => {
        input.disabled = event.target.checked;
      });
    });
    siteContentForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(siteContentForm);
      const name = String(data.get("name") || "").trim();
      if (!name) {
        showGlobalError("Enter the shop name.");
        return;
      }
      const hours = {};
      for (const row of editor.querySelectorAll("[data-day]")) {
        const day = row.getAttribute("data-day");
        const closed = row.querySelector("[data-day-closed]").checked;
        if (closed) {
          hours[day] = { closed: true };
          continue;
        }
        const open = row.querySelector("[data-day-open]").value;
        const close = row.querySelector("[data-day-close]").value;
        if (!open || !close) {
          showGlobalError(`Set ${day} opening and closing times.`);
          return;
        }
        if (open === close) {
          showGlobalError(
            `${day}: opening and closing times cannot be the same. Use the Closed checkbox for a closed day.`
          );
          return;
        }
        hours[day] = { open, close };
      }
      try {
        // Replace the whole `hours` map. A merge would keep a stale
        // `closed: true` behind when a closed day is reopened, so the editor
        // would immediately show the day as closed again.
        await updateDoc(doc(db, "config/site"), {
          name,
          tagline: String(data.get("tagline") || "").trim(),
          address: {
            ...(state.site.address || {}),
            street: String(data.get("street") || "").trim(),
            city: String(data.get("city") || "").trim(),
            region: String(data.get("region") || "").trim(),
            postalCode: String(data.get("postalCode") || "").trim()
          },
          hours
        });
        state.siteFormDirty = false;
        showNotice("Site content saved.");
      } catch (error) {
        showGlobalError(`Could not save site content: ${error.message}`);
      }
    });
  }

  document.querySelector("[data-admin-notice-close]")?.addEventListener("click", () => {
    const notice = document.querySelector("[data-admin-notice]");
    if (notice) notice.hidden = true;
  });

  const loyaltyForm = document.querySelector("[data-loyalty-form]");
  if (loyaltyForm) {
    loyaltyForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = loyaltyForm.querySelector("input[name=phone]");
      lookupLoyalty(input ? input.value : "");
    });
  }

  const stampButton = document.querySelector("[data-loyalty-stamp]");
  if (stampButton) {
    stampButton.addEventListener("click", async () => {
      if (!state.loyaltyPhone) return;
      stampButton.disabled = true;
      try {
        await stampLoyaltyCall({ phone: state.loyaltyPhone });
        showNotice("Stamp added.");
        await lookupLoyalty(state.loyaltyPhone);
      } catch (error) {
        const result = document.querySelector("[data-loyalty-result]");
        if (result) result.textContent = error.message;
      } finally {
        stampButton.disabled = false;
      }
    });
  }

  const redeemButton = document.querySelector("[data-loyalty-redeem]");
  if (redeemButton) {
    redeemButton.addEventListener("click", async () => {
      if (!state.loyaltyPhone) return;
      if (!window.confirm("Redeem one free coffee for this customer? This cannot be undone from the dashboard.")) {
        return;
      }
      redeemButton.disabled = true;
      try {
        await redeemLoyaltyCall({ phone: state.loyaltyPhone });
        showNotice("Free coffee redeemed.");
        await lookupLoyalty(state.loyaltyPhone);
      } catch (error) {
        const result = document.querySelector("[data-loyalty-result]");
        if (result) result.textContent = error.message;
        redeemButton.disabled = false;
      }
    });
  }
}

async function routeUser(user) {
  if (!user) {
    setSection("signin");
    return;
  }
  const token = await user.getIdTokenResult(true);
  if (token.claims.admin !== true) {
    setSection("denied");
    return;
  }
  setSection("dashboard");
  startDashboard();
}

export async function bootAdmin() {
  state.site = await bootShell();
  if (state.site && state.site.conceptDemo) {
    const badge = document.querySelector("[data-admin-demo]");
    if (badge) badge.hidden = false;
  }

  const signinForm = document.querySelector("[data-admin-form]");
  if (signinForm) {
    signinForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = new FormData(signinForm);
      try {
        await signInWithEmailAndPassword(auth, data.get("email"), data.get("password"));
      } catch (error) {
        showAuthError(
          error && error.message
            ? error.message.replace(/^Firebase:\s*/i, "")
            : "Could not sign in."
        );
      }
    });
  }

  const soundToggle = document.querySelector("[data-admin-sound]");
  try {
    state.soundEnabled = localStorage.getItem("admin_sound") !== "off";
  } catch {
    state.soundEnabled = true;
  }
  if (soundToggle) {
    soundToggle.checked = state.soundEnabled;
    soundToggle.addEventListener("change", () => {
      state.soundEnabled = soundToggle.checked;
      try {
        localStorage.setItem("admin_sound", state.soundEnabled ? "on" : "off");
      } catch {
        /* private mode */
      }
      if (state.soundEnabled) playOrderChime();
    });
  }
  document.addEventListener("pointerdown", primeAudio, { once: true });
  document.addEventListener("keydown", primeAudio, { once: true });

  document.querySelectorAll("[data-admin-signout]").forEach((button) => {
    button.addEventListener("click", async () => {
      state.unsubscribers.forEach((unsubscribe) => unsubscribe());
      await signOut(auth);
      window.location.reload();
    });
  });

  onAuthStateChanged(auth, (user) => {
    routeUser(user).catch((error) => showAuthError(error.message));
  });
}
