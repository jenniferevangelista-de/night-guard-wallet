// Browser entry of the live page: the same guardian code as the app, running in the visitor's browser against Solana devnet.
import "./shims.js";
import { CATALOG, COUNTS, DEVNET_FAMILY } from "../src/catalog.js";
import { bookOf, publicWorld, run } from "../src/live.js";
import { ruleTactics } from "../src/ai.js";
import { makeConnection } from "../src/rpc.js";
import { PROGRAM_ID } from "../src/config.js";

(globalThis as any).NG = { CATALOG, COUNTS, DEVNET_FAMILY, bookOf, publicWorld, run, ruleTactics, makeConnection, PROGRAM_ID: PROGRAM_ID.toBase58() };
