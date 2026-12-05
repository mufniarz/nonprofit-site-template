# Contributing

1. Vertical packs are data, not code: add a `verticals/<name>/` pack; do not add
   per-vertical branches to the renderer.
2. Run `pnpm check && pnpm test:unit && pnpm test:rules` before submitting.
3. Never merge café branding — `pnpm check:branding` fails CI on it.
