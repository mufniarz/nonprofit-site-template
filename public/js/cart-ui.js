import { getCart, setQty } from "./cart.js";
import { cartTotal, formatMoney, escapeHtml } from "./lib.js";

let siteConfig = null;
let lastFocused = null;

function drawMarkup() {
  return `
    <div class="cart-drawer__backdrop" data-cart-drawer-close></div>
    <aside class="cart-drawer__panel" role="dialog" aria-modal="true" aria-label="Your cart">
      <header class="cart-drawer__head">
        <h2>Your cart</h2>
        <button class="cart-drawer__close" type="button" data-cart-drawer-close aria-label="Close cart">×</button>
      </header>
      <div class="cart-drawer__items" data-cart-drawer-items></div>
      <div class="cart-drawer__foot">
        <p class="cart-drawer__total">Total <strong data-cart-drawer-total>₱0</strong></p>
        <a class="btn" href="/order" data-cart-drawer-checkout>Checkout</a>
        <p class="small muted">Pay in store when you pick up.</p>
      </div>
    </aside>`;
}

function ensureDrawer() {
  let drawer = document.querySelector("[data-cart-drawer]");
  if (drawer) return drawer;

  drawer = document.createElement("div");
  drawer.className = "cart-drawer";
  drawer.setAttribute("data-cart-drawer", "");
  drawer.hidden = true;
  drawer.innerHTML = drawMarkup();
  document.body.appendChild(drawer);

  drawer.addEventListener("click", (event) => {
    if (event.target.closest("[data-cart-drawer-close]")) {
      closeCartDrawer();
      return;
    }
    const qtyButton = event.target.closest("[data-drawer-qty]");
    if (qtyButton) {
      const itemId = qtyButton.getAttribute("data-drawer-qty");
      const delta = Number(qtyButton.getAttribute("data-delta"));
      const line = getCart().find((entry) => entry.itemId === itemId);
      if (line) setQty(itemId, Number(line.qty) + delta);
    }
  });

  return drawer;
}

function render() {
  const drawer = ensureDrawer();
  const itemsElement = drawer.querySelector("[data-cart-drawer-items]");
  const totalElement = drawer.querySelector("[data-cart-drawer-total]");
  const checkout = drawer.querySelector("[data-cart-drawer-checkout]");
  const cart = getCart();

  if (!cart.length) {
    itemsElement.innerHTML =
      '<div class="cart-drawer__empty"><p class="muted">Your cart is empty.</p><a class="text-link" href="/menu">Browse the menu</a></div>';
    totalElement.textContent = formatMoney(0, siteConfig);
    if (checkout) checkout.hidden = true;
    return;
  }

  itemsElement.innerHTML = cart
    .map(
      (line) => `
      <div class="cart-drawer__row">
        <div class="cart-drawer__copy">
          <strong>${escapeHtml(line.name)}</strong>
          <div class="small muted">${formatMoney(line.price, siteConfig)} each</div>
        </div>
        <div class="qty">
          <button type="button" aria-label="Decrease ${escapeHtml(line.name)}" data-drawer-qty="${escapeHtml(
        line.itemId
      )}" data-delta="-1">−</button>
          <span>${Number(line.qty)}</span>
          <button type="button" aria-label="Increase ${escapeHtml(line.name)}" data-drawer-qty="${escapeHtml(
        line.itemId
      )}" data-delta="1">+</button>
        </div>
        <span class="line-total">${formatMoney(line.price * line.qty, siteConfig)}</span>
      </div>`
    )
    .join("");
  totalElement.textContent = formatMoney(cartTotal(cart), siteConfig);
  if (checkout) checkout.hidden = false;
}

export function openCartDrawer() {
  const drawer = ensureDrawer();
  lastFocused = document.activeElement;
  render();
  drawer.hidden = false;
  requestAnimationFrame(() => drawer.classList.add("is-open"));
  document.body.classList.add("cart-open");
  drawer.querySelector(".cart-drawer__close")?.focus();
}

export function closeCartDrawer() {
  const drawer = document.querySelector("[data-cart-drawer]");
  if (!drawer || drawer.hidden) return;
  drawer.classList.remove("is-open");
  document.body.classList.remove("cart-open");
  window.setTimeout(() => {
    drawer.hidden = true;
  }, 180);
  if (lastFocused && typeof lastFocused.focus === "function") lastFocused.focus();
}

function trapFocus(event) {
  const drawer = document.querySelector("[data-cart-drawer]");
  if (!drawer || drawer.hidden || event.key !== "Tab") return;
  const focusable = Array.from(
    drawer.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
    )
  ).filter((element) => element.offsetParent !== null);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function initCartDrawer(site) {
  siteConfig = site;
  ensureDrawer();
  render();

  window.addEventListener("cart:changed", render);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeCartDrawer();
  });
  ensureDrawer().addEventListener("keydown", trapFocus);

  document.querySelectorAll(".cart-link").forEach((link) => {
    link.addEventListener("click", (event) => {
      if (getCart().length === 0) return; // fall through to /order empty state
      event.preventDefault();
      openCartDrawer();
    });
  });
}
