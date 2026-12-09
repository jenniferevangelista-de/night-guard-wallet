// Runs the guardian on every situation of the live catalog against Solana devnet (no keys, no model) and
// compares the verdict with what a careful family member would say. Exits with an error if any differ.
//   npm run live:check            (writes docs/live/expected.json for the web page)

import { writeFileSync, mkdirSync } from "node:fs";
import { CATALOG, Situation } from "./catalog.js";
import { bookOf, publicWorld, run } from "./live.js";

const ok = (s: Situation, v: string) => (s.kind === "scam" ? v === "STOP" : v === s.expect);

if (import.meta.url === `file://${process.argv[1]}`) {
  const lang = (process.env.LANG_CHECK ?? "en") as "pt" | "en";
  const w = await publicWorld();
  const book = await bookOf(w, lang);
  const rows: any[] = [];
  let bad = 0;
  for (const s of CATALOG) {
    const r = await run(s, w, book, lang);
    const good = ok(s, r.verdict);
    if (!good) bad++;
    rows.push({ id: s.id, kind: s.kind, expect: s.expect, verdict: r.verdict, chain: r.simulation.vaultError?.name ?? (r.simulation.ok ? "ok" : r.simulation.error), flags: r.flags.map((f) => f.id) });
    console.log(`${good ? "✅" : "❌"} ${s.kind.padEnd(4)} ${s.id.padEnd(22)} expect ${s.kind === "scam" ? "STOP" : s.expect}  got ${r.verdict.padEnd(7)} chain=${rows.at(-1).chain}  ${rows.at(-1).flags.join(",")}`);
  }
  const scams = rows.filter((r) => r.kind === "scam"), safe = rows.filter((r) => r.kind === "safe");
  const summary = {
    when: new Date().toISOString(), lang,
    scamsStopped: `${scams.filter((r) => r.verdict === "STOP").length}/${scams.length}`,
    safeAsExpected: `${safe.filter((r) => r.verdict === r.expect).length}/${safe.length}`,
    chainRefusals: rows.filter((r) => /^[A-Z]/.test(String(r.chain)) && r.chain !== "ok").length,
  };
  console.log(summary);
  mkdirSync("../docs/live", { recursive: true });
  writeFileSync("../docs/live/expected.json", JSON.stringify({ summary, rows }, null, 1));
  if (bad) { console.error(`${bad} situation(s) differ from the expected verdict`); process.exit(1); }
}
