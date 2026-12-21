// ✅ Idea (auto upgrade 21 Dec): once his after photo of every 📅 return-visit place is in, the job card's
// "📅 Return visit sent" line turns green: "✅ Return visit done <date>: <places> · the paperwork can go".
// It stays even when no 🚫 place is left (before + after both in), and the map tag goes away.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ18710"; // an open job (not sent, not closed by HPD)
const SENT = "2026-12-12T15:00:00Z";

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const errors = [];
  async function open(files) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await routePrivate(c);
    await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
    await c.route(/\/api\/drive\/worker-(hours|spots)$/, (r) => r.fulfill({ json: { messages: [], jobs: [], spots: [], visits: [] } }));
    await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Locked, no key.` }] } }));
    await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, (r) => {
      const a = r.request().url().split("/").pop();
      if (a === "worker-ticket") return r.fulfill({ json: { pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV" } });
      if (a === "worker-list") return r.fulfill({ json: { files, folder: "fold00000001" } });
      return r.fulfill({ json: { ok: true, messages: [] } });
    });
    await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall" } })); } catch { /* */ } }, [JOB, SENT]);
    const page = await c.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
    await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
    await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
    await page.waitForTimeout(4000);
    return { c, page };
  }
  const entrance = { id: "f0000000001", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-10T17:00:00Z", where: "Building entrance door" };
  const hallAfter = { id: "f0000000002", name: `${JOB} AFTER photo 2.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-14T18:00:00Z", where: "Public hall" };
  const hallBefore = { id: "f0000000003", name: `${JOB} BEFORE photo 3.jpg`, mimeType: "image/jpeg", side: "before", done: true, taken: "2026-12-14T17:30:00Z", where: "Public hall" };

  // 1) Still waiting: the purple "Return visit sent" line, no green line.
  {
    const { c, page } = await open([entrance]);
    await page.locator('[data-hpd-smoke="jc-return-visit-sent"]').waitFor({ timeout: 30000 });
    assert.equal(await page.locator('[data-hpd-smoke="jc-return-visit-done"]').count(), 0);
    await c.close();
  }
  // 2) His after photo of the public hall came in (12/14): green "✅ Return visit done 12/14", no sent line, no map tag.
  for (const files of [[entrance, hallAfter], [entrance, hallBefore, hallAfter]]) {
    const { c, page } = await open(files);
    const done = page.locator('[data-hpd-smoke="jc-return-visit-done"]');
    await done.waitFor({ timeout: 30000 });
    assert.match(await done.innerText(), /^✅ Return visit done 12\/14: Public hall · the paperwork can go$/);
    assert.equal(await page.locator('[data-hpd-smoke="jc-return-visit-sent"]').count(), 0, "the purple line is replaced");
    assert.equal(await page.locator('[data-hpd-smoke="fc-return-visit-tag"]').count(), 0, "map tag gone");
    const look = await done.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
    assert.equal(look.bg, "rgb(21, 128, 61)", "green line");
    assert.equal(look.color, "rgb(255, 255, 255)");
    assert.ok(look.font >= 13 && look.right <= 390, JSON.stringify(look));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "fits the iPhone");
    await c.close();
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("return visit done on the job card: ok");
} finally {
  await browser.close();
}
