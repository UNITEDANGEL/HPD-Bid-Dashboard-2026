// 📲 18 Dec: the WhatsApp message the boss sends with the worker's app link (English + Spanish, no phone number in it).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLib } from "./daily-report.mjs";

const { workerAppMessage, workerAppMessageBoth } = await loadLib("worker-app-link");
const link = "https://hpd-bid-dashboard-2026.pages.dev/worker/#w=EQ15239.1a2.ABCDEFGHIJKLMNOPQRSTUV";
assert.equal(workerAppMessage(link), `Your HPD jobs app: ${link} — open it, then tap 📲 Put this app on your phone.`);
assert.equal(workerAppMessage(link, "en"), workerAppMessage(link));
assert.equal(workerAppMessage(link, "es"), `Tu app de trabajos HPD: ${link} — ábrela y toca 📲 Pon esta app en tu teléfono.`);
assert.equal(workerAppMessage(`  ${link}\n`), workerAppMessage(link), "spaces around the link are trimmed");
const both = workerAppMessageBoth(link);
assert.ok(both.startsWith(workerAppMessage(link, "en")) && both.endsWith(workerAppMessage(link, "es")), "both languages");
// The button name in the message is the one on the worker's page, in both languages.
const { makeT } = await loadLib("worker-lang");
assert.ok(workerAppMessage(link).includes(makeT("en")("📲 Put this app on your phone")));
assert.ok(workerAppMessage(link, "es").includes(makeT("es")("📲 Put this app on your phone")));
// No phone number in the code: the worker's WhatsApp number lives only on the boss's phone (hpd-worker-wa).
const src = readFileSync("lib/worker-app-link.ts", "utf8");
assert.ok(!/\d{3}\D{0,2}\d{3}\D?\d{4}/.test(src), "no phone number in lib/worker-app-link.ts");
console.log("PASS worker app link: WhatsApp message in English and Spanish, names the 📲 button, no phone number in code");
