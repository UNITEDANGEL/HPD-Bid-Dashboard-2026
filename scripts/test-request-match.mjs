// 🧠 Know every task (owner, 15 Dec: "if something duplicate comes up, say we're already doing this ... I need to know
// exactly what's going on with each task"): lib/request-match.ts finds a repeated request and says each task's state.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hpd-match-"));
const out = path.join(dir, "request-match.mjs");
fs.writeFileSync(out, ts.transpileModule(fs.readFileSync("lib/request-match.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText);
const { findSameRequest, taskLine, taskTitle } = await import(pathToFileURL(out).href);

const now = Date.parse("2026-12-15T15:00:00Z");
const ago = (min) => new Date(now - min * 60000).toISOString();
const tasks = [
  { id: "a", at: ago(30), text: "(from the chat) Make the bell bigger on the map", status: "Working on it", workingAt: ago(2), steps: [{ text: "Find the bell", done: true }, { text: "Make it 44 px", done: false }], updates: [], now: { at: ago(2), text: "Making the bell 44 px" } },
  { id: "b", at: ago(600), text: "Change the job card colors to light", status: "Done", workingAt: "", steps: [], updates: [{ at: ago(500), text: "done" }], now: null },
  { id: "c", at: ago(60), text: "Add a parking button", status: "Waiting for you", workingAt: "", steps: [], updates: [], now: null },
  { id: "d", at: ago(90), text: "Show the worker's hours on Friday", status: "Sent", workingAt: "", steps: [], updates: [], now: null },
  { id: "old", at: ago(30 * 1440), text: "Make the search box bigger", status: "Done", workingAt: "", steps: [], updates: [{ at: ago(30 * 1440), text: "done" }], now: null },
];
assert.equal(findSameRequest("can you make the bell bigger", tasks, now)?.task.id, "a", "same thing in other words");
assert.equal(findSameRequest("Bell on the map bigger please", tasks, now)?.task.id, "a");
assert.equal(findSameRequest("job card colors light", tasks, now)?.task.id, "b", "done today still counts");
assert.equal(findSameRequest("make the search box bigger", tasks, now), null, "done a month ago: a new request");
assert.equal(findSameRequest("send the invoice for ER08795", tasks, now), null, "different thing");
assert.equal(findSameRequest("bigger", tasks, now), null, "one word is not enough");
assert.equal(taskTitle("(from the chat) Make it"), "Make it");
assert.deepEqual(taskLine(tasks[0], now), { icon: "🔨", tone: "work", line: "Doing now · step 2 of 2: Making the bell 44 px" });
assert.equal(taskLine(tasks[1], now).tone, "done");
assert.match(taskLine(tasks[1], now).line, /^Done today /);
assert.deepEqual(taskLine(tasks[2], now), { icon: "❓", tone: "ask", line: "Waiting for your answer" });
assert.match(taskLine(tasks[3], now).line, /^In line · sent today /);
assert.match(taskLine({ ...tasks[0], workingAt: ago(120) }, now).line, /^Paused · 1 of 2 steps done; next: Make it 44 px$/);
console.log("request match test passed");
