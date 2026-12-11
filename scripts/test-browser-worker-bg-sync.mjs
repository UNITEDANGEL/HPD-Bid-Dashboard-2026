// 🔄 Every job sent to the worker updates by itself (owner, 11 Dec: "Every time a card is sent to the Worker it should be
// automatically getting updated on my side ... like today we're back at the same work we were doing yesterday"): a job
// sent YESTERDAY with a new worker move today brings in his photos and chat without opening the card; the 🔔 NEW stays
// (no "seen" stamp). Jobs never sent to him, or quiet for over a week, are left alone.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  const all = await (await fetch(`${baseUrl}/data/COA_Fetcher_2026.json`)).json();
  const [a, b, d] = all.filter((j) => /^E[A-Z]\d+$/.test(String(j.OMO || ""))).slice(0, 3);
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const overrides = {
    [a.OMO]: { WorkerSentAt: ago(26 * 60), WorkerNewAt: ago(4), WorkerClockKind: "in", WorkerClockAt: ago(30) }, // sent yesterday, back today
    [b.OMO]: { WorkerNewAt: ago(4) }, // never sent to him
    [d.OMO]: { WorkerSentAt: ago(20 * 1440), WorkerNewAt: ago(15 * 1440) }, // quiet for weeks
  };
  const lists = [], chats = [], seen = [];
  await c.addInitScript(() => localStorage.setItem("hpd-test-bg-worker", "1"));
  await c.route("**/data/sent_paperwork.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route("**/data/hpd_job_status.json*", (r) => r.fulfill({ json: { jobs: {} } }));
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    const req = r.request();
    if (req.method() === "POST" && /override/.test(req.url())) { try { const p = JSON.parse(req.postData() || "{}"); if (p.patch?.WorkerSeenAt) seen.push(p.key); } catch {} }
    return r.fulfill({ json: { ok: true, overrides, accepted: [] } });
  });
  await c.route(/\/api\/drive\/worker-list$/, (r) => { lists.push(JSON.parse(r.request().postData() || "{}").jobId); return r.fulfill({ json: { files: [] } }); });
  await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => { chats.push(JSON.parse(r.request().postData() || "{}").jobId); return r.fulfill({ json: { messages: [{ at: ago(30), from: "worker", text: "", clock: { kind: "in" } }] } }); });
  await c.route(/\/api\/drive\/worker-spots$/, (r) => r.fulfill({ json: { spots: [], visits: [] } }));
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  const until = Date.now() + 120000;
  while (Date.now() < until && !(lists.includes(a.OMO) && chats.includes(a.OMO))) await page.waitForTimeout(500);
  assert.ok(lists.includes(a.OMO), `sent yesterday, new photo today: photos checked without opening the card (${JSON.stringify(lists)})`);
  assert.ok(chats.includes(a.OMO), "and his chat");
  await page.waitForTimeout(3000);
  assert.ok(!lists.includes(b.OMO) && !chats.includes(b.OMO), "never sent to him: left alone");
  assert.ok(!lists.includes(d.OMO) && !chats.includes(d.OMO), "quiet for weeks: left alone");
  assert.equal(lists.filter((x) => x === a.OMO).length, 1, "checked once for the same move (not every minute)");
  assert.equal(seen.length, 0, "the 🔔 NEW stays until you look");
  assert.equal(await page.locator('[data-hpd-smoke="jc-crew-box"]').isVisible().catch(() => false), false, "no job card was opened");
  assert.deepEqual(errors, []);
  console.log(`PASS worker background sync: ${a.OMO} (sent yesterday) updated by itself; ${b.OMO} (not sent) and ${d.OMO} (weeks old) left alone; NEW stays`);
} finally {
  await browser.close();
}
