// Browser-safe core of the live catalog: the public demo family on devnet, Lucy's address book read from her vault,
// and one guardian check. Used by the web page (docs/live) and by live_check.ts.

import { PublicKey } from "@solana/web3.js";
import { DEVNET_FAMILY, PublicWorld, Situation } from "./catalog.js";
import { Book, check, Report } from "./guardian.js";
import { fetchVault } from "./vault.js";
import { makeConnection } from "./rpc.js";

export async function publicWorld(conn = makeConnection()): Promise<PublicWorld> {
  const P = (a: string) => new PublicKey(a);
  const v = await fetchVault(conn, P(DEVNET_FAMILY.vault));
  return {
    conn, elder: P(DEVNET_FAMILY.elder), vault: P(DEVNET_FAMILY.vault), ana: P(DEVNET_FAMILY.ana), pedro: P(DEVNET_FAMILY.pedro),
    anaLookalike: P(DEVNET_FAMILY.anaLookalike), pedroLookalike: P(DEVNET_FAMILY.pedroLookalike), elderNusd: P(DEVNET_FAMILY.elderNusd),
    nextRequest: v?.nextRequest ?? 0,
  };
}

export async function bookOf(w: PublicWorld, lang: "pt" | "en"): Promise<Book> {
  const v = await fetchVault(w.conn, w.vault);
  return {
    owner: w.elder.toBase58(), vault: w.vault.toBase58(), vaultBalance: v?.available ?? 0, trusted: v?.trusted ?? [],
    names: { [w.ana.toBase58()]: lang === "pt" ? "Ana (filha)" : "Ana (daughter)", [w.pedro.toBase58()]: lang === "pt" ? "Pedro (filho)" : "Pedro (son)" },
    usualPayment: 0.05e9,
  };
}

export async function run(s: Situation, w: PublicWorld, book: Book, lang: "pt" | "en"): Promise<Report> {
  const { tx } = await s.build(w);
  return check(w.conn, book, {
    tx, message: s.message[lang], link: s.link, lang, phoneMode: s.phone, useModel: false,
    sender: { known: s.senderKnown, label: s.from },
  });
}

