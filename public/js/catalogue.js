// Schema-driven catalogue renderer. Pure functions are exported for unit tests;
// the DOM bootstrap runs only in the browser.

export function publicStatuses(pack) {
  return (pack.statuses || []).filter((s) => s.public).map((s) => s.id);
}
export function allStatuses(pack) {
  return (pack.statuses || []).map((s) => s.id);
}
export function statusLabel(pack, status) {
  const s = (pack.statuses || []).find((x) => x.id === status);
  return s ? s.label : status;
}
export function field(pack, key) {
  return (pack.publicFields || []).find((f) => f.key === key);
}
export function fieldLabel(pack, key) {
  const f = field(pack, key);
  return f ? f.label : key;
}
export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function filterOptions(pack, items) {
  const out = {};
  for (const key of pack.filters || []) {
    const seen = [];
    for (const item of items) if (item[key] != null && !seen.includes(item[key])) seen.push(item[key]);
    out[key] = seen;
  }
  return out;
}
export function filterItems(pack, state, items) {
  const pub = publicStatuses(pack);
  return items.filter((item) => {
    if (!pub.includes(item.status)) return false;
    for (const key of pack.filters || []) {
      const sel = (state && state.filters && state.filters[key]) || "All";
      if (sel !== "All" && item[key] !== sel) return false;
    }
    return true;
  });
}
export function cardHtml(pack, item) {
  const subtitle = pack.card?.subtitleField ? item[pack.card.subtitleField] : "";
  const photos = Array.isArray(item.photos) ? item.photos.filter((p) => p && p.url) : [];
  const photo = photos[0]
    ? `<img class="catalogue-card__photo" src="${escapeHtml(photos[0].url)}" alt="${escapeHtml(photos[0].alt || item.title || "")}" loading="lazy" />`
    : "";
  return [
    `<article class="catalogue-card" data-id="${escapeHtml(item.id)}">`,
    photo,
    `  <span class="catalogue-card__badge">${escapeHtml(statusLabel(pack, item.status))}</span>`,
    `  <h3 class="catalogue-card__title">${escapeHtml(item.title)}</h3>`,
    subtitle ? `  <p class="catalogue-card__subtitle">${escapeHtml(subtitle)}</p>` : "",
    item.description ? `  <p class="catalogue-card__desc">${escapeHtml(item.description)}</p>` : "",
    `</article>`,
  ].filter(Boolean).join("\n");
}
export function filtersHtml(pack, state, items) {
  const opts = filterOptions(pack, items);
  return (pack.filters || []).map((key) => {
    const choices = opts[key] || [];
    const sel = (state && state.filters && state.filters[key]) || "All";
    const buttons = ["All", ...choices].map((c) => {
      const active = c === sel ? " active" : "";
      return `<button class="chip${active}" data-filter="${escapeHtml(key)}" data-value="${escapeHtml(c)}" aria-pressed="${c === sel}">${escapeHtml(c)}</button>`;
    }).join("");
    return `<div class="chip-row"><span class="chip-row__label">${escapeHtml(fieldLabel(pack, key))}</span>${buttons}</div>`;
  }).join("");
}

// Browser bootstrap — guarded so Node unit tests import only the pure functions above.
if (typeof document !== "undefined") {
  (async () => {
    const { db } = await import("./firebase-init.js");
    const { collection, query, where, onSnapshot, orderBy } = await import(
      "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js"
    );
    const { PACK } = await import("./pack.js");

    const grid = document.querySelector("[data-catalogue-grid]");
    const filtersEl = document.querySelector("[data-catalogue-filters]");
    const state = { items: [], filters: {} };

    function render() {
      if (filtersEl) filtersEl.innerHTML = filtersHtml(PACK, state, state.items);
      if (grid) grid.innerHTML = filterItems(PACK, state, state.items).map((it) => cardHtml(PACK, it)).join("");
      document.querySelector("[data-catalogue-loading]")?.remove();
    }

    filtersEl?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-filter]");
      if (!btn) return;
      state.filters[btn.dataset.filter] = btn.dataset.value;
      render();
    });

    const q = query(collection(db, "catalogue"), where("public", "==", true));
    onSnapshot(q, (snap) => {
      const now = Date.now();
      state.items = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((it) => {
          const until = it.visibleUntil;
          return until && typeof until.toMillis === "function" && until.toMillis() > now;
        })
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      render();
    }, () => {
      if (grid) grid.innerHTML = `<p role="alert">Could not load listings.</p>`;
      document.querySelector("[data-catalogue-loading]")?.remove();
    });
  })();
}
