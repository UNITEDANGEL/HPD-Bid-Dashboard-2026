// ⏳ Idea (auto upgrade 20 Dec): a 📅 return visit that has waited 3 days or more with no photos turns red on the map pin
// and in Today, and says how many days ("📅 return visit · 4 days"), so the owner calls the worker.
// ⌛ Idea (auto upgrade 20 Dec): the job card's "📅 Return visit sent" line says the same ("⌛ 4 days with no photos"), red.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ18710"; // an open job (not sent, not closed by HPD)
const daysAgo = (n) => new Date(Date.now() - n * 86400000 - 3600000).toISOString();

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const errors = [];
  async function open(sentAt) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await routePrivate(c);
    await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
    await c.route(/\/api\/drive\/worker-(hours|spots)$/, (r) => r.fulfill({ json: { messages: [], jobs: [], spots: [], visits: [] } }));
    await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages: [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Locked, no key.` }] } }));
    await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, (r) => {
      const a = r.request().url().split("/").pop();
      if (a === "worker-ticket") return r.fulfill({ json: { pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV" } });
      if (a === "worker-list") return r.fulfill({ json: { files: [
        { id: "f0000000001", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-10T17:00:00Z", where: "Building entrance door" },
      ], folder: "fold00000001" } });
      return r.fulfill({ json: { ok: true, messages: [] } });
    });
    await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall" } })); } catch { /* */ } }, [JOB, sentAt]);
    const page = await c.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
    await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
    await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
    await page.waitForTimeout(4000);
    return { c, page };
  }

  // 1) Sent 4 days ago, still no after photo of the public hall: red tag with "4 days", and the same in Today.
  {
    const { c, page } = await open(daysAgo(4));
    const sent = page.locator('[data-hpd-smoke="jc-return-visit-sent"]');
    await sent.waitFor({ timeout: 30000 });
    assert.equal(await sent.getAttribute("data-days"), "4");
    assert.match(await sent.innerText(), /📅 Return visit sent .*Public hall · ⌛ 4 days with no photos/);
    const card = await sent.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
    assert.equal(card.bg, "rgb(220, 38, 38)", "red line on the job card");
    assert.equal(card.color, "rgb(255, 255, 255)");
    assert.ok(card.font >= 13 && card.right <= 390, JSON.stringify(card));
    const tag = page.locator('[data-hpd-smoke="fc-return-visit-tag"]');
    await tag.first().waitFor({ state: "attached", timeout: 30000 });
    assert.equal(await tag.getAttribute("data-days"), "4");
    assert.match(await tag.textContent(), /📅 return visit · 4 days/);
    assert.match(await tag.getAttribute("class"), /\bis-old\b/);
    const bg = await tag.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, "rgb(220, 38, 38)", "red tag");
    await page.evaluate(() => document.querySelector('#fc-job-card [aria-label="Close"], #fc-job-card .fc-close')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const menuButton = page.locator('[aria-label="Show map controls"], [aria-label*="menu" i]').first();
    const summaryEntry = page.locator('[data-hpd-smoke="fc-summary-open"]');
    for (let i = 0; i < 3 && !(await summaryEntry.isVisible().catch(() => false)); i += 1) { await menuButton.click({ force: true }).catch(() => {}); await page.waitForTimeout(500); }
    await summaryEntry.evaluate((el) => el.click());
    const row = page.locator('[data-hpd-smoke="fc-today-return-visit"]');
    await row.first().waitFor({ timeout: 15000 });
    assert.match(await row.first().textContent(), /📅 return visit · 1 place · 4 days/);
    const look = await row.first().evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, font: parseFloat(getComputedStyle(el).fontSize), right: el.getBoundingClientRect().right }));
    assert.equal(look.bg, "rgb(220, 38, 38)");
    assert.equal(look.color, "rgb(255, 255, 255)");
    assert.ok(look.font >= 13 && look.right <= 390, JSON.stringify(look));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "fits the iPhone");
    await c.close();
  }

  // 2) Sent yesterday: still the purple tag, no days.
  {
    const { c, page } = await open(daysAgo(1));
    const sent = page.locator('[data-hpd-smoke="jc-return-visit-sent"]');
    await sent.waitFor({ timeout: 30000 });
    assert.match(await sent.innerText(), /· ⌛ 1 day with no photos$/);
    assert.doesNotMatch(await sent.getAttribute("class"), /\bis-old\b/);
    const tag = page.locator('[data-hpd-smoke="fc-return-visit-tag"]');
    await tag.first().waitFor({ state: "attached", timeout: 30000 });
    assert.doesNotMatch(await tag.getAttribute("class"), /\bis-old\b/);
    assert.equal((await tag.textContent()).trim(), "📅 return visit");
    await c.close();
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("return visit getting old: ok");
} finally {
  await browser.close();
}
