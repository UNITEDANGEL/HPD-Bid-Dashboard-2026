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
  // 10 Dec (owner: "i want better interface like this one with claude"): the Claude-app look. Oldest at the top, newest at
  // the bottom, Claude's in-between notes folded into "› N steps", a spinning star while Claude works, and ONE writing box
  // at the bottom with ＋ (picture, video, something's not working) and ↑ send.
  await wn.locator('[data-hpd-smoke="fc-chat-stream"] [data-hpd-smoke="fc-chat-you"]').nth(1).waitFor({ timeout: 15000 });
  const order = await page.evaluate(() => {
    const ts = [...document.querySelectorAll('[data-hpd-smoke="fc-whatsnew"] [data-hpd-smoke="fc-chat-you"]')];
    const y = (sel) => document.querySelector(`[data-hpd-smoke="fc-whatsnew"] ${sel}`)?.getBoundingClientRect().top ?? -1;
    return { first: ts[0]?.textContent?.includes("Older request") || false, last: ts[ts.length - 1]?.textContent?.includes("Newer request") || false, boxBelow: y('[data-hpd-smoke="fc-chat-box"]') > y('[data-hpd-smoke="fc-chat-stream"]'), oldAskGone: !document.querySelector('[data-hpd-smoke="fc-whatsnew"] [data-hpd-smoke="fc-ask-change"]'), ideasHidden: !document.querySelector('[data-hpd-smoke="fc-whatsnew"] [data-hpd-smoke="fc-ideas"]')?.getClientRects().length };
  });
  assert.deepEqual(order, { first: true, last: true, boxBelow: true, oldAskGone: true, ideasHidden: true }, JSON.stringify(order));
  // Opens at the newest: the last talk is on screen without scrolling (17 Dec, the list has no scroll box of its own).
  await page.waitForFunction(() => { const ts = [...document.querySelectorAll('[data-hpd-smoke="fc-whatsnew"] [data-hpd-smoke="fc-chat-you"]')]; const r = ts[ts.length - 1]?.getBoundingClientRect(); return r && r.top >= 0 && r.top < window.innerHeight; }, null, { timeout: 5000 });
  assert.match(await wn.locator('[data-hpd-smoke="fc-chat-claude"]').first().innerText(), /🤖 Claude/);
  assert.equal(await wn.locator('[data-hpd-smoke="fc-chat-box"]').count(), 1, "one writing box, at the bottom");
  assert.match(await wn.locator('[data-hpd-smoke="fc-chat-status"]').innerText(), /Working/);
  assert.match(await wn.locator('[data-hpd-smoke="fc-chat-typing"]').innerText(), /Change it/);
  assert.match(await wn.locator('[data-hpd-smoke="fc-chat-you"]').last().innerText(), /Working/);
  assert.match(await wn.locator('[data-hpd-smoke="fc-chat-you"]').first().innerText(), /Done/);
  assert.equal(await wn.locator('[data-hpd-smoke="fc-chat-try"]').count(), 0);
  // ＋ opens picture / video / something's not working.
  await wn.locator('[data-hpd-smoke="fc-chat-plus"]').click();
  for (const k of ["picture", "video", "broken"]) await wn.locator(`[data-hpd-smoke="fc-chat-plus-${k}"]`).waitFor({ timeout: 5000 });
  await wn.locator('[data-hpd-smoke="fc-chat-plus"]').click();
  // ↑ sends a new request to Claude; ↩ Reply answers one.
  assert.equal(await wn.locator('[data-hpd-smoke="fc-chat-send"]').isDisabled(), true);
  await wn.locator('[data-hpd-smoke="fc-chat-input"]').fill("Make the bell bigger");
  await wn.locator('[data-hpd-smoke="fc-chat-send"]').click();
  await page.waitForFunction(() => true);
  for (let i = 0; i < 50 && !posts.some((p) => /^CHANGE-REQUEST-/.test(p.key) && p.patch?.text === "Make the bell bigger"); i++) await page.waitForTimeout(100);
  assert.ok(posts.some((p) => /^CHANGE-REQUEST-/.test(p.key) && p.patch?.text === "Make the bell bigger"), "↑ sent the request");
  // 🧠 Already on my list (owner, 15 Dec: "if something duplicate comes up, say we're already doing this"): a message that
  // repeats a task on the list is not sent as new; it says which task and how it's going, Add to that one / Send as new.
  const nReq = posts.filter((p) => /^CHANGE-REQUEST-/.test(p.key)).length;
  await wn.locator('[data-hpd-smoke="fc-chat-input"]').fill("newer request for the job card please");
  await wn.locator('[data-hpd-smoke="fc-chat-send"]').click();
  const same = wn.locator('[data-hpd-smoke="fc-chat-same"]');
  await same.waitFor({ timeout: 5000 });
  assert.match(await same.innerText(), /Already on my list[\s\S]*Newer request about the job card/);
  assert.equal(posts.filter((p) => /^CHANGE-REQUEST-/.test(p.key)).length, nReq, "not sent as a new request");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/claude-same.png` });
  await same.locator('[data-hpd-smoke="fc-chat-same-add"]').click();
  await same.waitFor({ state: "detached", timeout: 10000 });
  assert.equal(await wn.locator('[data-hpd-smoke="fc-chat-input"]').inputValue(), "", "sent, added to that task");
  assert.equal(posts.filter((p) => /^CHANGE-REQUEST-/.test(p.key)).length, nReq, "added to the task, still no new request");
  // 🍎 One light look, iPhone sizes (owner: "colors not mismatching ... the chat with Claude needs to be bigger, it looks tiny").
  const look = await page.evaluate(() => {
    const lum = (s) => { const [r, g, b] = (s.match(/[\d.]+/g) || []).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
    const sheet = document.querySelector('[data-hpd-smoke="fc-whatsnew"]');
    const bubble = document.querySelector('[data-hpd-smoke="fc-chat-stream"] .cc-me > p, [data-hpd-smoke="fc-chat-stream"] .cc-body > p');
    return { sheet: lum(getComputedStyle(sheet).backgroundColor), stream: lum(getComputedStyle(document.querySelector('[data-hpd-smoke="fc-chat-stream"]')).backgroundColor), header: lum(getComputedStyle(sheet.querySelector("header")).backgroundColor), font: parseFloat(getComputedStyle(bubble).fontSize), input: parseFloat(getComputedStyle(document.querySelector('[data-hpd-smoke="fc-chat-input"]')).fontSize), send: document.querySelector('[data-hpd-smoke="fc-chat-send"]').getBoundingClientRect().height };
  });
  assert.ok(look.sheet > 0.85 && look.stream > 0.85 && look.header > 0.85, `light all the way, no dark bars ${JSON.stringify(look)}`);
  assert.ok(look.font >= 18 && look.input >= 18 && look.send >= 44, `iPhone sizes ${JSON.stringify(look)}`);
  await wn.locator('[data-hpd-smoke="fc-chat-reply"]').first().click();
  await wn.locator('[data-hpd-smoke="fc-chat-replying"]').waitFor({ timeout: 5000 });
  // 8 Dec (owner: "some boxes here I cannot see they are too light on text color"): the tabs, bubbles and Reply buttons
  // all have clear contrast (at least 4.5 to 1, the usual rule for easy reading).
  const low = await page.evaluate(() => {
    const lum = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const out = [];
    for (const el of document.querySelectorAll('[data-hpd-smoke="fc-req-tabs"] button, [data-hpd-smoke="fc-chat-stream"] .cc-body > p, [data-hpd-smoke="fc-chat-stream"] .cc-me > p, [data-hpd-smoke="fc-chat-reply"]')) {
      let bg = null;
      for (let e = el; e && !bg; e = e.parentElement) { const v = rgb(getComputedStyle(e).backgroundColor); if (v.length >= 3 && (v[3] ?? 1) > 0.5) bg = v; }
      const fg = rgb(getComputedStyle(el).color);
      const [a, b] = [lum(fg), lum(bg || [5, 7, 12])].sort((x, y) => y - x);
      const ratio = (a + 0.05) / (b + 0.05);
      if (ratio < 4.5) out.push(`${el.textContent.trim().slice(0, 30)}: ${ratio.toFixed(2)}`);
    }
    return out;
  });
  assert.deepEqual(low, [], `easy to read: ${low.join(" | ")}`);
  // ✨ 15 Dec (owner: "a recommendation box in the Claude ... I like your recommendation"): Recommended cards right above
  // the writing box, swiped sideways; Do it sends it to Claude in one tap (no typing, no questions), Not now hides it.
  // (15 Dec, owner: "keep recommendation in the chat"): they stay there even while you answer one of my messages.
  const recs = wn.locator('[data-hpd-smoke="fc-chat-recs"]');
  await recs.waitFor({ timeout: 15000 });
  assert.equal(await wn.locator('[data-hpd-smoke="fc-chat-replying"]').count(), 1, "still answering, the cards are there");
  await wn.locator('[aria-label="Cancel the reply"]').click();
  const cards = recs.locator('[data-hpd-smoke="fc-chat-rec"]');
  assert.ok(await cards.count() >= 3, "several recommendations");
  // 17 Dec (owner: "I don't like the scrolling part in the chat"): the cards stack, nothing scrolls sideways in the chat.
  { const row = await recs.locator(".cc-recs-row").evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth })); assert.ok(row.sw <= row.cw + 2, `cards stack, no sideways scroll ${JSON.stringify(row)}`); }
  { const side = await wn.evaluate((sh) => [...sh.querySelectorAll("*")].filter((e) => { const st = getComputedStyle(e); return e.scrollWidth > e.clientWidth + 4 && /auto|scroll/.test(st.overflowX); }).map((e) => e.className.toString().slice(0, 40))); assert.deepEqual(side, [], "nothing in the chat scrolls sideways"); }
  { const st = await wn.locator('[data-hpd-smoke="fc-chat-stream"]').evaluate((e) => getComputedStyle(e).overflowY); assert.equal(st, "visible", "the talk list has no little scroll window of its own"); }
  { const b = await recs.boundingBox(); const box = await wn.locator('[data-hpd-smoke="fc-chat-box"]').boundingBox(); assert.ok(b && box && b.y < box.y, "right above the writing box"); }
  const firstId = await cards.first().getAttribute("data-id");
  await cards.first().locator('[data-hpd-smoke="fc-chat-rec-do"]').click();
  await recs.locator(`[data-id="${firstId}"] [data-hpd-smoke="fc-chat-rec-sent"]`).waitFor({ timeout: 10000 });
  await page.waitForFunction(() => true);
  assert.ok(posts.some((p) => /^CHANGE-REQUEST-/.test(p.key) && /^\(recommend\) /.test(p.patch?.text || "")), "Do it went to Claude");
  const secondId = await cards.nth(1).getAttribute("data-id");
  await cards.nth(1).locator('[data-hpd-smoke="fc-chat-rec-skip"]').click();
  await recs.locator(`[data-id="${secondId}"]`).waitFor({ state: "detached", timeout: 5000 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/claude-recs.png` });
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
  console.log("PASS Chat with Claude, Claude-app look: oldest at the top, newest at the bottom, one writing box at the bottom with ＋ and ↑, working star, 🤖 Claude notes, ideas behind one button, and 💡 Claude recommends sends 👍 Do it to Claude");
} finally {
  await browser.close();
}
