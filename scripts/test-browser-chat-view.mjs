// 💬 What's new is a chat (owner, 3 Dec: "a completely brand new What's new, the chat ... like I'm talking to a real person";
// "I need to know what I said before and what's going on with that"; "I need a recommendation solution box"): at iPhone size
// the sheet shows your requests oldest at the top and newest at the bottom, Claude's notes as "🤖 Claude", the typing box
// under them, ideas/plan behind one button, and a "💡 Claude recommends" box whose 👍 Do it sends a request to Claude.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const overrides = {
  "CLAUDE-HEARTBEAT": { at: ago(2), every: 9 },
  "CHANGE-REQUEST-20261203100000": { at: ago(120), text: "Older request about the map" },
  "CHANGE-REPLY-20261203100000": { status: "Done", updates: [{ at: ago(100), text: "It's live: the map is fixed." }], steps: [{ text: "Fix", done: true }] },
  "CHANGE-REQUEST-20261203110000": { at: ago(30), text: "Newer request about the job card" },
  "CHANGE-REPLY-20261203110000": { status: "Working on it", workingAt: ago(1), updates: [{ at: ago(20), text: "Working on the job card now." }], steps: [{ text: "Change it", done: false }] },
};
const posts = [];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.addInitScript(() => { try { localStorage.setItem("hpd-test-chat-view", "1"); } catch { /* */ } });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    if (r.request().method() === "POST") {
      const b = r.request().postDataJSON();
      if (b?.key && !/^(APP-ERRORS|VOICE-CHECK)/.test(b.key)) { posts.push(b); overrides[b.key] = { ...(overrides[b.key] || {}), ...b.patch }; }
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { ok: true, overrides, accepted: [] } });
  });
  await c.route(/geosearch\.planninglabs\.nyc|data\.cityofnewyork\.us/, (r) => r.fulfill({ status: 503, body: "" }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.locator('[data-hpd-smoke="fc-more-open"]').click();
  await page.locator('[data-hpd-smoke="fc-version-tag"]').click();
  const wn = page.locator('[data-hpd-smoke="fc-whatsnew"]');
  await wn.waitFor({ timeout: 10000 });
  assert.match(await wn.locator("header strong").innerText(), /Chat with Claude/);
  // 3 Dec (owner to Claude: "interactive chat like you are"): the requests are one 💬 Chat stream; in this screen the typing
  // box is on top and the stream runs newest first right under it, oldest at the bottom.
  await wn.locator('[data-hpd-smoke="fc-chat-stream"] [data-hpd-smoke="fc-chat-you"]').nth(1).waitFor({ timeout: 15000 });
  const order = await page.evaluate(() => {
    const ts = [...document.querySelectorAll('[data-hpd-smoke="fc-whatsnew"] [data-hpd-smoke="fc-chat-you"]')];
    const y = (sel) => document.querySelector(`[data-hpd-smoke="fc-whatsnew"] ${sel}`)?.getBoundingClientRect().top ?? -1;
    return { first: ts[0]?.textContent?.includes("Newer request") || false, last: ts[ts.length - 1]?.textContent?.includes("Older request") || false, askAbove: y('[data-hpd-smoke="fc-ask-change"]') < y('[data-hpd-smoke="fc-chat-stream"]'), ideasHidden: !document.querySelector('[data-hpd-smoke="fc-whatsnew"] [data-hpd-smoke="fc-ideas"]')?.getClientRects().length };
  });
  assert.deepEqual(order, { first: true, last: true, askAbove: true, ideasHidden: true }, JSON.stringify(order));
  assert.match(await wn.locator('[data-hpd-smoke="fc-chat-claude"]').first().innerText(), /🤖 Claude/);
  assert.equal(await wn.locator('[data-hpd-smoke="fc-chat-box"]').count(), 0, "one box only: the one on top");
  assert.match(await wn.locator('[data-hpd-smoke="fc-ask-change"] h4').innerText(), /Message Claude/);
  // Ideas and plan come back with one tap.
  await wn.locator('[data-hpd-smoke="fc-chat-more"]').click();
  await wn.locator('[data-hpd-smoke="fc-ideas"]').waitFor({ state: "visible", timeout: 5000 });
  // 💡 Claude recommends: 👍 Do it sends it to Claude.
  const rec = wn.locator('[data-hpd-smoke="fc-recommends"]');
  await rec.waitFor({ timeout: 10000 });
  assert.match(await rec.innerText(), /Claude recommends/);
  await rec.locator('[data-hpd-smoke="fc-recommend-do"]').first().click();
  await rec.locator('[data-hpd-smoke="fc-recommend-sent"]').first().waitFor({ timeout: 10000 });
  const sent = posts.find((p) => /^CHANGE-REQUEST-/.test(p.key) && /^\(recommend\) /.test(p.patch?.text || ""));
  assert.ok(sent, "the recommendation went to Claude as a request");
  assert.deepEqual(errors, []);
  console.log("PASS What's new is a chat: Message Claude box on top, newest request right under it, oldest at the bottom, 🤖 Claude notes, ideas behind one button, and 💡 Claude recommends sends 👍 Do it to Claude");
} finally {
  await browser.close();
}
