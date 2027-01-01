// 🔒 Import this first in any script that talks to the status server: it adds the server's key to those calls (made from
// HPD_PRIVATE_DATA_KEY, or data/private/HPD_PRIVATE_DATA_KEY.txt on the office computer). Other calls are untouched.
import fs from "node:fs";
import { withStatusKey } from "../server/status-gate.mjs";
let key = process.env.HPD_PRIVATE_DATA_KEY || "";
if (!key) { try { key = fs.readFileSync(new URL("../data/private/HPD_PRIVATE_DATA_KEY.txt", import.meta.url), "utf8"); } catch { /* not on this computer */ } }
if (key.trim() && !globalThis.__hpdStatusKey) {
  globalThis.__hpdStatusKey = true;
  const plain = globalThis.fetch;
  globalThis.fetch = withStatusKey({ HPD_PRIVATE_DATA_KEY: key.replace(/^\ufeff/, "").trim(), HPD_STATUS_WORKER_URL: process.env.HPD_STATUS_WORKER_URL || process.env.HPD_STATUS_URL }, (...a) => plain(...a));
}
