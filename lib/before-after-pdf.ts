// 🖼 Before and after side by side in the AFFIDAVIT package (1 Dec idea 4: "the package puts each room's 👍 before and
// 👍 after next to each other on one page, so HPD sees the fix at a glance"). One page per room that has both: the
// room's best Before (👍 first, else the first one taken) on the left, its best After on the right. The single photos
// stay in the package as before; this is one extra PDF.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { bestPhotos, roomOf } from "./best-photos";

type Row = { kind: string; mediaType: string; capturedAt: string; location?: string; dataUrl: string; id?: string };
export type Pair<T> = { room: string; before: T; after: T };

export function beforeAfterPairs<T extends Row>(rows: T[], good: Set<string>, max = 8, order: { before?: string[]; after?: string[] } = {}): Pair<T>[] {
  const ordered = bestPhotos(rows.filter((r) => r.mediaType === "image" && (r.kind === "before" || r.kind === "after")), good, false, order);
  const rooms: string[] = [];
  for (const r of ordered) { const k = roomOf(r.location); if (!rooms.includes(k)) rooms.push(k); }
  const out: Pair<T>[] = [];
  for (const k of rooms) {
    const before = ordered.find((r) => r.kind === "before" && roomOf(r.location) === k);
    const after = ordered.find((r) => r.kind === "after" && roomOf(r.location) === k);
    if (!before || !after) continue;
    const label = String(before.location || after.location || "").split(" · ")[0].trim();
    out.push({ room: label || "Photos", before, after });
    if (out.length >= max) break;
  }
  return out;
}

// 📷 16 Dec plan (item 27): the proof photo of each 🚫 Can't do place (the worker's photo of the alarm / the lock, saved with
// that place) gets its own page in the same PDF, with the place and the reason under it. skips = skipsOf / skipsFromNote
// (key = the place, lower case). A place that has both a Before and an After was done after all: no Can't do page.
export type CantDo<T> = { room: string; reason: string; photo: T };
export function cantDoPhotos<T extends Row>(rows: T[], skips: Record<string, string>, good: Set<string> = new Set(), order: { before?: string[]; after?: string[] } = {}, max = 8): CantDo<T>[] {
  const keys = Object.keys(skips || {}).filter(Boolean);
  if (!keys.length) return [];
  const ordered = bestPhotos(rows.filter((r) => r.mediaType === "image" && (r.kind === "before" || r.kind === "after")), good, false, order);
  const keyOf = (r: T) => roomOf(r.location).slice(0, 40).trim();
  const out: CantDo<T>[] = [];
  for (const k of keys) {
    const mine = ordered.filter((r) => keyOf(r) === k);
    if (!mine.length || (mine.some((r) => r.kind === "before") && mine.some((r) => r.kind === "after"))) continue;
    const label = String(mine[0].location || "").split(" · ")[0].trim();
    out.push({ room: label || k, reason: String(skips[k] || "").trim() || "No reason given", photo: mine[0] });
    if (out.length >= max) break;
  }
  return out;
}

// 📋 16 Dec plan (item 29): one line per 🚫 Can't do place for the package review screen: the place, the reason, and
// whether its proof photo is in (photo = it gets a Can't do page; done = it has a Before and an After after all).
export type CantDoLine = { room: string; reason: string; photo: boolean; done: boolean };
export function cantDoLines<T extends Row>(rows: T[], skips: Record<string, string>, cantDo: CantDo<T>[] = []): CantDoLine[] {
  const images = rows.filter((r) => r.mediaType === "image" && (r.kind === "before" || r.kind === "after"));
  const keyOf = (r: T) => roomOf(r.location).slice(0, 40).trim();
  return Object.keys(skips || {}).filter(Boolean).slice(0, 12).map((k) => {
    const mine = images.filter((r) => keyOf(r) === k);
    const done = mine.some((r) => r.kind === "before") && mine.some((r) => r.kind === "after");
    const page = cantDo.find((c) => keyOf(c.photo) === k);
    const label = page?.room || String(mine[0]?.location || "").split(" · ")[0].trim() || k.toUpperCase();
    return { room: label, reason: String(skips[k] || "").trim() || "No reason given", photo: Boolean(page), done };
  });
}

// pdf-lib's built-in font only has plain letters: anything else (emoji, accents it can't draw) is left out.
const plain = (s: string) => String(s || "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
const bytesOf = (dataUrl: string) => { const b = atob(dataUrl.slice(dataUrl.indexOf(",") + 1)); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };
const day = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric" }) : ""; };

export async function beforeAfterPdf<T extends Row>(pairs: Pair<T>[], info: { jobId: string; address?: string }, shrink: (dataUrl: string) => Promise<string> = async (d) => d, cantDo: CantDo<T>[] = []): Promise<Uint8Array | null> {
  if (!pairs.length && !cantDo.length) return null;
  const doc = await PDFDocument.create();
  doc.setTitle(`${info.jobId} before and after`);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const W = 792, H = 612, M = 28, GAP = 16, BOX_W = (W - 2 * M - GAP) / 2, BOX_H = H - 2 * M - 74;
  let pages = 0;
  for (const p of pairs) {
    const imgs = [];
    for (const r of [p.before, p.after]) {
      try {
        const d = await shrink(r.dataUrl);
        imgs.push(/^data:image\/png/i.test(d) ? await doc.embedPng(bytesOf(d)) : /^data:image\/jpe?g/i.test(d) ? await doc.embedJpg(bytesOf(d)) : null);
      } catch { imgs.push(null); }
    }
    if (!imgs[0] || !imgs[1]) continue;
    const page = doc.addPage([W, H]);
    pages++;
    page.drawText(plain(`${info.jobId}${info.address ? ` - ${info.address}` : ""}`).slice(0, 110), { x: M, y: H - M - 12, size: 11, font, color: rgb(0.25, 0.25, 0.3) });
    page.drawText(plain(p.room.toUpperCase()).slice(0, 60) || "PHOTOS", { x: M, y: H - M - 36, size: 20, font: bold, color: rgb(0.05, 0.05, 0.1) });
    [["BEFORE", p.before, imgs[0]], ["AFTER", p.after, imgs[1]]].forEach(([label, row, img], i) => {
      const x = M + i * (BOX_W + GAP), top = H - M - 60;
      const r = row as T, im = img as NonNullable<(typeof imgs)[number]>;
      page.drawRectangle({ x, y: top - 22, width: BOX_W, height: 22, color: i ? rgb(0.13, 0.55, 0.3) : rgb(0.8, 0.3, 0.1) });
      page.drawText(`${label}${day(r.capturedAt) ? `  ${day(r.capturedAt)}` : ""}`, { x: x + 8, y: top - 16, size: 12, font: bold, color: rgb(1, 1, 1) });
      const k = Math.min(BOX_W / im.width, (BOX_H - 26) / im.height);
      const w = im.width * k, h = im.height * k;
      page.drawImage(im, { x: x + (BOX_W - w) / 2, y: top - 26 - h - ((BOX_H - 26) - h) / 2, width: w, height: h });
    });
  }
  // 🚫 One page per Can't do place: the place on top, its proof photo, and "CAN'T DO: <reason>" in a red bar under it.
  for (const c of cantDo) {
    let im = null;
    try {
      const d = await shrink(c.photo.dataUrl);
      im = /^data:image\/png/i.test(d) ? await doc.embedPng(bytesOf(d)) : /^data:image\/jpe?g/i.test(d) ? await doc.embedJpg(bytesOf(d)) : null;
    } catch { im = null; }
    if (!im) continue;
    const page = doc.addPage([W, H]);
    pages++;
    page.drawText(plain(`${info.jobId}${info.address ? ` - ${info.address}` : ""}`).slice(0, 110), { x: M, y: H - M - 12, size: 11, font, color: rgb(0.25, 0.25, 0.3) });
    page.drawText(plain(c.room.toUpperCase()).slice(0, 60) || "PHOTO", { x: M, y: H - M - 36, size: 20, font: bold, color: rgb(0.05, 0.05, 0.1) });
    const top = H - M - 50, barH = 44, photoH = top - M - barH - 8, photoW = W - 2 * M;
    const k = Math.min(photoW / im.width, photoH / im.height);
    const w = im.width * k, h = im.height * k;
    page.drawImage(im, { x: M + (photoW - w) / 2, y: M + barH + 8 + (photoH - h) / 2, width: w, height: h });
    page.drawRectangle({ x: M, y: M, width: photoW, height: barH, color: rgb(0.75, 0.1, 0.1) });
    page.drawText(plain(`CAN'T DO: ${c.reason.toUpperCase()}`).slice(0, 70), { x: M + 10, y: M + 24, size: 16, font: bold, color: rgb(1, 1, 1) });
    page.drawText(plain(`Proof photo${day(c.photo.capturedAt) ? ` taken ${day(c.photo.capturedAt)}` : ""}`), { x: M + 10, y: M + 8, size: 10, font, color: rgb(1, 1, 1) });
  }
  return pages ? doc.save() : null;
}
