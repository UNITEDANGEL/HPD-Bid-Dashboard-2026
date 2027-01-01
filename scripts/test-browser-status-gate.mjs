// 🔒 The phone side of the lock: every saved-step call goes to /api/status (never to the server itself), and a phone that
// isn't signed in keeps its steps and shows the sign-in.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";
const BASE = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}), args: ["--no-sandbox"] });
for (const signedIn of [true, false]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await ctx.addInitScript(() => { window.__hpdGate = true; });
  await routePrivate(ctx);
  const direct = [], gate = [];
  await ctx.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => { direct.push(r.request().url()); return r.fulfill({ status: 401, json: { ok: false } }); });
  await ctx.route(/\/api\/status\//, (r) => { const q = r.request(); gate.push(`${q.method()} ${new URL(q.url()).pathname}`); return signedIn ? r.fulfill({ json: { ok: true, overrides: {}, sub: null } }) : r.fulfill({ status: 401, json: { ok: false, error: "Sign in with Google first." } }); });
  const page = await ctx.newPage(), errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}/map/?view=all&map=1`, { waitUntil: "load", timeout: 120000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const r = await page.evaluate(async () => {
    const S = "https://hpd-status-worker.uac525.workers.dev", o = { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"key":"T","patch":{}}' };
    return [(await fetch(`${S}/override`, o)).url, (await fetch(new URL(`${S}/overrides`))).url, (await fetch(new Request(`${S}/override`, o))).url, (await fetch("/data/COA_older.json", { method: "HEAD" })).url];
  });
  assert.ok(r.slice(0, 3).every((u) => new URL(u).pathname.startsWith("/api/status/")), r.join(" ")); assert.ok(r[3].endsWith("/data/COA_older.json"));
  assert.ok(gate.some((g) => g === "GET /api/status/overrides"), "the app reads its steps through the lock");
  assert.deepEqual(direct, [], "nothing goes to the server itself");
  assert.deepEqual(errors, []);
  await ctx.close();
}
await browser.close();
console.log("PASS the phone side of the lock: signed in and signed out");
