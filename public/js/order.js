import { db } from "./firebase-init.js";
import { collection, doc, onSnapshot } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/13.3.0/firebase-functions.js";
import { functions } from "./firebase-init.js";
import { bootShell, loadOps, escapeHtml } from "./site.js";
import { getCart, setQty, clearCart, saveCart } from "./cart.js";
import { flag } from "./flags.js";
import {
  isAcceptingOrders,
  generatePickupSlots,
  formatMoney,
  nextOpening
} from "./lib.js";

const state = {
  site: null,
  ops: {},
  gate: { accepting: false, reason: "closed" },
  cart: [],
  submitting: false,
  step: "cart",
  completed: false
};

const submitOrder = httpsCallable(functions, "submitOrder");

function money(value) {
  return formatMoney(value, state.site);
}

function updateProgress() {
  const progress = document.querySelector("[data-checkout-progress]");
  if (!progress) return;
  progress.hidden = state.cart.length === 0 && !state.completed;
  const cart = progress.querySelector('[data-checkout-step="cart"]');
  const details = progress.querySelector('[data-checkout-step="details"]');
  const done = progress.querySelector('[data-checkout-step="done"]');
  const completed = state.completed;
  const onDetails = state.step === "details" && !completed;
  cart?.classList.toggle("is-complete", completed || onDetails);
  cart?.classList.toggle("is-active", !completed && !onDetails);
  details?.classList.toggle("is-complete", completed);
  details?.classList.toggle("is-active", onDetails);
  done?.classList.toggle("is-active", completed);
  done?.classList.toggle("is-complete", completed);
}

function canOrderNow() {
  return flag("enable_ordering") && state.gate.accepting;
}

function applyStep() {
  const summary = document.querySelector("[data-order-summary]");
  const form = document.querySelector("[data-order-form]");
  const empty = document.querySelector("[data-cart-empty]");
  const continueButton = document.querySelector("[data-order-continue]");
  const compact = document.querySelector("[data-order-compact]");

  if (state.completed) {
    if (empty) empty.hidden = true;
    if (summary) summary.hidden = true;
    if (form) form.hidden = true;
    updateProgress();
    return;
  }

  if (!state.cart.length) {
    state.step = "cart";
    if (empty) empty.hidden = false;
    if (summary) summary.hidden = true;
    if (form) form.hidden = true;
    if (continueButton) continueButton.disabled = true;
    updateProgress();
    return;
  }

  if (empty) empty.hidden = true;
  const canAdvance = canOrderNow();
  if (state.step === "details" && canAdvance) {
    if (summary) summary.hidden = true;
    if (form) form.hidden = false;
    if (compact) {
      const count = state.cart.reduce((sum, line) => sum + Number(line.qty || 0), 0);
      const total = state.cart.reduce(
        (sum, line) => sum + Number(line.price || 0) * Number(line.qty || 0),
        0
      );
      compact.textContent = `${count} item${count === 1 ? "" : "s"} · ${money(total)}`;
    }
    renderPickup();
  } else {
    state.step = "cart";
    if (summary) summary.hidden = false;
    if (form) form.hidden = true;
    if (continueButton) continueButton.disabled = !canAdvance;
  }
  updateProgress();
}

function renderCart() {
  const summary = document.querySelector("[data-order-summary]");
  if (summary) {
    summary.classList.remove("is-loading");
    summary.removeAttribute("aria-busy");
  }
  state.cart = getCart();
  const container = document.querySelector("[data-cart]");
  const totalElement = document.querySelector("[data-total]");
  const submit = document.querySelector("[data-order-submit]");

  if (!state.cart.length) {
    if (container) container.innerHTML = "";
    if (totalElement) totalElement.textContent = money(0);
    if (submit) submit.disabled = true;
    applyStep();
    return;
  }

  if (container) {
    container.innerHTML = state.cart
      .map(
        (line) => `
        <div class="cart-row">
          <div>
            <strong>${escapeHtml(line.name)}</strong>
            <div class="muted small">${money(line.price)} each</div>
          </div>
          <div class="qty">
            <button type="button" aria-label="Decrease ${escapeHtml(line.name)}" data-qty="${escapeHtml(
          line.itemId
        )}" data-delta="-1">−</button>
            <span>${Number(line.qty)}</span>
            <button type="button" aria-label="Increase ${escapeHtml(line.name)}" data-qty="${escapeHtml(
          line.itemId
        )}" data-delta="1">+</button>
          </div>
          <div class="line-total">${money(line.price * line.qty)}</div>
        </div>`
      )
      .join("");
  }

  const total = state.cart.reduce(
    (sum, line) => sum + Number(line.price || 0) * Number(line.qty || 0),
    0
  );
  if (totalElement) totalElement.textContent = money(total);
  if (submit) submit.disabled = state.submitting || !canOrderNow();
  applyStep();
}

function renderPickup() {
  const select = document.querySelector("[data-pickup]");
  if (!select) return;
  const previous = select.value;
  const slots = state.gate.accepting
    ? generatePickupSlots(state.site.hours, state.site.timezone, new Date(), {
        force: state.gate.reason === "force-open"
      })
    : [];
  select.innerHTML = slots
    .map(
      (slot) =>
        `<option value="${escapeHtml(slot.value)}">${escapeHtml(slot.label)}</option>`
    )
    .join("");
  if (previous && slots.some((slot) => slot.value === previous)) {
    select.value = previous;
  }
}

function renderGate() {
  const gateElement = document.querySelector("[data-order-gate]");
  const demoElement = document.querySelector("[data-demo-gate]");
  const paymentNote = document.querySelector("[data-payment-note]");

  const orderingEnabled = flag("enable_ordering");

  let message = "";
  if (!orderingEnabled) {
    message = "Online ordering is not available on this site.";
  } else if (!state.gate.accepting) {
    if (state.gate.reason === "closed") {
      const next = nextOpening(state.site.hours, state.site.timezone);
      message = next
        ? `Online ordering is closed — opens ${next.label} at ${next.formatted}.`
        : state.gate.message || "Online ordering is currently closed.";
    } else {
      message = state.gate.message || "Online ordering is unavailable right now.";
    }
  }

  if (gateElement) {
    gateElement.textContent = message;
    gateElement.hidden = !message;
  }
  if (demoElement) {
    demoElement.hidden = !(orderingEnabled && state.gate.reason === "force-open");
  }
  if (paymentNote && state.site) {
    paymentNote.textContent = state.site.conceptDemo
      ? `Demo checkout — no payment is taken and no order reaches ${state.site.name}.`
      : "Pay in store when you pick up.";
  }
  applyStep();
}

function showError(message) {
  const element = document.querySelector("[data-order-error]");
  if (!element) return;
  element.textContent = message;
  element.hidden = false;
}

function hideError() {
  const element = document.querySelector("[data-order-error]");
  if (element) element.hidden = true;
}

function renderReceiptPreview(success, result) {
  const preview = success.querySelector("[data-receipt-preview]");
  if (!preview) return;
  const data = result.receiptPreview;
  const body = preview.querySelector("[data-receipt-preview-body]");
  const status = preview.querySelector("[data-receipt-email-status]");
  if (!data || !body) {
    preview.hidden = true;
    return;
  }

  body.textContent = "";
  const brand = document.createElement("div");
  brand.className = "receipt-preview__brand";
  brand.textContent = (state.site && state.site.name) || "Cafe";
  body.appendChild(brand);

  for (const item of data.items || []) {
    const row = document.createElement("div");
    row.className = "receipt-preview__row";
    const label = document.createElement("span");
    label.textContent = `${item.qty}× ${item.name}`;
    const amount = document.createElement("span");
    amount.textContent = money(Number(item.price) * Number(item.qty));
    row.append(label, amount);
    body.appendChild(row);
  }

  const totalRow = document.createElement("div");
  totalRow.className = "receipt-preview__row receipt-preview__row--total";
  const totalLabel = document.createElement("span");
  totalLabel.textContent = "Total";
  const totalAmount = document.createElement("span");
  totalAmount.textContent = money(Number(data.total) || 0);
  totalRow.append(totalLabel, totalAmount);
  body.appendChild(totalRow);

  const pickup = document.createElement("div");
  pickup.className = "receipt-preview__row";
  const pickupLabel = document.createElement("span");
  pickupLabel.textContent = "Pickup";
  const pickupValue = document.createElement("span");
  pickupValue.textContent = data.pickupTime || "ASAP";
  pickup.append(pickupLabel, pickupValue);
  body.appendChild(pickup);

  if (status) {
    status.textContent = result.emailSent
      ? "A copy was also sent to the demo inbox."
      : "Email delivery is unavailable right now; this preview shows what the customer would receive.";
  }
  preview.hidden = false;
}

function showSuccess(result) {
  const success = document.querySelector("[data-order-success]");
  const form = document.querySelector("[data-order-form]");
  const gate = document.querySelector("[data-order-gate]");
  const demo = document.querySelector("[data-demo-gate]");
  const empty = document.querySelector("[data-cart-empty]");
  if (!success) return;

  const refElement = success.querySelector("[data-order-ref]");
  const totalElement = success.querySelector("[data-order-total]");
  const pickupElement = success.querySelector("[data-order-pickup]");
  const copyElement = success.querySelector("[data-order-success-copy]");
  if (refElement) refElement.textContent = result.orderId;
  if (totalElement) totalElement.textContent = money(result.total);
  if (pickupElement) pickupElement.textContent = result.pickupTime || "ASAP";

  const concept = Boolean(result.conceptDemo);
  if (copyElement) {
    copyElement.textContent = concept
      ? `Demo order received — nothing was sent to ${state.site.name}. In production this order would go to the shop's inbox and the customer would get a receipt. No payment was taken.`
      : "Order received. We'll have it ready for pickup — please pay in store.";
  }

  renderReceiptPreview(success, result);

  state.completed = true;
  state.step = "cart";
  updateProgress();
  success.hidden = false;
  if (form) form.hidden = true;
  if (gate) gate.hidden = true;
  if (demo) demo.hidden = true;
  if (empty) empty.hidden = true;
}

function reconcileCart(menuItems) {
  const menu = new Map(menuItems.map((item) => [item.id, item]));
  const cart = getCart();
  if (!cart.length) return;
  let removed = 0;
  let repriced = 0;
  const next = [];
  for (const line of cart) {
    const item = menu.get(line.itemId);
    if (!item || item.available === false) {
      removed += 1;
      continue;
    }
    const name = String(item.name || line.name);
    const price = Number(item.price);
    if (name !== line.name || price !== Number(line.price)) {
      repriced += 1;
      next.push({ ...line, name, price });
    } else {
      next.push(line);
    }
  }
  if (!removed && !repriced) return;
  saveCart(next);
  if (removed) {
    showError("Some items are no longer available and were removed from your cart. Please review it.");
  } else if (repriced) {
    showError("Some menu prices changed. Your cart has been updated with the current prices.");
  }
}

function showOrderUnavailable() {
  const summary = document.querySelector("[data-order-summary]");
  if (summary) {
    summary.classList.remove("is-loading");
    summary.removeAttribute("aria-busy");
  }
  const cart = document.querySelector("[data-cart]");
  if (cart) {
    cart.innerHTML =
      '<p class="empty">Ordering could not load right now. Please try again, or message us on WhatsApp.</p>' +
      '<button class="btn ghost small" type="button" data-order-retry>Try again</button>';
    cart.querySelector("[data-order-retry]")?.addEventListener("click", () => window.location.reload());
  }
  const progress = document.querySelector("[data-checkout-progress]");
  if (progress) progress.hidden = true;
}

export async function bootOrder() {
  const site = await bootShell();
  if (!site) {
    showOrderUnavailable();
    return;
  }
  state.site = site;

  state.ops = (await loadOps()) || {};
  state.gate = isAcceptingOrders(site, state.ops);

  window.addEventListener("site:changed", (event) => {
    if (!event.detail) return;
    state.site = event.detail;
    state.gate = isAcceptingOrders(state.site, state.ops);
    renderGate();
    renderCart();
  });

  onSnapshot(
    doc(db, "config/ops"),
    (snapshot) => {
      state.ops = snapshot.exists() ? snapshot.data() : {};
      state.gate = isAcceptingOrders(state.site, state.ops);
      renderGate();
      renderCart();
    },
    (error) => console.warn("Could not watch config/ops", error)
  );

  onSnapshot(
    collection(db, "menu"),
    (snapshot) => {
      reconcileCart(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
    },
    (error) => console.warn("Could not reconcile cart with the menu", error)
  );

  window.setInterval(() => {
    const next = isAcceptingOrders(state.site, state.ops);
    if (next.accepting !== state.gate.accepting || next.reason !== state.gate.reason) {
      state.gate = next;
      renderGate();
      renderCart();
    }
  }, 60 * 1000);

  renderGate();
  renderCart();
  updateProgress();

  const cart = document.querySelector("[data-cart]");
  if (cart) {
    cart.addEventListener("click", (event) => {
      const button = event.target.closest("[data-qty]");
      if (!button) return;
      const itemId = button.getAttribute("data-qty");
      const delta = Number(button.getAttribute("data-delta"));
      const line = getCart().find((entry) => entry.itemId === itemId);
      if (!line) return;
      setQty(itemId, Number(line.qty) + delta);
    });
  }
  window.addEventListener("cart:changed", () => {
    if (state.completed && getCart().length) {
      state.completed = false;
      const success = document.querySelector("[data-order-success]");
      if (success) success.hidden = true;
    }
    renderCart();
    renderGate();
  });

  document.querySelector("[data-order-continue]")?.addEventListener("click", () => {
    if (!canOrderNow() || !getCart().length) return;
    state.step = "details";
    applyStep();
    document.querySelector("[data-order-form]")?.scrollIntoView({ block: "start", behavior: "smooth" });
  });

  document.querySelector("[data-order-back]")?.addEventListener("click", () => {
    state.step = "cart";
    applyStep();
    document.querySelector("[data-order-summary]")?.scrollIntoView({ block: "start", behavior: "smooth" });
  });

  const form = document.querySelector("[data-order-form]");
  if (form) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.submitting) return;
      hideError();

      const data = new FormData(form);
      const items = getCart().map((line) => ({ itemId: line.itemId, qty: line.qty }));
      if (!items.length) {
        showError("Your cart is empty. Add something from the menu first.");
        return;
      }

      state.submitting = true;
      const submit = document.querySelector("[data-order-submit]");
      if (submit) {
        submit.disabled = true;
        submit.textContent = "Placing order…";
      }

      try {
        const response = await submitOrder({
          customerName: data.get("name"),
          customerPhone: data.get("phone"),
          customerEmail: data.get("email") || "",
          pickupTime: data.get("pickup") || "ASAP",
          notes: data.get("notes") || "",
          hp_ref: data.get("hp_ref") || "",
          items
        });
        const result = response.data;
        clearCart();
        form.reset();
        showSuccess(result);
      } catch (error) {
        console.error(error);
        showError(
          (error && error.message) ||
            "We couldn't place the order. Please try again or message us on WhatsApp."
        );
      } finally {
        state.submitting = false;
        if (submit) {
          submit.disabled = false;
          submit.textContent = "Place order";
        }
        renderCart();
        renderGate();
      }
    });
  }
}
