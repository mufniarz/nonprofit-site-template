import { loadSiteConfig } from "./site.js";
import { buildRestaurantJsonLd } from "./lib.js";

const PAGE_COPY = {
  index: {
    title: (site) => `${site.name} — ${site.tagline || "Coffee and pastries"}`,
    description: (site) => site.description || site.tagline || ""
  },
  menu: {
    title: (site) => `Menu — ${site.name}`,
    description: (site) =>
      `Espresso, brewed coffee, pastries, and more at ${site.name}. Browse the full menu with prices.`
  },
  order: {
    title: (site) => `Order for pickup — ${site.name}`,
    description: (site) => `Order for pickup at ${site.name}. Pay in store.`
  },
  contact: {
    title: (site) => `Contact — ${site.name}`,
    description: (site) => `Questions, wholesale, or events? Contact ${site.name}.`
  },
  concept: {
    title: (site) => `About this demo — ${site.name}`,
    description: (site) => `A demo cafe website by Savvy Worker. ${site.name} is a sample shop.`
  }
};

function upsertMeta(attribute, key, content) {
  if (!content) return;
  let element = document.head.querySelector(`meta[${attribute}="${key}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute("content", content);
}

function upsertLink(rel, href) {
  if (!href) return;
  let element = document.head.querySelector(`link[rel="${rel}"]`);
  if (!element) {
    element = document.createElement("link");
    element.setAttribute("rel", rel);
    document.head.appendChild(element);
  }
  element.setAttribute("href", href);
}

export async function injectSeo(page = "index") {
  const site = await loadSiteConfig();
  if (!site) return;

  const copy = PAGE_COPY[page] || PAGE_COPY.index;
  const title = copy.title(site);
  const description = copy.description(site);
  const canonicalPath = window.location.pathname.replace(/\.html$/, "").replace(/\/index$/, "/");
  const canonical = `${window.location.origin}${canonicalPath === "/index" ? "/" : canonicalPath}`;

  document.title = title;
  upsertMeta("name", "description", description);
  upsertLink("canonical", canonical);

  upsertMeta("property", "og:title", title);
  upsertMeta("property", "og:description", description);
  upsertMeta("property", "og:type", "website");
  upsertMeta("property", "og:site_name", site.name);
  upsertMeta("property", "og:url", canonical);
  upsertMeta("name", "twitter:card", "summary");
  upsertMeta("name", "twitter:title", title);
  upsertMeta("name", "twitter:description", description);

  // The concept site is noindexed statically; do not emit structured data for
  // an unaffiliated business. Production clients get the Restaurant/Bakery JSON-LD.
  if (site.conceptDemo) return;

  const data = buildRestaurantJsonLd(site, {
    origin: window.location.origin,
    menuUrl: `${window.location.origin}/menu`
  });
  if (!data) return;

  const existing = document.head.querySelector("script#site-structured-data");
  if (existing) existing.remove();
  const script = document.createElement("script");
  script.type = "application/ld+json";
  script.id = "site-structured-data";
  script.textContent = JSON.stringify(data);
  document.head.appendChild(script);
}
