// 🔨 Working here now + time on site (owner, 6 Nov).
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";

const { onSite, duration, onSiteRecord, workerHere, workerOnly } = await loadLib("on-site");
const now = Date.parse("2026-11-06T15:30:00-05:00");
const arrived = "2026-11-06T14:10:00-05:00";
assert.deepEqual(onSite({ FieldArrivedAt: arrived }, now), { since: Date.parse(arrived), minutes: 80, started: false });
// 2 Dec (owner: "visiting is not starting"): only Start / before photos (JobStartedAt) or a work outcome make it Working.
assert.equal(onSite({ FieldArrivedAt: arrived, FieldOutcome: "VISIT_STARTED", OutcomeLockedAt: arrived }, now)?.started, false, "at the address = visiting");
assert.equal(onSite({ FieldArrivedAt: arrived, JobStartedAt: "2026-11-06T14:30:00-05:00" }, now)?.started, true, "Start / before photos = working");
// 3 Dec (ER00186): the worker's own Start on the job link = working, even with no arrival from the owner's phone.
assert.equal(onSite({ FieldArrivedAt: arrived, WorkerStartedAt: "2026-11-06T14:40:00-05:00" }, now)?.started, true, "worker's Start = working");
assert.deepEqual(onSite({ WorkerStartedAt: "2026-11-06T14:40:00-05:00" }, now), { since: Date.parse("2026-11-06T14:40:00-05:00"), minutes: 50, started: true }, "worker alone on site");
assert.equal(onSite({ FieldArrivedAt: "2026-11-05T10:00:00-05:00", WorkerStartedAt: "2026-11-06T14:40:00-05:00" }, now)?.started, true, "yesterday's arrival doesn't hide today's worker start");
assert.equal(onSite({ FieldArrivedAt: arrived, FieldOutcome: "WORK_STARTED", OutcomeLockedAt: "2026-11-06T14:20:00-05:00" }, now)?.started, true, "work started = working");
assert.deepEqual(onSite({ FieldArrivedAt: arrived, FieldOutcome: "WORK_STARTED", OutcomeLockedAt: "2026-11-06T14:20:00-05:00" }, now)?.minutes, 80, "work started: still there");
assert.equal(onSite({ FieldArrivedAt: arrived, FieldOutcome: "WORK_COMPLETED", OutcomeLockedAt: "2026-11-06T15:00:00-05:00" }, now), null, "finished");
assert.equal(onSite({ FieldArrivedAt: "2026-11-05T14:10:00-05:00" }, now), null, "yesterday");
assert.equal(onSite({ FieldArrivedAt: arrived, OnSiteEndedAt: "2026-11-06T15:00:00-05:00" }, now), null, "left");
assert.ok(onSite({ FieldArrivedAt: arrived, FieldOutcome: "NO_ACCESS", OutcomeLockedAt: "2026-11-06T13:00:00-05:00" }, now), "an older outcome (before this arrival): still on site");
assert.equal(duration(80), "1 h 20 min");
assert.equal(duration(7), "7 min");
assert.equal(onSiteRecord(Date.parse(arrived), Date.parse("2026-11-06T15:45:00-05:00")), "On site 2:10 PM – 3:45 PM (1 h 35 min)");
console.log("PASS on site: the job you arrived at today with no outcome since, time counted from the arrival, kept when it ends");
// 1 Dec (owner: "jobs opened today are still working, they should be closed out"):
const t = (h) => `2026-11-06T${h}:00-05:00`;
assert.equal(onSite({ FieldArrivedAt: t("14:10"), FieldOutcome: "NO_ACCESS_1_WAITING_72H", OutcomeLockedAt: "2026-07-22T17:34:00Z", NoAccessSecondAttemptAt: t("14:08") }, now), null, "EQ31299: 2nd try saved 2 min before the arrival mark ends it");
assert.equal(onSite({ FieldArrivedAt: t("14:10"), FieldOutcome: "APPOINTMENT_REQUESTED" }, now), null, "ER09991: an outcome with no time ends it");
assert.equal(onSite({ FieldArrivedAt: t("14:10"), WorkerClockKind: "done", WorkerClockAt: t("15:00") }, now), null, "the worker said done");
assert.equal(onSite({ FieldArrivedAt: t("14:10"), PackageEmailedAt: t("15:10") }, now), null, "package emailed");
assert.ok(onSite({ FieldArrivedAt: t("14:10"), FieldOutcome: "VISIT_STARTED", OutcomeLockedAt: t("14:05"), WorkerClockKind: "in", WorkerClockAt: t("14:06") }, now), "ER01737: worker clocked in, visit started: still working");
// 4 Dec (app request 20261204152621): only the worker is there: the owner's map keeps showing it, wherever the owner is.
assert.equal(workerOnly({ WorkerStartedAt: t("14:40") }, now), true, "the worker's Start alone = the worker is there");
assert.ok(onSite({ WorkerStartedAt: t("14:40") }, now)?.started, "the worker's Start alone = working");
assert.equal(workerOnly({ FieldArrivedAt: t("14:10"), WorkerStartedAt: t("14:40") }, now), false, "you arrived too: your own visit");
assert.equal(workerOnly({ WorkerStartedAt: "2026-11-05T14:40:00-05:00" }, now), false, "yesterday's Start doesn't count");
assert.equal(workerOnly({}, now), false);
// 29 Dec: "On site now" in Today: only your worker, only right now.
assert.deepEqual(workerHere({ WorkerStartedAt: t("14:40") }, now), { since: Date.parse(t("14:40")) }, "started = on site");
assert.ok(workerHere({ WorkerStartedAt: t("14:40"), FieldArrivedAt: t("14:10") }, now), "also when you are there too");
assert.equal(workerHere({ WorkerStartedAt: t("14:10"), WorkerClockKind: "in", WorkerClockAt: t("14:50") }, now)?.since, Date.parse(t("14:50")), "since his last clock in");
assert.ok(workerHere({ WorkerClockKind: "in", WorkerClockAt: t("14:50") }, now), "clocked in, no photo yet");
assert.equal(workerHere({ WorkerStartedAt: t("14:10"), WorkerClockKind: "out", WorkerClockAt: t("14:50") }, now), null, "clocked out");
assert.equal(workerHere({ FieldArrivedAt: t("14:10") }, now), null, "only you are there");
assert.equal(workerHere({ FieldArrivedAt: t("14:10"), WorkerClockKind: "onway", WorkerClockAt: t("14:20") }, now), null, "on his way is not on site");
assert.equal(workerHere({ WorkerStartedAt: "2026-11-05T14:40:00-05:00" }, now), null, "yesterday");
assert.equal(workerHere({ WorkerStartedAt: t("14:10"), FieldOutcome: "WORK_COMPLETED", OutcomeLockedAt: t("15:00") }, now), null, "finished");
const { finLine, finOutcome } = await loadLib("fin-line");
assert.equal(finLine({ FieldOutcome: "REFUSED_ACCESS", PackageEmailedAt: "2026-12-01T18:56:28Z" }, "sent"), "📤 Refused access · sent to HPD 12/1");
assert.equal(finLine({ FieldOutcome: "NO_ACCESS_1_WAITING_72H", NoAccessSecondAttemptAt: "2026-12-01T18:55:19Z", PackageEmailedAt: "2026-12-01T18:56:28Z" }, "sent"), "📤 No access, 2 tries · sent to HPD 12/1");
assert.equal(finLine({}, "sent", "2026-11-20"), "📤 Sent to HPD 11/20");
assert.equal(finLine({ FieldOutcome: "WORK_COMPLETED" }, "done", "", true), "✅ Work completed · closed by HPD");
assert.equal(finLine({ FieldOutcome: "VISIT_STARTED" }, "done"), "✅ Done");
assert.equal(finOutcome({ FieldOutcome: "APPOINTMENT_REQUESTED" }), "");
assert.equal(finLine({ FieldOutcome: "WORK_COMPLETED" }, ""), "");
console.log("PASS on site ends on the 2nd try / package / worker done; one clear Sent / Done line per finished pin");
