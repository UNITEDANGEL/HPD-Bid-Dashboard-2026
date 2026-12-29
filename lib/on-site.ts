// 🔨 Working here now (owner, 6 Nov, at ER07610: "we are on location, working at this job ... keep track of the time
// also ... upgrade the map so I can see that we are in work in progress here right now ... it needs to get recorded on
// the job card for good"). A job you arrived at today with no outcome saved since is the one you're working on; the
// time on site counts from the arrival. Saved on the job (the status server), so the computer's map shows it too:
// the job, never your live position.

type Job = Record<string, unknown>;
const t = (v: unknown) => { const n = Date.parse(String(v || "")); return Number.isFinite(n) ? n : 0; };
const nyDay = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));

// 2 Dec (owner: "if I'm just at the location that means visiting; starting is exactly when I hit start"): being at the
// address is a visit; the job is started only by Start / the first before photo (JobStartedAt) on this visit.
// 3 Dec (owner, ER00186): the worker's own Start on the job link (or the first before photo it sends) counts too:
// WorkerStartedAt, stamped by the server (server/worker-uploads.mjs).
export function workStarted(job: Job, since = 0): boolean {
  if (/^(WORK_STARTED|WORK_COMPLETED|PARTIAL_WORK)$/.test(String(job.FieldOutcome || job.fieldOutcome || ""))) return true;
  const s = Math.max(t(job.JobStartedAt || job.jobStartedAt), t(job.WorkerStartedAt));
  return !!s && s >= since - 20 * 60000;
}

export function onSite(job: Job, now = Date.now()): { since: number; minutes: number; started: boolean } | null {
  // No arrival from the owner's phone (only the worker is there): the worker's Start is the arrival.
  const arrived = t(job.FieldArrivedAt || job.fieldArrivedAt);
  const workerStart = t(job.WorkerStartedAt);
  const since = arrived && nyDay(arrived) === nyDay(now) ? arrived : workerStart || arrived;
  if (!since || nyDay(since) !== nyDay(now) || now - since > 14 * 3600000 || since > now + 60000) return null;
  // An outcome saved after the arrival (work completed, no access, ...) ends the visit.
  const outcome = String(job.FieldOutcome || job.fieldOutcome || "");
  const started = /^(VISIT_STARTED|WORK_STARTED)$/.test(outcome);
  // 1 Dec (owner: "jobs they opened today are still working, they should be closed out"): the 2nd no-access try, the
  // package emailed, the worker's "done" also end it, and so does one saved up to 20 minutes before the phone marked the
  // arrival (EQ31299: the 2nd try saved at the door at 12:25, the arrival came in at 12:27, and it kept saying Working).
  const ends = [
    outcome && !started ? t(job.OutcomeLockedAt || job.outcomeLockedAt) : 0,
    t(job.OnSiteEndedAt), t(job.ArchivedAt), t(job.NoAccessSecondAttemptAt || job.noAccessSecondAttemptAt), t(job.PackageEmailedAt || job.packageEmailedAt),
    /^(done|out)$/i.test(String(job.WorkerClockKind || "")) ? t(job.WorkerClockAt) : 0,
  ];
  if (Math.max(...ends) >= since - 20 * 60000) return null;
  // An outcome with no time on it (ER09991, 1 Dec: "Appointment requested") ends it too.
  if (outcome && !started && !t(job.OutcomeLockedAt || job.outcomeLockedAt)) return null;
  return { since, minutes: Math.max(0, Math.round((now - since) / 60000)), started: workStarted(job, since) };
}

// 4 Dec (owner, app request 20261204152621: "when the worker clicks it I should be able to see it that the worker clicked
// and started to work ... on my map. Right now I have to do it from my side"): only the worker is at the job (no arrival
// from your phone today, the worker's Start / clock-in is what put it on site). Your map keeps showing it wherever you are.
export function workerOnly(job: Job, now = Date.now()): boolean {
  const arrived = t(job.FieldArrivedAt || job.fieldArrivedAt);
  if (arrived && nyDay(arrived) === nyDay(now)) return false;
  const w = Math.max(t(job.WorkerStartedAt), /^(in|onway)$/i.test(String(job.WorkerClockKind || "")) ? t(job.WorkerClockAt) : 0);
  return !!w && nyDay(w) === nyDay(now);
}

// 29 Dec (auto upgrade: "On site now" at the top of Today): your worker is on this job right now, also when you are there
// too. On his way or clocked out is not on site.
export function workerHere(job: Job, now = Date.now()): { since: number } | null {
  const kind = String(job.WorkerClockKind || "").toLowerCase();
  const clock = t(job.WorkerClockAt), start = t(job.WorkerStartedAt);
  const today = (ms: number) => !!ms && nyDay(ms) === nyDay(now);
  if (today(clock) && /^(out|done)$/.test(kind) && clock >= start) return null;
  if (today(clock) && kind === "onway" && clock > start) return null;
  const since = kind === "in" && today(clock) ? clock : today(start) ? start : 0;
  // The visit itself must still be open (no outcome, package or "I left" since); his clock-in counts as the arrival.
  return since && onSite({ ...job, WorkerStartedAt: new Date(since).toISOString(), FieldArrivedAt: "", fieldArrivedAt: "" }, now) ? { since } : null;
}

export const duration = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`);
export const clockAt = (ms: number) => new Date(ms).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

// The line kept on the job when the visit ends: "On site 2:10 PM – 3:45 PM (1 h 35 min)".
export function onSiteRecord(since: number, end: number) {
  return `On site ${clockAt(since)} – ${clockAt(end)} (${duration(Math.max(0, Math.round((end - since) / 60000)))})`;
}
