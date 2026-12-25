// 📍 25 Dec: the pin's colors, words and kind-of-work icon (lib/map-pins.ts).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), "../lib");
const node = createRequire(import.meta.url);
const load = (file) => { const m = { exports: {} }; new Function("module", "exports", "require", ts.transpileModule(fs.readFileSync(path.join(lib, `${file}.ts`), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText)(m, m.exports, (n) => (n.startsWith("./") ? (n.endsWith(".json") ? JSON.parse(fs.readFileSync(path.join(lib, n), "utf8")) : load(n.replace("./", ""))) : node(n))); return m.exports; };
const { pinTone, pinNumber, tradeIcon } = load("map-pins");

assert.deepEqual([31, 30, 1, 0, -7, -8].map(pinTone), ["late", "overdue", "overdue", "soon", "soon", "ok"]);
assert.deepEqual([pinNumber(169), pinNumber(0), pinNumber(-4)], [["169", "LATE"], ["DUE", "TODAY"], ["4", "LEFT"]]);
assert.match(tradeIcon(""), /^<path/, "no words from HPD: a wrench");
assert.equal(tradeIcon("Provide and install new lock set at apartment entrance door"), tradeIcon("Repair door closer"));
assert.notEqual(tradeIcon("Provide and install new lock set at apartment entrance door"), tradeIcon(""));
console.log("PASS map pin words: color by how late, LATE / LEFT / TODAY, kind-of-work icon");
