// 🤖 Claude live (owner, 30 Oct: "when I'm talking to AI and it's sending a request to Claude, I should be able to see the
// progress of the request ... live request updates, so I know what's going on in the background") at iPhone size: an
// open request shows on the map with "working on it now", the step bar (2/5), the step being done and the last note;
// × hides it until the next note, which comes in by itself (checked every 20 s while a request is open); tapping it
// opens Your requests; a request said to the AI shows up on the card right away. Status server faked.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
const id = "20261030120000";
const overrides = {
  // Claude is on (the office computer looked 3 minutes ago): 2 Nov, "do I have to leave Claude open?"
  "CLAUDE-HEARTBEAT": { at: ago(3), every: 9 },
  [`CHANGE-REQUEST-${id}`]: { at: ago(30), text: "(said to the helper) Let me change any date on the affidavit" },
  [`CHANGE-REPLY-${id}`]: { status: "Working on it", workingAt: ago(2), updates: [{ at: ago(25), text: "Got it, looking now." }, { at: ago(3), text: "Found what locks the date; fixing it." }],
    steps: [{ text: "Find the lock", done: true }, { text: "Date box on the card", done: true }, { text: "Live progress", done: false }, { text: "Test", done: false }, { text: "Push live", done: false }] },
};
const posted = [];
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    if (r.request().method() === "POST") {
      const b = r.request().postDataJSON();
      posted.push(b);
      if (String(b?.key || "").startsWith("CHANGE-REQUEST-")) overrides[b.key] = b.patch;
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { ok: true, overrides, accepted: [] } });
  });
  await c.addInitScript(() => {
    if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { setTimeout(() => u.onend?.(), 30); };
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start() { setTimeout(() => { const text = window.__hear || ""; if (text) this.onresult?.({ results: [Object.assign([{ transcript: text }], { isFinal: true })] }); this.onend?.(); }, 100); }
      stop() { this.onend?.(); }
    };
  });
  const page = await c.newPage();
  await page.addInitScript(() => { try { localStorage.setItem("hpd-claude-card", "big"); } catch { /* private mode */ } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  // One pop-up at a time (19 Nov): a helper line (Friday 1-5 PM late list, 6 PM day wrap ...) hides Claude's card; close it.
  for (let i = 0; i < 10 && await page.locator('[data-hpd-smoke="fc-chat-nudge-close"]').count(); i++) { await page.locator('[data-hpd-smoke="fc-chat-nudge-close"]').first().dispatchEvent("click"); await page.waitForTimeout(300); }
  const card = page.locator('[data-hpd-smoke="fc-claude-live"]');
  await card.waitFor({ timeout: 20000 });
  const text = (await card.innerText()).replace(/\s+/g, " ");
  assert.match(text, /🤖 Claude · working on it now/);
  assert.match(text, /“Let me change any date on the affidavit”/, "the request, without the (said to the helper) tag");
  // Words, not a bare % (owner, 30 Nov: "I see 95%. I don't understand"): what's done, what it's doing, what's left.
  assert.match(text, /✅ 2 of 5 steps done/, text);
  assert.ok(!/Done so far/.test(text), "the count is said once, not twice");
  assert.match(text, /▶ Doing now: Live progress/, text);
  assert.ok(!/\b\d+%/.test(text), `no bare % on the card: ${text}`);
  assert.match(await card.locator(".fc-claude-live-bar").getAttribute("class"), /is-moving/, "the bar moves while Claude works");
  // The clock counts up every second while Claude works.
  const clock = card.locator('[data-hpd-smoke="fc-working-clock"]');
  const t1 = await clock.innerText();
  await page.waitForTimeout(2200);
  const t2 = await clock.innerText();
  assert.match(t1, /working for \d+:\d\d/);
  assert.notEqual(t1, t2, "the working clock ticks");
  assert.match(text, /Found what locks the date; fixing it\. · 3 min ago/);
  assert.match(await card.getAttribute("class"), /is-working/);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/claude-live.png` }).catch(() => {});
  // × hides it; the next note brings it back by itself (no reload).
  await page.locator('[data-hpd-smoke="fc-claude-live-hide"]').click();
  assert.equal(await card.count(), 0);
  assert.match(await page.locator('[data-hpd-smoke="fc-claude-live-show"]').innerText(), /Claude working · \d+ of \d+ steps done\s+Show/, "a small tab stays to bring it back");
  overrides[`CHANGE-REPLY-${id}`] = { ...overrides[`CHANGE-REPLY-${id}`], updates: [...overrides[`CHANGE-REPLY-${id}`].updates, { at: new Date().toISOString(), text: "Date box is on the card; testing on iPhone size." }],
    steps: overrides[`CHANGE-REPLY-${id}`].steps.map((s, i) => ({ ...s, done: i < 3 })) };
  await card.waitFor({ timeout: 35000 });
  const text2 = (await card.innerText()).replace(/\s+/g, " ");
  assert.match(text2, /✅ 3 of 5 steps done ✅ Find the lock ✅ Date box on the card ✅ Live progress ▶ Doing now: Test ⏳ Push live/, text2);
  assert.match(text2, /Date box is on the card; testing on iPhone size\. · just now/);
  // Tap -> Your requests.
  await card.locator(".fc-claude-live-main").click();
  await page.waitForFunction(() => /Let me change any date on the affidavit/.test(document.body.innerText), null, { timeout: 10000 });
  // Said to the AI: on the card right away, "got it, starting soon".
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon, .fc-pin").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').click();
  // The second open shows the "New update" card (what changed since the first open): close it like the owner would.
  await page.locator('[data-hpd-smoke="fc-newupdate-ok"]').click({ timeout: 4000 }).catch(() => {});
  overrides[`CHANGE-REPLY-${id}`] = { ...overrides[`CHANGE-REPLY-${id}`], status: "Done", updates: [...overrides[`CHANGE-REPLY-${id}`].updates, { at: ago(60), text: "Live." }] };
  overrides[`CHANGE-REPLY-${id}`].updates.sort((a, b) => a.at.localeCompare(b.at));
  await page.evaluate(() => { window.__hear = "tell Claude to make the map buttons bigger"; });
  await page.locator('[data-hpd-smoke="fc-search-mic"]').click();
  await page.waitForFunction(() => /Sent to Claude/.test(document.querySelector('[data-hpd-smoke="fc-agent-reply"]')?.textContent || ""), null, { timeout: 20000 });
  assert.ok(posted.some((b) => String(b.key).startsWith("CHANGE-REQUEST-") && /map buttons bigger/i.test(b.patch?.text || "")), "request sent");
  await page.waitForFunction(() => /on, starting in a minute or two/.test(document.querySelector('[data-hpd-smoke="fc-claude-live"]')?.textContent || "") && /map buttons bigger/i.test(document.querySelector('[data-hpd-smoke="fc-claude-live"]')?.textContent || ""), null, { timeout: 15000 });
  // The office computer goes off (no heartbeat for an hour): the card says so instead of "starting soon".
  overrides["CLAUDE-HEARTBEAT"] = { at: ago(60), every: 9 };
  await page.waitForFunction(() => /off: starts when the office computer is on/.test(document.querySelector('[data-hpd-smoke="fc-claude-live"]')?.textContent || ""), null, { timeout: 35000 });
  await card.locator(".fc-claude-live-main").click();
  const online = page.locator('[data-hpd-smoke="fc-claude-online"]');
  await online.waitFor({ timeout: 10000 });
  assert.match(await online.getAttribute("class"), /is-off/);
  assert.match(await online.innerText(), /Claude is off right now \(last on .+\): it starts as soon as the office computer is on with the Claude app open/);
  // Back on while the list is open: it turns green by itself (the list refreshes every 15 s).
  overrides["CLAUDE-HEARTBEAT"] = { at: new Date().toISOString(), every: 9 };
  await page.waitForFunction(() => document.querySelector('[data-hpd-smoke="fc-claude-online"]')?.classList.contains("is-on"), null, { timeout: 25000 });
  assert.match(await online.innerText(), /Claude is on: checking for requests every 20 seconds/);
  assert.deepEqual(errors, []);
  console.log("PASS Claude live: open request on the map (working now, 2/5 · Now: step, last note · N min ago); × hides it until the next note, which arrives by itself (3/5); tap opens Your requests; a request said to the AI shows at once (on, starting in a minute or two); computer off -> off: starts when the office computer is on; back on -> green by itself");
  await c.close();
} finally {
  await browser.close();
}
