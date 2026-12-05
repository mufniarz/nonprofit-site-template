# Third-party licenses

## Fonts
Fraunces and Inter are used under the SIL Open Font License 1.1. See
`public/fonts/OFL.txt` (self-hosted; no runtime Google Fonts requests).

## Node dependencies
Dependencies are checked against an allowlist — MIT, MIT-0, Apache-2.0,
BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, BlueOak-1.0.0, OFL-1.1, CC0-1.0 — by
`scripts/check-licenses.mjs`. The authoritative inventory is each package's
`package.json` plus the committed `pnpm-lock.yaml`.
