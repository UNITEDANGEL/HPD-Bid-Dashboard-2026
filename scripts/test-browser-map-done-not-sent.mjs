// 🏁 Done, not sent on the map (plan, 28 Nov): an awarded job whose After photos came in 3 days ago and whose paperwork
// isn't sent to HPD shows a blue "🏁 done, not sent 3d" tag on its map pin (in place of stuck / needs After);
// the same job already sent shows none. iPhone size.
// 📨 Tap the 🏁 tag to send (29 Nov): tapping the tag opens that job's paperwork preview right away.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const day = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "2-digit", day: "2-digit", year: "2-digit" });
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const placed = all.filter((j) => Number(j.Latitude) && Number(j.Longitude) && /^E[A-Z]\d+$/.test(String(j.OMO || "")));
  const [done, sent] = placed.slice(0, 2).map((j) => j.OMO);
  console.log(`done ${done}, sent ${sent}`);
  const jobs = all.map((j) => (j.OMO === done || j.OMO === sent ? { ...j, AwardDate: day(-8), WorkCompletionDate: day(3) } : { ...j, AwardDate: "01/05/25" }));
  const ago = (n) => new Date(Date.now() - n * 86400000 - 3600000).toISOString();
  const overrides = {
    [done]: { OMO: done, BeforePhotoCount: 3, BeforePhotoAt: ago(6), AfterPhotoCount: 3, AfterPhotoAt: ago(3) },
    [sent]: { OMO: sent, BeforePhotoCount: 2, BeforePhotoAt: ago(6), AfterPhotoCount: 2, AfterPhotoAt: ago(3), PaperworkSentAt: ago(1) },
  };
  await c.route("**/data/COA_Fetcher_2026.json*", (r) => r.fulfill({ json: jobs }));
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  await page.waitForFunction(() => document.querySelectorAll('[data-hpd-smoke="fc-done-not-sent"]').length > 0, null, { timeout: 30000 });
  const tags = await page.locator('[data-hpd-smoke="fc-done-not-sent"], [data-hpd-smoke="fc-stuck"], [data-hpd-smoke="fc-needs-after"]').evaluateAll((els) => els.map((e) => ({ smoke: e.getAttribute("data-hpd-smoke"), text: e.textContent, title: e.closest(".leaflet-marker-icon")?.getAttribute("title") || "" })));
  assert.ok(tags.some((t) => t.title.startsWith(done) && t.smoke === "fc-done-not-sent" && t.text === "🏁 done 3 days ago, not sent · send ›"), `done job has the tag: ${JSON.stringify(tags)}`);
  assert.equal(tags.filter((t) => t.title.startsWith(done)).length, 1, `only one tag on the done job: ${JSON.stringify(tags)}`);
  assert.ok(!tags.some((t) => t.title.startsWith(sent)), `sent job has none: ${JSON.stringify(tags)}`);
  await page.waitForFunction(() => [...document.querySelectorAll('[data-hpd-smoke="fc-done-not-sent"]')].some((e) => getComputedStyle(e).backgroundColor === "rgb(29, 78, 216)"), null, { timeout: 15000 });
  // 📨 Tapping the tag opens the paperwork for that job (preview first, nothing is sent).
  const tag = page.locator('.leaflet-marker-icon[title^="' + done + '"] [data-hpd-smoke="fc-done-not-sent"]').first();
  await tag.waitFor({ state: "visible", timeout: 30000 });
  // Pins are redrawn as the map settles: wait until the tag is laid out, then measure in the page, in one go.
  await page.waitForFunction((omo) => [...document.querySelectorAll(`.leaflet-marker-icon[title^="${omo}"] [data-hpd-smoke="fc-done-not-sent"]`)].some((e) => e.getBoundingClientRect().height > 0), done, { timeout: 30000 });
  const box = await tag.evaluate((e) => { const r = e.getBoundingClientRect(); return { width: r.width, height: r.height }; });
  assert.ok(box && box.height >= 20, `tag is big enough to tap: ${JSON.stringify(box)}`);
  await Promise.all([page.waitForURL(/paperwork/, { timeout: 30000 }), tag.click()]);
  assert.ok(decodeURIComponent(page.url()).includes(done), `paperwork for the done job: ${page.url()}`);
  assert.deepEqual(errors, []);
  console.log(`map done-not-sent browser test passed (${done} tagged, ${sent} none)`);
} finally {
  await browser.close();
}
