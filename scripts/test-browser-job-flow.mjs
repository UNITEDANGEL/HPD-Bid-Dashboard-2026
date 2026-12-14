// 🧭 The job card reacts to every move (owner, 14 Dec: "if you send a message, or we say okay let's go here, the app
// needs to react and lap that in"), at iPhone size with real jobs: a to-do job's card shows the road, ONE big next
// step and the job's story. Tap 🚗 Let's go -> "✓ Logged: 🚗 On the way" and the big button turns into 📍 I'm here;
// tap it -> 📍 Arrived is on the story and the button asks for the before photos. Nothing opens Google Maps in the test.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", permissions: ["geolocation"], geolocation: { latitude: 40.7, longitude: -73.85 } });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  await c.addInitScript(() => { if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { setTimeout(() => u.onend?.(), 30); }; });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  await page.waitForTimeout(1500);
  const ids = await page.locator('[data-hpd-smoke="fc-jobs-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-omo")));
  let JOB = "";
  for (const id of ids.slice(0, 40)) {
    if (!(await page.locator('[data-hpd-smoke="fc-jobs"]').count())) await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
    if (!(await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${id}"] button`).count())) continue;
    await page.locator(`[data-hpd-smoke="fc-jobs-row"][data-omo="${id}"] button`).first().click();
    await page.locator("#fc-job-card").waitFor({ timeout: 20000 });
    await page.waitForTimeout(400);
    if ((await page.locator('[data-hpd-smoke="jc-flow"]').getAttribute("data-step").catch(() => "")) === "go") { JOB = id; break; }
    await page.locator(".fc-job-sheet-close").click();
  }
  assert.ok(JOB, "a to-do job whose next step is 🚗 Let's go");
  const flow = page.locator('[data-hpd-smoke="jc-flow"]');
  const next = flow.locator('[data-hpd-smoke="jc-flow-next"]');
  assert.match(await next.innerText(), /Let's go/);
  assert.equal(await flow.locator(".jc-flow-road li.is-now").innerText(), "Go");
  assert.equal(await next.getAttribute("href") !== null, true, "Let's go opens directions");
  // Directions would open Google Maps in a new tab: stopped here, the tap itself still counts.
  await page.evaluate(() => document.addEventListener("click", (e) => { const a = e.target.closest?.('[data-hpd-smoke="jc-flow-next"][target="_blank"]'); if (a) e.preventDefault(); }, true));
  await next.click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-flow"]')?.getAttribute("data-step") === "arrive", null, { timeout: 10000 });
  const toast = flow.locator('[data-hpd-smoke="jc-flow-toast"]');
  await toast.waitFor({ timeout: 5000 });
  assert.match(await toast.innerText(), /Logged: 🚗 On the way/);
  assert.match(await flow.locator('[data-hpd-smoke="jc-flow-line"]').first().innerText(), /🚗\s*On the way/);
  assert.match(await next.innerText(), /I'm here/);
  assert.equal(await flow.locator(".jc-flow-road li.is-now").innerText(), "On the way");
  if (shots) await page.screenshot({ path: `${shots}/job-flow-onway.png` });
  // 📍 I'm here: Arrived goes on the story, the button moves on to the before photos.
  await next.click();
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="jc-flow"]')?.getAttribute("data-step") === "before", null, { timeout: 10000 });
  await page.waitForFunction(() => /📍\s*Arrived/.test(document.querySelector('[data-hpd-smoke="jc-flow-line"]')?.textContent || ""), null, { timeout: 15000 });
  assert.match(await next.innerText(), /Before photos/);
  assert.match(await toast.innerText(), /Logged: 📍 Arrived/);
  const rec = await page.evaluate((j) => JSON.parse(localStorage.getItem("hpd-job-workflow-overrides-v2") || "{}")[j], JOB);
  assert.ok(rec?.TravelStartedAt && rec?.FieldArrivedAt, "both saved on the job");
  assert.ok(rec.FieldVisitHistory.some((h) => /On the way/.test(h.note)) && rec.FieldVisitHistory.some((h) => /^Arrived/.test(h.note)), "both written in the job's history");
  if (shots) await page.screenshot({ path: `${shots}/job-flow-arrived.png` });
  assert.deepEqual(errors, []);
  console.log(`PASS job flow on ${JOB}: 🚗 Let's go -> ✓ Logged: On the way, button 📍 I'm here -> ✓ Logged: Arrived, button 📷 Before photos; road moves, story newest first, saved on the job`);
} finally {
  await browser.close();
}
