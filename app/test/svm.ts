// A tiny Solana inside the test: LiteSVM runs the real compiled program (target/deploy/guardian_vault.so),
// so every test below is the chain itself saying yes or no, not a mock.

import { BN, BorshCoder, Idl } from "@coral-xyz/anchor";
import { Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { Clock, FailedTransactionMetadata, LiteSVM } from "litesvm";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IDL, PROGRAM_ID } from "../src/config.js";
import { markPda, programFor, requestPda, scamPda, vaultPda } from "../src/vault.js";

const here = dirname(fileURLToPath(import.meta.url));
export const SO_PATH = process.env.NGW_SO ?? join(here, "..", "..", "target", "deploy", "guardian_vault.so");
export const HAVE_PROGRAM = existsSync(SO_PATH);

export const SOL = LAMPORTS_PER_SOL;
export const DAY = 86_400;
const program = programFor({} as any);
const m: any = program.methods;
const coder = new BorshCoder(IDL as Idl);

export interface Outcome { ok: boolean; error?: string; logs: string[] }

/** One family on a fresh local chain: Lucy (owner), Ana (guardian), Pedro (trusted), and a scammer. */
export class World {
  svm = new LiteSVM();
  lucy = Keypair.generate();
  ana = Keypair.generate();
  pedro = Keypair.generate();
  scammer = Keypair.generate();
  vault = vaultPda(this.lucy.publicKey);

  constructor() {
    this.svm.addProgramFromFile(PROGRAM_ID, SO_PATH);
    for (const k of [this.lucy, this.ana, this.pedro, this.scammer]) this.svm.airdrop(k.publicKey, BigInt(20 * SOL));
    this.setTime(1_800_000_000);
  }

  now(): number { return Number(this.svm.getClock().unixTimestamp); }
  setTime(t: number) {
    const c = this.svm.getClock();
    this.svm.setClock(new Clock(c.slot + 1n, c.epochStartTimestamp, c.epoch, c.leaderScheduleEpoch, BigInt(t)));
  }
  wait(secs: number) { this.setTime(this.now() + secs); }
  balance(k: PublicKey): number { return Number(this.svm.getBalance(k) ?? 0n); }

  /** Sends one transaction; the first signer pays the fee. */
  run(ixs: TransactionInstruction[], signers: Keypair[]): Outcome {
    this.svm.expireBlockhash();
    const tx = new Transaction();
    tx.recentBlockhash = this.svm.latestBlockhash();
    tx.feePayer = signers[0].publicKey;
    tx.add(...ixs);
    tx.sign(...signers);
    const res = this.svm.sendTransaction(tx);
    if (res instanceof FailedTransactionMetadata) {
      const logs = res.meta().logs();
      const anchor = logs.join("\n").match(/Error Code: (\w+)/);
      const custom = logs.join("\n").match(/(already in use|insufficient (funds|lamports)|missing required signature)/i);
      return { ok: false, error: anchor?.[1] ?? custom?.[1] ?? String(res.err()), logs };
    }
    return { ok: true, logs: res.logs() };
  }

  // ---------- instruction builders (accounts named as in the program) ----------
  async init(owner = this.lucy, guardian = this.ana.publicKey, daily = 0.6 * SOL, large = 1 * SOL, cooling = 60) {
    return m.initialize(guardian, new BN(daily), new BN(large), new BN(cooling))
      .accounts({ owner: owner.publicKey, vault: vaultPda(owner.publicKey), systemProgram: SystemProgram.programId }).instruction();
  }
  async deposit(amount: number, payer = this.lucy, vault = this.vault) {
    return m.deposit(new BN(amount)).accounts({ payer: payer.publicKey, vault, systemProgram: SystemProgram.programId }).instruction();
  }
  async addTrusted(contact: PublicKey, owner = this.lucy.publicKey, guardian = this.ana.publicKey, vault = this.vault) {
    return m.addTrusted(contact).accounts({ owner, guardian, vault }).instruction();
  }
  async removeTrusted(contact: PublicKey, signer: PublicKey, vault = this.vault) {
    return m.removeTrusted(contact).accounts({ signer, vault }).instruction();
  }
  async setLimits(daily: number, large: number, cooling: number, owner = this.lucy.publicKey, guardian = this.ana.publicKey, vault = this.vault) {
    return m.setLimits(new BN(daily), new BN(large), new BN(cooling)).accounts({ owner, guardian, vault }).instruction();
  }
  async send(to: PublicKey, amount: number, owner = this.lucy.publicKey, vault = this.vault) {
    return m.send(new BN(amount)).accounts({ owner, vault, to }).instruction();
  }
  nextId(vault = this.vault): number {
    const acc = this.svm.getAccount(vault);
    if (!acc) return 0;
    const v: any = coder.accounts.decode("Vault", Buffer.from(acc.data));
    return Number(v.next_request);
  }
  vaultState(vault = this.vault): any {
    const acc = this.svm.getAccount(vault);
    return acc ? coder.accounts.decode("Vault", Buffer.from(acc.data)) : null;
  }
  requestState(req: PublicKey): any {
    const acc = this.svm.getAccount(req);
    return acc && acc.lamports > 0 ? coder.accounts.decode("TransferRequest", Buffer.from(acc.data)) : null;
  }
  reportState(address: PublicKey): any {
    const acc = this.svm.getAccount(scamPda(address));
    return acc && acc.lamports > 0 ? coder.accounts.decode("ScamReport", Buffer.from(acc.data)) : null;
  }
  async request(to: PublicKey, amount: number, id = this.nextId(), owner = this.lucy.publicKey, vault = this.vault) {
    return m.request(new BN(amount), Array(32).fill(0))
      .accounts({ owner, vault, req: requestPda(vault, id), to, systemProgram: SystemProgram.programId }).instruction();
  }
  async decide(req: PublicKey, approve: boolean, guardian = this.ana.publicKey, vault = this.vault) {
    return m.guardianDecide(approve).accounts({ guardian, vault, req }).instruction();
  }
  async execute(req: PublicKey, to: PublicKey, owner = this.lucy.publicKey, vault = this.vault) {
    return m.execute().accounts({ owner, vault, req, to }).instruction();
  }
  async cancel(req: PublicKey, signer: PublicKey, vault = this.vault, rentTo = this.lucy.publicKey) {
    return m.cancel().accounts({ signer, rentTo, vault, req }).instruction();
  }
  async report(address: PublicKey, proof: PublicKey, guardian = this.ana.publicKey, vault = this.vault, reason = 1) {
    return m.reportScam(address, reason).accounts({
      guardian, vault, proof, report: scamPda(address), mark: markPda(vault, address), systemProgram: SystemProgram.programId,
    }).instruction();
  }
  async withdrawReport(address: PublicKey, guardian = this.ana.publicKey, vault = this.vault) {
    return m.withdrawReport(address).accounts({ guardian, vault, report: scamPda(address), mark: markPda(vault, address) }).instruction();
  }
  async freeze(signer: PublicKey, vault = this.vault) {
    return m.freeze().accounts({ signer, vault }).instruction();
  }
  async unfreeze(owner = this.lucy.publicKey, guardian = this.ana.publicKey, vault = this.vault) {
    return m.unfreeze().accounts({ owner, guardian, vault }).instruction();
  }
  async replaceGuardian(newGuardian: PublicKey, owner = this.lucy.publicKey, guardian = this.ana.publicKey, vault = this.vault) {
    return m.replaceGuardian(newGuardian).accounts({ owner, guardian, vault }).instruction();
  }

  /** Lucy's vault, open, with 3 SOL in it and Ana + Pedro trusted (daily 0.6, large 1, cooling-off 60 s). */
  async ready(): Promise<this> {
    must(this.run([await this.init(), await this.deposit(3 * SOL)], [this.lucy]));
    must(this.run([await this.addTrusted(this.ana.publicKey), await this.addTrusted(this.pedro.publicKey)], [this.lucy, this.ana]));
    return this;
  }
  /** Opens a request and returns its address. */
  async open(to: PublicKey, amount: number): Promise<PublicKey> {
    const id = this.nextId();
    must(this.run([await this.request(to, amount, id)], [this.lucy]));
    return requestPda(this.vault, id);
  }
}

export function must(o: Outcome): Outcome {
  if (!o.ok) throw new Error(`expected success, got ${o.error}\n${o.logs.join("\n")}`);
  return o;
}

export { requestPda, scamPda, markPda, vaultPda };
