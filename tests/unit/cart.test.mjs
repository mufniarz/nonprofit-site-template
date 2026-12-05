import test from "node:test";
import assert from "node:assert/strict";
import * as lib from "../../public/js/lib.js";

test("cartAdd adds, dedupes, and caps quantity", () => {
  let cart = lib.cartAdd([], { itemId: "a", name: "A", price: 100 });
  assert.equal(cart.length, 1);
  assert.equal(cart[0].qty, 1);
  cart = lib.cartAdd(cart, { itemId: "a", name: "A", price: 100 });
  assert.equal(cart[0].qty, 2);
  for (let i = 0; i < 25; i += 1) {
    cart = lib.cartAdd(cart, { itemId: "a", name: "A", price: 100 });
  }
  assert.equal(cart[0].qty, 20);
  const repriced = lib.cartAdd(cart, { itemId: "a", name: "A new", price: 125 });
  assert.equal(repriced[0].name, "A new");
  assert.equal(repriced[0].price, 125);
});

test("cartSetQty removes zero lines", () => {
  const cart = lib.cartSetQty(
    [
      { itemId: "a", name: "A", price: 100, qty: 2 },
      { itemId: "b", name: "B", price: 50, qty: 1 }
    ],
    "a",
    0
  );
  assert.equal(cart.length, 1);
  assert.equal(cart[0].itemId, "b");
});

test("cartSetQty clamps quantity to the server maximum", () => {
  const cart = lib.cartSetQty(
    [{ itemId: "a", name: "A", price: 100, qty: 19 }],
    "a",
    25
  );
  assert.equal(cart[0].qty, 20);
});

test("cart totals and counts", () => {
  const cart = [
    { itemId: "a", name: "A", price: 120, qty: 2 },
    { itemId: "b", name: "B", price: 90, qty: 1 }
  ];
  assert.equal(lib.cartTotal(cart), 330);
  assert.equal(lib.cartCount(cart), 3);
});

test("phone normalization and money rounding", () => {
  assert.equal(lib.normalizePhone("+63 (915) 629-8991"), "639156298991");
  assert.equal(lib.formatClock("07:30"), "7:30 AM");
  assert.equal(lib.formatClock("18:30"), "6:30 PM");
});

test("formatMoney ignores an unsafe currency string", () => {
  assert.equal(
    lib.formatMoney(100, { currency: '<img src=x onerror="alert(1)">', locale: "en-PH" }),
    "₱100"
  );
});

test("whatsappLink encodes the message", () => {
  const link = lib.whatsappLink("63 915 629 8991", "Hi there & hello");
  assert.match(link, /^https:\/\/wa\.me\/639156298991\?text=/);
  assert.match(link, /Hi%20there%20%26%20hello/);
});

test("escapeHtml neutralizes markup", () => {
  assert.equal(
    lib.escapeHtml('<img src=x onerror="alert(1)">'),
    "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"
  );
});

test("pickup slots only while open", () => {
  const hours = {
    mon: { open: "07:30", close: "18:30" },
    tue: { open: "07:30", close: "18:30" },
    wed: { open: "07:30", close: "18:30" },
    thu: { open: "07:30", close: "18:30" },
    fri: { open: "07:30", close: "18:30" },
    sat: { open: "07:30", close: "18:30" },
    sun: { open: "07:30", close: "18:30" }
  };
  const openNow = new Date("2026-11-16T10:00:00+08:00");
  const slots = lib.generatePickupSlots(hours, "Asia/Manila", openNow);
  assert.equal(slots[0].value, "ASAP");
  assert.ok(slots.length > 1);

  const closed = lib.generatePickupSlots(
    { mon: { closed: true } },
    "Asia/Manila",
    openNow
  );
  assert.deepEqual(closed, []);

  const forced = lib.generatePickupSlots(
    { mon: { closed: true } },
    "Asia/Manila",
    openNow,
    { force: true }
  );
  assert.equal(forced[0].value, "ASAP");
  assert.ok(forced.length > 1);
});

test("pickup slots handle overnight hours", () => {
  const hours = { mon: { open: "22:00", close: "02:00" } };
  const late = new Date("2026-11-16T23:00:00+08:00");
  const slots = lib.generatePickupSlots(hours, "Asia/Manila", late);
  assert.ok(slots.length > 1);
});

test("JSON-LD omits unverified phone and absent geo", () => {
  const site = {
    name: "Nonprofit Demo",
    schemaType: "CafeOrCoffeeShop",
    description: "Bakery",
    phone: "+63 915 629 8991",
    phoneVerified: false,
    priceRange: "₱1–500",
    currency: "PHP",
    geo: null,
    address: {
      street: "12 Rizal Boulevard",
      city: "Dumaguete",
      region: "Negros Oriental",
      postalCode: "6200",
      country: "PH"
    },
    social: {},
    hours: { mon: { closed: true }, tue: { open: "07:30", close: "18:30" } }
  };
  const data = lib.buildRestaurantJsonLd(site, { origin: "https://example.com" });
  assert.equal(data["@type"], "CafeOrCoffeeShop");
  assert.equal(data.telephone, undefined);
  assert.equal(data.geo, undefined);
  assert.equal(data.sameAs, undefined);
  assert.equal(data.openingHoursSpecification.length, 1);
  assert.equal(data.openingHoursSpecification[0].dayOfWeek, "Tuesday");

  const verified = lib.buildRestaurantJsonLd(
    { ...site, phoneVerified: true, geo: { lat: 9.2, lng: 123.3 } },
    { origin: "https://example.com" }
  );
  assert.equal(verified.telephone, "+63 915 629 8991");
  assert.equal(verified.geo.latitude, 9.2);
});

test("nextOpening gives context for the closed state", () => {
  const hours = {
    mon: { closed: true },
    tue: { open: "07:30", close: "18:30" },
    sun: { open: "07:30", close: "18:30" }
  };
  const monday = new Date("2026-11-16T10:00:00+08:00");
  assert.deepEqual(
    {
      label: lib.nextOpening(hours, "Asia/Manila", monday).label,
      formatted: lib.nextOpening(hours, "Asia/Manila", monday).formatted
    },
    { label: "tomorrow", formatted: "7:30 AM" }
  );

  const sundayEarly = new Date("2026-11-15T06:00:00+08:00");
  assert.equal(lib.nextOpening(hours, "Asia/Manila", sundayEarly).label, "today");

  const sundayEvening = new Date("2026-11-15T19:00:00+08:00");
  assert.equal(lib.nextOpening(hours, "Asia/Manila", sundayEvening).label, "Tuesday");

  const overnight = { mon: { open: "22:00", close: "02:00" } };
  const overnightEarly = new Date("2026-11-16T03:00:00+08:00");
  assert.equal(lib.nextOpening(overnight, "Asia/Manila", overnightEarly).formatted, "10:00 PM");

  const allDay = { mon: { open: "00:00", close: "00:00" } };
  assert.equal(lib.nextOpening(allDay, "Asia/Manila", monday), null);
  assert.equal(lib.nextOpening(null, "Asia/Manila", monday), null);
});
