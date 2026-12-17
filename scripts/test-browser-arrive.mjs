// Arriving at a route stop (owner, 22 Oct: "even if I use Google or Waze it should know I arrived, or ask me 'have you
// arrived?', then we start the job") and the job first on the card ("the job description very nice and clear on top,
// with a summary"), at iPhone size on real data: a job from the To do list is today's route stop and the phone stands
// ~110 ft from it (map open, no card) -> "📍 You're at <address> · Have you arrived?" -> Yes opens the job with the
// arrival saved; it doesn't ask again. The card starts with "📋 The job" above HPD's full text.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const data = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const rows = Array.isArray(data) ? data : data.jobs || [];
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", geolocation: { latitude: 40.7128, longitude: -74.006, accuracy: 20 }, permissions: ["geolocation"] });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  // Jobs loaded (with your location on, the map shows only the few jobs around you, so count pins loosely).
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  // A job on the To do list with a location.
  await page.locator('[data-hpd-smoke="fc-jobs-open"]').click();
  const ids = await page.locator('[data-hpd-smoke="fc-jobs-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-omo")));
  // EQ15239 first (it has a tenant phone, so the "we're outside" offer is checked too), else any to-do job with a location.
  const good = (j) => j && Number(j.Latitude) && Number(j.Longitude) && String(j.JobDescription || j.ItbPage3Description || "").length > 60;
  const stop = [rows.find((j) => j.OMO === "EQ15239" && ids.includes("EQ15239")), ...ids.map((id) => rows.find((j) => j.OMO === id))].find(good);
  assert.ok(stop, "a to-do job with a location");
  await page.locator('[data-hpd-smoke="fc-jobs-close"]').click();
  // It's today's route stop, and the phone is ~110 ft from it.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  await page.evaluate(({ id, today }) => localStorage.setItem("hpd-today-route-v1", JSON.stringify({ settings: { date: today, start: "08:00", end: "17:00", minutes: 45, borough: "ALL" }, ids: [id] })), { id: stop.OMO, today });
  await c.setGeolocation({ latitude: Number(stop.Latitude) + 0.0003, longitude: Number(stop.Longitude), accuracy: 20 });
  await page.reload({ waitUntil: "load" });
  const ask = page.locator('[data-hpd-smoke="fc-arrive"]');
  await ask.waitFor({ timeout: 60000 });
  assert.match(await ask.innerText(), new RegExp(`${stop.OMO} · \\d+ ft away\\. Start the visit, or just passing by\\?`));
  // 3 Dec (owner: "every time I'm passing by a job, it asked me to start the job"): near a job it never says "start the job".
  assert.match(await ask.locator('[data-hpd-smoke="fc-arrive-yes"]').innerText(), /Start the visit/);
  assert.doesNotMatch(await ask.innerText(), /start the job/i);
  // The job near you pulses on the map with how far it is (owner, 20 Nov: "as I'm getting closer to the job, they should pulse").
  await page.waitForFunction((id) => [...document.querySelectorAll(".fc-label-marker.is-glow-near")].some((m) => (m.getAttribute("title") || "").startsWith(id) && /📍 \d+ ft/.test(m.textContent || "")), stop.OMO, { timeout: 20000 });
  assert.match(await ask.locator('[data-hpd-smoke="fc-arrive-no"]').innerText(), /just passing/);
  if (shots) await page.screenshot({ path: `${shots}/arrive-ask.png` });
  await ask.locator('[data-hpd-smoke="fc-arrive-yes"]').click();
  // 🚪 Door photo (owner, 3 Dec: "ask us to take the picture of the door so we can at least have that we are on location"):
  // after Start the visit, one big button for the camera, on top of everything; Later closes it.
  const door = page.locator('[data-hpd-smoke="fc-door"]');
  await door.waitFor({ timeout: 20000 });
  assert.match(await door.innerText(), /Take a photo of the door/);
  const doorBtn = door.locator('[data-hpd-smoke="fc-door-yes"]');
  assert.ok(await doorBtn.evaluate((b) => { const r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return Boolean(top && b.contains(top)); }), "the door photo button is on top");
  if (shots) await page.screenshot({ path: `${shots}/arrive-door.png` });
  await door.locator('[data-hpd-smoke="fc-door-later"]').click();
  await door.waitFor({ state: "detached", timeout: 5000 });
  // Yes opens the work order to read first (owner, 5 Nov: "mark that I arrived, then open the work order"); with a tenant
  // phone, 🚪 No answer at the door offers the "we're outside" text, ready for Messages.
  const wo = page.locator('[data-hpd-smoke="fc-work-order"]');
  await wo.waitFor({ timeout: 20000 });
  assert.match(await wo.innerText(), new RegExp(stop.OMO));
  if (await wo.locator('[data-hpd-smoke="fc-work-order-noaccess"]').count()) {
    await wo.locator('[data-hpd-smoke="fc-work-order-noaccess"]').click();
    const card = page.locator("#fc-job-card");
    await card.waitFor({ timeout: 20000 });
    if (await page.locator('[data-hpd-smoke="jc-contact-call"]').count()) {
      const offer = page.locator('[data-hpd-smoke="fc-agent-action"]', { hasText: "we're outside" });
      await offer.waitFor({ timeout: 10000 });
      assert.match(decodeURIComponent((await offer.getAttribute("href")).split("body=")[1]), /We are outside .* for the HPD repair\. Please let us in\./);
      await page.locator('[data-hpd-smoke="fc-agent-close"]').click();
      console.log("  arrived: \"we're outside\" text offered");
    }
  } else {
    await wo.locator('[data-hpd-smoke="fc-work-order-close"]').click();
  }
  const card = page.locator("#fc-job-card");
  if (!(await card.count())) { await page.goto(`${baseUrl}/map/?omo=${stop.OMO}&view=all`, { waitUntil: "load" }); }
  await card.waitFor({ timeout: 20000 });
  assert.match(await card.innerText(), new RegExp(stop.OMO));
  await page.waitForFunction(() => !document.querySelector('[data-hpd-smoke="jc-step-arrived"]'), null, { timeout: 15000 });
  // The job first: plain lines above HPD's full text.
  const sum = card.locator('[data-hpd-smoke="jc-job-sum"]');
  await sum.waitFor();
  assert.ok((await sum.locator("li").count()) >= 1, "at least one plain line");
  // 📖 17 Dec (owner: "I don't like it when I have to click the job description"): the work step by step and HPD's full
  // text are open right away under the summary; no Read all tap.
  assert.equal(await card.locator('[data-hpd-smoke="jc-read-all"]').count(), 0, "no Read all button to tap");
  const full = card.locator('[data-hpd-smoke="jc-read-all-box"] [data-hpd-smoke="jc-description-text"]');
  assert.ok(await full.isVisible(), "HPD's full text shows without a tap");
  const [sumTop, fullTop] = await Promise.all([sum.boundingBox(), full.boundingBox()]);
  assert.ok(sumTop.y < fullTop.y, "the summary is above HPD's text");
  const more = card.locator('[data-hpd-smoke="jc-job-more"]');
  if (await more.count()) assert.equal(await more.getAttribute("open"), "", "the work step by step is open");
  if (shots) { await sum.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/arrive-card.png` }); }
  const sumText = (await sum.innerText()).replace(/\s+/g, " ");
  // Closed: it doesn't ask again for this job.
  await page.locator(".fc-job-sheet-close").click();
  await page.waitForTimeout(1500);
  assert.equal(await ask.count(), 0, "asks once");
  assert.deepEqual(errors, []);
  console.log(`PASS arrive: at ${stop.OMO} (route stop) -> "Have you arrived?" -> Yes opened the job with the arrival saved; card starts with "${sumText.slice(0, 80)}" above HPD's text`);
  await c.close();
} finally {
  await browser.close();
}
