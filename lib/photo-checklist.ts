// 📋 Photo checklist per job (app idea list: "each job shows the photos HPD needs with ticks as you take them"): before
// photos, a before video, after photos, an after video (owner, 1 Nov: "the before and after videos are our record").
// From the counts saved on the phone; 3 photos each is what the shot guide asks for.

export type MediaCounts = { before: number; after: number; beforeVideos?: number; afterVideos?: number };
export type CheckItem = { key: string; kind: "before" | "after"; label: string; done: boolean; note: string };

// Owner, 20 Nov: a No access or Refused access visit does not need any photo or video.
export const noPhotosNeeded = (outcome?: string | null) => /NO_ACCESS|REFUSED/i.test(String(outcome || ""));

export function photoChecklist(c: MediaCounts | null | undefined, outcome?: string | null): CheckItem[] {
  if (noPhotosNeeded(outcome)) return [];
  const m = c || { before: 0, after: 0 };
  const bv = m.beforeVideos || 0, av = m.afterVideos || 0;
  const bp = Math.max(0, (m.before || 0) - bv), ap = Math.max(0, (m.after || 0) - av);
  // As many as you like (owner, 3 Dec): no "1 of 3".
  const photos = (n: number) => (n ? `${n} ✓` : "none yet");
  return [
    { key: "before-photos", kind: "before", label: "Before photos", done: bp > 0, note: photos(bp) },
    { key: "before-video", kind: "before", label: "Before video", done: bv > 0, note: bv ? `${bv} ✓` : "none yet" },
    { key: "after-photos", kind: "after", label: "After photos", done: ap > 0, note: photos(ap) },
    { key: "after-video", kind: "after", label: "After video", done: av > 0, note: av ? `${av} ✓` : "none yet" },
  ];
}

export function checklistLine(items: CheckItem[], outcome?: string | null) {
  if (noPhotosNeeded(outcome)) return "No photos needed for no access / refused access ✓";
  const left = items.filter((i) => !i.done);
  return left.length ? `Still to take: ${left.map((i) => i.label.toLowerCase()).join(", ")}` : "All photos and videos HPD needs are saved ✓";
}

// Photo count on the job card. 3 Dec (owner: "8 photos/videos still needed ... Why is this showing up on every Job card?
// This is not necessary. We could be taking multiple before and after pictures as up to us"): no set number. Nothing on a
// job with no pictures yet; once they come in, how many before / after (photos + videos), and a reminder only when one
// side has none. left = sides with nothing yet (0-2), only once pictures started.
export function photosStillNeeded(c: MediaCounts | null | undefined, outcome?: string | null): { left: number; line: string } {
  if (noPhotosNeeded(outcome)) return { left: 0, line: "📷 No photos needed (no access / refused access) ✓" };
  const b = c?.before || 0, a = c?.after || 0;
  if (!b && !a) return { left: 0, line: "" };
  const left = (b ? 0 : 1) + (a ? 0 : 1);
  return { left, line: `📷 ${b} before, ${a} after${left ? ` · still to take: ${b ? "after" : "before"} pictures` : " ✓"}` };
}

// 7 AM bids brief (plan, 14 Nov): "3 bids due today, the closest at 11:00 AM, and 2 due tomorrow."
export function bidsBriefLine(b: { unsentToday?: number; tomorrow?: number; firstTime?: string }): string {
  const n = b.unsentToday || 0, t = b.tomorrow || 0;
  if (!n && !t) return "";
  const today = n ? `${n} bid${n === 1 ? "" : "s"} due today${b.firstTime ? `, ${n === 1 ? "closing" : "the closest closes"} at ${b.firstTime}` : ""}` : "";
  const tom = t ? `${t} due tomorrow` : "";
  return [today, tom].filter(Boolean).join(" and ");
}
