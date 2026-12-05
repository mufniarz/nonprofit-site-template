// Pure browser helpers. No Firebase imports, no DOM: unit-testable in Node.
export const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "").slice(-15);
}

export function parseClock(value) {
  if (typeof value !== "string" || !/^\d{1,2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

export function isOpenNow(hours, timezone, now = new Date()) {
  if (!hours || typeof hours !== "object") return false;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "Asia/Manila",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(now);
    const get = (type) => parts.find((part) => part.type === type)?.value;
    const dayKey = String(get("weekday") || "").toLowerCase().slice(0, 3);
    if (!DAY_KEYS.includes(dayKey)) return false;
    const nowMinutes = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
    const today = hours[dayKey];
    if (today && today.closed !== true) {
      const open = parseClock(today.open);
      const close = parseClock(today.close);
      if (open !== null && close !== null) {
        if (open === close) return true;
        if (close > open) return nowMinutes >= open && nowMinutes < close;
        // Today's overnight window: the portion after its opening time.
        if (nowMinutes >= open) return true;
      }
    }
    // The after-midnight portion of an overnight window belongs to the
    // previous day's row, e.g. Saturday 22:00–02:00 covers Sunday 01:00.
    const previous = hours[DAY_KEYS[(DAY_KEYS.indexOf(dayKey) + 6) % 7]];
    if (previous && previous.closed !== true) {
      const previousOpen = parseClock(previous.open);
      const previousClose = parseClock(previous.close);
      if (
        previousOpen !== null &&
        previousClose !== null &&
        previousClose <= previousOpen &&
        nowMinutes < previousClose
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/** Gate-only override; displayed hours are never changed by forceOpen. Pause wins. */
export function isTemporarilyClosed(site, now = new Date()) {
  const closure = site && site.temporaryClosure;
  if (!closure || closure.active !== true) return false;
  if (closure.until) {
    const until = new Date(closure.until);
    if (!Number.isNaN(until.getTime()) && until.getTime() <= now.getTime()) return false;
  }
  return true;
}

export function isAcceptingOrders(site, ops, now = new Date()) {
  const state = ops || {};
  if (state.pauseOrders === true) {
    return {
      accepting: false,
      reason: "paused",
      message: state.pauseReason || "Online ordering is paused."
    };
  }
  if (isTemporarilyClosed(site, now)) {
    const reason = site.temporaryClosure && site.temporaryClosure.reason;
    return {
      accepting: false,
      reason: "closure",
      message: reason ? `We're temporarily closed — ${reason}.` : "We're temporarily closed."
    };
  }
  if (state.forceOpen === true) {
    return { accepting: true, reason: "force-open" };
  }
  if (!site || !site.hours) {
    return {
      accepting: false,
      reason: "closed",
      message: "Online ordering is unavailable right now."
    };
  }
  if (isOpenNow(site.hours, site.timezone, now)) {
    return { accepting: true, reason: "open" };
  }
  return {
    accepting: false,
    reason: "closed",
    message: "We're closed right now. Online ordering is available during opening hours."
  };
}

export function whatsappLink(number, message) {
  const digits = String(number || "").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(
    message || "Hi! I have a question."
  )}`;
}

export function formatMoney(value, site) {
  const number = Number(value);
  const requestedCurrency = String((site && site.currency) || "");
  const currency = /^[A-Z]{3}$/.test(requestedCurrency) ? requestedCurrency : "PHP";
  const locale = (site && site.locale) || "en-PH";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    }).format(Number.isFinite(number) ? number : 0);
  } catch {
    return `${currency} ${Number.isFinite(number) ? number.toFixed(2) : "0.00"}`;
  }
}

export function formatClock(value) {
  const minutes = parseClock(value);
  if (minutes === null) return String(value || "");
  const hours = Math.floor(minutes / 60);
  const suffix = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;
  const displayMinutes = String(minutes % 60).padStart(2, "0");
  return `${displayHour}:${displayMinutes} ${suffix}`;
}

export function cartAdd(cart, item) {
  const list = Array.isArray(cart) ? cart.map((line) => ({ ...line })) : [];
  const existing = list.find((line) => line.itemId === item.itemId);
  if (existing) {
    existing.qty = Math.min(20, existing.qty + 1);
    if (typeof item.name === "string" && item.name.trim()) existing.name = item.name;
    if (Number.isFinite(Number(item.price))) existing.price = Number(item.price);
    return list;
  }
  list.push({
    itemId: item.itemId,
    name: item.name,
    price: Number(item.price) || 0,
    qty: 1
  });
  return list;
}

export function cartSetQty(cart, itemId, qty) {
  const list = Array.isArray(cart) ? cart.map((line) => ({ ...line })) : [];
  const nextQty = Math.max(0, Math.min(20, Math.floor(Number(qty) || 0)));
  return list
    .map((line) => (line.itemId === itemId ? { ...line, qty: nextQty } : line))
    .filter((line) => line.qty > 0);
}

export function cartTotal(cart) {
  return (Array.isArray(cart) ? cart : []).reduce(
    (sum, line) => sum + Number(line.price || 0) * Number(line.qty || 0),
    0
  );
}

export function cartCount(cart) {
  return (Array.isArray(cart) ? cart : []).reduce(
    (sum, line) => sum + Number(line.qty || 0),
    0
  );
}

/**
 * ASAP + 15-minute slots for the next two hours, keeping only candidates that
 * are still within opening hours. Uses isOpenNow so overnight hours work.
 */
export function generatePickupSlots(hours, timezone, now = new Date(), options = {}) {
  const force = options.force === true;
  if (!force && !isOpenNow(hours, timezone, now)) return [];
  const slots = [{ value: "ASAP", label: "ASAP" }];
  const seen = new Set();
  for (let offset = 15; offset <= 120; offset += 15) {
    const candidate = new Date(now.getTime() + offset * 60 * 1000);
    if (!force && !isOpenNow(hours, timezone, candidate)) continue;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "Asia/Manila",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(candidate);
    const get = (type) => parts.find((part) => part.type === type)?.value;
    const hour = String(Number(get("hour")) % 24).padStart(2, "0");
    const label = formatClock(`${hour}:${get("minute")}`);
    if (seen.has(label)) continue;
    seen.add(label);
    slots.push({ value: label, label });
  }
  return slots;
}

export function isPlaceholder(value) {
  return typeof value !== "string" || !value.trim() || /^REPLACE/i.test(value);
}

/**
 * Next opening for the closed-state message. Returns null when currently open
 * or when no valid opening exists in the next week. Label is "today",
 * "tomorrow", or a weekday name.
 */
export function nextOpening(hours, timezone, now = new Date()) {
  if (!hours || typeof hours !== "object") return null;
  if (isOpenNow(hours, timezone, now)) return null;

  const tz = timezone || "Asia/Manila";
  const partsFor = (date) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(date);
    const get = (type) => parts.find((part) => part.type === type)?.value;
    return {
      dayKey: String(get("weekday") || "").toLowerCase().slice(0, 3),
      minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute"))
    };
  };

  for (let offset = 0; offset <= 7; offset += 1) {
    const candidate = new Date(now.getTime() + offset * 24 * 60 * 60 * 1000);
    let parts;
    try {
      parts = partsFor(candidate);
    } catch {
      return null;
    }
    const day = hours[parts.dayKey];
    if (!day || day.closed === true) continue;
    const openMinutes = parseClock(day.open);
    if (openMinutes === null) continue;
    if (offset === 0 && parts.minutes >= openMinutes) continue;
    const dayName = DAY_NAMES[DAY_KEYS.indexOf(parts.dayKey)] || parts.dayKey;
    return {
      dayKey: parts.dayKey,
      label: offset === 0 ? "today" : offset === 1 ? "tomorrow" : dayName,
      time: day.open,
      formatted: formatClock(day.open)
    };
  }
  return null;
}

export function buildRestaurantJsonLd(site, { origin, menuUrl } = {}) {
  if (!site) return null;
  const base = origin || (typeof location !== "undefined" ? location.origin : "");
  const address = site.address || {};
  const data = {
    "@context": "https://schema.org",
    "@type": site.schemaType || "Restaurant",
    name: site.name,
    description: site.description,
    url: base ? `${base}/` : undefined,
    priceRange: site.priceRange,
    servesCuisine: site.cuisine || "Coffee, Bakery",
    currenciesAccepted: site.currency || "PHP",
    paymentAccepted: "Cash",
    acceptsReservations: "False",
    hasMenu: menuUrl || (base ? `${base}/menu` : undefined)
  };

  if (site.phoneVerified === true && site.phone) data.telephone = site.phone;

  if (address.street || address.city) {
    data.address = {
      "@type": "PostalAddress",
      streetAddress: address.street,
      addressLocality: address.city,
      addressRegion: address.region,
      postalCode: address.postalCode,
      addressCountry: address.country
    };
  }

  if (site.geo && Number.isFinite(Number(site.geo.lat)) && Number.isFinite(Number(site.geo.lng))) {
    data.geo = {
      "@type": "GeoCoordinates",
      latitude: Number(site.geo.lat),
      longitude: Number(site.geo.lng)
    };
  }

  if (site.social && !isPlaceholder(site.social.instagram)) {
    data.sameAs = [site.social.instagram];
  }

  if (site.hours && typeof site.hours === "object") {
    const openingHours = [];
    for (const key of DAY_KEYS) {
      const day = site.hours[key];
      if (!day || day.closed === true) continue;
      if (!day.open || !day.close) continue;
      openingHours.push({
        "@type": "OpeningHoursSpecification",
        dayOfWeek: DAY_NAMES[DAY_KEYS.indexOf(key)],
        opens: day.open,
        closes: day.close
      });
    }
    if (openingHours.length) data.openingHoursSpecification = openingHours;
  }

  return data;
}

export const ORDER_TRANSITIONS = Object.freeze({
  pending: Object.freeze(["preparing", "completed", "cancelled"]),
  preparing: Object.freeze(["ready", "completed", "cancelled"]),
  ready: Object.freeze(["completed"]),
  completed: Object.freeze([]),
  cancelled: Object.freeze([])
});

export function isValidOrderTransition(from, to) {
  return (ORDER_TRANSITIONS[from] || []).includes(to);
}

export function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
