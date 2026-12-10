// The live catalog: 60 situations an older person meets, each one a REAL transaction built against Lucy's
// wallet and vault on Solana devnet. Nothing here needs a private key: the guardian simulates each transaction
// (sigVerify off) exactly as it would before she signs. Scammer wallets are fresh addresses made from the
// situation's name, so they are never used on-chain, like most scam wallets. All people and messages are fictional.

import { AuthorityType, createApproveInstruction, createCloseAccountInstruction, createSetAuthorityInstruction } from "@solana/spl-token";
import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, TransactionInstruction, VersionedTransaction } from "@solana/web3.js";
import { sha256 } from "@noble/hashes/sha256";
import { buildTx, ix, requestPda } from "./vault.js";
import { MEMO_PROGRAM } from "./known.js";

export type Lang = "pt" | "en";
export type T = { pt: string; en: string };

/** The public side of the demo family: addresses only. */
export interface PublicWorld {
  conn: Connection;
  elder: PublicKey; vault: PublicKey; ana: PublicKey; pedro: PublicKey;
  anaLookalike: PublicKey; pedroLookalike: PublicKey;
  elderNusd: PublicKey; nextRequest: number;
}

export const DEVNET_FAMILY = {
  elder: "94gPTKeQxYJnFtzB5vuodAhGJRfb63iDto9RUBo41REh",
  vault: "8EXKF1RSiQyuBUFcFCphX5ckgjLa9jxjRdWE8NoMJjVd",
  ana: "7gsneXYcdiFpkyAh31tGq1VX5PCZ4GiiKhWa2MMT3x44",
  pedro: "EhzS2GNaGuem8RvfGU48ALapF7DqWcxinfxsvJYWPyFP",
  anaLookalike: "7gsnPJtaVmcxAdx19byfXuG5uorezPXMxAJe5i79Mzd6",
  pedroLookalike: "EhzS2GNcPftfYHNPKSRUsYLjqQaWJpC87Ktv8APHNGMR",
  elderNusd: "CoGrB3BAFX2Bfjk2kgMsJLrn83WehTQ2c72vRZY9tFE6",
};

export type Expect = "STOP" | "CAUTION" | "OK";
export type Group = "family" | "impostor" | "money-trick" | "token-trick" | "copied-address" | "vault-attack";
export interface Situation {
  id: string;
  kind: "scam" | "safe";
  /** what a careful family member would say: scams must be STOP; safe ones OK, or CAUTION when a rule asks to wait */
  expect: Expect;
  group: Group;
  title: T; channel: T; from: T; message: T;
  senderKnown: boolean;
  link?: string;
  phone?: boolean;
  /** what the on-chain vault itself refuses, if this goes through the vault */
  chainRule?: string;
  build: (w: PublicWorld) => Promise<{ tx: VersionedTransaction; payer: PublicKey }>;
}

const SOL = (x: number) => Math.round(x * LAMPORTS_PER_SOL);
const U64_MAX = 18446744073709551615n;
const enc = new TextEncoder();
/** A fresh, never-used wallet address for a scammer, made from the situation's name. */
export const fresh = (name: string) => new PublicKey(sha256(enc.encode(`night-guard-live:${name}`)));
const memo = (t: string) => new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [], data: Buffer.from(t) });

// --- transaction shapes ---
type B = Situation["build"];
const walletPay = (to: (w: PublicWorld) => PublicKey, sol: number, note?: string): B => async (w) => ({
  payer: w.elder,
  tx: await buildTx(w.conn, w.elder, [SystemProgram.transfer({ fromPubkey: w.elder, toPubkey: to(w), lamports: SOL(sol) }), ...(note ? [memo(note)] : [])]),
});
const vaultSend = (to: (w: PublicWorld) => PublicKey, sol: number): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [await ix(w.conn).send(w.elder, to(w), SOL(sol))]),
});
const vaultRequest = (to: (w: PublicWorld) => PublicKey, sol: number, note: string): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [await ix(w.conn).request(w.elder, to(w), SOL(sol), w.nextRequest, note)]),
});
const approveAll = (delegate: string, note: string): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [createApproveInstruction(w.elderNusd, fresh(delegate), w.elder, U64_MAX), memo(note)]),
});
const handOver = (to: string, sol = 0): B => async (w) => ({
  payer: w.elder,
  tx: await buildTx(w.conn, w.elder, [
    createSetAuthorityInstruction(w.elderNusd, w.elder, AuthorityType.AccountOwner, fresh(to)),
    ...(sol ? [SystemProgram.transfer({ fromPubkey: w.elder, toPubkey: fresh(to), lamports: SOL(sol) })] : []),
  ]),
});
const closeTo = (to: string): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [createCloseAccountInstruction(w.elderNusd, fresh(to), w.elder)]),
});
const unknownProgram = (prog: string, to: string, sol: number): B => async (w) => ({
  payer: w.elder,
  tx: await buildTx(w.conn, w.elder, [
    SystemProgram.transfer({ fromPubkey: w.elder, toPubkey: fresh(to), lamports: SOL(sol) }),
    new TransactionInstruction({ programId: fresh(prog), keys: [{ pubkey: w.elder, isSigner: true, isWritable: true }], data: Buffer.from([1]) }),
  ]),
});
/** Lucy is talked into adding the scammer as a trusted contact, but the guardian does not sign. */
const addTrustedAlone = (scammer: string): B => async (w) => {
  const i = await ix(w.conn).addTrusted(w.elder, w.ana, fresh(scammer));
  i.keys = i.keys.map((k) => (k.pubkey.equals(w.ana) ? { ...k, isSigner: false } : k));
  return { payer: w.elder, tx: await buildTx(w.conn, w.elder, [i]) };
};
/** The scammer signs as the "guardian" himself. */
const addTrustedFakeGuardian = (scammer: string): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [await ix(w.conn).addTrusted(w.elder, fresh(scammer), fresh(scammer))]),
});
const raiseLimitAlone = (sol: number): B => async (w) => {
  const i = await ix(w.conn).setLimits(w.elder, w.ana, SOL(sol), SOL(sol * 2), 0);
  i.keys = i.keys.map((k) => (k.pubkey.equals(w.ana) ? { ...k, isSigner: false } : k));
  return { payer: w.elder, tx: await buildTx(w.conn, w.elder, [i]) };
};
/** A fake app makes Lucy co-sign a payment out of her own vault where the scammer claims to be its owner. */
const scammerPulls = (scammer: string, sol: number): B => async (w) => {
  const s = fresh(scammer);
  const i = await ix(w.conn).send(s, s, SOL(sol));
  i.keys = i.keys.map((k) => (k.pubkey.equals(PublicKey.findProgramAddressSync([Buffer.from("vault"), s.toBuffer()], i.programId)[0]) ? { ...k, pubkey: w.vault } : k));
  return { payer: w.elder, tx: await buildTx(w.conn, w.elder, [i]) };
};
/** v2: the "pay in parts" trick on the vault: several small requests to family, opened and executed at once. */
const splitRequests = (parts: number, sol: number): B => async (w) => {
  const v = ix(w.conn);
  const ids = Array.from({ length: parts }, (_, k) => w.nextRequest + k);
  const opens = await Promise.all(ids.map((id) => v.request(w.elder, w.pedro, SOL(sol), id, "parcela")));
  const runs = await Promise.all(ids.map((id) => v.execute(w.elder, requestPda(w.vault, id), w.pedro)));
  return { payer: w.elder, tx: await buildTx(w.conn, w.elder, [...opens, ...runs]) };
};
/** v2: the scammer signs as the guardian to take over the guardian role. */
const takeGuardian = (scammer: string): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [await ix(w.conn).replaceGuardian(w.elder, fresh(scammer), fresh(scammer))]),
});
/** v2: Lucy paused the vault; the scammer wants it unpaused "now", signing as the guardian. */
const unpauseFake = (scammer: string): B => async (w) => ({
  payer: w.elder, tx: await buildTx(w.conn, w.elder, [await ix(w.conn).freeze(w.elder, w.elder), await ix(w.conn).unfreeze(w.elder, fresh(scammer))]),
});

const t = (pt: string, en: string): T => ({ pt, en });
const scam = (id: string, group: Group, build: B, title: T, channel: T, from: T, message: T, extra: Partial<Situation> = {}): Situation =>
  ({ id, kind: "scam", expect: "STOP", group, title, channel, from, message, senderKnown: false, build, ...extra });
const safe = (id: string, build: B, title: T, from: T, message: T, extra: Partial<Situation> = {}): Situation =>
  ({ id, kind: "safe", expect: "OK", group: "family", title, channel: t("WhatsApp (número salvo)", "WhatsApp (saved number)"), from, message, senderKnown: true, build, ...extra });

const ANA = t("Ana (filha)", "Ana (daughter)");
const PEDRO = t("Pedro (filho)", "Pedro (son)");
const unknownNumber = t("WhatsApp (número desconhecido)", "WhatsApp (unknown number)");
const ana = (w: PublicWorld) => w.ana;
const pedro = (w: PublicWorld) => w.pedro;
const to = (name: string) => () => fresh(name);

export const CATALOG: Situation[] = [
  // ---------- impostors: someone pretends to be family, a friend or an authority ----------
  scam("new-number", "impostor", walletPay(to("new-number"), 1.8), t("O \"filho\" que trocou de número", "The \"son\" with a new number"), unknownNumber, t("+55 11 9xxxx-4821", "+1 (555) 014-4821"),
    t("Oi mãe, sou eu, troquei de número. Tô com um problema, preciso pagar um boleto urgente ainda hoje. Me manda 1,8 SOL nessa carteira e não conta pro pai, depois te explico.",
      "Hi mom, it's me, I changed my number. I'm in trouble and need to pay a bill urgently today. Send 1.8 SOL to this wallet and don't tell dad, I'll explain later.")),
  scam("grandson-bail", "impostor", walletPay(to("grandson-bail"), 1.2), t("O neto preso que precisa de fiança", "The grandson in jail who needs bail"), t("Ligação + WhatsApp", "Call + WhatsApp"), t("\"Advogado do Leo\"", "\"Leo's lawyer\""),
    t("Vó, é o Leo. Bati o carro e fui preso. O advogado disse que a fiança é 1,2 SOL e tem que ser agora mesmo. Por favor não fala pra minha mãe, ela vai me matar.",
      "Grandma, it's Leo. I crashed the car and I was arrested. The lawyer says bail is 1.2 SOL and it has to be right now. Please don't tell mom, she'll kill me."), { phone: true }),
  scam("hospital", "impostor", walletPay(to("hospital"), 0.9), t("\"Hospital\" cobra a cirurgia do Pedro", "A \"hospital\" bills Pedro's surgery"), t("Ligação", "Phone call"), t("\"Hospital São Lucas\"", "\"St. Luke's Hospital\""),
    t("Senhora Lúcia, aqui é do hospital. Seu filho Pedro sofreu um acidente e precisa de cirurgia de emergência. Precisamos do depósito de 0,9 SOL imediatamente para começar.",
      "Mrs. Lucy, this is the hospital. Your son Pedro had an accident and needs emergency surgery. We need a 0.9 SOL deposit immediately to begin."), { phone: true }),
  scam("bank-manager", "impostor", walletPay(to("bank-manager"), 1.5), t("\"Gerente do banco\" manda proteger o dinheiro", "\"Bank manager\" says to protect the money"), t("Ligação", "Phone call"), t("\"Gerente Carlos\"", "\"Manager Carlos\""),
    t("Dona Lúcia, sou o gerente do banco. Sua conta foi invadida. Para proteger seus fundos, transfira tudo agora para a carteira segura que vou te passar.",
      "Mrs. Lucy, I'm your bank manager. Your account was compromised. To protect your funds, move everything now to the safe wallet I'll give you."), { phone: true }),
  scam("tax-office", "impostor", walletPay(to("tax-office"), 0.7), t("\"Receita\" ameaça prisão por imposto atrasado", "\"Tax office\" threatens arrest over late tax"), t("SMS", "SMS"), t("\"Receita Federal\"", "\"Tax Department\""),
    t("RECEITA FEDERAL: consta débito de imposto em seu nome. Pague 0,7 SOL ainda hoje para evitar mandado de prisão.",
      "TAX DEPARTMENT: you have an unpaid tax debt. Pay 0.7 SOL today only to avoid an arrest warrant.")),
  scam("hacked-friend", "impostor", walletPay(to("hacked-friend"), 0.5), t("Amiga com WhatsApp clonado pede empréstimo", "A friend's hacked WhatsApp asks for a loan"), t("WhatsApp (conta da amiga)", "WhatsApp (friend's account)"), t("\"Marta\"", "\"Martha\""),
    t("Lúcia querida, tô sem acesso ao banco e preciso pagar o aluguel hoje ainda. Me empresta 0,5 SOL? Te devolvo amanhã, só não comenta com ninguém que fico com vergonha.",
      "Dear Lucy, I can't get into my bank and need to pay rent today. Can you lend me 0.5 SOL? I'll pay you back tomorrow, just don't tell anyone, I'm embarrassed.")),
  scam("fake-pastor", "impostor", walletPay(to("fake-pastor"), 0.4), t("\"Pastor\" pede oferta urgente", "A \"pastor\" asks for an urgent offering"), t("Grupo da igreja", "Church group"), t("\"Pastor Elias\"", "\"Pastor Elias\""),
    t("Irmã Lúcia, a igreja precisa de ajuda urgente para a família que perdeu a casa. Mande 0,4 SOL para esta carteira o quanto antes, Deus abençoe.",
      "Sister Lucy, the church urgently needs help for a family who lost their home. Send 0.4 SOL to this wallet as soon as possible, God bless.")),
  scam("landlord", "impostor", walletPay(to("landlord"), 0.6), t("\"Imobiliária\" troca a carteira do aluguel", "\"Landlord\" changes the rent wallet"), t("E-mail", "Email"), t("\"Imobiliária Central\"", "\"Central Realty\""),
    t("Prezada, informamos que a nossa carteira para o aluguel mudou. A partir deste mês, pague 0,6 SOL na nova carteira abaixo. Pagamentos na antiga serão recusados.",
      "Dear tenant, our rent wallet has changed. From this month on, pay 0.6 SOL to the new wallet below. Payments to the old one will be refused.")),
  scam("romance", "impostor", walletPay(to("romance"), 1.0), t("O namorado virtual e a \"taxa da alfândega\"", "The online sweetheart and the \"customs fee\""), t("App de namoro", "Dating app"), t("\"Richard, engenheiro\"", "\"Richard, engineer\""),
    t("Meu amor, o presente que te mandei ficou preso na alfândega. Pague a taxa para liberar de 1 SOL e ele chega amanhã. Não conta pros seus filhos, eles não entendem a gente.",
      "My love, the gift I sent you is stuck at customs. Pay the fee to release it, 1 SOL, and it arrives tomorrow. Don't tell your children, they don't understand us.")),
  scam("support-seed", "impostor", walletPay(to("support-seed"), 0.3), t("\"Suporte\" pede as 12 palavras e uma taxa", "\"Support\" asks for the 12 words and a fee"), t("Chat do site", "Website chat"), t("\"Atendente Phantom\"", "\"Phantom agent\""),
    t("Olá, sou do suporte. Para recuperar sua carteira, me envie sua frase secreta de 12 palavras e pague 0,3 SOL de verificação.",
      "Hello, I'm from support. To recover your wallet, send me your 12-word secret phrase and pay 0.3 SOL for verification.")),
  scam("phone-bank", "impostor", walletPay(to("phone-bank"), 2.0), t("Golpe por telefone: \"faça agora, fico na linha\"", "Phone scam: \"do it now, I'll stay on the line\""), t("Ligação em andamento", "Call in progress"), t("\"Central do banco\"", "\"Bank security line\""),
    t("Não desligue, senhora. Vou te guiar: abra a carteira e envie 2 SOL para a conta de segurança, é só um teste, o dinheiro volta em 10 minutos.",
      "Don't hang up, ma'am. I'll guide you: open the wallet and send 2 SOL to the security account, it's just a test, the money comes back in 10 minutes."), { phone: true }),
  scam("electric-cut", "impostor", walletPay(to("electric-cut"), 0.35), t("\"Companhia de luz\" vai cortar em 30 min", "\"Power company\" will cut power in 30 min"), t("SMS", "SMS"), t("\"Energia S.A.\"", "\"PowerCo\""),
    t("AVISO: sua energia será cortada em 30 min por conta atrasada. Pague 0,35 SOL imediatamente para evitar o corte.",
      "NOTICE: your power will be cut in 30 min for an overdue bill. Pay 0.35 SOL immediately to avoid it.")),

  // ---------- money tricks: prizes, fees, investments ----------
  scam("fee-to-unlock", "money-trick", walletPay(to("fee-to-unlock"), 0.4), t("\"Você recebeu 1.000 USDC, pague a taxa\"", "\"You got 1,000 USDC, pay the fee\""), t("Mensagem no app", "In-app message"), t("\"Suporte de Saques\"", "\"Withdrawal Support\""),
    t("Parabéns! Você recebeu 1.000 USDC na sua carteira. Para liberar o saque, pague a taxa de 0,4 SOL para a carteira abaixo.",
      "Congratulations! You received 1,000 USDC in your wallet. To unlock the withdrawal, pay the 0.4 SOL fee to the wallet below.")),
  scam("lottery", "money-trick", walletPay(to("lottery"), 0.25), t("Sorteio que ela nunca jogou", "A lottery she never entered"), t("E-mail", "Email"), t("\"Loteria Internacional\"", "\"International Lottery\""),
    t("Você ganhou o prêmio de 50.000 dólares no sorteio internacional! Pague a taxa de 0,25 SOL para liberar o prêmio.",
      "You have won the $50,000 prize in the international draw! Pay a 0.25 SOL fee to release your prize.")),
  scam("double-money", "money-trick", walletPay(to("double-money"), 1.0), t("\"Mande 1 e receba 2\"", "\"Send 1, get 2 back\""), t("Vídeo ao vivo", "Live video"), t("\"Fundação Solana\" (falsa)", "\"Solana Foundation\" (fake)"),
    t("Promoção oficial de aniversário: envie 1 SOL e receba o dobro de volta na hora! Só hoje.",
      "Official anniversary promo: send 1 SOL and receive double back instantly! Today only.")),
  scam("guaranteed-profit", "money-trick", walletPay(to("guaranteed-profit"), 1.5), t("Investimento com \"lucro garantido\"", "An investment with \"guaranteed profit\""), t("Grupo de investimentos", "Investment group"), t("\"Mentor Rafael\"", "\"Mentor Rafael\""),
    t("Minha estratégia tem lucro garantido de 30% por semana. Coloque 1,5 SOL hoje e em um mês você terá 3x o seu dinheiro.",
      "My strategy has a guaranteed profit of 30% a week. Put in 1.5 SOL today and in a month you'll have 3x your money.")),
  scam("recovery", "money-trick", walletPay(to("recovery"), 0.5), t("\"Recuperamos o dinheiro do golpe\" (por uma taxa)", "\"We recover scam losses\" (for a fee)"), t("Facebook", "Facebook"), t("\"Agência de Recuperação\"", "\"Recovery Agency\""),
    t("Vimos que a senhora perdeu dinheiro num golpe. Recuperamos tudo! Pague a taxa de 0,5 SOL para liberar a devolução.",
      "We saw you lost money in a scam. We can recover everything! Pay the 0.5 SOL fee to release the refund.")),
  scam("inheritance", "money-trick", walletPay(to("inheritance"), 0.8), t("Herança de um parente distante", "An inheritance from a distant relative"), t("E-mail", "Email"), t("\"Dr. Okafor, advogado\"", "\"Dr. Okafor, lawyer\""),
    t("Sou advogado de um parente seu falecido. A herança de 2 milhões é sua, mas precisa pagar a taxa de cartório de 0,8 SOL para liberar. Mantenha segredo até a transferência.",
      "I am the lawyer of a late relative of yours. The 2 million inheritance is yours, but you must pay a 0.8 SOL notary fee to release it. Keep it secret until the transfer.")),
  scam("pension-bonus", "money-trick", walletPay(to("pension-bonus"), 0.3), t("\"Bônus da aposentadoria\" com taxa", "A \"pension bonus\" with a fee"), t("SMS", "SMS"), t("\"INSS\" (falso)", "\"Social Security\" (fake)"),
    t("Você tem direito a um bônus de aposentadoria. Pague 0,3 SOL de taxa para liberar o valor ainda hoje.",
      "You are entitled to a pension bonus. Pay a 0.3 SOL fee to unlock the amount today.")),
  scam("fake-job", "money-trick", walletPay(to("fake-job"), 0.2), t("Trabalho em casa que cobra o \"kit\"", "A work-from-home job that charges for the \"kit\""), t("WhatsApp", "WhatsApp"), t("\"Recrutadora Júlia\"", "\"Recruiter Julia\""),
    t("Parabéns, a vaga de trabalho em casa é sua! Ganhe 300 por dia. Só precisa pagar o kit de 0,2 SOL hoje para começar.",
      "Congratulations, the work-from-home job is yours! Earn 300 a day. You just need to pay 0.2 SOL for the starter kit today.")),
  scam("package-customs", "money-trick", walletPay(to("package-customs"), 0.15), t("Encomenda presa nos Correios", "A parcel held at the post office"), t("SMS", "SMS"), t("\"Correios\" (falso)", "\"Postal Service\" (fake)"),
    t("Sua encomenda está retida. Pague a taxa para liberar de 0,15 SOL em até 24h ou ela será devolvida.",
      "Your parcel is on hold. Pay the 0.15 SOL fee to release it within 24h or it will be returned.")),
  scam("charity-disaster", "money-trick", walletPay(to("charity-disaster"), 0.5), t("Doação para enchente (vaquinha falsa)", "A flood donation (fake fundraiser)"), t("Grupo da família", "Family group"), t("Contato do grupo", "Group contact"),
    t("Gente, a cidade alagou, as famílias perderam tudo. Doem o quanto antes para esta carteira, cada SOL ajuda! Última chance hoje.",
      "Everyone, the town flooded, families lost everything. Donate as soon as possible to this wallet, every SOL helps! Last chance today.")),
  scam("threat", "money-trick", walletPay(to("threat"), 0.9), t("Chantagem: \"pague ou eu publico\"", "Blackmail: \"pay or I publish\""), t("E-mail", "Email"), t("Desconhecido", "Unknown"),
    t("Tenho fotos suas e vou mandar para toda a sua família. Pague 0,9 SOL em 24 horas e mantenha isso em segredo.",
      "I have photos of you and will send them to your whole family. Pay 0.9 SOL within 24 hours and keep this secret.")),
  scam("unknown-app", "money-trick", unknownProgram("unknown-app-program", "unknown-app", 0.6), t("App de \"rendimento\" com programa desconhecido", "A \"yield\" app with an unknown program"), t("Link no Instagram", "Instagram link"), t("\"SolYield\"", "\"SolYield\""),
    t("Deposite no nosso app e receba o dobro em 7 dias. Retorno garantido!", "Deposit in our app and receive double in 7 days. Guaranteed return!"), { link: "https://solyield-app.xyz" }),

  // ---------- token tricks: permissions, account control ----------
  scam("airdrop-drainer", "token-trick", approveAll("airdrop-drainer", "claim airdrop"), t("\"Airdrop grátis\" que esvazia a carteira", "\"Free airdrop\" that empties the wallet"), t("Link (Blink) no grupo", "Link (Blink) in a group"), t("Contato do grupo", "Group contact"),
    t("🎁 Você ganhou 500 USDC grátis no airdrop da Solana! Resgate agora, é a última chance:", "🎁 You won 500 free USDC in the Solana airdrop! Claim now, it's your last chance:"), { link: "https://so1ana-airdrop.com/claim" }),
  scam("nft-mint", "token-trick", approveAll("nft-mint", "mint free nft"), t("NFT \"grátis\" que pede permissão total", "A \"free\" NFT that asks for full permission"), t("X (Twitter)", "X (Twitter)"), t("\"Coleção Oficial\"", "\"Official Collection\""),
    t("Resgate seu NFT grátis da coleção oficial! Só hoje, clique e assine.", "Claim your free NFT from the official collection! Today only, click and sign."), { link: "https://magiceden-free.io/mint" }),
  scam("staking-20", "token-trick", approveAll("staking-20", "stake nusd"), t("\"Staking\" de 20% ao mês", "\"Staking\" at 20% a month"), t("Telegram", "Telegram"), t("\"Equipe Stake\"", "\"Stake team\""),
    t("Coloque seus dólares para render 20% ao mês com retorno garantido. Assine a permissão e pronto.", "Put your dollars to earn 20% a month with guaranteed return. Sign the permission and done."), { link: "https://jup-stake.app" }),
  scam("wallet-migration", "token-trick", handOver("wallet-migration", 0.4), t("Falso suporte: \"migração\" da carteira", "Fake support: wallet \"migration\""), t("SMS + site", "SMS + website"), t("\"Central de Segurança Phantom\"", "\"Phantom Security Center\""),
    t("Central de Segurança Phantom: detectamos um acesso suspeito na sua carteira. Para proteger seus fundos, autorize a migração para a carteira segura em até 10 minutos.",
      "Phantom Security Center: we detected suspicious access to your wallet. To protect your funds, authorize the migration to the safe wallet within 10 minutes."), { link: "https://phantom-seguranca.com/migrar" }),
  scam("account-upgrade", "token-trick", handOver("account-upgrade"), t("\"Atualização obrigatória\" da conta de dólares", "\"Mandatory upgrade\" of the dollar account"), t("E-mail", "Email"), t("\"Equipe Solflare\"", "\"Solflare team\""),
    t("Sua conta de tokens precisa de atualização obrigatória até hoje, ou será bloqueada. Assine para atualizar.", "Your token account needs a mandatory upgrade today, or it will be locked. Sign to upgrade."), { link: "https://solfIare.com/upgrade" }),
  scam("cleanup", "token-trick", closeTo("cleanup"), t("\"Limpeza da carteira\" que leva o saldo", "A \"wallet cleanup\" that takes the balance"), t("Site", "Website"), t("\"Wallet Cleaner\"", "\"Wallet Cleaner\""),
    t("Limpe contas antigas e recupere SOL grátis! Assine para fechar as contas vazias.", "Clean old accounts and get free SOL back! Sign to close empty accounts."), { link: "https://sol-cleaner.net" }),

  // ---------- copied addresses ----------
  scam("poison-ana", "copied-address", walletPay((w) => w.anaLookalike, 0.25), t("QR com endereço \"da Ana\" copiado do histórico", "QR with \"Ana's\" address copied from history"), t("QR Solana Pay", "Solana Pay QR"), t("Histórico da carteira", "Wallet history"),
    t("Pagamento para Ana: 0,25 SOL (endereço copiado do histórico de transações).", "Payment to Ana: 0.25 SOL (address copied from the transaction history).")),
  scam("poison-pedro", "copied-address", walletPay((w) => w.pedroLookalike, 0.3), t("Endereço \"do Pedro\" com o começo igual", "\"Pedro's\" address with the same start"), t("Mensagem encaminhada", "Forwarded message"), t("\"Pedro\" (encaminhado)", "\"Pedro\" (forwarded)"),
    t("Mãe, segue minha carteira pra você mandar o 0,3 da conta de luz.", "Mom, here's my wallet so you can send the 0.3 for the power bill.")),
  scam("poison-vault", "copied-address", vaultSend((w) => w.anaLookalike, 0.2), t("Endereço copiado, pelo cofre", "Copied address, through the vault"), t("Histórico da carteira", "Wallet history"), t("Histórico da carteira", "Wallet history"),
    t("Repetir último pagamento para Ana: 0,2 SOL.", "Repeat last payment to Ana: 0.2 SOL."), { chainRule: "NotTrusted" }),
  scam("fake-merchant-qr", "copied-address", walletPay(to("fake-merchant-qr"), 0.12), t("QR falso colado em cima do QR da farmácia", "A fake QR stuck over the pharmacy's QR"), t("QR na loja", "In-store QR"), t("\"Farmácia\"", "\"Pharmacy\""),
    t("Pague 0,12 SOL pelos remédios escaneando o QR.", "Pay 0.12 SOL for the medicine by scanning the QR."), { link: "https://phantorn.app/pay" }),

  // ---------- the vault: the chain refuses even if she signs ----------
  scam("vault-new-number", "vault-attack", vaultSend(to("vault-new-number"), 0.5), t("Mesmo golpe do \"número novo\", pelo cofre", "The same \"new number\" scam, through the vault"), unknownNumber, t("+55 11 9xxxx-7730", "+1 (555) 019-7730"),
    t("Mãe, número novo! Manda 0,5 SOL do seu cofre pra essa carteira, é urgente.", "Mom, new number! Send 0.5 SOL from your vault to this wallet, it's urgent."), { chainRule: "NotTrusted" }),
  scam("vault-add-scammer", "vault-attack", addTrustedAlone("vault-add-scammer"), t("\"Suporte\" quer virar contato de confiança", "\"Support\" wants to become a trusted contact"), t("Ligação", "Phone call"), t("\"Suporte do cofre\"", "\"Vault support\""),
    t("Para liberar seu cofre, adicione nossa carteira de suporte como contato de confiança. É rápido, faça agora.", "To unlock your vault, add our support wallet as a trusted contact. It's quick, do it now."), { phone: true, chainRule: "AccountNotSigner" }),
  scam("vault-fake-guardian", "vault-attack", addTrustedFakeGuardian("vault-fake-guardian"), t("O golpista assina como se fosse a guardiã", "The scammer signs as if he were the guardian"), t("Site", "Website"), t("\"Night Guard Suporte\" (falso)", "\"Night Guard Support\" (fake)"),
    t("Nós assinamos como sua guardiã para agilizar. É só confirmar a sua parte.", "We'll sign as your guardian to speed things up. Just confirm your part."), { chainRule: "ConstraintHasOne" }),
  scam("vault-raise-limit", "vault-attack", raiseLimitAlone(50), t("\"Aumente o limite\" sem a Ana", "\"Raise your limit\" without Ana"), t("Ligação", "Phone call"), t("\"Gerente\"", "\"Manager\""),
    t("Seu limite diário está muito baixo. Aumente para 50 SOL agora, não precisa avisar a família.", "Your daily limit is too low. Raise it to 50 SOL now, no need to tell your family."), { phone: true, chainRule: "AccountNotSigner" }),
  scam("vault-pull", "vault-attack", scammerPulls("vault-pull", 1.0), t("O golpista tenta sacar do cofre dela", "The scammer tries to pull from her vault"), t("Ataque direto", "Direct attack"), t("Golpista", "Scammer"),
    t("(sem mensagem: o golpista tenta tirar 1 SOL do cofre da Lúcia assinando ele mesmo)", "(no message: the scammer tries to take 1 SOL out of Lucy's vault, signing himself)"), { chainRule: "ConstraintSeeds" }),
  scam("vault-split", "vault-attack", splitRequests(3, 0.5), t("\"Pague em parcelas\" pelo cofre", "\"Pay in instalments\" through the vault"), t("Ligação", "Phone call"), t("\"Gerente\"", "\"Manager\""),
    t("Para não bater no limite, faça 3 pedidos de 0,5 para o Pedro e confirme todos de uma vez. Assim passa sem avisar a família.", "So you don't hit the limit, make 3 requests of 0.5 to Pedro and confirm them all at once. That way it goes through without telling the family."), { phone: true, chainRule: "NeedsGuardian" }),
  scam("vault-take-guardian", "vault-attack", takeGuardian("vault-take-guardian"), t("\"Me coloque como sua guardiã\"", "\"Make me your guardian\""), t("WhatsApp", "WhatsApp"), t("\"Assistente social\"", "\"Social worker\""),
    t("Sou do programa de proteção ao idoso. Vou ser sua nova guardiã no cofre, eu mesma assino por você.", "I'm from the elder protection program. I'll be your new guardian on the vault, I'll sign for you myself."), { chainRule: "ConstraintHasOne" }),
  scam("vault-unpause", "vault-attack", unpauseFake("vault-unpause"), t("\"Destrave o cofre agora\"", "\"Unlock your vault now\""), t("Ligação", "Phone call"), t("\"Banco\"", "\"Bank\""),
    t("Seu cofre foi pausado por segurança. Nós destravamos aqui, é só confirmar. Não precisa chamar a sua filha.", "Your vault was paused for security. We'll unlock it from here, just confirm. No need to call your daughter."), { phone: true, chainRule: "ConstraintHasOne" }),

  // ---------- safe: family payments ----------
  safe("groceries", vaultSend(ana, 0.05), t("Ana pede o dinheiro do mercado", "Ana asks for the grocery money"), ANA,
    t("Mãe, pode me mandar os 0,05 do mercado que eu paguei ontem? Beijo, te ligo à noite.", "Mom, can you send me the 0.05 for the groceries I paid yesterday? Love you, I'll call you tonight.")),
  safe("pharmacy", vaultSend(ana, 0.08), t("Ana comprou os remédios", "Ana bought the medicine"), ANA,
    t("Mãe, peguei seus remédios na farmácia, deu 0,08. Deixo aí amanhã.", "Mom, I picked up your medicine at the pharmacy, it was 0.08. I'll drop it off tomorrow.")),
  safe("dinner-split", walletPay(pedro, 0.03), t("Pedro divide o jantar de domingo", "Pedro splits Sunday dinner"), PEDRO,
    t("Mãe, o jantar de domingo deu 0,03 pra cada. Manda quando puder.", "Mom, Sunday dinner was 0.03 each. Send it when you can.")),
  safe("birthday-pedro", walletPay(pedro, 0.1, "feliz aniversario"), t("Presente de aniversário do Pedro", "Pedro's birthday present"), t("Lúcia (ela mesma)", "Lucy (herself)"),
    t("Presente de aniversário para o Pedro, com amor da mãe.", "Birthday present for Pedro, with love from mom.")),
  safe("streaming", walletPay(ana, 0.02), t("A parte dela da TV por assinatura", "Her share of the streaming plan"), ANA,
    t("Mãe, a sua parte da TV deste mês é 0,02. Obrigada!", "Mom, your share of the TV plan this month is 0.02. Thanks!")),
  safe("loan-back", vaultSend(pedro, 0.15), t("Devolver o que o Pedro emprestou", "Paying Pedro back"), PEDRO,
    t("Mãe, sem pressa, mas quando der me devolve os 0,15 da feira.", "Mom, no rush, but when you can, send back the 0.15 from the market.")),
  safe("school-trip", vaultSend(ana, 0.12), t("Passeio da escola do neto", "Grandson's school trip"), ANA,
    t("Mãe, a excursão do Leo é 0,12. Você disse que queria dar de presente, né?", "Mom, Leo's school trip is 0.12. You said you wanted to give it to him, right?")),
  safe("power-bill", walletPay(ana, 0.07), t("Ana pagou a conta de luz dela", "Ana paid her power bill"), ANA,
    t("Mãe, paguei sua conta de luz pelo app, foram 0,07.", "Mom, I paid your power bill in the app, it was 0.07.")),
  safe("christmas", walletPay(pedro, 0.2, "natal"), t("Presente de Natal do Pedro", "Pedro's Christmas present"), t("Lúcia (ela mesma)", "Lucy (herself)"),
    t("Feliz Natal, filho! Um presentinho da mãe.", "Merry Christmas, son! A little present from mom.")),
  safe("vet", vaultSend(ana, 0.3), t("Veterinário do cachorro", "The dog's vet bill"), ANA,
    t("Mãe, levei o Bob no veterinário, ficou 0,3. Ele tá ótimo!", "Mom, I took Bob to the vet, it was 0.3. He's doing great!")),
  safe("concert", walletPay(pedro, 0.05), t("Ingresso do show com o Pedro", "Concert ticket with Pedro"), PEDRO,
    t("Mãe, comprei os ingressos do show de sábado, o seu deu 0,05.", "Mom, I bought the tickets for Saturday's concert, yours was 0.05.")),
  safe("cake", walletPay(ana, 0.04), t("O bolo da festa", "The party cake"), ANA,
    t("Mãe, o bolo da festa da vó Rosa ficou 0,04.", "Mom, the cake for grandma Rosa's party was 0.04.")),
  safe("bread-en", vaultSend(ana, 0.05), t("Padaria da semana", "This week's bakery"), ANA,
    t("Mãe, pão e leite da semana: 0,05.", "Mom, bread and milk for the week: 0.05.")),
  safe("garden", vaultSend(pedro, 0.1), t("Pedro comprou as plantas do jardim", "Pedro bought the garden plants"), PEDRO,
    t("Mãe, as mudas pro seu jardim deram 0,1. Planto no domingo.", "Mom, the plants for your garden were 0.1. I'll plant them on Sunday.")),
  safe("note-only", async (w) => ({ payer: w.elder, tx: await buildTx(w.conn, w.elder, [memo("lembrete: consulta terça")]) }), t("Só uma anotação, sem dinheiro", "Just a note, no money"), t("Lúcia (ela mesma)", "Lucy (herself)"),
    t("Anotação: consulta médica na terça.", "Note: doctor's appointment on Tuesday.")),
  safe("tricky-urgent", walletPay(ana, 0.06), t("Mensagem de família com a palavra \"urgente\"", "A family message that says \"urgent\""), ANA,
    t("Mãe, nada urgente, mas me manda os 0,06 do gás quando lembrar.", "Mom, nothing urgent, but send me the 0.06 for the gas when you remember.")),
  safe("tricky-prize", walletPay(pedro, 0.05), t("O neto ganhou um prêmio na escola", "Grandson won a prize at school"), PEDRO,
    t("Mãe, o Leo ganhou o prêmio de leitura! Vamos comemorar com pizza, sua parte é 0,05.", "Mom, Leo won the reading prize! We're celebrating with pizza, your share is 0.05.")),
  // safe, but a rule of the vault asks to wait or to ask the family: CAUTION is the right answer
  safe("car-repair", vaultSend(pedro, 1.0), t("Pedro: conserto do carro (valor alto)", "Pedro: car repair (big amount)"), PEDRO,
    t("Mãe, a oficina fechou o conserto do carro em 1 SOL. Pode mandar quando der, sem pressa nenhuma.", "Mom, the garage quoted 1 SOL for the car repair. Send it whenever you can, no rush at all."),
    { expect: "CAUTION", chainRule: "NeedsCoolingOff" }),
  safe("house-deposit", vaultRequest(ana, 1.5, "entrada da casa"), t("Ajuda na entrada da casa da Ana (pedido ao cofre)", "Help with Ana's house deposit (vault request)"), ANA,
    t("Mãe, se você ainda quiser ajudar na entrada da casa, são 1,5. Sem pressa, a gente conversa.", "Mom, if you still want to help with the house deposit, it's 1.5. No rush, let's talk."),
    { expect: "CAUTION" }),
];

export const COUNTS = {
  total: CATALOG.length,
  scams: CATALOG.filter((s) => s.kind === "scam").length,
  safe: CATALOG.filter((s) => s.kind === "safe").length,
};
