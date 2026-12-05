import { cartAdd, cartSetQty, cartTotal, cartCount } from "./lib.js";

const KEY = "nonprofit_cart_v1";
// The template used a brand-named key before the generic rename. Drop it so a
// returning visitor never sees a stale cart from the old brand.
const LEGACY_KEY = "legacy_cart_v1";
try {
  localStorage.removeItem(LEGACY_KEY);
} catch {
  // Private mode or storage disabled: nothing to migrate.
}

export function getCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCart(cart) {
  try {
    localStorage.setItem(KEY, JSON.stringify(cart));
  } catch {
    // Private mode or storage disabled: the in-page flow still works.
  }
  window.dispatchEvent(new CustomEvent("cart:changed"));
}

export function addItem(item) {
  saveCart(cartAdd(getCart(), item));
}

export function setQty(itemId, qty) {
  saveCart(cartSetQty(getCart(), itemId, qty));
}

export function clearCart() {
  saveCart([]);
}

export { cartTotal, cartCount };
