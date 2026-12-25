// 🎬 Smooth like a movie clip (owner, 15 Dec: "no more flicker ... screens move like a movie clip ... every tap answers
// at once ... Apple-style"). On a phone-size map:
//  - tapping a pin opens the job card as ONE View Transition, the tapped pin carrying the card's name (it grows into it);
//  - closing the card is a transition too (it glides down) and the card is gone after it;
//  - pressing a button gives the tiny vibration (navigator.vibrate) on phones that allow it;
//  - "Reduce motion" on the phone: no transitions, the card still opens at once;
//  - the worker page shows grey shapes (not a blank page) while it opens; no page errors anywhere.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

const spy = () => {
  try { localStorage.setItem("fc-motion", "on"); } catch { /* ignore */ } // test browsers have the moves off unless asked
  window.__vt = [];
  window.__buzz = 0;
  try { Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => { window.__buzz++; return true; } }); } catch { /* ignore */ }
  const real = document.startViewTransition?.bind(document);
  if (real) document.startViewTransition = (cb) => {
    const named = [...document.querySelectorAll("[style*='view-transition-name']")].map((el) => el.style.getPropertyValue("view-transition-name"));
    window.__vt.push({ named, card: !!document.querySelector("#fc-job-card") });
    return real(cb);
  };
};

async function mapPage(reducedMotion) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", reducedMotion });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  await c.addInitScript(spy);
  const page = await c.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
  while (await page.locator('[data-hpd-smoke="fc-critical-snooze"]').count()) await page.locator('[data-hpd-smoke="fc-critical-snooze"]').first().click();
  await page.waitForTimeout(800);
  return { c, page, errors };
}

async function openByPin(page) {
  const pins = page.locator(".leaflet-marker-icon:has(.fc-pin)");
  const n = Math.min(await pins.count(), 8);
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => { window.__vt = []; });
    await pins.nth(i).click({ force: true }).catch(() => undefined);
    try { await page.locator("#fc-job-card").waitFor({ timeout: 4000 }); return; } catch { /* a cluster or a busy pin: next one */ }
  }
  throw new Error("no pin opened a job card");
}

try {
  // 1) Smooth: pin grows into the card, the card glides down on close, buttons buzz.
  {
    const { c, page, errors } = await mapPage("no-preference");
    await openByPin(page);
    const opened = await page.evaluate(() => window.__vt);
    assert.ok(opened.length >= 1, "opening the card is a View Transition");
    assert.ok(opened.some((v) => !v.card && v.named.includes("fc-job-hero")), `the tapped pin grows into the card (${JSON.stringify(opened)})`);
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#fc-job-card")).viewTransitionName), "fc-job-hero");
    assert.equal(await page.evaluate(() => document.querySelectorAll("[style*='view-transition-name']").length), 0, "no name left on the pin afterwards");
    await page.evaluate(() => { window.__vt = []; window.__buzz = 0; });
    await page.locator(".fc-job-sheet-close").first().click();
    await page.locator("#fc-job-card").waitFor({ state: "detached", timeout: 5000 });
    const closed = await page.evaluate(() => window.__vt);
    assert.ok(closed.some((v) => v.card), "closing the card is a View Transition (it glides down)");
    assert.ok(await page.evaluate(() => window.__buzz) >= 1, "the button gave a tiny vibration");
    // Opening it again still works after a close (nothing stuck half-way).
    await openByPin(page);
    assert.deepEqual(errors, [], `no page errors: ${errors.join(" | ")}`);
    await c.close();
  }
  // 2) Reduce motion: no moves, the card still opens.
  {
    const { c, page, errors } = await mapPage("reduce");
    await openByPin(page);
    assert.equal((await page.evaluate(() => window.__vt)).length, 0, "Reduce motion: no transitions");
    await page.locator(".fc-job-sheet-close").first().click();
    await page.locator("#fc-job-card").waitFor({ state: "detached", timeout: 5000 });
    assert.deepEqual(errors, [], `no page errors: ${errors.join(" | ")}`);
    await c.close();
  }
  // 3) Worker page: grey shapes while it opens, never a blank page.
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
    const page = await c.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${baseUrl}/worker/`, { waitUntil: "commit", timeout: 180000 });
    const firstPaint = await page.waitForFunction(() => {
      const m = document.querySelector("main.ios-app");
      return m ? (m.querySelector(".fc-skel") ? "skeleton" : m.textContent.trim() ? "content" : "") : "";
    }, null, { timeout: 60000 }).then((h) => h.jsonValue());
    assert.ok(firstPaint === "skeleton" || firstPaint === "content", `worker page first paint is grey shapes or the page, never blank (${firstPaint})`);
    await page.locator('[data-hpd-smoke="worker-list"], [data-hpd-smoke="worker-empty"]').first().waitFor({ timeout: 60000 });
    assert.equal(await page.locator(".fc-skel").count(), 0, "the grey shapes are gone once the page is ready");
    assert.deepEqual(errors, [], `no page errors: ${errors.join(" | ")}`);
    await c.close();
  }
  console.log("motion test passed: pin grows into the card, card glides down, buttons buzz, reduce motion, worker grey shapes");
} finally {
  await browser.close();
}
