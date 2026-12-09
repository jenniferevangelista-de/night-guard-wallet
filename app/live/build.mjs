// Bundles the guardian for the browser into docs/live/ng.js.   npm run live:build
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
await build({
  entryPoints: [here("./main.ts")],
  outfile: here("../../docs/live/ng.js"),
  bundle: true, format: "iife", platform: "browser", target: "es2022", minify: true, legalComments: "none",
  alias: { "node:os": here("./shims.js"), "node:path": here("./shims.js") },
  define: { "process.env": "{}", global: "globalThis" },
  inject: [here("./shims.js")],
  logLevel: "info",
});
