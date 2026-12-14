// 💬 Requests as a chat (owner, 3 Dec: "I need to see clearly what requests have been made ... what I said before and what's
// going on with that"; "a box that we can talk back-and-forth and you can give me the recommendations"). At iPhone size,
// status server faked: Open / Done / All tabs with counts (Open = Claude still on it or you haven't checked it; Done =
// you tapped 👍); 💬 Reply on a request Claude is working on; a 💡 recommendation with 👍 Yes, do it (saved as your answer)
// and ✏️ Change it.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
const work = "20261203100000", rec = "20261203110000", checked = "20261203090000", unchecked = "20261203080000";
const overrides = {
  "CLAUDE-HEARTBEAT": { at: ago(2), every: 9 },
  [`CHANGE-REQUEST-${work}`]: { at: ago(50), text: "Make the worker card better" },
  [`CHANGE-REPLY-${work}`]: { status: "Working on it", workingAt: ago(3), updates: [{ at: ago(45), text: "💡 Big buttons on his page; I'm building it." }, { at: ago(40), text: "Working on it now." }], steps: [{ text: "Build", done: false }] },
  [`CHANGE-REQUEST-${rec}`]: { at: ago(45), text: "Better way to talk to the worker than WhatsApp?" },
  [`CHANGE-REPLY-${rec}`]: { status: "Waiting for you", workingAt: "", updates: [{ at: ago(30), text: "💡 Put the worker's page on his Home Screen once: new jobs show by themselves and his phone rings when you write.\nNo more links." }], steps: [] },
  [`CHANGE-REQUEST-${checked}`]: { at: ago(300), text: "Bigger notices" },
  [`CHANGE-REPLY-${checked}`]: { status: "Done", workingAt: "", updates: [{ at: ago(200), text: "Done." }], steps: [] },
  [`CHANGE-ANSWER-${checked}`]: { answers: [], ok: ago(100) },
  [`CHANGE-REQUEST-${unchecked}`]: { at: ago(400), text: "Move the clear button" },
  [`CHANGE-REPLY-${unchecked}`]: { status: "Done", workingAt: "", updates: [{ at: ago(350), text: "Moved." }], steps: [] },
};
const posts = [];
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => {
    if (r.request().method() === "POST") {
      const b = r.request().postDataJSON();
      if (b?.key && !/^(APP-ERRORS|VOICE-CHECK)/.test(b.key)) { posts.push(b); overrides[b.key] = { ...(overrides[b.key] || {}), ...b.patch }; }
      return r.fulfill({ json: { ok: true } });
    }
    return r.fulfill({ json: { ok: true, overrides, accepted: [] } });
  });
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&requests=1`, { waitUntil: "load", timeout: 180000 });
  const tabs = page.locator('[data-hpd-smoke="fc-req-tabs"]');
  await tabs.waitFor({ timeout: 60000 });
  assert.match(await tabs.innerText(), /Open\s*3[\s\S]*Done\s*1[\s\S]*All\s*4/, "counts: open 3 (incl. done but not checked), done 1, all 4");
  // 💬 Chat first (owner, 3 Dec: "interactive chat like you are"): everything in time order, newest at the bottom.
  const chat = page.locator('[data-hpd-smoke="fc-chat"]');
  await chat.waitFor({ timeout: 10000 });
  const lines = await chat.locator('[data-hpd-smoke="fc-chat-you"], [data-hpd-smoke="fc-chat-claude"]').allInnerTexts();
  const idx = (re) => lines.findIndex((l) => re.test(l));
  assert.ok(idx(/Move the clear button/) < idx(/Bigger notices/) && idx(/Bigger notices/) < idx(/Make the worker card better/) && idx(/Make the worker card better/) < idx(/Home Screen once/), `time order: ${lines.map((l) => l.slice(0, 30)).join(" | ")}`);
  assert.match(await chat.locator('[data-hpd-smoke="fc-chat-typing"]').innerText(), /working now[\s\S]*worker card/, "Claude is typing on the one it works on");
  const stream = chat.locator('[data-hpd-smoke="fc-chat-stream"]');
  assert.ok(await stream.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 4 || el.scrollHeight <= el.clientHeight), "opens at the newest message");
  // A new message from the box = a new request.
  // 14 Dec (owner: "no questions, more fluid"): a 💡 while Claude works says it's doing it; no Yes button to tap.
  await chat.locator('[data-hpd-smoke="fc-chat-going"]').first().waitFor({ timeout: 15000 });
  assert.equal(await chat.locator('[data-hpd-smoke="fc-chat-claude"]', { hasText: "Big buttons" }).locator('[data-hpd-smoke="fc-chat-yes"]').count(), 0, "Claude is doing it: nothing to answer");
  await chat.locator('[data-hpd-smoke="fc-chat-input"]').fill("Make the pins bigger");
  await chat.locator('[data-hpd-smoke="fc-chat-send"]').click();
  await page.waitForFunction(() => /Make the pins bigger/.test(document.querySelector('[data-hpd-smoke="fc-chat-stream"]')?.textContent || ""), null, { timeout: 15000 });
  assert.ok(posts.some((p) => /^CHANGE-REQUEST-/.test(p.key) && p.patch.text === "Make the pins bigger"), "sent as a new request");
  // ↩ Reply on a Claude message answers that request.
  await chat.locator('[data-hpd-smoke="fc-chat-claude"]', { hasText: "Working on it now" }).locator('[data-hpd-smoke="fc-chat-reply"]').click();
  assert.match(await chat.locator('[data-hpd-smoke="fc-chat-replying"]').innerText(), /Answering: Make the worker card better/);
  await chat.locator('[data-hpd-smoke="fc-chat-input"]').fill("Bigger buttons too");
  await chat.locator('[data-hpd-smoke="fc-chat-send"]').click();
  await page.waitForFunction(() => /Bigger buttons too/.test(document.querySelector('[data-hpd-smoke="fc-chat-stream"]')?.textContent || ""), null, { timeout: 15000 });
  assert.ok(posts.some((p) => p.key === `CHANGE-ANSWER-${work}` && p.patch.answers.some((a) => a.text === "Bigger buttons too")), "answer saved on that request");
  posts.length = 0;
  await page.locator('[data-hpd-smoke="fc-req-tab-open"]').click({ timeout: 60000 }); // 3 Dec: Your requests opens on 💬 Chat; the cards are under 🔧 Open
  const shown = async () => (await page.locator('[data-hpd-smoke="fc-change-thread"]').allInnerTexts()).join("\n");
  let txt = await shown();
  assert.match(txt, /Make the worker card better/);
  assert.match(txt, /Move the clear button/, "done but not checked yet stays open");
  assert.doesNotMatch(txt, /Bigger notices/, "checked = in Done");
  await page.locator('[data-hpd-smoke="fc-req-tab-done"]').click();
  txt = await shown();
  assert.match(txt, /Bigger notices/);
  assert.doesNotMatch(txt, /worker card/);
  await page.locator('[data-hpd-smoke="fc-req-tab-all"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="fc-change-thread"]').count(), 5, "4 + the one sent from the chat");
  await page.locator('[data-hpd-smoke="fc-req-tab-open"]').click();
  // 💬 Reply while Claude works on it.
  const w = page.locator('[data-hpd-smoke="fc-change-thread"]', { hasText: "worker card" });
  await w.locator('[data-hpd-smoke="fc-change-reply"]').click();
  await w.locator('[data-hpd-smoke="fc-change-answer-text"]').fill("Add the building picture too");
  await w.locator('[data-hpd-smoke="fc-change-answer-send"]').click();
  await page.waitForFunction(() => /Add the building picture too/.test([...document.querySelectorAll('[data-hpd-smoke="fc-change-thread"]')].find((e) => /worker card/.test(e.textContent))?.textContent || ""), null, { timeout: 10000 });
  assert.ok(posts.some((p) => p.key === `CHANGE-ANSWER-${work}` && p.patch.answers.some((a) => a.text === "Add the building picture too")), "reply saved for Claude");
  // 💡 Recommendation: Yes, do it.
  const r = page.locator('[data-hpd-smoke="fc-change-thread"]', { hasText: "WhatsApp" });
  const box = r.locator('[data-hpd-smoke="fc-change-recommend"]');
  assert.match(await box.innerText(), /Claude recommends[\s\S]*Home Screen once/);
  assert.doesNotMatch(await box.innerText(), /💡 Put/, "the 💡 marker isn't repeated in the text");
  assert.equal(await r.locator('[data-hpd-smoke="fc-recommend-change"]').count(), 1);
  await r.locator('[data-hpd-smoke="fc-recommend-yes"]').click();
  await page.waitForFunction(() => /Yes, do it/.test([...document.querySelectorAll('[data-hpd-smoke="fc-change-thread"]')].find((e) => /WhatsApp/.test(e.textContent))?.textContent || ""), null, { timeout: 10000 });
  const yes = posts.find((p) => p.key === `CHANGE-ANSWER-${rec}`);
  assert.ok(yes && /^👍 Yes, do it: Put the worker's page on his Home Screen once/.test(yes.patch.answers[0].text), "yes saved with what was recommended");
  assert.equal(await r.locator('[data-hpd-smoke="fc-recommend-yes"]').count(), 0, "answered: the buttons go");
  assert.deepEqual(errors, []);
  console.log("PASS requests chat: Open 3 / Done 1 / All 4 tabs, 💬 Reply while Claude works, 💡 recommendation with 👍 Yes, do it saved for Claude");
} finally {
  await browser.close();
}
