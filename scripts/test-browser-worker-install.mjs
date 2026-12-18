// 📲 18 Dec (owner: "give me the worker app so I can download it on the worker's phone"): opening his list link keeps it
// on the phone, so the Home Screen icon (/worker/, no link) still shows his jobs; the "📲 Put this app on your phone"
// button shows in the browser (not the installed app), iPhone gets the Safari → Share → Add to Home Screen lines, and
// the page never scrolls sideways at 390 px.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const mock = async (c) => {
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, jobs: [], messages: [], files: [] } }));
  await c.route(/\/api\/drive\/worker-/, (r) => r.fulfill({ json: { ok: true, files: [], messages: [] } }));
};
const LIST = "#w=EQ15239.1a2.ABCDEFGHIJKLMNOPQRSTUV.4B~EQ15489.1a2.ABCDEFGHIJKLMNOPQRSTUV";
try {
  // Android-style phone, in the browser.
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await mock(c);
  const page = await c.newPage();
  await page.goto(`${baseUrl}/worker/${LIST}`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-list-job"]').count(), 2);
  assert.ok((await page.evaluate(() => localStorage.getItem("hpd-worker-list") || "")).startsWith("#"), "his list is kept on the phone");

  // The icon opens /worker/ with no link: his jobs come back.
  await page.goto(`${baseUrl}/worker/`, { waitUntil: "load" });
  await page.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  assert.equal(await page.locator('[data-hpd-smoke="worker-list-job"]').count(), 2, "both jobs when reopened with no link");

  // Not installed: the button shows, big and readable, no sideways scroll.
  const btn = page.locator('[data-hpd-smoke="worker-install-btn"]');
  await btn.waitFor({ timeout: 30000 });
  assert.match(await btn.innerText(), /Put this app on your phone/);
  const look = await page.evaluate(() => {
    const b = document.querySelector('[data-hpd-smoke="worker-install-btn"]');
    const box = document.querySelector('[data-hpd-smoke="worker-install"]');
    return { h: b.getBoundingClientRect().height, font: parseFloat(getComputedStyle(b).fontSize), bg: getComputedStyle(box).backgroundColor, wide: document.documentElement.scrollWidth - window.innerWidth };
  });
  assert.ok(look.h >= 44 && look.font >= 18, `big button (${look.h}px, ${look.font}px text)`);
  assert.equal(look.bg, "rgb(0, 0, 0)", "dark box, no white box");
  assert.ok(look.wide <= 0, `no sideways scroll (${look.wide}px)`);
  // No install prompt from Chrome here: a tap shows the steps, Close hides them.
  await btn.click();
  await page.locator('[data-hpd-smoke="worker-install-help"]').waitFor({ timeout: 10000 });
  assert.match(await page.locator('[data-hpd-smoke="worker-install-help"]').innerText(), /Add to Home Screen/);
  await page.locator('[data-hpd-smoke="worker-install-close"]').click();
  assert.equal(await page.locator('[data-hpd-smoke="worker-install-help"]').count(), 0);
  // Spanish.
  await page.locator('[data-hpd-smoke="worker-lang"]').click();
  await page.waitForFunction(() => /Pon esta app en tu teléfono/.test(document.querySelector('[data-hpd-smoke="worker-install-btn"]')?.textContent || ""));
  await c.close();

  // iPhone in Safari: the two lines show right away.
  const ios = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1" });
  await mock(ios);
  const ip = await ios.newPage();
  await ip.goto(`${baseUrl}/worker/${LIST}`, { waitUntil: "load" });
  await ip.locator('[data-hpd-smoke="worker-install-help"]').waitFor({ timeout: 30000 });
  assert.match(await ip.locator('[data-hpd-smoke="worker-install-help"]').innerText(), /Safari[\s\S]*Share ⬆[\s\S]*Add to Home Screen/);
  await ios.close();

  // Installed app (display-mode: standalone): no button.
  const app = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await mock(app);
  await app.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (/display-mode:\s*standalone/.test(q) ? { matches: true, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false } : real(q));
  });
  const ap = await app.newPage();
  await ap.goto(`${baseUrl}/worker/${LIST}`, { waitUntil: "load" });
  await ap.locator('[data-hpd-smoke="worker-list"]').waitFor({ timeout: 30000 });
  await ap.waitForTimeout(500);
  assert.equal(await ap.locator('[data-hpd-smoke="worker-install"]').count(), 0, "no install button inside the installed app");
  await app.close();
  console.log("PASS worker install: list kept → icon (/worker/) shows his 2 jobs; 📲 button in the browser (big, dark, no sideways scroll, Spanish), iPhone Safari steps, hidden in the installed app");
} finally {
  await browser.close();
}
