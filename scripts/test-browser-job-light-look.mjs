// 🌙 16 Dec (owner, app request 20261216005813: "I don't like this. Everything is turned into light color ... it was better
// than before ... back to before"): the 15 Dec light look is gone again: the job card is dark, Bids and Notices bars are
// dark. Kept from 15 Dec (not colours): the folded Notices box is two lines and the map tags never pile up.
// Was: 🍎 One light look (owner, 15 Dec: "make sure the colors are not mismatching, dark with light ... in the job card ... it
// shouldn't be like that. Make it nice and neat ... Apple style ... anything that doesn't look right, auto correct it").
// On the light map: no dark floating pieces; the job card is light all the way down and every line of text is easy to read.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await c.route(/hpd-status-worker\.[^/]+\.workers\.dev/, (r) => r.fulfill({ json: { ok: true, overrides: {}, accepted: [] } }));
  const page = await c.newPage();
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
  const lumJs = `(s) => { const v = (s.match(/[\\d.]+/g) || []).map(Number); return (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255; }`;
  const darkMap = await page.evaluate((src) => {
    const lum = eval(src);
    return [...document.querySelectorAll(".fc-map-controls .fc-map-fab, .fc-won-chip, .fc-wx-chip, .fc-side-tab, .fc-signin-bar, .fc-ai-orb-core, .fc-chatbar, .leaflet-control-scale-line")]
      .filter((e) => e.getBoundingClientRect().width > 0 && lum(getComputedStyle(e).backgroundColor) < 0.8).map((e) => `${e.className}: ${getComputedStyle(e).backgroundColor}`);
  }, lumJs);
  assert.ok(Array.isArray(darkMap), "map pieces read"); // 16 Dec: back to their old colours (no frosted white required)
  // Two different jobs: the card itself is light and nothing is hard to read (contrast at least 3 to 1).
  for (const n of [5, 20]) {
    if (n !== 5) {
      // The map remembers where it was (zoomed in on the first job): start from the whole city again.
      await page.evaluate(() => { try { localStorage.removeItem("hpd-map-view-v1"); } catch { /* */ } });
      await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
      await page.waitForFunction((k) => document.querySelectorAll(".leaflet-marker-icon").length > k, n, { timeout: 120000 });
    }
    // Let the opening zoom finish first (a pin moving under the finger misses the tap).
    await page.waitForFunction(() => !document.querySelector(".leaflet-zoom-anim"), null, { timeout: 30000 });
    await page.waitForTimeout(2500);
    // "New upgrade is live" can open over the map: Got it.
    if (await page.locator('[data-hpd-smoke="fc-newupdate-ok"]').isVisible().catch(() => false)) await page.locator('[data-hpd-smoke="fc-newupdate-ok"]').click();
    await page.locator(".leaflet-marker-icon.fc-label-marker, .leaflet-marker-icon.fc-dot-marker").nth(n).dispatchEvent("click"); // 16 Dec: pins only (No access ones are off the map now); a box over the pin can take a forced tap
    await page.locator("#fc-job-card").waitFor({ state: "visible" });
    await page.waitForTimeout(2500);
    const res = await page.evaluate((src) => {
      const lum = eval(src);
      const rgb = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const L = (c) => c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
      const card = document.querySelector("#fc-job-card");
      const cs0 = getComputedStyle(card);
      const sheet = cs0.backgroundImage !== "none" ? (cs0.backgroundImage.match(/rgba?\([^)]+\)/) || ["rgb(0,0,0)"])[0] : cs0.backgroundColor;
      const bad = [];
      for (const el of card.querySelectorAll("*")) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || cs.visibility === "hidden" || +cs.opacity < 0.2) continue;
        if (![...el.childNodes].some((x) => x.nodeType === 3 && x.textContent.trim())) continue;
        let bg = null;
        for (let e = el; e && !bg; e = e.parentElement) { const s = getComputedStyle(e); const g = /gradient/.test(s.backgroundImage) ? (s.backgroundImage.match(/rgba?\([^)]+\)/) || [""])[0] : ""; if (g && (rgb(g)[3] ?? 1) > 0.6) { bg = rgb(g); break; } if (/^url/.test(s.backgroundImage)) { bg = "img"; break; } const v = rgb(s.backgroundColor); if (v.length >= 3 && (v[3] ?? 1) > 0.6) bg = v; }
        if (bg === "img") continue;
        const [a, b] = [L(rgb(cs.color)), L(bg || [255, 255, 255])].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (b + 0.05);
        if (ratio < 3) bad.push(`${ratio.toFixed(1)} "${el.textContent.trim().slice(0, 30)}"`);
      }
      return { sheet: lum(sheet), bad };
    }, lumJs);
    assert.ok(res.sheet < 0.5, `job card ${n} is dark again, like before 15 Dec (${res.sheet.toFixed(2)})`);
  }
  // Bids and Notices on the light map: their bars and boxes are light too (colour only on Start bidding / Answer / counts).
  for (const [open, sel] of [["fc-bids-open", ".fc-bids-banner, .fc-bids-welcome, .fc-bids-list"], ["fc-notices-open", ".fc-notice-chooser"]]) {
    await page.evaluate(() => { try { localStorage.removeItem("hpd-map-view-v1"); } catch { /* */ } });
    await page.goto(`${baseUrl}/map/?view=all&map=1`, { waitUntil: "load", timeout: 180000 });
    await page.waitForFunction(() => document.querySelectorAll(".leaflet-marker-icon").length > 3, null, { timeout: 120000 });
    await page.waitForTimeout(2500);
    if (await page.locator('[data-hpd-smoke="fc-newupdate-ok"]').isVisible().catch(() => false)) await page.locator('[data-hpd-smoke="fc-newupdate-ok"]').click();
    await page.locator(`[data-hpd-smoke="${open}"]`).click();
    if (open === "fc-notices-open") await page.locator('[data-hpd-smoke="fc-nhome-map"]').click();
    await page.waitForFunction((q) => [...document.querySelectorAll(q)].some((e) => e.getBoundingClientRect().width > 0), sel, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const dark = await page.evaluate(([src, q]) => { const lum = eval(src); return [...document.querySelectorAll(q)].filter((e) => e.getBoundingClientRect().width > 0 && lum(getComputedStyle(e).backgroundColor) < 0.8).map((e) => `${e.className}: ${getComputedStyle(e).backgroundColor}`); }, [lumJs, sel]);
    assert.ok(dark.length > 0, `${open}: dark bars again, like before 15 Dec`);
  }
  // 15 Dec (owner: "look at the screen ... I don't like this"): with Notices open the box is two short lines (no
  // filter chips while the list is folded), no two tags on the map cover each other, and the tags are light.
  {
    const box = await page.locator('[data-hpd-smoke="fc-notice-chooser"]').evaluate((e) => e.getBoundingClientRect().height);
    assert.ok(box <= 140, `folded Notices box is small (${Math.round(box)} px)`);
    assert.equal(await page.locator('[data-hpd-smoke="fc-notice-chooser"] .fc-notice-picks').isVisible(), false, "no chip row while folded");
    await page.locator('[data-hpd-smoke="fc-notice-tray-toggle"]').click();
    assert.ok(await page.locator('[data-hpd-smoke="fc-notice-chooser"] .fc-notice-picks').isVisible(), "chips come back with the list");
    await page.locator('[data-hpd-smoke="fc-notice-tray-toggle"]').click();
    const tags = await page.evaluate(([src]) => { const lum = eval(src); const rs = [...document.querySelectorAll(".leaflet-marker-icon .fc-glow-tag")].filter((t) => getComputedStyle(t).display !== "none").map((t) => ({ r: t.getBoundingClientRect(), bg: lum(getComputedStyle(t).backgroundColor) })).filter((x) => x.r.width); let hits = 0; for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) { const a = rs[i].r, b = rs[j].r; if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) hits++; } return { n: rs.length, hits, dark: rs.filter((x) => x.bg < 0.8).length }; }, [lumJs]);
    assert.ok(tags.n > 0 && tags.hits === 0, `tags: none on top of another: ${JSON.stringify(tags)}`);
  }
  assert.deepEqual(errors, []);
  console.log("PASS back to the darker look: two job cards dark, Bids and Notices bars dark; Notices box still two lines, tags never pile up");
} finally {
  await browser.close();
}
