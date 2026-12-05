import test from "node:test";
import assert from "node:assert/strict";
import serverLib from "../../functions/lib.js";
import * as browserLib from "../../public/js/lib.js";

const ALL_OPEN = {
  mon: { open: "07:30", close: "18:30" },
  tue: { open: "07:30", close: "18:30" },
  wed: { open: "07:30", close: "18:30" },
  thu: { open: "07:30", close: "18:30" },
  fri: { open: "07:30", close: "18:30" },
  sat: { open: "07:30", close: "18:30" },
  sun: { open: "07:30", close: "18:30" }
};

const at = (iso) => new Date(iso);

const CASES = [
  ["open during day", ALL_OPEN, "2026-11-16T10:00:00+08:00", true],
  ["before open", ALL_OPEN, "2026-11-16T07:00:00+08:00", false],
  ["at open", ALL_OPEN, "2026-11-16T07:30:00+08:00", true],
  ["before close", ALL_OPEN, "2026-11-16T18:29:00+08:00", true],
  ["at close", ALL_OPEN, "2026-11-16T18:30:00+08:00", false],
  ["closed day", { mon: { closed: true } }, "2026-11-16T10:00:00+08:00", false],
  ["overnight evening", { mon: { open: "22:00", close: "02:00" } }, "2026-11-16T23:00:00+08:00", true],
  ["overnight early next day", { mon: { open: "22:00", close: "02:00" } }, "2026-11-17T01:00:00+08:00", true],
  ["overnight after", { mon: { open: "22:00", close: "02:00" } }, "2026-11-16T03:00:00+08:00", false],
  ["overnight after a closed previous day", { sun: { closed: true }, mon: { open: "22:00", close: "02:00" } }, "2026-11-16T01:00:00+08:00", false],
  ["overnight after previous overnight", { sun: { open: "22:00", close: "02:00" }, mon: { closed: true } }, "2026-11-16T01:00:00+08:00", true],
  ["all day equal", { mon: { open: "00:00", close: "00:00" } }, "2026-11-16T03:00:00+08:00", true],
  ["invalid hours", { mon: { open: "25:00", close: "26:00" } }, "2026-11-16T10:00:00+08:00", false]
];

for (const [name, hours, iso, expected] of CASES) {
  test(`server isOpenNow: ${name}`, () => {
    assert.equal(serverLib.isOpenNow(hours, "Asia/Manila", at(iso)), expected);
  });
  test(`browser isOpenNow: ${name}`, () => {
    assert.equal(browserLib.isOpenNow(hours, "Asia/Manila", at(iso)), expected);
  });
}

test("isOpenNow fails closed on missing/invalid data", () => {
  assert.equal(serverLib.isOpenNow(null, "Asia/Manila", new Date()), false);
  assert.equal(serverLib.isOpenNow({}, "Asia/Manila", new Date()), false);
  assert.equal(browserLib.isOpenNow(null, "Asia/Manila", new Date()), false);
});

test("timezones are respected", () => {
  const now = at("2026-01-15T23:00:00Z");
  const hours = { thu: { open: "12:00", close: "19:00" } };
  // 23:00 UTC = 07:00 Friday in Manila (closed before 12:00) and 18:00 Thursday in New York (open).
  assert.equal(serverLib.isOpenNow(hours, "Asia/Manila", now), false);
  assert.equal(serverLib.isOpenNow(hours, "America/New_York", now), true);
});

test("pause beats forceOpen; forceOpen ignores hours", () => {
  const site = { hours: { mon: { closed: true } }, timezone: "Asia/Manila" };
  const now = at("2026-11-16T10:00:00+08:00");
  assert.equal(
    serverLib.isAcceptingOrders(site, { pauseOrders: true, forceOpen: true }, now).reason,
    "paused"
  );
  assert.equal(
    serverLib.isAcceptingOrders(site, { forceOpen: true }, now).reason,
    "force-open"
  );
  assert.equal(serverLib.isAcceptingOrders(site, {}, now).accepting, false);
  assert.equal(serverLib.isAcceptingOrders(site, {}, now).reason, "closed");
});

test("temporary closure beats hours and forceOpen", () => {
  const now = at("2026-11-16T10:00:00+08:00");
  const site = {
    hours: { mon: { open: "08:00", close: "18:00" } },
    timezone: "Asia/Manila",
    temporaryClosure: { active: true, reason: "Holiday", until: "" }
  };
  for (const lib of [serverLib, browserLib]) {
    assert.equal(lib.isTemporarilyClosed(site, now), true);
    const gate = lib.isAcceptingOrders(site, { forceOpen: true }, now);
    assert.equal(gate.accepting, false);
    assert.equal(gate.reason, "closure");
    assert.match(gate.message, /Holiday/);
  }
});

test("expired temporary closure returns to normal hours", () => {
  const now = at("2026-11-16T10:00:00+08:00");
  const site = {
    hours: { mon: { open: "08:00", close: "18:00" } },
    timezone: "Asia/Manila",
    temporaryClosure: {
      active: true,
      reason: "Holiday",
      until: "2026-11-16T09:00:00+08:00"
    }
  };
  for (const lib of [serverLib, browserLib]) {
    assert.equal(lib.isTemporarilyClosed(site, now), false);
    assert.equal(lib.isAcceptingOrders(site, {}, now).accepting, true);
  }
});

test("order transitions are explicit", () => {
  assert.equal(serverLib.isValidOrderTransition("pending", "preparing"), true);
  assert.equal(serverLib.isValidOrderTransition("pending", "completed"), true);
  assert.equal(serverLib.isValidOrderTransition("preparing", "ready"), true);
  assert.equal(serverLib.isValidOrderTransition("preparing", "completed"), true);
  assert.equal(serverLib.isValidOrderTransition("ready", "completed"), true);
  assert.equal(serverLib.isValidOrderTransition("pending", "cancelled"), true);
  assert.equal(serverLib.isValidOrderTransition("preparing", "cancelled"), true);
  assert.equal(serverLib.isValidOrderTransition("completed", "cancelled"), false);
  assert.equal(serverLib.isValidOrderTransition("cancelled", "pending"), false);
  assert.equal(serverLib.isValidOrderTransition("pending", "ready"), false);
  assert.equal(serverLib.isValidOrderTransition("completed", "preparing"), false);
});
