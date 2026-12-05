import test from "node:test";
import assert from "node:assert/strict";
import serverLib from "../../functions/lib.js";
import * as browserLib from "../../public/js/lib.js";

test("phone normalization matches client and server", () => {
  const inputs = [
    "+63 (915) 629-8991",
    "09156298991",
    "639156298991",
    "  "
  ];
  for (const input of inputs) {
    assert.equal(serverLib.normalizePhone(input), browserLib.normalizePhone(input));
  }
  assert.equal(serverLib.normalizePhone("+63 915 629 8991"), "639156298991");
});

test("roundMoney avoids float drift", () => {
  assert.equal(serverLib.roundMoney(0.1 + 0.2), 0.3);
  assert.equal(serverLib.roundMoney(120.005), 120.01);
  assert.equal(serverLib.roundMoney("90"), 90);
  assert.equal(serverLib.roundMoney("not-a-number"), 0);
});

test("parseClock validates and hashes are stable", () => {
  assert.equal(serverLib.parseClock("07:30"), 450);
  assert.equal(serverLib.parseClock("24:00"), null);
  assert.equal(serverLib.parseClock("7:5"), null);
  assert.equal(serverLib.hashIp("203.0.113.4").length, 16);
  assert.equal(serverLib.hashIp("203.0.113.4"), serverLib.hashIp("203.0.113.4"));
  assert.notEqual(serverLib.hashIp("203.0.113.4"), serverLib.hashIp("203.0.113.5"));
});

test("resolveRecipient: demo builds never return the visitor address", () => {
  assert.equal(
    serverLib.resolveRecipient({
      conceptDemo: true,
      customerEmail: "visitor@example.com",
      demoTo: "demo@savvyworker.com"
    }),
    "demo@savvyworker.com"
  );
});

test("resolveRecipient: demo without DEMO_RECEIPT_TO throws", () => {
  assert.throws(
    () =>
      serverLib.resolveRecipient({
        conceptDemo: true,
        customerEmail: "visitor@example.com",
        demoTo: ""
      }),
    /DEMO_RECEIPT_TO/
  );
});

test("resolveRecipient: production uses the customer address, or null", () => {
  assert.equal(
    serverLib.resolveRecipient({
      conceptDemo: false,
      customerEmail: " customer@example.com ",
      demoTo: "demo@savvyworker.com"
    }),
    "customer@example.com"
  );
  assert.equal(
    serverLib.resolveRecipient({ conceptDemo: false, customerEmail: "", demoTo: "" }),
    null
  );
});

test("isWithinWindow respects the rolling window", () => {
  const now = 10_000_000;
  const limit = { max: 6, windowMs: 1000 };
  assert.equal(serverLib.isWithinWindow({ windowStart: now - 500 }, limit, now), true);
  assert.equal(serverLib.isWithinWindow({ windowStart: now - 1500 }, limit, now), false);
  assert.equal(serverLib.isWithinWindow(null, limit, now), false);
});
