import { db } from "./firebase-init.js";
import {
  collection,
  doc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/13.3.0/firebase-firestore.js";
import { bootShell, loadOps, escapeHtml } from "./site.js";
import { addItem } from "./cart.js";
import { openCartDrawer } from "./cart-ui.js";
import { flag } from "./flags.js";
import { isAcceptingOrders, formatMoney } from "./lib.js";

const state = {
  items: [],
  category: "All",
  tags: new Set(),
  site: null,
  ops: {},
  gate: { accepting: true, reason: "open" }
};

function categories() {
  // Keep the baker's menu order rather than sorting alphabetically.
  const seen = [];
  for (const item of state.items) {
    if (item.category && !seen.includes(item.category)) seen.push(item.category);
  }
  return ["All", ...seen];
}

function allTags() {
  return Array.from(
    new Set(state.items.flatMap((item) => (Array.isArray(item.tags) ? item.tags : [])))
  ).sort();
}

function visibleItems() {
  return state.items.filter((item) => {
    if (state.category !== "All" && item.category !== state.category) return false;
    const tags = Array.isArray(item.tags) ? item.tags : [];
    if (state.tags.size && !Array.from(state.tags).every((tag) => tags.includes(tag))) {
      return false;
    }
    return true;
  });
}

function renderFilters() {
  const categoryWrap = document.querySelector("[data-categories]");
  if (categoryWrap) {
    categoryWrap.innerHTML = categories()
      .map(
        (category) =>
          `<button type="button" class="chip ${
            category === state.category ? "active" : ""
          }" data-cat="${escapeHtml(category)}" aria-pressed="${
            category === state.category
          }">${escapeHtml(category)}</button>`
      )
      .join("");
    categoryWrap.onclick = (event) => {
      const button = event.target.closest("[data-cat]");
      if (!button) return;
      state.category = button.getAttribute("data-cat");
      renderFilters();
      renderMenu();
    };
  }

  const tagWrap = document.querySelector("[data-tags]");
  if (tagWrap) {
    tagWrap.innerHTML = allTags()
      .map(
        (tag) => `<label class="chip toggle"><input type="checkbox" value="${escapeHtml(
          tag
        )}" ${state.tags.has(tag) ? "checked" : ""}/> ${escapeHtml(tag)}</label>`
      )
      .join("");
    tagWrap.onchange = (event) => {
      const checkbox = event.target.closest("input[type=checkbox]");
      if (!checkbox) return;
      if (checkbox.checked) state.tags.add(checkbox.value);
      else state.tags.delete(checkbox.value);
      renderMenu();
    };
  }
}

function renderGate() {
  const notice = document.querySelector("[data-order-status]");
  if (!notice) return;
  if (!flag("enable_ordering")) {
    notice.textContent = "Online ordering is not available on this site.";
    notice.hidden = false;
    return;
  }
  if (!state.gate.accepting) {
    // Closed state is already shown by the page status line; only paused and
    // disabled states need an extra notice here.
    if (state.gate.reason === "closed") {
      notice.hidden = true;
      return;
    }
    notice.textContent = state.gate.message || "Online ordering is unavailable right now.";
    notice.hidden = false;
    return;
  }
  notice.hidden = true;
}

function injectMenuJsonLd() {
  const existing = document.head.querySelector("script#menu-structured-data");
  if (existing) existing.remove();
  if (!state.site || state.site.conceptDemo || !state.items.length) return;

  const grouped = new Map();
  for (const item of state.items) {
    const category = item.category || "Menu";
    if (!grouped.has(category)) grouped.set(category, []);
    grouped.get(category).push({
      "@type": "MenuItem",
      name: item.name,
      ...(item.description ? { description: item.description } : {}),
      offers: {
        "@type": "Offer",
        price: Number(item.price || 0).toFixed(2),
        priceCurrency: state.site.currency || "PHP",
        availability:
          item.available === false
            ? "https://schema.org/SoldOut"
            : "https://schema.org/InStock"
      }
    });
  }

  const data = {
    "@context": "https://schema.org",
    "@type": "Menu",
    name: `${state.site.name} Menu`,
    url: `${window.location.origin}/menu`,
    inLanguage: "en",
    hasMenuSection: Array.from(grouped.entries()).map(([name, items]) => ({
      "@type": "MenuSection",
      name,
      hasMenuItem: items
    }))
  };
  const script = document.createElement("script");
  script.type = "application/ld+json";
  script.id = "menu-structured-data";
  script.textContent = JSON.stringify(data);
  document.head.appendChild(script);
}

function showMenuUnavailable() {
  const grid = document.querySelector("[data-menu-grid]");
  if (grid) {
    grid.removeAttribute("aria-busy");
    grid.classList.remove("menu-grid--loading");
    grid.innerHTML =
      '<p class="empty">The menu could not load right now. Please try again, or message us on WhatsApp.</p>' +
      '<button class="btn ghost small" type="button" data-menu-retry>Try again</button>';
    grid.querySelector("[data-menu-retry]")?.addEventListener("click", () => window.location.reload());
  }
  document.querySelector("[data-menu-loading]")?.remove();
}

function renderMenu() {
  const grid = document.querySelector("[data-menu-grid]");
  if (!grid || !state.site) return;
  grid.removeAttribute("aria-busy");
  grid.classList.remove("menu-grid--loading");
  document.querySelector("[data-menu-loading]")?.remove();
  const items = visibleItems();
  if (!items.length) {
    grid.innerHTML =
      '<p class="empty">No items match those filters.</p>' +
      '<button class="btn ghost small" type="button" data-clear-filters>Clear filters</button>';
    return;
  }

  const orderingOpen = flag("enable_ordering") && state.gate.accepting;
  const renderItem = (item) => {
    const tags = (Array.isArray(item.tags) ? item.tags : [])
      .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`)
      .join("");
    const soldOut = item.available === false;
    const hasImage = Boolean(item.imageUrl);
    const action = soldOut
      ? '<span class="item-note">Sold out</span>'
      : !orderingOpen
      ? ""
      : `<button class="btn small" type="button" data-add data-id="${escapeHtml(
          item.id || ""
        )}" data-name="${escapeHtml(item.name || "")}" data-price="${Number(
          item.price || 0
        )}">Add</button>`;
    return `
      <article class="menu-item ${soldOut ? "sold-out" : ""} ${
      hasImage ? "has-image" : ""
    }">
        ${
          hasImage
            ? `<img class="menu-item__image" src="${escapeHtml(
                item.imageUrl
              )}" alt="${escapeHtml(item.name || "")}" loading="lazy" />`
            : ""
        }
        <div class="menu-item__copy">
          <div class="menu-item__head">
            <div class="menu-item__heading">
              <h3>${escapeHtml(item.name || "Menu item")}</h3>
            </div>
            <span class="price">${formatMoney(item.price, state.site)}</span>
          </div>
          <p class="desc">${escapeHtml(item.description || "")}</p>
          <div class="tags">${tags}</div>
        </div>
        <div class="menu-item__action">${action}</div>
      </article>`;
  };

  const groups = [];
  for (const item of items) {
    const category = item.category || "Menu";
    let group = groups.find((entry) => entry.category === category);
    if (!group) {
      group = { category, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }

  grid.innerHTML = groups
    .map(
      (group, index) => `
      <section class="menu-section" aria-labelledby="menu-section-${index}">
        <div class="menu-section__head">
          <h2 class="menu-section__title" id="menu-section-${index}">${escapeHtml(
            group.category
          )}</h2>
          <span class="menu-section__count">${group.items.length} ${
            group.items.length === 1 ? "item" : "items"
          }</span>
        </div>
        <div class="menu-section__items">
          ${group.items.map(renderItem).join("")}
        </div>
      </section>`
    )
    .join("");
}

export async function bootMenu() {
  const site = await bootShell();
  if (!site) {
    showMenuUnavailable();
    return;
  }
  state.site = site;

  const siteOps = await loadOps();
  state.ops = siteOps || {};
  state.gate = isAcceptingOrders(site, state.ops);
  renderGate();

  window.addEventListener("site:changed", (event) => {
    if (!event.detail) return;
    state.site = event.detail;
    state.gate = isAcceptingOrders(state.site, state.ops);
    renderGate();
    renderMenu();
  });

  window.setInterval(() => {
    const next = isAcceptingOrders(state.site, state.ops);
    if (next.accepting !== state.gate.accepting || next.reason !== state.gate.reason) {
      state.gate = next;
      renderGate();
      renderMenu();
    }
  }, 60 * 1000);

  onSnapshot(
    doc(db, "config/ops"),
    (snapshot) => {
      state.ops = snapshot.exists() ? snapshot.data() : {};
      state.gate = isAcceptingOrders(state.site, state.ops);
      renderGate();
      renderMenu();
    },
    (error) => console.warn("Could not watch config/ops", error)
  );

  onSnapshot(
    collection(db, "menu"),
    (snapshot) => {
      state.items = snapshot.docs
        .map((entry) => ({ id: entry.id, ...entry.data() }))
        .sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
      renderFilters();
      renderMenu();
      injectMenuJsonLd();
    },
    (error) => {
      console.warn("Could not load the menu", error);
      const grid = document.querySelector("[data-menu-grid]");
      if (grid) {
        grid.removeAttribute("aria-busy");
        grid.classList.remove("menu-grid--loading");
        document.querySelector("[data-menu-loading]")?.remove();
        grid.innerHTML =
          '<p class="empty">The live menu is unavailable right now. Please try again or message us on WhatsApp.</p>';
      }
    }
  );

  const grid = document.querySelector("[data-menu-grid]");
  if (grid) {
    grid.addEventListener("click", (event) => {
      if (event.target.closest("[data-clear-filters]")) {
        state.category = "All";
        state.tags.clear();
        renderFilters();
        renderMenu();
        return;
      }
      const button = event.target.closest("[data-add]");
      if (!button) return;
      addItem({
        itemId: button.getAttribute("data-id"),
        name: button.getAttribute("data-name"),
        price: Number(button.getAttribute("data-price"))
      });
      openCartDrawer();
    });
  }
}
