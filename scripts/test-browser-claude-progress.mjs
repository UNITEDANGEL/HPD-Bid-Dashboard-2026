// Claude's progress on the owner's requests comes to the phone (27 Oct, "keep upgrading"): at iPhone size, a new note
// on a request (CHANGE-REPLY-… on the status server, faked here) pops up as a "🤖 Claude: …" alert; tapping it opens
// What's new with Your requests. A phone that never looked before starts from now (no replay of old notes).
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const now = new Date().toISOString();
const overrides = {
  "CHANGE-REQUEST-20261027180000": { at: "2026-10-27T18:00:00.000Z", text: "make the map buttons bigger" },
  "CHANGE-REPLY-20261027180000": { status: "Working on it", updates: [{ at: "2026-10-27T18:00:30.000Z", text: "Got it" }, { at: now, text: "Bigger buttons are built; testing them now." }], steps: [{ text: "Make them bigger", done: true }, { text: "Push it live", done: false }] },
};
async function open(heard) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides, accepted: [] } }));
  if (heard !== undefined) await c.addInitScript((h) => { try { localStorage.setItem("hpd-claude-heard", h); } catch { /* */ } }, heard);
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  return { c, page, errors };
}
try {
  // 1. Looked before (mark older than the new note): the alert pops up with the newest note.
  const { c, page, errors } = await open("2026-10-27T18:00:30.000Z");
  const ping = page.locator('[data-hpd-smoke="fc-hpd-ping"][data-kind="claude"]');
  // Other alerts (overdue notices in the real data) come first: Claude's waits its turn, then shows.
  for (let i = 0; i < 25 && !(await ping.count()); i++) { // more alerts ahead of it some days (16 Nov)
    const ok = page.locator('[data-hpd-smoke="fc-hpd-ping-ok"]');
    if (await ok.count()) await ok.click().catch(() => {});
    while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
    await page.waitForTimeout(1000);
  }
  // If it never comes, say what is on screen instead (17 Nov: a rare miss on the build machine).
  await ping.waitFor({ timeout: 20000 }).catch(async (e) => { const seen = await page.evaluate(() => ({ pings: [...document.querySelectorAll('[data-hpd-smoke="fc-hpd-ping"]')].map((p) => `${p.getAttribute("data-kind")}: ${(p.textContent || "").slice(0, 80)}`), crit: document.querySelectorAll('[data-hpd-smoke="fc-critical-snooze"]').length, heard: localStorage.getItem("hpd-claude-heard") })); throw new Error(`no Claude alert: ${JSON.stringify(seen)} (${e.message.split(String.fromCharCode(10))[0]})`); });
  const text = await ping.innerText();
  assert.match(text, /Claude: Working on it/);
  assert.match(text, /Bigger buttons are built/);
  assert.doesNotMatch(text, /Got it/, "only the newest note");
  // ✨ The nicer pop-up (30 Nov): the alert's color tints it, the time it came in, a big Open, Later, and the bar showing when it leaves.
  const look = await ping.evaluate((el) => ({ k: el.style.getPropertyValue("--k"), life: el.style.getPropertyValue("--life"), when: el.querySelector(".fc-hpd-ping-when")?.textContent || "", bar: !!el.querySelector(".fc-hpd-ping-life"), later: el.querySelector('[data-hpd-smoke="fc-hpd-ping-ok"]')?.textContent || "", openH: el.querySelector(".fc-hpd-ping-open")?.getBoundingClientRect().height || 0 }));
  assert.ok(look.k && /^\d+ms$/.test(look.life) && look.bar, `tinted, with the leave bar: ${JSON.stringify(look)}`);
  assert.match(look.when, /\d{1,2}:\d{2}\s?[AP]M/);
  assert.equal(look.later, "Later");
  assert.ok(look.openH >= 36, "Open is a big button");
  await ping.locator(".fc-hpd-ping-main").click();
  await page.locator('[data-hpd-smoke="fc-whatsnew"]').waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => localStorage.getItem("hpd-claude-heard")), now, "remembered as heard");
  assert.deepEqual(errors, []);
  await c.close();

  // 2. Never looked on this phone: no replay of what was already there.
  const second = await open(undefined);
  await second.page.waitForTimeout(4000);
  assert.equal(await second.page.locator('[data-hpd-smoke="fc-hpd-ping"][data-kind="claude"]').count(), 0, "no old news on a new phone");
  await second.c.close();
  console.log("PASS Claude's progress: a new note on a request pops up as \"🤖 Claude: Working on it\" with the note, opens Your requests; a new phone doesn't replay old notes");
} finally {
  await browser.close();
}
