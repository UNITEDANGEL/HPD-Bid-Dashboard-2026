import { compactImageDataUrl, dataUrlByteLength, type FieldMedia } from "./field-photo-store";
import { compressEmailVideo } from "./email-video";

// Reserve space for base64/MIME encoding and message headers below a 25 MB envelope.
export const EMAIL_ZIP_MAX_BYTES = 18_000_000;

export async function fitEmailVideos(rows: FieldMedia[], reservedBytes: number, progress: (message: string) => void,
  compress = compressEmailVideo, inDrive: (row: FieldMedia) => Promise<boolean> = async () => false) {
  // 1 Dec (owner, ER09330: "it's not letting me generate the affidavit and invoices", stuck on "Preparing..."): the size
  // comes from the saved text's length, not by decoding every 47 MB video again and again (that froze the phone).
  const size = (row: FieldMedia) => dataUrlByteLength(row.dataUrl);
  const total = rows.reduce((sum, row) => sum + size(row), reservedBytes);
  if (total <= EMAIL_ZIP_MAX_BYTES) return rows;
  const videos = rows.filter(row => row.mediaType === "video");
  const videoBytes = videos.reduce((sum, row) => sum + size(row), 0);
  progress(`Making ${videos.length} video${videos.length === 1 ? "" : "s"} (${Math.round(videoBytes / 1_000_000)} MB) fit in the email... Keep this screen open.`);
  const available = EMAIL_ZIP_MAX_BYTES - (total - videoBytes);
  if (!videoBytes || available <= 0) throw new Error("Photos and documents exceed the email budget. No evidence removed.");
  // 1 Dec (owner, ER09330: "I'm unable to generate the email package"): a video this phone can't shrink (or that stays
  // too big) is left out of the EMAIL copy only, instead of stopping the whole package; the original stays saved on the
  // job card. The names come back on .leftOut so the screen can say so.
  const copies: FieldMedia[] & { leftOut?: string[]; leftOutRows?: FieldMedia[] } = [];
  const leftOut: string[] = [];
  const leftOutRows: FieldMedia[] = [];
  for (const row of rows) {
    if (row.mediaType !== "video") { copies.push(row); continue; }
    const budget = Math.floor(available * size(row) / videoBytes);
    // 2 Dec (owner, ER09330: "it worked but took a lot of time, why"): shrinking a big video on the iPhone takes minutes
    // (and often fails at the end). A video already saved in Google Drive goes in as its link right away instead.
    if (await inDrive(row).catch(() => false)) { leftOut.push(row.name); leftOutRows.push(row); continue; }
    progress(`Compressing ${row.name} for email... Keep this screen open.`);
    try {
      const copy = await compress(row, budget, value => progress(`Compressing ${row.name}: ${Math.round(value * 100)}%`));
      if (!copy || size(copy) > budget || !size(copy)) throw new Error("Video copy exceeds its budget. Original retained.");
      copies.push(copy);
    } catch {
      leftOut.push(row.name);
      leftOutRows.push(row);
    }
  }
  if (leftOut.length) { copies.leftOut = leftOut; copies.leftOutRows = leftOutRows; }
  return copies;
}

export function assertEmailPackageSize(size: number) {
  if (!Number.isSafeInteger(size) || size <= 0 || size > EMAIL_ZIP_MAX_BYTES) {
    throw new Error(`Email package is ${(size / 1_000_000).toFixed(1)} MB. Limit is 18 MB to allow email encoding within 25 MB. No evidence was removed. Shorter/smaller video copies are needed; saved originals are unchanged.`);
  }
}

// Photo quality steps, best first. The email is ~25 MB (EMAIL_ZIP_MAX_BYTES after encoding), so
// photos use the best step whose total still fits: few photos go out near full quality, many
// photos step down. With videos, photos leave room for them (videos are fitted afterwards).
const PHOTO_STEPS: [number, number][] = [[4032, 0.9], [3000, 0.85], [2400, 0.8], [1800, 0.75], [1400, 0.68], [1100, 0.52]];
export function emailPhotoBudget(media: FieldMedia[]) {
  return media.some((row) => row.mediaType === "video") ? 8_000_000 : 16_000_000;
}

export async function emailMediaCopies(media: FieldMedia[], budget = emailPhotoBudget(media)) {
  let copies: FieldMedia[] = [];
  for (const [maxSide, quality] of PHOTO_STEPS) {
    copies = [];
    let photoBytes = 0;
    for (const row of media) {
      if (row.mediaType !== "image") { copies.push({ ...row }); continue; }
      const dataUrl = await compactImageDataUrl(row.dataUrl, maxSide, quality);
      const size = dataUrlByteLength(dataUrl);
      const originalSize = dataUrlByteLength(row.dataUrl);
      const copy = size < originalSize && dataUrl.startsWith("data:image/jpeg;")
        ? { ...row, dataUrl, size, type: "image/jpeg", name: row.name.replace(/\.[^.]+$/, "") + ".jpg" }
        : { ...row };
      photoBytes += dataUrlByteLength(copy.dataUrl);
      copies.push(copy);
    }
    if (photoBytes <= budget) break;
  }
  return copies;
}
