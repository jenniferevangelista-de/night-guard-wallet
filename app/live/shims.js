// Browser stand-ins for the few Node modules the shared code imports (only used by the Node server paths).
import { Buffer } from "buffer";
globalThis.Buffer ??= Buffer;
export const homedir = () => "/";
export const join = (...p) => p.join("/");
