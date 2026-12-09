// The vault's promise, checked against the real compiled program on a local Solana (LiteSVM):
// "Scammers can fool Lucy. They can't move her savings."
// One test per scam move and per rule boundary. Each "refused" test names the exact on-chain error.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Keypair } from "@solana/web3.js";
import { DAY, HAVE_PROGRAM, must, requestPda, SOL, World } from "./svm.js";

const opts = { skip: HAVE_PROGRAM ? false : "build the program first: cargo-build-sbf (target/deploy/guardian_vault.so)" };

describe("opening the vault", opts, () => {
  it("opens with a guardian and keeps the money until the rules say so", async () => {
    const w = await new World().ready();
    const v = w.vaultState();
    assert.equal(v.guardian.toBase58(), w.ana.publicKey.toBase58());
    assert.equal(v.trusted.length, 2);
    assert.equal(v.frozen, false);
    assert.equal(Number(v.opened_at), w.now());
  });
  it("refuses Lucy as her own guardian", async () => {
    const w = new World();
    assert.equal(w.run([await w.init(w.lucy, w.lucy.publicKey)], [w.lucy]).error, "GuardianIsOwner");
  });
  it("refuses a negative cooling-off", async () => {
    const w = new World();
    assert.equal(w.run([await w.init(w.lucy, w.ana.publicKey, SOL, SOL, -1)], [w.lucy]).error, "BadSettings");
  });
});

describe("everyday payments", opts, () => {
  it("pays a trusted contact at once, under the daily limit", async () => {
    const w = await new World().ready();
    const before = w.balance(w.pedro.publicKey);
    must(w.run([await w.send(w.pedro.publicKey, 0.2 * SOL)], [w.lucy]));
    assert.equal(w.balance(w.pedro.publicKey) - before, 0.2 * SOL);
  });
  it("scam: pay the scammer straight from the vault → NotTrusted", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.send(w.scammer.publicKey, 0.1 * SOL)], [w.lucy]).error, "NotTrusted");
  });
  it("boundary: exactly the daily limit goes out, one lamport more does not", async () => {
    const w = await new World().ready();
    must(w.run([await w.send(w.pedro.publicKey, 0.6 * SOL)], [w.lucy]));
    assert.equal(w.run([await w.send(w.pedro.publicKey, 1)], [w.lucy]).error, "OverDailyLimit");
  });
  it("scam: 'pay in small parts' still hits the daily limit", async () => {
    const w = await new World().ready();
    for (let i = 0; i < 3; i++) must(w.run([await w.send(w.ana.publicKey, 0.2 * SOL)], [w.lucy]));
    assert.equal(w.run([await w.send(w.ana.publicKey, 0.01 * SOL)], [w.lucy]).error, "OverDailyLimit");
  });
  it("the limit starts again the next day", async () => {
    const w = await new World().ready();
    must(w.run([await w.send(w.pedro.publicKey, 0.6 * SOL)], [w.lucy]));
    w.wait(DAY);
    must(w.run([await w.send(w.pedro.publicKey, 0.6 * SOL)], [w.lucy]));
  });
  it("boundary: a big amount, even to family, can't skip the cooling-off → NeedsCoolingOff", async () => {
    const w = await new World().ready();
    must(w.run([await w.setLimits(5 * SOL, 1 * SOL, 60)], [w.lucy, w.ana]));
    assert.equal(w.run([await w.send(w.pedro.publicKey, 1 * SOL)], [w.lucy]).error, "NeedsCoolingOff");
    must(w.run([await w.send(w.pedro.publicKey, 1 * SOL - 1)], [w.lucy]));
  });
  it("refuses a zero payment → ZeroAmount", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.send(w.pedro.publicKey, 0)], [w.lucy]).error, "ZeroAmount");
  });
  it("scam: the scammer signs as the owner of Lucy's vault → ConstraintSeeds", async () => {
    const w = await new World().ready();
    const o = w.run([await w.send(w.scammer.publicKey, 0.1 * SOL, w.scammer.publicKey)], [w.scammer]);
    assert.equal(o.error, "ConstraintSeeds");
  });
});

describe("trusted contacts and limits need two signatures", opts, () => {
  it("scam: 'add my wallet as a contact' with a fake guardian → ConstraintHasOne", async () => {
    const w = await new World().ready();
    const o = w.run([await w.addTrusted(w.scammer.publicKey, w.lucy.publicKey, w.scammer.publicKey)], [w.lucy, w.scammer]);
    assert.equal(o.error, "ConstraintHasOne");
    assert.equal(w.vaultState().trusted.length, 2);
  });
  it("scam: 'raise your limit' with a fake guardian → ConstraintHasOne", async () => {
    const w = await new World().ready();
    const o = w.run([await w.setLimits(100 * SOL, 100 * SOL, 0, w.lucy.publicKey, w.scammer.publicKey)], [w.lucy, w.scammer]);
    assert.equal(o.error, "ConstraintHasOne");
  });
  it("refuses the same contact twice → AlreadyTrusted", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.addTrusted(w.pedro.publicKey)], [w.lucy, w.ana]).error, "AlreadyTrusted");
  });
  it("boundary: at most 8 trusted contacts → TooManyContacts", async () => {
    const w = await new World().ready();
    for (let i = 0; i < 6; i++) must(w.run([await w.addTrusted(Keypair.generate().publicKey)], [w.lucy, w.ana]));
    assert.equal(w.run([await w.addTrusted(Keypair.generate().publicKey)], [w.lucy, w.ana]).error, "TooManyContacts");
  });
  it("refuses the vault itself as a contact → BadSettings", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.addTrusted(w.vault)], [w.lucy, w.ana]).error, "BadSettings");
  });
  it("Lucy or Ana alone can remove a contact; the scammer can't → NotAllowed", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.removeTrusted(w.pedro.publicKey, w.scammer.publicKey)], [w.scammer]).error, "NotAllowed");
    must(w.run([await w.removeTrusted(w.pedro.publicKey, w.ana.publicKey)], [w.ana]));
    assert.equal(w.run([await w.removeTrusted(w.pedro.publicKey, w.lucy.publicKey)], [w.lucy]).error, "NotTrusted");
  });
});

describe("requests, the guardian and the cooling-off", opts, () => {
  it("scam: a request to a new wallet can't go out without Ana → NeedsGuardian", async () => {
    const w = await new World().ready();
    const req = await w.open(w.scammer.publicKey, 0.1 * SOL);
    assert.equal(w.requestState(req).needs_guardian, true);
    assert.equal(w.run([await w.execute(req, w.scammer.publicKey)], [w.lucy]).error, "NeedsGuardian");
  });
  it("Ana says no: the money stays → Rejected, and her no is final → NotPending", async () => {
    const w = await new World().ready();
    const req = await w.open(w.scammer.publicKey, 0.5 * SOL);
    must(w.run([await w.decide(req, false)], [w.ana]));
    assert.equal(w.run([await w.execute(req, w.scammer.publicKey)], [w.lucy]).error, "Rejected");
    assert.equal(w.run([await w.decide(req, true)], [w.ana]).error, "NotPending");
  });
  it("scam: the scammer approves his own request as 'guardian' → ConstraintHasOne", async () => {
    const w = await new World().ready();
    const req = await w.open(w.scammer.publicKey, 0.5 * SOL);
    assert.equal(w.run([await w.decide(req, true, w.scammer.publicKey)], [w.scammer]).error, "ConstraintHasOne");
  });
  it("Ana says yes to a new wallet: it goes out, without using up Lucy's daily limit", async () => {
    const w = await new World().ready();
    const plumber = Keypair.generate().publicKey;
    const req = await w.open(plumber, 0.5 * SOL);
    must(w.run([await w.decide(req, true)], [w.ana]));
    must(w.run([await w.execute(req, plumber)], [w.lucy]));
    assert.equal(w.balance(plumber), 0.5 * SOL);
    assert.equal(Number(w.vaultState().spent_today), 0);
    assert.equal(w.requestState(req), null, "the request is closed");
  });
  it("boundary: a big amount waits the cooling-off to the second → StillCoolingOff", async () => {
    const w = await new World().ready();
    must(w.run([await w.setLimits(5 * SOL, 1 * SOL, 60)], [w.lucy, w.ana]));
    const req = await w.open(w.pedro.publicKey, 1 * SOL);
    assert.equal(w.requestState(req).needs_guardian, false);
    w.wait(59);
    assert.equal(w.run([await w.execute(req, w.pedro.publicKey)], [w.lucy]).error, "StillCoolingOff");
    w.wait(1);
    must(w.run([await w.execute(req, w.pedro.publicKey)], [w.lucy]));
  });
  it("scam: swap the destination after Ana approved → WrongDestination", async () => {
    const w = await new World().ready();
    const req = await w.open(w.pedro.publicKey, 0.8 * SOL);
    must(w.run([await w.decide(req, true)], [w.ana]));
    assert.equal(w.run([await w.execute(req, w.scammer.publicKey)], [w.lucy]).error, "WrongDestination");
  });
  it("v2 fix — scam: many small requests opened at once can't add up past the daily limit → NeedsGuardian", async () => {
    // In v1 each request was checked only when it was opened, so ten requests of 0.5 opened on the same
    // morning could all go out without the guardian. Now the limit is checked again when the money moves.
    const w = await new World().ready();
    const reqs = [];
    for (let i = 0; i < 3; i++) reqs.push(await w.open(w.pedro.publicKey, 0.5 * SOL));
    for (const r of reqs) assert.equal(w.requestState(r).needs_guardian, false);
    must(w.run([await w.execute(reqs[0], w.pedro.publicKey)], [w.lucy]));
    assert.equal(w.run([await w.execute(reqs[1], w.pedro.publicKey)], [w.lucy]).error, "NeedsGuardian");
    assert.equal(w.run([await w.execute(reqs[2], w.pedro.publicKey)], [w.lucy]).error, "NeedsGuardian");
  });
  it("refuses more than the vault holds → NotEnoughMoney (the vault keeps its rent)", async () => {
    const w = await new World().ready();
    const req = await w.open(w.ana.publicKey, 3 * SOL + 1);
    must(w.run([await w.decide(req, true)], [w.ana]));
    w.wait(60);
    assert.equal(w.run([await w.execute(req, w.ana.publicKey)], [w.lucy]).error, "NotEnoughMoney");
  });
  it("Lucy or Ana can cancel a request; the scammer can't → NotAllowed", async () => {
    const w = await new World().ready();
    const req = await w.open(w.scammer.publicKey, 0.2 * SOL);
    assert.equal(w.run([await w.cancel(req, w.scammer.publicKey)], [w.scammer]).error, "NotAllowed");
    must(w.run([await w.cancel(req, w.ana.publicKey)], [w.ana]));
    assert.equal(w.requestState(req), null);
  });
});

describe("v2: the pause button", opts, () => {
  it("Ana freezes alone; nothing leaves, not even to family → Frozen", async () => {
    const w = await new World().ready();
    const req = await w.open(w.pedro.publicKey, 0.1 * SOL);
    must(w.run([await w.freeze(w.ana.publicKey)], [w.ana]));
    assert.equal(w.run([await w.send(w.pedro.publicKey, 0.1 * SOL)], [w.lucy]).error, "Frozen");
    assert.equal(w.run([await w.execute(req, w.pedro.publicKey)], [w.lucy]).error, "Frozen");
  });
  it("scam: 'unfreeze it now' with a fake guardian → ConstraintHasOne; both together unfreeze", async () => {
    const w = await new World().ready();
    must(w.run([await w.freeze(w.lucy.publicKey)], [w.lucy]));
    assert.equal(w.run([await w.unfreeze(w.lucy.publicKey, w.scammer.publicKey)], [w.lucy, w.scammer]).error, "ConstraintHasOne");
    must(w.run([await w.unfreeze()], [w.lucy, w.ana]));
    must(w.run([await w.send(w.pedro.publicKey, 0.1 * SOL)], [w.lucy]));
  });
  it("the scammer can't press the pause button on someone else's vault → NotAllowed", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.freeze(w.scammer.publicKey)], [w.scammer]).error, "NotAllowed");
  });
});

describe("v2: handing over the guardian role", opts, () => {
  it("Lucy and Ana together name Pedro as the new guardian", async () => {
    const w = await new World().ready();
    must(w.run([await w.replaceGuardian(w.pedro.publicKey)], [w.lucy, w.ana]));
    assert.equal(w.vaultState().guardian.toBase58(), w.pedro.publicKey.toBase58());
    const req = await w.open(w.scammer.publicKey, 0.1 * SOL);
    assert.equal(w.run([await w.decide(req, true)], [w.ana]).error, "ConstraintHasOne", "Ana is no longer the guardian");
  });
  it("scam: 'make me your guardian' with a fake guardian signature → ConstraintHasOne", async () => {
    const w = await new World().ready();
    const o = w.run([await w.replaceGuardian(w.scammer.publicKey, w.lucy.publicKey, w.scammer.publicKey)], [w.lucy, w.scammer]);
    assert.equal(o.error, "ConstraintHasOne");
  });
  it("refuses Lucy as her own guardian → GuardianIsOwner", async () => {
    const w = await new World().ready();
    assert.equal(w.run([await w.replaceGuardian(w.lucy.publicKey)], [w.lucy, w.ana]).error, "GuardianIsOwner");
  });
});

describe("the community scam list", opts, () => {
  /** Lucy's vault, a week old, after Ana refused a request to the scammer. */
  async function refused(): Promise<{ w: World; proof: ReturnType<typeof requestPda> }> {
    const w = await new World().ready();
    w.wait(7 * DAY);
    const proof = await w.open(w.scammer.publicKey, 0.5 * SOL);
    must(w.run([await w.decide(proof, false)], [w.ana]));
    return { w, proof };
  }
  it("Ana reports the scammer she refused; the family counts once", async () => {
    const { w, proof } = await refused();
    must(w.run([await w.report(w.scammer.publicKey, proof)], [w.ana]));
    assert.equal(w.reportState(w.scammer.publicKey).reports, 1);
    assert.equal(w.run([await w.report(w.scammer.publicKey, proof)], [w.ana]).error, "already in use");
  });
  it("she can take her report back (a mistake)", async () => {
    const { w, proof } = await refused();
    must(w.run([await w.report(w.scammer.publicKey, proof)], [w.ana]));
    must(w.run([await w.withdrawReport(w.scammer.publicKey)], [w.ana]));
    assert.equal(w.reportState(w.scammer.publicKey).reports, 0);
  });
  it("no proof, no report: a request still pending → NoProof", async () => {
    const w = await new World().ready();
    w.wait(7 * DAY);
    const pending = await w.open(w.pedro.publicKey, 0.1 * SOL);
    assert.equal(w.run([await w.report(Keypair.generate().publicKey, pending)], [w.ana]).error, "NoProof");
  });
  it("can't report a trusted contact (a family fight is not a scam) → BadSettings", async () => {
    const { w, proof } = await refused();
    assert.equal(w.run([await w.report(w.pedro.publicKey, proof)], [w.ana]).error, "BadSettings");
  });
  it("v2 fix — scam: a throwaway 'family' opened today can't flood the list → VaultTooNew", async () => {
    // The scammer opens a fake vault with a friend as 'guardian', makes a request to an honest shop,
    // refuses it and reports the shop. In v1 that was free and instant; now it needs a week and real savings.
    const w = new World();
    const friend = Keypair.generate();
    w.svm.airdrop(friend.publicKey, BigInt(2 * SOL));
    const shop = Keypair.generate().publicKey;
    const fake = new World();
    void fake;
    const sv = (await import("./svm.js")).vaultPda(w.scammer.publicKey);
    must(w.run([await w.init(w.scammer, friend.publicKey), await w.deposit(1 * SOL, w.scammer, sv)], [w.scammer]));
    const id = w.nextId(sv);
    must(w.run([await w.request(shop, 0.1 * SOL, id, w.scammer.publicKey, sv)], [w.scammer]));
    must(w.run([await w.decide(requestPda(sv, id), false, friend.publicKey, sv)], [friend]));
    const o = w.run([await w.report(shop, requestPda(sv, id), friend.publicKey, sv)], [friend]);
    assert.equal(o.error, "VaultTooNew");
  });
  it("v2 fix — a week-old vault with no savings can't report either → NotARealFamily", async () => {
    const w = new World();
    const friend = Keypair.generate();
    w.svm.airdrop(friend.publicKey, BigInt(2 * SOL));
    const shop = Keypair.generate().publicKey;
    const sv = (await import("./svm.js")).vaultPda(w.scammer.publicKey);
    must(w.run([await w.init(w.scammer, friend.publicKey)], [w.scammer]));
    w.wait(7 * DAY);
    const id = w.nextId(sv);
    must(w.run([await w.request(shop, 0.1 * SOL, id, w.scammer.publicKey, sv)], [w.scammer]));
    must(w.run([await w.decide(requestPda(sv, id), false, friend.publicKey, sv)], [friend]));
    assert.equal(w.run([await w.report(shop, requestPda(sv, id), friend.publicKey, sv)], [friend]).error, "NotARealFamily");
  });
  it("boundary: a vault 1 second short of a week → VaultTooNew; at a week → reported", async () => {
    const w = await new World().ready();
    w.wait(7 * DAY - 2);
    const proof = await w.open(w.scammer.publicKey, 0.5 * SOL);
    must(w.run([await w.decide(proof, false)], [w.ana]));
    w.setTime(Number(w.vaultState().opened_at) + 7 * DAY - 1);
    assert.equal(w.run([await w.report(w.scammer.publicKey, proof)], [w.ana]).error, "VaultTooNew");
    w.wait(1);
    must(w.run([await w.report(w.scammer.publicKey, proof)], [w.ana]));
  });
  it("scam: report with someone else's refused request as proof → NoProof", async () => {
    const { w, proof } = await refused();
    const bob = Keypair.generate();
    const bobGuardian = Keypair.generate();
    w.svm.airdrop(bob.publicKey, BigInt(3 * SOL));
    w.svm.airdrop(bobGuardian.publicKey, BigInt(1 * SOL));
    const bv = (await import("./svm.js")).vaultPda(bob.publicKey);
    must(w.run([await w.init(bob, bobGuardian.publicKey), await w.deposit(1 * SOL, bob, bv)], [bob]));
    w.wait(7 * DAY);
    assert.equal(w.run([await w.report(w.scammer.publicKey, proof, bobGuardian.publicKey, bv)], [bobGuardian]).error, "NoProof");
  });
});
