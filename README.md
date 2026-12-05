# nonprofit-site-template

Free, Spark-only website template for small nonprofits: a static storefront on Firebase
Hosting with a Firestore-driven, vertical-agnostic catalogue and a volunteer admin
dashboard. No Cloud Functions, no Storage, no payment logic — it runs on the Firebase
Spark plan so an organization can launch for free.

Derived from the CaféShop template at fork point `3e68e1b` (see `docs/00-provenance.md`).

## Verticals
- `shelter` — adoptable pets
- `pantry` — community pantry / food bank stock
- (co-op and market packs deferred)

## Status
Phase 0 scaffold. The exact Firestore rules, vertical contract, and the shelter pack
land in phases 1–2.

## Development
- Node 22.x, pnpm
- `pnpm emulators` — Firebase emulators (project `demo-nonprofit`)
- `pnpm check` — branding + license guards
- `pnpm test:unit` / `pnpm test:rules` / `pnpm test:integration`

## License
Apache-2.0. See `LICENSE`.
