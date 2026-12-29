// 📅 Plan 30 (16 Dec): a return visit for the 🚫 Can't do places. On the job card's 👷 Crew box, a job with a place the
// worker marked Can't do gets "📅 Return visit for the 1 🚫 place": one tap shares a link with only that place
// (&r=Public+hall); the link opens his page with an orange "Return visit" box and only that place to photograph.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ14157"; // HPD's job: building entrance door + public hall

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.addInitScript(() => { navigator.share = (d) => { window.__shared = d; return Promise.resolve(); }; });
  const posted = [];
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => { if (r.request().method() === "POST") posted.push(r.request().postData() || ""); return r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }); });
  await c.route(/\/api\/drive\/worker-(hours|spots)$/, (r) => r.fulfill({ json: { messages: [], jobs: [], spots: [], visits: [] } }));
  await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Locked, no key.` }] } }));
  await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, async (r) => {
    const a = r.request().url().split("/").pop();
    if (a === "worker-ticket") return r.fulfill({ json: { pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV" } });
    if (a === "worker-list") return r.fulfill({ json: { files: [
      { id: "f0000000001", name: `${JOB} BEFORE photo 1.jpg`, mimeType: "image/jpeg", side: "before", done: true, taken: "2026-12-10T15:00:00Z", where: "Building entrance door" },
      { id: "f0000000002", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-10T17:00:00Z", where: "Building entrance door" },
    ], folder: "fold00000001" } });
    return r.fulfill({ json: { ok: true, messages: [] } });
  });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
  await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
  const btn = page.locator('[data-hpd-smoke="jc-return-visit"]');
  await btn.waitFor({ timeout: 30000 });
  assert.equal(await btn.getAttribute("data-places"), "1");
  assert.match(await btn.innerText(), /📅 Return visit for the 1 🚫 place/);
  const look = await btn.evaluate((el) => ({ font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right, h: el.getBoundingClientRect().height }));
  assert.ok(look.font >= 16 && look.right <= 390 && look.h >= 40, JSON.stringify(look));
  await btn.click();
  await page.waitForFunction(() => window.__shared && /Return visit/.test(window.__shared.text || ""), null, { timeout: 20000 });
  const shared = await page.evaluate(() => window.__shared);
  assert.match(shared.text, new RegExp(`📅 Return visit · HPD job ${JOB}`));
  assert.match(shared.text, /Only these places are left: Public hall\./);
  const link = /https?:\/\/\S+\/worker\/#\S+/.exec(shared.text)[0];
  assert.match(link, /&r=Public\+hall$/);
  assert.match(link, /k=1a2\.ABCDEFGHIJKLMNOPQRSTUV/, "the upload pass rides along");
  await page.locator('[data-hpd-smoke="jc-return-visit-sent"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="jc-return-visit-sent"]').innerText(), /Return visit sent .*Public hall/);
  assert.ok(posted.some((p) => /ReturnVisitAt/.test(p) && /Public hall/.test(p)), "kept for the other phones");
  assert.ok(!posted.some((p) => /ReturnVisitAt/.test(p) && /k=|1a2\./.test(p)), "no link or pass on the status server");

  // The worker opens it: an orange Return visit box with only the public hall.
  const w = await c.newPage();
  w.on("pageerror", (e) => errors.push(e.message));
  await w.goto(link.replace(/^https?:\/\/[^/]+/, baseUrl), { waitUntil: "load" });
  const box = w.locator('[data-hpd-smoke="worker-revisit"]');
  await box.waitFor({ timeout: 30000 });
  assert.match(await box.innerText(), /Return visit: only these places are left[\s\S]*Public hall/);
  assert.doesNotMatch(await box.innerText(), /entrance door/i);
  const boxLook = await box.evaluate((el) => ({ font: parseFloat(getComputedStyle(el.querySelector("span")).fontSize), right: el.getBoundingClientRect().right }));
  assert.ok(boxLook.font >= 18 && boxLook.right <= 390, JSON.stringify(boxLook));
  assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "the worker's page fits the iPhone (no sideways scrolling)");
  // 📅 29 Dec: his after photo of that place is sent: his page asks the server whether the return visit is done; it asks once
  // more when the first answer isn't sure, then stops.
  const asks = [];
  await c.route(/\/api\/drive\/worker-chat$/, (r) => {
    const b = r.request().postDataJSON() || {};
    if (!b.askedIn) return r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: "🟢 Clocked in" }], files: [] } });
    asks.push(b);
    return r.fulfill({ json: { asked: false, left: 0, told: false, visit: asks.length > 1 ? { asked: true, left: 0, told: true } : { asked: true, left: -1, told: false } } });
  });
  await c.route(/\/api\/drive\/worker-start$/, (r) => r.fulfill({ json: { session: "s" } }));
  await c.route(/\/api\/drive\/worker-piece$/, (r) => r.fulfill({ json: { done: true } }));
  await w.evaluate((k) => localStorage.setItem(k, JSON.stringify({ stage: "finish" })), `hpd-worker-${JOB}-rv-public_hall`); // work done, time for the after photo
  await w.reload({ waitUntil: "load" });
  await box.waitFor({ timeout: 30000 });
  await w.locator('[data-hpd-smoke="worker-lib-after"]').first().setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") });
  for (let i = 0; i < 150 && asks.length < 2; i++) await w.waitForTimeout(100);
  await w.waitForTimeout(1500);
  assert.deepEqual(asks, [{ askedIn: true, revisit: true }, { askedIn: true, revisit: true }], "asked again once, then told");
  // Its own progress on the phone: the first visit's key is left alone.
  const keys = await w.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("hpd-worker-EQ")));
  assert.ok(!keys.includes(`hpd-worker-${JOB}`) || keys.some((k) => k.includes("-rv-")), JSON.stringify(keys));
  assert.deepEqual(errors, [], "no page errors");
  console.log("return visit: ok");
} finally {
  await browser.close();
}
