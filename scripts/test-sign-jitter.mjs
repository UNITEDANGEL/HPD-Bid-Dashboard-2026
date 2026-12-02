// ✍️ Signature placement a little different per job (lib/sign-jitter.ts): small (±6 pt, ±3 pt, ±2.5°, 92-106%), the
// same each time a job's copy is made again, different between jobs and between the affidavit and the invoice.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const src = fs.readFileSync(new URL("../lib/sign-jitter.ts", import.meta.url), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const m = { exports: {} };
new Function("module", "exports", "require", js)(m, m.exports, createRequire(import.meta.url));
const { signJitter } = m.exports;
const jobs = ["ER05228", "ER04312", "EQ15239", "ER00460", "EQ30935", "ER01919", "ER07717", "EP27382"];
const all = jobs.flatMap((j) => [signJitter(j, "affidavit"), signJitter(j, "invoice"), signJitter(j, "notary")]);
for (const j of all) {
  assert.ok(Math.abs(j.dx) <= 8 && Math.abs(j.dy) <= 4 && Math.abs(j.rotate) <= 3.5 && j.scale >= 0.9 && j.scale <= 1.08 && Math.abs(j.skew) <= 4 && j.stretch >= 0.92 && j.stretch <= 1.08, JSON.stringify(j));
}
// 2 Dec: the notary's signature moves too, and not in step with the owner's on the same job.
assert.notDeepEqual(signJitter("ER05228", "notary"), signJitter("ER05228", "affidavit"), "notary differs from owner");
assert.match(fs.readFileSync(new URL("../app/paperwork/page.tsx", import.meta.url), "utf8"), /signJitter\([^)]*"notary"\)/, "notary signature uses its own jitter");
assert.deepEqual(signJitter("ER05228", "invoice"), signJitter("er05228", "invoice"), "same job, same copy");
assert.equal(new Set(all.map((j) => JSON.stringify(j))).size, all.length, "every page different");
console.log(`PASS signature placement: small and different on every job / page, the same when a copy is made again (e.g. ER05228 invoice ${JSON.stringify(signJitter("ER05228", "invoice"))})`);
