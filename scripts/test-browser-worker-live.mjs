// 👷 Your worker live on the map (plan, 2 Dec item 3): today's spot from the worker's phone (worker-spots, from your
// Google Drive) shows as a 👷 dot with the job and "N min ago"; grey after 15 minutes without news. iPhone size.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const [a, b] = all.filter((j) => Number(j.Latitude) && Number(j.Longitude) && /^E[A-Z]\d+$/.test(String(j.OMO || ""))).slice(0, 2);
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const spots = [{ job: a.OMO, lat: Number(a.Latitude), lng: Number(a.Longitude), at: ago(3) }, { job: b.OMO, lat: Number(b.Latitude), lng: Number(b.Longitude), at: ago(40) }];
  // 🧭 Your worker's day (plan 8 Dec): job b first (in 2 h ago, out 1 h ago), then job a (in 50 min ago, still there).
  const visits = [{ job: a.OMO, in: ago(50), out: "" }, { job: b.OMO, in: ago(120), out: ago(60) }];
  let calls = 0;
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  // 🛣 17 Dec: his line follows the streets (a fake road with a bend; no outside calls in tests).
  await c.route(/router\.project-osrm\.org/, (r) => {
    const pts = decodeURIComponent(new URL(r.request().url()).pathname.split("/").pop()).split(";").map((x) => x.split(",").map(Number));
    const coords = []; for (let i = 0; i < pts.length; i++) { coords.push(pts[i]); if (i < pts.length - 1) coords.push([pts[i + 1][0], pts[i][1]]); }
    return r.fulfill({ json: { code: "Ok", routes: [{ distance: 3000, duration: 600, geometry: { coordinates: coords }, legs: pts.slice(1).map(() => ({ distance: 1500, duration: 300 })) }], waypoints: pts.map((p) => ({ location: p })) } });
  });
  await c.route(/\/api\/drive\/worker-spots$/, (r) => { calls++; return r.fulfill({ json: { spots, visits } }); });
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  // Both dots drawn AND settled full size: the map's opening zoom hides the markers for a moment after they are added
  // (0 px tall during the zoom), so a size read in that moment says 0. Wait for the zoom to finish.
  await page.waitForFunction(() => { const d = [...document.querySelectorAll('[data-hpd-smoke="fc-worker-live"]')]; return d.length === 2 && d.every((e) => e.getBoundingClientRect().height >= 36) && !document.querySelector('.leaflet-zoom-anim'); }, null, { timeout: 120000 });
  // Read the sizes once they stay put for half a second (one quiet moment, not the instant the page loads).
  await page.waitForFunction(() => { const h = [...document.querySelectorAll('[data-hpd-smoke="fc-worker-live"]')].map((e) => e.getBoundingClientRect().height).join(); const w = window; if (w.__dotH !== h) { w.__dotH = h; w.__dotAt = performance.now(); } return performance.now() - w.__dotAt > 500 && !h.split(",").some((x) => +x < 36); }, null, { timeout: 30000, polling: 100 });
  const dots = await page.locator('[data-hpd-smoke="fc-worker-live"]').evaluateAll((els) => els.map((e) => ({ omo: e.getAttribute("data-omo"), text: e.textContent, stale: e.classList.contains("is-stale"), h: e.getBoundingClientRect().height })));
  const fresh = dots.find((d) => d.omo === a.OMO), old = dots.find((d) => d.omo === b.OMO);
  assert.equal(fresh.text, `👷${a.OMO} · 3 min ago`, JSON.stringify(dots));
  assert.equal(fresh.stale, false);
  assert.equal(old.text, `👷${b.OMO} · 40 min ago`);
  assert.equal(old.stale, true, "40 minutes without news: grey");
  assert.ok(fresh.h >= 36, `big enough to see on the phone ${JSON.stringify(dots)}`);
  assert.ok(calls >= 1);
  // 🧭 The day's line: two time tags in order and one dashed line from the first job to his live dot.
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="fc-worker-stop"]').length === 2, null, { timeout: 60000 });
  const stops = await page.locator('[data-hpd-smoke="fc-worker-stop"]').evaluateAll((els) => els.map((e) => ({ omo: e.getAttribute("data-omo"), text: e.textContent, h: e.getBoundingClientRect().height })));
  const first = stops.find((s) => s.omo === b.OMO), second = stops.find((s) => s.omo === a.OMO);
  assert.match(first.text, /^1 · \d{1,2}:\d\d[ap]–\d{1,2}:\d\d[ap]$/, JSON.stringify(stops));
  assert.match(second.text, /^2 · \d{1,2}:\d\d[ap]–now$/, JSON.stringify(stops));
  assert.ok(first.h >= 18, "time tag readable on the phone");
  assert.equal(await page.locator("path.fc-worker-trail").count(), 1, "one line for the day");
  await page.waitForFunction(() => document.querySelector("path.fc-worker-trail")?.getAttribute("data-road") === "1", null, { timeout: 15000 }); // follows the streets, not a straight line
  // 👷 Tap your worker's dot (plan, 6 Dec): opens that job card with the 👷 Crew box open and the chat in view.
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-box"]').isVisible().catch(() => false), false, "no job card open yet");
  await page.locator(`[data-hpd-smoke="fc-worker-live"][data-omo="${a.OMO}"] .fc-worker-live-dot`).click();
  await page.locator('[data-hpd-smoke="jc-crew-box"]').waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="jc-chat"]').isVisible(), true, "the chat with your worker is right there");
  const onCard = await page.evaluate((o) => { const all = document.body.innerText.split(o).length - 1; const pins = [...document.querySelectorAll(".leaflet-pane")].reduce((n, e) => n + (e.innerText || "").split(o).length - 1, 0); return all - pins; }, a.OMO);
  assert.ok(onCard >= 1, `${a.OMO}'s job card opened`);
  // 📏 17 Dec: his own job card has no distance line (the live box covers it); another job's card says how far he is.
  assert.equal(await page.locator('[data-hpd-smoke="jc-worker-near"]').count(), 0, "no distance on the job he is at");
  await page.goto(`${baseUrl}/map/?view=all&map=1&omo=${b.OMO}`, { waitUntil: "load", timeout: 180000 });
  const near = page.locator('[data-hpd-smoke="jc-worker-near"]');
  await near.waitFor({ state: "visible", timeout: 120000 });
  const nearText = await near.textContent();
  assert.match(nearText, new RegExp(`^👷 Your worker is (right by this building|[\\d.]+ mi away) \\(at ${a.OMO}, \\d+ min ago\\)$`), nearText);
  const box = await near.boundingBox();
  assert.ok(box.height >= 40 && box.width >= 300, `big enough to read and tap ${JSON.stringify(box)}`);
  assert.deepEqual(errors, []);
  console.log(`worker live map browser test passed (${a.OMO} fresh, ${b.OMO} grey, distance on ${b.OMO})`);
} finally {
  await browser.close();
}
