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

// pdf-lib's built-in font only has plain letters: anything else (emoji, accents it can't draw) is left out.
const plain = (s: string) => String(s || "").normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim();
const bytesOf = (dataUrl: string) => { const b = atob(dataUrl.slice(dataUrl.indexOf(",") + 1)); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };
const day = (iso: string) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric" }) : ""; };

export async function beforeAfterPdf<T extends Row>(pairs: Pair<T>[], info: { jobId: string; address?: string }, shrink: (dataUrl: string) => Promise<string> = async (d) => d): Promise<Uint8Array | null> {
  if (!pairs.length) return null;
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
  return pages ? doc.save() : null;
}
