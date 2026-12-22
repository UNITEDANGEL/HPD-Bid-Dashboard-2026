// 💬 18 Dec (owner: "I don't like this thing that keeps popping up ... take that out ... I'd rather have a little pop-up
// right next to the thing that was new"): a phone that had the app before gets NO big purple pop-up after an update;
// a small 🆕 bubble points at a new thing on screen (➡ Next closest here), once; a tap closes it and it doesn't come back.
// A fresh install sees neither.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { routePrivate } from "./private-route-for-tests.mjs";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const shots = process.env.SHOTS || "";
const news = await (await fetch(`${baseUrl}/data/whats-new.json`)).json();
// The app gathers spots from every recent version (SpotTips.tsx), not only the newest one.
const spot = news.versions.flatMap((v) => v.spots || []).find((s) => s.at === "fc-next-closest");
assert.ok(spot, "whats-new has a spot tip for ➡ Next closest");
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
async function open(old) {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", geolocation: { latitude: 40.7646, longitude: -73.959 }, permissions: ["geolocation"] });
  await routePrivate(c);
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => (r.request().method() === "POST" ? r.fulfill({ json: { ok: true } }) : r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } })));
  if (old) await c.addInitScript(() => { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("hpd-version-seen", "older"); localStorage.setItem("hpd-whatsnew-seen", "[]"); localStorage.setItem("hpd-spot-armed", "1"); sessionStorage.setItem("seeded", "1"); } });
  const p = await c.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await p.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
  return { c, p, errors };
}
try {
  {
    const { c, p, errors } = await open(true);
    await p.locator('[data-hpd-smoke="fc-next-closest"]').waitFor({ timeout: 30000 });
    const tip = p.locator('[data-hpd-smoke="fc-spot-tip"]');
    await tip.waitFor({ timeout: 8000 });
    assert.match(await tip.innerText(), /Next closest/);
    assert.equal(await p.locator('[data-hpd-smoke="fc-newupdate"]').count(), 0, "no big purple pop-up");
    // The bubble sits right by the chip (within ~60 px), not in the middle of the screen.
    const a = await p.locator('[data-hpd-smoke="fc-next-closest"]').boundingBox(), b = await tip.boundingBox();
    assert.ok(Math.abs(b.y - (a.y + a.height)) < 60 || Math.abs(a.y - (b.y + b.height)) < 60, `bubble next to the chip: ${JSON.stringify({ a, b })}`);
    if (shots) await p.screenshot({ path: `${shots}/spot-tip.png` });
    await tip.click();
    await tip.waitFor({ state: "detached", timeout: 3000 });
    await p.reload({ waitUntil: "load" });
    await p.waitForTimeout(6000);
    assert.equal(await p.locator('[data-hpd-smoke="fc-spot-tip"]').filter({ hasText: "Next closest" }).count(), 0, "it doesn't come back");
    assert.equal(await p.locator('[data-hpd-smoke="fc-newupdate"]').count(), 0);
    assert.deepEqual(errors, []);
    await c.close();
  }
  {
    const { c, p } = await open(false);
    await p.waitForTimeout(6000);
    assert.equal(await p.locator('[data-hpd-smoke="fc-spot-tip"], [data-hpd-smoke="fc-newupdate"]').count(), 0, "fresh install: no pop-ups");
    await c.close();
  }
  console.log("PASS new update: no big purple pop-up; a small 🆕 bubble next to ➡ Next closest, once; none on a fresh install");
} finally { await browser.close(); }
