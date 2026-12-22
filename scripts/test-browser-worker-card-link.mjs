// 👷 21 Dec (owner: "a follow up with worker linked to the original job card, so a link to the worker job card"): the
// next-step box has "📱 Open the worker's job card" — his page for the same job, with his upload pass. And (owner: "when I
// scroll down all I see is the X and the purple button … I should have the work order number, address all the time"):
// once the card is scrolled, the dark top bar shows the job number and address, clear of 🔊 and ✕.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const PASS = "t1.AAAAAAAAAAAAAAAAAAAAAA";
try {
  const c = await browser.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.route(/\/api\/drive\/worker-/, (r) => r.fulfill({ json: { messages: [], files: [] } }));
  await c.route(/\/api\/drive\/worker-ticket/, (r) => r.fulfill({ json: { pass: PASS } }));
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1&job=TEST-0001`, { waitUntil: "load", timeout: 180000 });
  await page.locator("#fc-job-card").waitFor({ timeout: 120000 });

  // The link sits in the next-step box.
  const btn = page.locator('.jc-flow [data-hpd-smoke="jc-worker-card"]');
  await btn.scrollIntoViewIfNeeded();
  assert.match(await btn.innerText(), /Open the worker's job card/);
  const [pop] = await Promise.all([page.waitForEvent("popup"), btn.click()]);
  await pop.waitForURL(/\/worker\/#/, { timeout: 20000 });
  const url = pop.url();
  assert.match(url, /\/worker\/#o=TEST-0001/, url);
  assert.ok(url.includes(`k=${encodeURIComponent(PASS)}`), `his upload pass rides along: ${url}`);
  const opened = await pop.waitForFunction(() => /TEST-0001/.test(document.body?.innerText || ""), null, { timeout: 30000 }).then(() => true, () => false);
  assert.ok(opened, `his page opens on the same job: ${(await pop.locator("body").innerText()).slice(0, 300)}`);
  // 👷 22 Dec (owner: "I want real job card for worker"): same order as the boss's card, number + address stay on top.
  const top = (k) => pop.locator(`[data-hpd-smoke="${k}"]`).first().evaluate((e) => Math.round(e.getBoundingClientRect().top));
  const seen = {}; for (const k of ["worker-id", "worker-address", "worker-building", "worker-next", "worker-nav", "worker-work"]) seen[k] = await top(k);
  assert.deepEqual(Object.values(seen), Object.values(seen).slice().sort((a, b) => a - b), `card order: ${JSON.stringify(seen)}`);
  assert.equal(await pop.locator('[data-hpd-smoke="worker-road"] li').count(), 6);
  assert.equal(await pop.locator('[data-hpd-smoke="worker-road"] li.is-now').innerText(), "Arrive");
  const row = await pop.evaluate(() => ["worker-next-go", "worker-call-tenant", "worker-text-tenant"].map((k) => { const r = document.querySelector(`[data-hpd-smoke="${k}"]`).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top)]; }));
  assert.ok(row[0][1] <= row[1][0] && row[1][1] <= row[2][0] && row[2][1] <= 400 && row.every((r) => Math.abs(r[2] - row[0][2]) < 4), `button, Call, Text in one row: ${JSON.stringify(row)}`);
  assert.match(await pop.locator('[data-hpd-smoke="worker-text-tenant"]').getAttribute("href"), /^sms:\d+/);
  await pop.evaluate(() => window.scrollTo(0, 900)); await pop.waitForTimeout(300);
  const bar2 = await pop.locator('[data-hpd-smoke="worker-top-address"]').boundingBox();
  assert.ok(bar2 && bar2.y >= 0 && bar2.y < 120, `address stays on top when scrolled: ${JSON.stringify(bar2)}`);
  assert.equal(await pop.locator("main .ios-navbar").evaluate((e) => getComputedStyle(e).backgroundColor), "rgb(11, 18, 32)", "solid top bar: nothing shows through it");
  assert.ok(await pop.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll");
  // Opened again with no link: the test job is still on this phone.
  await pop.goto(`${baseUrl}/worker/`, { waitUntil: "load" });
  await pop.locator('[data-hpd-smoke="worker-list-job"][data-job="TEST-0001"]').waitFor({ timeout: 30000 });
  await pop.close();

  // 📞 Call / Text sit beside the next-step button, in a dark box.
  const act = await page.evaluate(() => {
    const flow = document.querySelector('[data-hpd-smoke="jc-flow"]');
    const go = flow.querySelector('[data-hpd-smoke="jc-flow-next"]')?.getBoundingClientRect();
    const call = flow.querySelector('[data-hpd-smoke="jc-flow-call"]')?.getBoundingClientRect();
    const text = flow.querySelector('[data-hpd-smoke="jc-flow-text"]')?.getBoundingClientRect();
    const bg = getComputedStyle(flow).backgroundImage;
    return { go: go && [go.left, go.right, go.top], call: call && [call.left, call.top], text: text && [text.left, text.top], bg };
  });
  assert.ok(act.go && act.call && act.text, `Call / Text in the next-step box: ${JSON.stringify(act)}`);
  assert.ok(Math.abs(act.call[1] - act.go[2]) < 4 && act.call[0] >= act.go[1] && act.text[0] > act.call[0], `beside the button: ${JSON.stringify(act)}`);
  assert.match(act.bg, /rgb\(23, 34, 74\)/, `dark next-step box: ${act.bg}`);

  // Scrolled: the dark bar shows the number and address, left of the 🔊 / ✕ buttons.
  await page.evaluate(() => { const card = document.querySelector("#fc-job-card"); const sc = [...card.querySelectorAll("*")].find((e) => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY)) || card; sc.scrollTop = 1400; sc.dispatchEvent(new Event("scroll")); });
  await page.waitForFunction(() => document.querySelector("#fc-job-card")?.classList.contains("is-scrolled"), null, { timeout: 10000 });
  const bar = await page.evaluate(() => {
    const t = document.querySelector('[data-hpd-smoke="jc-top-strip-text"]'); const r = t.getBoundingClientRect();
    const read = document.querySelector(".fc-job-read").getBoundingClientRect();
    const b = t.querySelector("b"), s = t.querySelector("small");
    return { text: t.innerText, h: r.height, numRight: b.getBoundingClientRect().right, addrRight: s.getBoundingClientRect().right, readLeft: read.left, color: getComputedStyle(b).color, top: r.top, readTop: read.top };
  });
  assert.ok(bar.h > 30, `bar shows: ${JSON.stringify(bar)}`);
  assert.match(bar.text, /^TEST-0001\n.*\S/, bar.text);
  assert.ok(bar.numRight <= bar.readLeft && bar.addrRight <= bar.readLeft + 1, `clear of 🔊: ${JSON.stringify(bar)}`);
  assert.equal(bar.color, "rgb(255, 255, 255)");
  assert.deepEqual(errors, []);
  console.log(`PASS worker card link: next-step box opens his page for TEST-0001 with his pass; scrolled bar shows "${bar.text.replace(/\n/g, " · ")}"`);
} finally { await browser.close(); }
