// Per-clone tier defaults. Used by the emulator (Remote Config has no emulator)
// and as the fallback when the production Remote Config fetch fails.
// Tier 1 (Storefront): all false.
// Tier 2 (Order Stream): ordering and loyalty are true; loyalty includes
//   manual walk-in stamps, redemption, and the admin lookup.
// Tier 3 (Growth): adds calendar and wholesale.
// Concept demo: both ordering and loyalty are shown.
export const defaultFlags = {
  enable_ordering: true,
  enable_loyalty: true,
  enable_employee_calendar: false,
  enable_wholesale_form: false
};
