// 📸 New worker photos (plan item 43, 26 Nov): when the worker's Before / After photos or videos reach the job (worker
// link with the upload pass), the server stamps WorkerNewAt on the job's shared entry; opening the job card brings them in
// and stamps WorkerSeenAt. Until then the job shows "📸 new from worker" on the map and on Home's Maturity this week card.
// Only the job number and two times are stored: no names, phones or photos on the status server.
const ms = (v: unknown) => { const t = Date.parse(String(v || "")); return Number.isFinite(t) ? t : 0; };
export const WORKER_NEW_DAYS = 14;
export function workerNew(row: Record<string, unknown> | null | undefined, now = Date.now()): boolean {
  if (!row) return false;
  const at = ms(row.WorkerNewAt);
  return at > 0 && at > ms(row.WorkerSeenAt) && now - at < WORKER_NEW_DAYS * 86400000;
}
export function workerNewSet(overrides: Record<string, Record<string, unknown> | null | undefined>, now = Date.now()): Set<string> {
  const out = new Set<string>();
  for (const [k, v] of Object.entries(overrides || {})) if (/^[A-Z]{2}\d{5,6}$/.test(k) && workerNew(v, now)) out.add(k);
  return out;
}

// 📸 After photos in: send it (plan item 60, 30 Nov): the worker's first After photo of a visit stamps WorkerAfterAt on the
// job's shared entry; the phone alert job sends one alert per visit, "After photos in for <job>: tap to send the paperwork",
// which opens the paperwork preview. Not for jobs already sent to HPD, closed or archived, or older than 2 days.
export const AFTER_IN_HOURS = 48;
export function afterPhotosIn(opts: { overrides: Record<string, Record<string, unknown> | null | undefined> | null | undefined; sent?: Record<string, unknown> | null; closed?: Record<string, unknown> | null; now?: number }): { omo: string; at: string; outcome: string }[] {
  const now = opts.now ?? Date.now();
  const out: { omo: string; at: string; outcome: string }[] = [];
  for (const [omo, j] of Object.entries(opts.overrides || {})) {
    if (!/^[A-Z]{2}\d{5,6}$/.test(omo) || !j) continue;
    const at = ms(j.WorkerAfterAt);
    if (!at || at > now + 300000 || now - at > AFTER_IN_HOURS * 3600000) continue;
    if (opts.sent?.[omo] || opts.closed?.[omo] || j.PaperworkSentAt || j.PackageEmailedAt || j.InvoiceSentAt || j.HpdClosedReason) continue;
    if (/archived/i.test(String(j.status || j.StatusOverride || "")) || j.ArchivedFromMap || j.ArchivedAt) continue;
    out.push({ omo, at: String(j.WorkerAfterAt), outcome: String(j.FieldOutcome || j.fieldOutcome || "").trim().toUpperCase() });
  }
  return out.sort((a, b) => a.omo.localeCompare(b.omo));
}
