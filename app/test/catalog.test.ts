// Offline checks of the live catalog: enough situations, unique names, both languages, and scams expected to STOP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, COUNTS, fresh } from "../src/catalog.js";

test("at least 50 situations, scams and safe family payments", () => {
  assert.ok(COUNTS.total >= 50, `only ${COUNTS.total}`);
  assert.ok(COUNTS.scams >= 30 && COUNTS.safe >= 15);
});
test("unique ids and both languages everywhere", () => {
  assert.equal(new Set(CATALOG.map((s) => s.id)).size, CATALOG.length);
  for (const s of CATALOG) for (const k of ["title", "channel", "from", "message"] as const) {
    assert.ok(s[k].pt.trim() && s[k].en.trim(), `${s.id}.${k}`);
  }
});
test("every scam expects STOP; safe ones expect OK or CAUTION", () => {
  for (const s of CATALOG) assert.ok(s.kind === "scam" ? s.expect === "STOP" : ["OK", "CAUTION"].includes(s.expect), s.id);
});
test("scammer wallets are fresh, distinct addresses", () => {
  const scams = CATALOG.filter((s) => s.kind === "scam").map((s) => fresh(s.id).toBase58());
  assert.equal(new Set(scams).size, scams.length);
});
