// 📅 Idea (auto upgrade 19 Dec): a job you sent back to your worker for its 🚫 places (📅 Return visit) keeps a small
// "📅 return visit" tag on its map pin and a "📅 Return visits" list in Today, until his AFTER photo of those places
// (taken after the return visit was sent) comes in.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ18710"; // an open job (not sent, not closed by HPD)
const SENT = "2026-12-17T15:00:00Z";

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const errors = [];
  async function open(hallAfterTaken) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await routePrivate(c);
    await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
    await c.route(/\/api\/drive\/worker-(chat-boss|hours|spots)$/, (r) => r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Locked, no key.` }], jobs: [], spots: [], visits: [] } }));
    await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, (r) => {
      const a = r.request().url().split("/").pop();
      if (a === "worker-ticket") return r.fulfill({ json: { pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV" } });
      if (a === "worker-list") return r.fulfill({ json: { files: [
        { id: "f0000000001", name: `${JOB} BEFORE photo 1.jpg`, mimeType: "image/jpeg", side: "before", done: true, taken: "2026-12-10T15:00:00Z", where: "Building entrance door" },
        { id: "f0000000002", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-10T17:00:00Z", where: "Building entrance door" },
        ...(hallAfterTaken ? [{ id: "f0000000003", name: `${JOB} AFTER photo 2.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: hallAfterTaken, where: "Public hall" }] : []),
      ], folder: "fold00000001" } });
      return r.fulfill({ json: { ok: true, messages: [] } });
    });
    await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall" } })); } catch { /* */ } }, [JOB, SENT]);
    const page = await c.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
    await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
    // His photos reach the card through the 👷 Crew box.
    await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
    await page.waitForTimeout(4000);
    return { c, page };
  }

  // 1) The return visit is out, the public hall's after photo isn't in: the pin says "📅 return visit".
  {
    const { c, page } = await open("2026-12-10T18:00:00Z"); // an old after photo, from before the return visit: doesn't count
    const tag = page.locator('[data-hpd-smoke="fc-return-visit-tag"]');
    await tag.first().waitFor({ state: "attached", timeout: 30000 });
    assert.equal(await tag.count(), 1, "one pin with a return visit");
    assert.equal(await tag.getAttribute("data-left"), "1");
    assert.match(await tag.textContent(), /📅 return visit/);
    await page.waitForFunction(() => { const el = document.querySelector('[data-hpd-smoke="fc-return-visit-tag"]'); if (!el) return false; const cs = getComputedStyle(el); return parseFloat(cs.fontSize) >= 12 && cs.color === "rgb(255, 255, 255)"; }, null, { timeout: 10000 });
    // Today: a "📅 Return visits" list with the job and its tag.
    await page.evaluate(() => document.querySelector('#fc-job-card [aria-label="Close"], #fc-job-card .fc-close')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const menuButton = page.locator('[aria-label="Show map controls"], [aria-label*="menu" i]').first();
    const summaryEntry = page.locator('[data-hpd-smoke="fc-summary-open"]');
    for (let i = 0; i < 3 && !(await summaryEntry.isVisible().catch(() => false)); i += 1) { await menuButton.click({ force: true }).catch(() => {}); await page.waitForTimeout(500); }
    await summaryEntry.evaluate((el) => el.click());
    const row = page.locator('[data-hpd-smoke="fc-today-return-visit"]');
    await row.first().waitFor({ timeout: 15000 });
    assert.match(await row.first().textContent(), /📅 return visit · 1 place/);
    const sheet = await page.locator('[data-hpd-smoke="fc-summary-sheet"]').innerText();
    assert.match(sheet, new RegExp(`📅 Return visits[\\s\\S]*${JOB}[\\s\\S]*Sent 12/17: Public hall`));
    const look = await row.first().evaluate((el) => ({ font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
    assert.ok(look.font >= 13 && look.right <= 390, JSON.stringify(look));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "fits the iPhone");
    await c.close();
  }

  // 2) His after photo of the public hall came in after the return visit: the tag and the list are gone.
  {
    const { c, page } = await open("2026-12-18T16:00:00Z");
    await page.waitForTimeout(3000);
    assert.equal(await page.locator('[data-hpd-smoke="fc-return-visit-tag"]').count(), 0, "no tag once the photo is in");
    await c.close();
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("return visit tag: ok");
} finally {
  await browser.close();
}
