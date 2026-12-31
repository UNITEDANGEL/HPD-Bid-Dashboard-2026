// The bids screen opens on the map with a slim bar, one bid at a time (31 Dec). Tests pull it up, tap ☰ More and then the
// whole list, the way the owner does. Does nothing if the bids screen isn't open.
export async function openBidList(page, size = "full") {
  const list = page.locator('[data-hpd-smoke="fc-bids-list"]');
  try { await list.waitFor({ timeout: 8000 }); } catch { return; }
  // The bar comes when the bids are read (a plain handle until then), so a tap can miss: look again and tap what is there now.
  const more = page.locator('[data-hpd-smoke="fc-bids-collapse"]'), grab = page.locator('[data-hpd-smoke="fc-bidbar-grab"]');
  for (let i = 0; i < 16; i++) {
    const now = await list.getAttribute("data-size").catch(() => null);
    if (!now || now === size || (size === "half" && now === "full")) return;
    await ((await more.isVisible()) ? more : grab).click({ timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(650);
  }
  throw new Error("the list of bids did not open");
}
