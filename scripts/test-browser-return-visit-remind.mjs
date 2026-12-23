// 📩 Idea (auto upgrade 21 Dec): next to a red 📅 return visit in Today, one tap sends your worker "Still waiting for the
// photos of: …" in his chat, so the owner doesn't type it. A failed send says why (sign in to Google); once sent it says
// "You reminded him today". A return visit that isn't red yet (1 day) has no button.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const JOB = "EQ18710"; // an open job (not sent, not closed by HPD)
const daysAgo = (n) => new Date(Date.now() - n * 86400000 - 3600000).toISOString();

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const errors = [];
  async function openToday(sentAt, chat) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await routePrivate(c);
    await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
    await c.route(/\/api\/drive\/worker-(hours|spots)$/, (r) => r.fulfill({ json: { messages: [], jobs: [], spots: [], visits: [] } }));
    const cant = [{ at: "2026-12-10T16:00:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Public hall: Locked, no key.` }, { at: "2026-12-10T16:01:00Z", from: "worker", text: `⛔ HPD job ${JOB} · Can't do Kitchen: Tenant not home.` }];
    await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => (JSON.parse(r.request().postData() || "{}").text ? chat(r, cant) : r.fulfill({ json: { messages: cant } })));
    await c.route(/\/api\/drive\/worker-(ticket|list|file|done)/, (r) => {
      const a = r.request().url().split("/").pop();
      if (a === "worker-ticket") return r.fulfill({ json: { pass: "1a2.ABCDEFGHIJKLMNOPQRSTUV" } });
      if (a === "worker-list") return r.fulfill({ json: { files: [
        { id: "f0000000001", name: `${JOB} AFTER photo 1.jpg`, mimeType: "image/jpeg", side: "after", done: true, taken: "2026-12-10T17:00:00Z", where: "Building entrance door" },
      ], folder: "fold00000001" } });
      return r.fulfill({ json: { ok: true, messages: [] } });
    });
    await c.addInitScript(([job, at]) => { try { localStorage.setItem("hpd-job-workflow-overrides-v2", JSON.stringify({ [job]: { ReturnVisitAt: at, ReturnVisitPlaces: "Public hall · Kitchen" } })); } catch { /* */ } }, [JOB, sentAt]);
    const page = await c.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${baseUrl}/map/?omo=${JOB}&view=all`, { waitUntil: "load", timeout: 180000 });
    await page.locator("#fc-job-card").waitFor({ timeout: 60000 });
    await page.locator('[data-hpd-smoke="jc-crew-toggle"]').click();
    await page.locator('[data-hpd-smoke="jc-return-visit-sent"]').waitFor({ timeout: 30000 });
    await page.evaluate(() => document.querySelector('#fc-job-card [aria-label="Close"], #fc-job-card .fc-close')?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    const menuButton = page.locator('[aria-label="Show map controls"], [aria-label*="menu" i]').first();
    const summaryEntry = page.locator('[data-hpd-smoke="fc-summary-open"]');
    for (let i = 0; i < 3 && !(await summaryEntry.isVisible().catch(() => false)); i += 1) { await menuButton.click({ force: true }).catch(() => {}); await page.waitForTimeout(500); }
    await summaryEntry.evaluate((el) => el.click());
    await page.locator('[data-hpd-smoke="fc-today-return-visit"]').first().waitFor({ timeout: 15000 });
    return { c, page };
  }

  // 1) Waited 4 days (red): the button; first try not signed in -> a plain note; then sent -> "You reminded him today".
  {
    const sent = [];
    let signedIn = false;
    const { c, page } = await openToday(daysAgo(4), (r, cant) => {
      const body = JSON.parse(r.request().postData() || "{}");
      if (!signedIn) return r.fulfill({ status: 401, json: { error: "not signed in" } });
      sent.push(body);
      return r.fulfill({ json: { messages: [...cant, { at: new Date().toISOString(), from: "boss", text: body.text }] } });
    });
    const btn = page.locator(`[data-hpd-smoke="fc-rv-remind"][data-job="${JOB}"]`);
    await btn.waitFor({ timeout: 15000 });
    assert.match(await btn.innerText(), new RegExp(`📩 Remind him: still waiting for the photos \\(${JOB}\\)`));
    const look = await btn.evaluate((el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return { bg: s.backgroundColor, color: s.color, font: parseFloat(s.fontSize), h: b.height, right: b.right }; });
    assert.equal(look.color, "rgb(255, 255, 255)", "white words");
    assert.equal(look.bg, "rgb(31, 41, 55)", "dark button like the panels (no dark on dark)");
    assert.ok(look.font >= 16 && look.h >= 44 && look.right <= 390, JSON.stringify(look));
    await btn.click();
    const note = page.locator('[data-hpd-smoke="fc-rv-remind-note"]');
    await note.waitFor({ timeout: 10000 });
    assert.match(await note.innerText(), /Sign in to Google/);
    assert.equal(sent.length, 0);
    signedIn = true;
    await btn.click();
    const done = page.locator(`[data-hpd-smoke="fc-rv-reminded"][data-job="${JOB}"]`);
    await done.waitFor({ timeout: 10000 });
    assert.equal(sent.length, 1, "sent once");
    assert.equal(sent[0].jobId, JOB);
    assert.equal(sent[0].text, `Still waiting for the photos of: Public hall · Kitchen (job ${JOB})`);
    assert.match(await done.innerText(), new RegExp(`📩 You reminded him today about ${JOB}\\.`));
    assert.equal(await note.count(), 0, "the note goes away");
    assert.equal(await btn.count(), 0, "no second send");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "fits the iPhone");
    // Opening Today again later the same day still says it was sent.
    assert.ok(await page.evaluate((j) => !!localStorage.getItem(`hpd-rv-remind-${j}`), JOB));
    await c.close();
  }

  // 1b) His answer (auto upgrade 22 Dec): only what he wrote AFTER the reminder shows, the newest one, not a clock-in line.
  {
    const at = (min) => new Date(Date.now() - min * 60000).toISOString();
    const asked = { at: at(60), from: "boss", text: `Still waiting for the photos of: Public hall · Kitchen (job ${JOB})` };
    const before = { at: at(90), from: "worker", text: "Old message before the reminder" };
    const clock = { at: at(5), from: "worker", text: "🟢 Clocked in at 3:00 PM", clock: { kind: "in" } };
    const { c, page } = await openToday(daysAgo(4), (r) => r.fulfill({ json: { messages: [] } }));
    const answer = page.locator(`[data-hpd-smoke="fc-rv-answer"][data-job="${JOB}"]`);
    await page.waitForTimeout(800);
    assert.equal(await answer.count(), 0, "no reminder yet, no answer line");
    let messages = [before, asked];
    await c.route(/\/api\/drive\/worker-chat-boss$/, (r) => r.fulfill({ json: { messages } }));
    const menu = page.locator('[aria-label="Show map controls"], [aria-label*="menu" i]').first();
    const openAgain = async () => {
      await page.locator('[data-hpd-smoke="fc-summary-sheet"] header button').click();
      const entry = page.locator('[data-hpd-smoke="fc-summary-open"]');
      for (let i = 0; i < 3 && !(await entry.isVisible().catch(() => false)); i += 1) { await menu.click({ force: true }).catch(() => {}); await page.waitForTimeout(500); }
      const loaded = page.waitForResponse((r) => r.url().includes("worker-chat-boss"));
      await entry.evaluate((el) => el.click());
      await loaded;
      await page.waitForTimeout(500);
    };
    await openAgain();
    assert.equal(await answer.count(), 0, "a message from before the reminder is not an answer");
    messages = [before, asked, { at: at(30), from: "worker", text: "On my way" }, { at: at(10), from: "worker", text: "Tenant opens at 4, photos after" }, clock];
    await openAgain();
    await answer.waitFor({ timeout: 10000 });
    assert.match(await answer.innerText(), /💬 Your worker answered · .+\n?Tenant opens at 4, photos after$/);
    const look = await answer.evaluate((el) => { const s = getComputedStyle(el); const b = el.getBoundingClientRect(); return { bg: s.backgroundColor, color: s.color, font: parseFloat(s.fontSize), small: parseFloat(getComputedStyle(el.querySelector("small")).fontSize), right: b.right }; });
    assert.deepEqual([look.bg, look.color], ["rgb(31, 41, 55)", "rgb(255, 255, 255)"], "white on the dark panel");
    assert.ok(look.font >= 16 && look.small >= 15 && look.right <= 390, JSON.stringify(look));
    assert.equal(await page.locator(`[data-hpd-smoke="fc-rv-remind"][data-job="${JOB}"]`).count(), 1, "you can still remind him");
    if (process.env.SHOTS) { await answer.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.SHOTS}/rv-answer.png` }); }
    await c.close();
  }

  // 2) Sent yesterday (not red yet): no Remind button.
  {
    const { c, page } = await openToday(daysAgo(1), (r) => r.fulfill({ json: { messages: [] } }));
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('[data-hpd-smoke="fc-rv-remind"]').count(), 0, "no button before 3 days");
    await c.close();
  }
  assert.deepEqual(errors, [], "no page errors");
  console.log("PASS return visit remind: red return visit in Today -> 📩 Remind him sends 'Still waiting for the photos of: Public hall · Kitchen' once, sign-in note on failure, 'You reminded him today' after; his answer shows under it; none before 3 days");
} finally {
  await browser.close();
}
