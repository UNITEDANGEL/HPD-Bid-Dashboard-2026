"use client";

import { jobPriority } from "../../lib/job-priority";
import { cleanJobLocationText } from "../../lib/jobLocation";
import { cleanTenantContactName, cleanTenantPhone } from "../../lib/tenantContact";
import { answerFieldQuestion } from "../../lib/field-assistant";
import { startDictation, type RecognitionConstructor } from "../../lib/planner-dictation";
import { jobQueue, visitState } from "../../lib/job-queue";
import { secondTryState } from "../../lib/field-next-action";
import { rejectedFixes, type RejectedFix } from "../../lib/rejected-fixer";
import { nyToday, type Appointment } from "../../lib/appointments";
import { countFieldPhotos, type FieldMediaKind } from "../../lib/field-photo-store";
import { addJobNote } from "../../lib/job-notes";
import { afterAskText, finishPlanBoost, finishStopLabel, jobFinishDays, photosStuckDays } from "../../lib/award-countdown";
import { noAccessProofNote, noShowSmsHref, noShowWait, secondTryDay, secondTryNote, secondTrySmsHref } from "../../lib/no-access-proof";
import {
  shadowUpsert,
  syncUnifiedMutations,
  type UnifiedStorageStatus,
  unifiedStorageStatus,
} from "../../lib/unified-field-store";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { getLocation, locateHelp, type LocateFail } from "../../lib/locate";

type JobRecord = Record<string, unknown>;
type Point = { lat: number; lng: number };
type ChatMessage = { role: "assistant" | "user"; text: string; jobId?: string };
type FieldStep = "ready" | "arrived" | "before_media" | "work_started" | "after_media" | "no_access_media" | "refused_access_media" | "completed_by_others_media" | "no_access" | "refused_access" | "work_completed" | "partial_work" | "completed_by_others";
type RoutePreference = "shortest_drive" | "highest_priority" | "balanced" | "appointments_first";
type AreaMode = "nearby" | "all" | "borough";
type LocalPlan = {
  areaMode: AreaMode;
  daysBack: number | null;
  boroughs: string[];
  avoidBoroughs: string[];
  priorities: string[];
  stopCount: number;
  includeOmo: string[];
  excludeOmo: string[];
  finishBy: string | null;
  routePreference: RoutePreference;
  startMode: "current_location" | "office";
};
type PlannedJob = {
  id: string;
  address: string;
  borough: string;
  status: string;
  lat: number | null;
  lng: number | null;
  distance: number | null;
  reason: string;
  description: string;
  contactName: string;
  contactPhone: string;
  unit: string;
  stuckDays?: number | null;
  finishDue?: string;
  sameBuildingAs?: string;
  shootPlaces?: string[];
};

const BOROUGHS = ["Queens", "Brooklyn", "Bronx", "Manhattan", "Staten Island"];
const BASE_POINT: Point = { lat: 40.6957, lng: -73.8331 };
const STATUS_WORKER_URL = process.env.NEXT_PUBLIC_HPD_STATUS_WORKER_URL || "https://hpd-status-worker.uac525.workers.dev";
const DEFAULT_PLAN: LocalPlan = {
  areaMode: "all",
  daysBack: null,
  boroughs: [],
  avoidBoroughs: [],
  priorities: ["balanced"],
  stopCount: 5,
  includeOmo: [],
  excludeOmo: [],
  finishBy: null,
  routePreference: "balanced",
  startMode: "current_location",
};

function fieldFlowTestModeEnabled() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  return params.get("fieldFlowTest") === "1" || params.get("testFlow") === "1";
}

function asArray(value: unknown): JobRecord[] {
  if (Array.isArray(value)) return value as JobRecord[];
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    if (Array.isArray(object.jobs)) return object.jobs as JobRecord[];
    if (Array.isArray(object.data)) return object.data as JobRecord[];
    if (Array.isArray(object.records)) return object.records as JobRecord[];
  }
  return [];
}

function textValue(record: JobRecord, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function numberValue(value: unknown) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeBorough(value: string) {
  const clean = value.toLowerCase();
  if (clean.includes("queen") || /\bqn\b/.test(clean)) return "Queens";
  if (clean.includes("brooklyn") || /\bbk\b/.test(clean)) return "Brooklyn";
  if (clean.includes("bronx") || /\bbx\b/.test(clean)) return "Bronx";
  if (clean.includes("manhattan") || /\bmn\b/.test(clean)) return "Manhattan";
  if (clean.includes("staten") || /\bsi\b/.test(clean)) return "Staten Island";
  return value;
}

// About a third of jobs have no borough field: fall back to the address ZIP code, as the map does.
function jobBoroughName(record: JobRecord) {
  const named = normalizeBorough(textValue(record, ["Borough", "borough", "Boro", "boro"]));
  if (BOROUGHS.includes(named)) return named;
  const address = textValue(record, ["BuildingAddress", "Building Address", "Address", "address", "FullAddress", "Zip", "zip", "ZipCode"]);
  const zip = Number(address.match(/\b(1[01]\d{3})\b/)?.[1] || 0);
  if (zip >= 10001 && zip <= 10282) return "Manhattan";
  if (zip >= 10451 && zip <= 10475) return "Bronx";
  if (zip >= 11201 && zip <= 11256) return "Brooklyn";
  if ((zip >= 11004 && zip <= 11109) || (zip >= 11351 && zip <= 11697)) return "Queens";
  if (zip >= 10301 && zip <= 10314) return "Staten Island";
  return named;
}

function distanceMiles(a: Point, b: Point) {
  const radius = 3958.7613;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function jobId(record: JobRecord) {
  return textValue(record, ["OMO", "omo", "jobId", "id", "Job_ID", "Job ID"]).toUpperCase();
}

function jobStatus(record: JobRecord) {
  return textValue(record, ["WorkflowStatus", "FieldOutcome", "StatusOverride", "status", "Status"]) || "Active";
}

// Follow-up jobs are out of the plan, except the ones due today: a no-access 2nd try that is due,
// or an appointment today.
function isClosed(record: JobRecord) {
  if (jobQueue(record) === "archived") return true;
  if (dueToday(record)) return false;
  return jobQueue(record) !== "pending" || visitState(record).blocked;
}

function dueToday(record: JobRecord) {
  if (secondTryState(record)?.due) return { kind: "second-try" as const, label: "2nd try due (no access)", order: 0 };
  const appointment = todaysAppointment(record);
  if (appointment) return { kind: "appointment" as const, label: `Appointment today ${appointment.start}-${appointment.end}`, order: appointment.minutes };
  return null;
}

// Appointments are saved on the job card as Appointment { date, start, end, state } (New York time).
function todaysAppointment(record: JobRecord) {
  const appointment = record.Appointment as Appointment | undefined;
  if (!appointment || typeof appointment !== "object" || !["requested", "confirmed"].includes(appointment.state)) return null;
  if (appointment.date !== nyToday()) return null;
  const [hours, minutes] = String(appointment.start || "00:00").split(":").map(Number);
  return { start: appointment.start, end: appointment.end, minutes: (hours || 0) * 60 + (minutes || 0) };
}

function isUrgent(record: JobRecord) {
  const status = jobStatus(record);
  const overdue = (jobPriority(record).days ?? 0) > 0;
  return /urgent|emergency|priority|overdue|no\s*access|ready\s*(?:for\s*)?(?:second|2)/i.test(status) || overdue;
}

function hasAppointmentToday(record: JobRecord) {
  if (todaysAppointment(record)) return true;
  const raw = textValue(record, ["AppointmentAt", "appointmentAt", "AppointmentUpdatedAt"]);
  if (!raw) return false;
  const date = new Date(raw);
  return !Number.isNaN(date.getTime()) && date.toDateString() === new Date().toDateString();
}

function parsePlanJobDate(value: string) {
  if (!value.trim()) return null;
  const short = value.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (short) {
    const year = Number(short[3]) < 100 ? 2000 + Number(short[3]) : Number(short[3]);
    const date = new Date(year, Number(short[1]) - 1, Number(short[2]));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function jobDateAgeDays(record: JobRecord) {
  const raw = textValue(record, [
    "WorkStartDate", "workStartDate", "Work Start Date",
    "WorkCompletionDate", "workCompletionDate", "Work Completion Date",
    "AwardDate", "awardDate", "Award Date",
  ]);
  const date = parsePlanJobDate(raw);
  if (!date) return null;
  const today = new Date();
  const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((todayOnly - dateOnly) / 86_400_000);
}

function unique(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function parseMessage(message: string, current: LocalPlan): LocalPlan {
  const clean = message.toLowerCase();
  const next: LocalPlan = { ...current, boroughs: [...current.boroughs], avoidBoroughs: [...current.avoidBoroughs], priorities: [...current.priorities], includeOmo: [...current.includeOmo], excludeOmo: [...current.excludeOmo] };

  const count = clean.match(/\b(1[0-2]|[1-9])\s*(?:jobs?|stops?)?\b/);
  if (count) next.stopCount = Math.max(1, Math.min(12, Number(count[1])));

  const explicitCount = clean.match(/\b(?:plan|route|pick|select)\s+(1[0-2]|[1-9])\b|\b(1[0-2]|[1-9])\s+(?:jobs?|stops?)\b/);
  if (explicitCount) next.stopCount = Math.max(1, Math.min(12, Number(explicitCount[1] || explicitCount[2])));
  const days = clean.match(/\b(?:last|past|within)?\s*(1|3|7|14|30|60|90|180|365)\s*days?\b/);
  if (days) {
    next.daysBack = Number(days[1]);
    if (!explicitCount) next.stopCount = current.stopCount;
  }
  if (/any\s*(?:time|day|date)|all\s*(?:time|days|dates)|no date limit/.test(clean)) next.daysBack = null;

  const mentionedBoroughs = BOROUGHS.filter((borough) => clean.includes(borough.toLowerCase()));
  if (/\bavoid\b|\bexclude\b|\bskip\b/.test(clean)) next.avoidBoroughs = unique([...next.avoidBoroughs, ...mentionedBoroughs]);
  else if (mentionedBoroughs.length) {
    next.areaMode = "borough";
    next.boroughs = mentionedBoroughs;
    next.avoidBoroughs = next.avoidBoroughs.filter((borough) => !mentionedBoroughs.includes(borough));
  }

  const wantsShortestDrive = /near me|nearby|closest|nearest|shortest drive/.test(clean);
  const wantsUrgent = /urgent|overdue|priority/.test(clean);
  const wantsAppointments = /appointment/.test(clean);

  if (wantsShortestDrive) {
    if (!next.boroughs.length) next.areaMode = "nearby";
    next.startMode = "current_location";
    next.routePreference = "shortest_drive";
  }
  if (/office|base/.test(clean) && /start/.test(clean)) next.startMode = "office";
  if (wantsUrgent || wantsAppointments) {
    next.priorities = [wantsUrgent ? "urgent" : "", wantsAppointments ? "appointments" : ""].filter(Boolean);
  } else if (wantsShortestDrive || /balanced|any priority|all active|remove restriction|clear priority/.test(clean)) {
    next.priorities = ["balanced"];
  }
  if (/highest priority/.test(clean)) next.routePreference = "highest_priority";
  if (/appointments first/.test(clean)) next.routePreference = "appointments_first";
  if (/balanced/.test(clean)) next.routePreference = "balanced";

  const finish = message.match(/(?:finish|done|end)\s+(?:by|before)\s+([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)/i);
  if (finish) next.finishBy = finish[1].trim();

  const ids = Array.from(message.toUpperCase().matchAll(/\b[A-Z]{1,3}\d{4,8}\b/g)).map((match) => match[0]);
  if (ids.length) {
    if (/remove|exclude|skip|without/.test(clean)) next.excludeOmo = unique([...next.excludeOmo, ...ids]);
    else next.includeOmo = unique([...next.includeOmo, ...ids]);
  }

  if (/clear borough|any borough|all boroughs|anywhere/.test(clean)) {
    next.areaMode = "all";
    next.boroughs = [];
  }
  if (/clear avoid|do not avoid/.test(clean)) next.avoidBoroughs = [];
  if (/clear included|remove all included/.test(clean)) next.includeOmo = [];

  return next;
}

function describePlan(plan: LocalPlan) {
  const area = plan.areaMode === "nearby" ? "jobs nearest to you" : plan.boroughs.length ? plan.boroughs.join(" and ") : "all NYC boroughs";
  const dateRange = plan.daysBack === null ? "from any date" : `from the last ${plan.daysBack} days`;
  const avoid = plan.avoidBoroughs.length ? `, avoiding ${plan.avoidBoroughs.join(" and ")}` : "";
  const priority = plan.priorities.includes("appointments")
    ? "appointments"
    : plan.priorities.includes("urgent")
      ? "urgent and overdue work"
      : plan.routePreference === "shortest_drive"
        ? "the shortest drive"
        : "a balanced route";
  const finish = plan.finishBy ? ` and target finishing by ${plan.finishBy}` : "";
  return `${plan.stopCount} stops in ${area} ${dateRange}${avoid}, prioritizing ${priority}${finish}.`;
}

async function getOrigin(startMode: LocalPlan["startMode"]): Promise<{ point: Point; label: string }> {
  if (startMode === "office") return { point: BASE_POINT, label: "Richmond Hill office" };
  // iPhone (3 Dec): precise first, then the normal location; when blocked, say where to switch it on.
  try {
    const fix = await getLocation({ preciseMs: 8000, maxAgeMs: 30_000 });
    return { point: { lat: fix.lat, lng: fix.lng }, label: "your current location" };
  } catch (kind) {
    throw new Error(`Could not get your location. ${locateHelp(kind as LocateFail)} Or start the route from the office.`);
  }
}

// Rejected job fixer: jobs HPD sent back whose fix needs a visit go first; set by the drawer after it reads /data/hpd_requests.json.
let rejectedFixMap: Record<string, RejectedFix> = {};
// 🛣 Idea (auto upgrade 21 Dec): jobs with a 📅 return visit still waiting for his after photos (places waiting, days
// waited), set by the map before each plan; they are added as stops whatever their job date or status (areas still apply).
// 📷 Idea (auto upgrade 22 Dec): places = the 🚫 places still waiting for his after photo, listed on the stop.
type ReturnVisitWait = { left: number; days: number; places?: string[] };
let returnVisitMap = new Map<string, ReturnVisitWait>();
const returnVisitOf = (job: JobRecord) => returnVisitMap.get(jobId(job));
const needsRedoVisit = (job: JobRecord) => !!rejectedFixMap[jobId(job)]?.needsVisit;

// ⏳ A stuck job (Before photos 3+ days old, no After) still needs a stop for the After photos, even when its status
// says follow-up (e.g. partial); not when it is archived, completed or its paperwork is already sent.
function stuckNeedsVisit(job: JobRecord) {
  if (photosStuckDays(job) === null || String(job.PaperworkSentAt || "").trim()) return false;
  const queue = jobQueue(job);
  return queue !== "archived" && queue !== "completed";
}

// 📍 Idea (auto upgrade 22 Dec): a 📅 return visit within a mile of another of today's stops goes right after that stop
// (the closest one), so the worker does both while he's there instead of driving back; a far one keeps its place.
const RETURN_VISIT_NEAR_MILES = 1;
const SAME_BUILDING_MILES = 0.02;
function sameStreetAddress(a: string, b: string) {
  const street = (text: string) => text.toUpperCase().split(",")[0].replace(/\s+/g, " ").trim();
  return !!street(a) && street(a) === street(b);
}
// Stop numbers on the list: a job in the same building as the stop right above it shares that stop's number.
function stopNumbers(stops: PlannedJob[]) {
  let n = 0;
  return stops.map((stop, index) => (index > 0 && stop.sameBuildingAs === stops[index - 1].id ? n : ++n));
}
function placeReturnVisitsNearStops(stops: PlannedJob[]) {
  const isReturnVisit = (stop: PlannedJob) => stop.reason.startsWith("📅 Return visit");
  const out = stops.filter((stop) => !isReturnVisit(stop));
  for (const visit of stops.filter(isReturnVisit)) {
    let best = -1;
    let bestMiles = Infinity;
    if (visit.lat !== null && visit.lng !== null) {
      out.forEach((stop, index) => {
        if (isReturnVisit(stop) || stop.lat === null || stop.lng === null) return;
        const miles = distanceMiles({ lat: stop.lat, lng: stop.lng }, { lat: visit.lat as number, lng: visit.lng as number });
        if (miles <= RETURN_VISIT_NEAR_MILES && miles < bestMiles) { best = index; bestMiles = miles; }
      });
    }
    if (best < 0) { out.splice(Math.min(stops.indexOf(visit), out.length), 0, visit); continue; }
    // 🏢 Idea (auto upgrade 22 Dec): same building (same spot on the map, or the same street address) = one stop, park once.
    const host = out[best];
    if (bestMiles < SAME_BUILDING_MILES || sameStreetAddress(host.address, visit.address)) {
      out.splice(best + 1, 0, { ...visit, sameBuildingAs: host.id, reason: `${visit.reason} · same building as ${host.id}: one stop` });
      continue;
    }
    out.splice(best + 1, 0, { ...visit, reason: `${visit.reason} · next to the stop before (${bestMiles < 0.1 ? "same block" : `${bestMiles.toFixed(1)} mi`})` });
  }
  return out;
}

function rankJobs(plan: LocalPlan, origin: Point, source: JobRecord[]) {
  const records = source.filter((job) => needsRedoVisit(job) || !isClosed(job) || stuckNeedsVisit(job) || !!returnVisitOf(job));
  const includeSet = new Set(plan.includeOmo);
  const excludeSet = new Set(plan.excludeOmo);
  const required = records.filter((job) => includeSet.has(jobId(job)) && !excludeSet.has(jobId(job)));

  const candidates = records.filter((job) => {
    const id = jobId(job);
    if (!id || includeSet.has(id) || excludeSet.has(id)) return false;
    const borough = jobBoroughName(job);
    if (plan.boroughs.length && !plan.boroughs.includes(borough)) return false;
    if (plan.avoidBoroughs.includes(borough)) return false;
    // Due today (2nd try or appointment) is planned whatever its job date; areas still apply.
    if (needsRedoVisit(job)) return true;
    if (returnVisitOf(job)) return true;
    // ⏳ Stuck jobs (Before photos 3+ days old, no After) are planned whatever their job date; areas still apply.
    if (photosStuckDays(job) !== null) return true;
    if (dueToday(job)) return !plan.priorities.includes("appointments") || hasAppointmentToday(job);
    if (plan.daysBack !== null) {
      const age = jobDateAgeDays(job);
      if (age === null || age < 0 || age > plan.daysBack) return false;
    }
    if (plan.priorities.includes("appointments") && !hasAppointmentToday(job)) return false;
    if (plan.priorities.includes("urgent") && !isUrgent(job)) return false;
    return true;
  });

  const today = nyToday();
  const scoreJob = (job: JobRecord) => {
    const lat = numberValue(job.Latitude ?? job.latitude ?? job.lat);
    const lng = numberValue(job.Longitude ?? job.longitude ?? job.lng ?? job.lon);
    const distance = lat !== null && lng !== null ? distanceMiles(origin, { lat, lng }) : null;
    const urgent = isUrgent(job);
    const appointment = hasAppointmentToday(job);
    const due = dueToday(job);
    let score = 0;
    if (appointment) score += plan.routePreference === "appointments_first" ? 1200 : 500;
    // Due today comes first: earlier appointments before later ones; a due 2nd try right after.
    if (due?.kind === "appointment") score += 1000 - due.order / 2;
    if (due?.kind === "second-try") score += 900;
    if (needsRedoVisit(job)) score += 1500;
    // 🗺 Stuck jobs first (plan, 28 Nov): Before photos 3+ days old and still no After go to the front of the route.
    const stuckDays = photosStuckDays(job);
    if (stuckDays !== null) score += 2500 + Math.min(stuckDays, 30);
    // 🛣 A 📅 return visit waiting for his photos comes right after the stuck jobs (the longest waiting first).
    const returnVisit = returnVisitOf(job) || null;
    if (returnVisit && stuckDays === null) score += 2000 + Math.min(returnVisit.days, 30);
    if (urgent) score += plan.routePreference === "highest_priority" ? 1000 : 450;
    if (distance !== null) score += plan.routePreference === "shortest_drive" ? Math.max(0, 900 - distance * 35) : Math.max(0, 250 - distance * 10);
    // Closest HPD finish dates first (plan item 24): late jobs, then due today, tomorrow... (none after 14 days).
    const finishDays = jobFinishDays(job, today);
    score += plan.routePreference === "shortest_drive" ? finishPlanBoost(finishDays) / 2 : finishPlanBoost(finishDays);
    return { job, lat, lng, distance, score, urgent, appointment, due, finishDays, stuckDays, returnVisit };
  };

  const toPlanned = ({ job, lat, lng, distance, urgent, appointment, due, finishDays, stuckDays, returnVisit }: ReturnType<typeof scoreJob>): PlannedJob => ({
      id: jobId(job),
      address: textValue(job, ["BuildingAddress", "Building Address", "Address", "address", "Location", "location"]),
      borough: jobBoroughName(job),
      status: jobStatus(job),
      lat,
      lng,
      distance,
      reason: stuckDays !== null ? `⏳ Stuck ${stuckDays} days: get the After photos` : returnVisit ? `📅 Return visit: ${returnVisit.left} place${returnVisit.left === 1 ? "" : "s"} waiting${returnVisit.days >= 1 ? ` · ${returnVisit.days} day${returnVisit.days === 1 ? "" : "s"}` : ""}` : needsRedoVisit(job) ? `Redo: ${rejectedFixMap[jobId(job)].todo[0]}` : due ? due.label : appointment ? "Appointment today" : finishPlanBoost(finishDays) > 0 && finishDays !== null ? finishStopLabel(finishDays) : urgent ? "Urgent or overdue" : distance !== null ? "Good travel fit" : "Active job",
      description: textValue(job, ["ItbPage3Description", "ITBDescription", "JobDescription", "Job_Description", "description"]),
      contactName: cleanTenantContactName(textValue(job, ["ItbTenantName", "TenantName", "tenantName", "ContactName", "contactName"])),
      contactPhone: cleanTenantPhone(textValue(job, ["ItbTenantPhone", "TenantPhone", "tenantPhone", "Phone", "phone"])),
      unit: cleanJobLocationText(textValue(job, ["ItbTenantApartment", "ApartmentUnit", "Location", "location"])),
      stuckDays,
      finishDue: textValue(job, ["WorkCompletionDate", "workCompletionDate", "Work Completion Date"]),
      shootPlaces: stuckDays === null && returnVisit?.places?.length ? returnVisit.places : undefined,
    });
  const ranked = [...required.map(scoreJob).sort((a, b) => b.score - a.score), ...candidates.map(scoreJob).sort((a, b) => b.score - a.score || (a.distance ?? 999) - (b.distance ?? 999))];
  const ordered = placeReturnVisitsNearStops(ranked.slice(0, plan.stopCount).map(toPlanned));
  // 🗺 Late jobs that didn't fit (plan item 26, 22 Nov): past HPD's finish date but left out by the stop count, most late first.
  const lateLeft = ranked.slice(plan.stopCount).filter((r) => r.finishDays !== null && r.finishDays < 0)
    .sort((a, b) => (a.finishDays ?? 0) - (b.finishDays ?? 0)).map(toPlanned);
  return { ordered, lateLeft };
}

function selectableJob(record: JobRecord, origin?: Point, reason = "Selected by you"): PlannedJob {
  const lat = numberValue(record.Latitude ?? record.latitude ?? record.lat);
  const lng = numberValue(record.Longitude ?? record.longitude ?? record.lng ?? record.lon);
  return {
    id: jobId(record),
    address: textValue(record, ["BuildingAddress", "Building Address", "Address", "address", "Location", "location"]),
    borough: jobBoroughName(record),
    status: jobStatus(record),
    lat,
    lng,
    distance: origin && lat !== null && lng !== null ? distanceMiles(origin, { lat, lng }) : null,
    reason,
    description: textValue(record, ["ItbPage3Description", "ITBDescription", "JobDescription", "Job_Description", "description"]),
    contactName: cleanTenantContactName(textValue(record, ["ItbTenantName", "TenantName", "tenantName", "ContactName", "contactName"])),
    contactPhone: cleanTenantPhone(textValue(record, ["ItbTenantPhone", "TenantPhone", "tenantPhone", "Phone", "phone"])),
    unit: cleanJobLocationText(textValue(record, ["ItbTenantApartment", "ApartmentUnit", "Location", "location"])),
  };
}

// records: the jobs the map already loaded (no bundled copy -- it made the map download 2.8 MB more).
export default function PlanMyDayDrawer({ records = [], openRequest = 0, returnVisits, onSendPlaces, sendNote = "" }: { records?: JobRecord[]; openRequest?: number; returnVisits?: () => Map<string, ReturnVisitWait>; onSendPlaces?: (id: string, text: string) => Promise<boolean>; sendNote?: string } = {}) {
  // 📤 Idea (auto upgrade 22 Dec): a 📅 return visit stop sends your worker the address and the places to shoot in his chat.
  const [placesSend, setPlacesSend] = useState<Record<string, "busy" | "sent" | "failed">>({});
  const chatRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [askAfterNote, setAskAfterNote] = useState<Record<string, string>>({});
  useEffect(() => { if (openRequest > 0) { setOpen(true); setMediaPaused(false); } }, [openRequest]);
  const [input, setInput] = useState("");
  const [conversationJobId, setConversationJobId] = useState("");
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const voiceAllowed = useRef(false);
  const panelOpen = useRef(false);
  const speechGeneration = useRef(0);
  const stopDictation = useRef<(() => void) | null>(null);
  const [listening, setListening] = useState(false);
  const [micConsent, setMicConsent] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", text: "Where would you like to work today? I can plan nearby stops, focus on a borough, or prioritize urgent jobs." },
  ]);
  const [plan, setPlan] = useState<LocalPlan>(DEFAULT_PLAN);
  const [results, setResults] = useState<PlannedJob[]>([]);
  const [lateLeft, setLateLeft] = useState<PlannedJob[]>([]);
  // Due today: no-access 2nd tries that are due and today's appointments, in visiting order.
  const dueTodayJobs = useMemo(() => records
    .map((job) => ({ job, due: dueToday(job) }))
    .filter((row): row is { job: JobRecord; due: NonNullable<ReturnType<typeof dueToday>> } => Boolean(row.due) && jobQueue(row.job) !== "archived" && Boolean(jobId(row.job)))
    .sort((a, b) => (a.due.kind === b.due.kind ? a.due.order - b.due.order : a.due.kind === "second-try" ? -1 : 1)), [records]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [jobSearch, setJobSearch] = useState("");
  const [originPoint, setOriginPoint] = useState<Point | null>(null);
  const [viewingJobId, setViewingJobId] = useState<string | null>(null);
  const [fieldSteps, setFieldSteps] = useState<Record<string, FieldStep>>({});
  const [noShow, setNoShow] = useState<Record<string, { at: number; tries: number }>>({});
  const [secondTry, setSecondTry] = useState<Record<string, string>>({});
  const [noShowNow, setNoShowNow] = useState(() => Date.now());
  useEffect(() => {
    if (!Object.keys(noShow).length) return;
    const t = window.setInterval(() => setNoShowNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [noShow]);
  const [mediaPaused, setMediaPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [originLabel, setOriginLabel] = useState("");
  const [voiceStatus, setVoiceStatus] = useState("Voice off");
  const [offlineStatus, setOfflineStatus] = useState<UnifiedStorageStatus | null>(null);

  const planSummary = useMemo(() => describePlan(plan), [plan]);
  const lastAssistantReply = useMemo(
    () => [...messages].reverse().find((message) => message.role === "assistant")?.text || "",
    [messages],
  );
  const activeJobs = useMemo(() => asArray(records).filter((job) => !isClosed(job) && jobId(job)), [records]);
  const searchMatches = useMemo(() => {
    const query = jobSearch.trim().toLowerCase();
    if (query.length < 2) return [];
    return activeJobs
      .filter((job) => {
        const haystack = `${jobId(job)} ${textValue(job, ["BuildingAddress", "Building Address", "Address", "address"])} ${textValue(job, ["Borough", "borough"])}`.toLowerCase();
        return haystack.includes(query);
      })
      .slice(0, 8);
  }, [activeJobs, jobSearch]);
  const selectedResults = useMemo(() => results.filter((job) => selectedIds.includes(job.id) && activeJobs.some((record) => jobId(record) === job.id)), [results, selectedIds, activeJobs]);
  const lateLeftOut = useMemo(() => lateLeft.filter((job) => !results.some((value) => value.id === job.id)), [lateLeft, results]);
  const viewingJob = useMemo(() => results.find((job) => job.id === viewingJobId) || null, [results, viewingJobId]);

  // Read once the jobs are in (15 Nov): asked on the first paint it went before the jobs (test-browser-open-fast) and
  // saw no job yet, so a correction already saved (RejectionCorrectedAt) still counted as a redo.
  const fixesLoaded = useRef(false);
  useEffect(() => {
    if (fixesLoaded.current || !records.length) return;
    fixesLoaded.current = true;
    fetch("/data/hpd_requests.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d?.jobs) rejectedFixMap = rejectedFixes(d.jobs, Object.fromEntries(records.map((j) => [jobId(j), String(j.RejectionCorrectedAt || "")]).filter(([, v]) => v)));
    }).catch(() => {});
  }, [records]);

  // 🗺 Route for this week's maturity (plan item 39, 24 Nov): /map/?route=OMO1,OMO2 (from the Home card) opens Plan my day
  // with just those jobs, in the card's order (closest finish date first). No location asked; the owner can still edit the list.
  const routeLoaded = useRef(false);
  useEffect(() => {
    if (routeLoaded.current || !records.length) return;
    const ids = unique((new URLSearchParams(window.location.search).get("route") || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean));
    if (!ids.length) return;
    routeLoaded.current = true;
    const today = nyToday();
    const found = ids.map((id) => records.find((r) => jobId(r).toUpperCase() === id)).filter((r): r is JobRecord => !!r);
    const stops = found.map((r) => { const d = jobFinishDays(r, today); return selectableJob(r, undefined, d === null ? "Maturity this week" : finishStopLabel(d)); });
    setPlan((p) => ({ ...p, includeOmo: stops.map((s) => s.id), stopCount: Math.max(stops.length, 1) }));
    setResults(stops);
    setLateLeft([]);
    setSelectedIds(stops.map((s) => s.id));
    const missing = ids.length - stops.length;
    setMessages((m) => [...m, { role: "assistant", text: stops.length ? `This week's maturity: ${stops.length} job${stops.length === 1 ? "" : "s"}, closest finish date first.${missing ? ` ${missing} job${missing === 1 ? " is" : "s are"} no longer open.` : ""} Review the stops below.` : "Those maturity jobs are no longer open." }]);
    setOpen(true);
    setMediaPaused(false);
  }, [records]);

  useEffect(() => {
    const chat = chatRef.current;
    if (!chat || viewingJob) return;
    const frame = window.requestAnimationFrame(() => {
      chat.scrollTop = chat.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, busy, viewingJob]);

  useEffect(() => {
    let active = true;
    let syncTimer = 0;
    let syncInFlight = false;
    const refresh = () => {
      void unifiedStorageStatus()
        .then((status) => { if (active) setOfflineStatus(status); })
        .catch(() => { if (active) setOfflineStatus({ enabled: false, available: false, queued: 0, errors: 0, migrated: {} }); });
    };
    const sync = () => {
      if (syncInFlight) return;
      syncInFlight = true;
      void syncUnifiedMutations(STATUS_WORKER_URL).catch(() => undefined).then(refresh).finally(() => { syncInFlight = false; });
    };
    const handleStorageChange = () => {
      refresh();
      window.clearTimeout(syncTimer);
      syncTimer = window.setTimeout(sync, 350);
    };
    refresh();
    sync();
    window.addEventListener("hpd-unified-storage-change", handleStorageChange);
    window.addEventListener("online", sync);
    const timer = window.setInterval(sync, 60_000);
    return () => {
      active = false;
      window.removeEventListener("hpd-unified-storage-change", handleStorageChange);
      window.removeEventListener("online", sync);
      window.clearTimeout(syncTimer);
      window.clearInterval(timer);
    };
  }, []);

  function stopVoice() {
    speechGeneration.current += 1;
    stopDictation.current?.();
    stopDictation.current = null;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setListening(false);
  }

  useEffect(() => {
    panelOpen.current = open;
    if (!open) stopVoice();
    return () => {
      panelOpen.current = false;
      speechGeneration.current += 1;
      stopDictation.current?.();
      window.speechSynthesis?.cancel();
    };
  }, [open]);

  function dictate() {
    const host = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
    const Engine = host.SpeechRecognition || host.webkitSpeechRecognition;
    if (!Engine) { setVoiceStatus("Voice input unavailable. Use keyboard dictation or type."); return; }
    if (!micConsent) return;
    stopVoice();
    setListening(true);
    setVoiceStatus("Starting microphone");
    stopDictation.current = startDictation(Engine, (text) => setInput((current) => [current.trim(), text].filter(Boolean).join(" ")), setVoiceStatus, () => setListening(false));
  }

  function speakReply(text: string, force = false) {
    if ((!voiceAllowed.current && !force) || !panelOpen.current) return;
    if (!("speechSynthesis" in window)) { setVoiceStatus("Spoken replies unavailable in this browser."); return; }
    if (!text.trim()) return;
    stopVoice();
    const generation = speechGeneration.current;
    window.speechSynthesis.resume();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = 0.92;
    utterance.volume = 1;
    setSpeaking(true);
    utterance.onstart = () => { if (generation === speechGeneration.current) { setSpeaking(true); setVoiceStatus("Speaking"); } };
    utterance.onend = () => { if (generation === speechGeneration.current) { setSpeaking(false); setVoiceStatus("Finished"); } };
    utterance.onerror = () => { if (generation === speechGeneration.current) { setSpeaking(false); setVoiceStatus("Could not play audio. Try Read Reply."); } };
    window.speechSynthesis.speak(utterance);
  }

  function readLastReply() {
    setVoiceEnabled(true);
    voiceAllowed.current = true;
    setVoiceStatus("Starting voice…");
    speakReply(lastAssistantReply, true);
  }

  async function handleMessage(raw: string) {
    const message = raw.trim();
    if (!message || busy) return;
    setInput("");
    setBusy(true);
    setMessages((current) => [...current, { role: "user", text: message }]);

    try {
    const answer = answerFieldQuestion(message, records, conversationJobId);
    if (answer) {
      if (answer.jobId) setConversationJobId(answer.jobId);
      setMessages((current) => [...current, { role: "assistant", text: answer.text, jobId: answer.jobId }]);
      speakReply(answer.text);
      return;
    }
    const nextPlan = parseMessage(message, plan);
    const { point, label } = await getOrigin(nextPlan.startMode);
    const workingPlan = nextPlan;
    returnVisitMap = returnVisits?.() || new Map();
    const { ordered: nextResults, lateLeft: nextLateLeft } = rankJobs(workingPlan, point, records);
    setPlan(workingPlan);
    setResults(nextResults);
    setLateLeft(nextLateLeft);
    setSelectedIds(nextResults.map((job) => job.id));
    setOriginLabel(label);
    setOriginPoint(point);

    const missingIncluded = workingPlan.includeOmo.filter((id) => !nextResults.some((job) => job.id === id));
    let reply = `I prepared ${nextResults.length} stops from ${label}. ${describePlan(workingPlan)}`;
    if (!nextResults.length) reply = "I could not find matching active jobs. Try removing a restriction, changing the borough, or asking for nearby jobs.";
    else if (missingIncluded.length) reply += ` I could not locate these active OMO numbers: ${missingIncluded.join(", ")}.`;
    else reply += " Review the stops below. You can tell me to add, remove, shorten, or reprioritize the route.";

    setMessages((current) => [...current, { role: "assistant", text: reply }]);
    speakReply(reply);
    } catch (error) {
      setMessages((current) => [...current, { role: "assistant", text: error instanceof Error ? error.message : "I could not prepare that route. Your job records are unchanged. Please try again." }]);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void handleMessage(input);
  }

  async function saveApprovedPlan(detail: Record<string, unknown> & { acceptedAt: string; jobs: PlannedJob[] }) {
    const routeId = `route-${detail.acceptedAt}`;
    await shadowUpsert("route", { ...detail, id: routeId, jobId: "", status: "planned" });
    await Promise.all(detail.jobs.map((job, index) => shadowUpsert("route_stop", {
      ...job,
      id: `${routeId}-${job.id}`,
      routeId,
      jobId: job.id,
      stopIndex: index,
      status: "planned",
    })));
  }

  function acceptPlan() {
    if (!selectedResults.length) return;
    const detail = {
      boroughs: plan.boroughs,
      area_mode: plan.areaMode,
      days_back: plan.daysBack,
      avoid_boroughs: plan.avoidBoroughs,
      priorities: plan.priorities,
      include_omo: plan.includeOmo,
      exclude_omo: plan.excludeOmo,
      finish_by: plan.finishBy,
      route_preference: plan.routePreference,
      start_mode: plan.startMode,
      originLabel,
      stop_count: selectedResults.length,
      jobs: selectedResults,
      acceptedAt: new Date().toISOString(),
    };
    sessionStorage.setItem("hpd-plan-my-day-approved", JSON.stringify(detail));
    void saveApprovedPlan(detail).catch((error) => console.error("Could not queue the route for offline sync.", error));
    window.dispatchEvent(new CustomEvent("hpd:plan-my-day-approved", { detail }));
    const reply = "Plan approved. I’m building the route on the map now.";
    setMessages((current) => [...current, { role: "assistant", text: reply }]);
    speakReply(reply);
    window.setTimeout(() => setOpen(false), 500);
  }

  function newChat() {
    setConversationJobId("");
    stopVoice();
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setPlan(DEFAULT_PLAN);
    setResults([]);
    setLateLeft([]);
    setSelectedIds([]);
    setJobSearch("");
    setInput("");
    setOriginLabel("");
    setViewingJobId(null);
    setFieldSteps({});
    setMediaPaused(false);
    setMessages([{ role: "assistant", text: "New plan started. Tell me where you want to work and what matters most." }]);
  }

  function backToMap() {
    setViewingJobId(null);
    setOpen(false);
  }

  function routeUrl(job: PlannedJob, service: "google" | "waze") {
    const destination = job.lat !== null && job.lng !== null ? `${job.lat},${job.lng}` : job.address;
    if (service === "waze") return `https://www.waze.com/ul?q=${encodeURIComponent(destination)}&navigate=yes`;
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
  }

  function updateFieldStep(job: PlannedJob, step: FieldStep) {
    setFieldSteps((current) => ({ ...current, [job.id]: step }));
    window.dispatchEvent(new CustomEvent("hpd:routed-job-status", { detail: { jobId: job.id, step, occurredAt: new Date().toISOString() } }));
  }

  function openRequiredMedia(job: PlannedJob, kind: "before" | "after" | "no_access" | "refused_access" | "completed_by_others") {
    window.dispatchEvent(new CustomEvent("hpd:routed-job-media", { detail: { jobId: job.id, kind } }));
    setMediaPaused(true);
    setOpen(false);
  }

  async function confirmRequiredMedia(job: PlannedJob, kind: FieldMediaKind, next: FieldStep) {
    const testOnly = fieldFlowTestModeEnabled();
    if (!testOnly) {
      const counts = await countFieldPhotos(job.id);
      if (!counts[kind]) {
        window.alert(`${kind.replaceAll("_", " ")} evidence is required before continuing.`);
        return;
      }
    }
    if (next === "no_access") {
      // One tap saves the proof on the job: time, door photos and call tries (idea, 14 Nov).
      try { addJobNote(job.id, noAccessProofNote({ photos: (await countFieldPhotos(job.id))[kind] || 0, callTries: noShow[job.id]?.tries || 0 })); } catch { /* note is a bonus */ }
    }
    if (["work_started", "no_access", "refused_access", "completed_by_others"].includes(next)) updateFieldStep(job, next);
    else setFieldSteps((current) => ({ ...current, [job.id]: next }));
  }

  function nextSelectedStop(jobId: string) {
    const index = selectedResults.findIndex((job) => job.id === jobId);
    return selectedResults[index + 1] || null;
  }

  function toggleJob(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  }

  function addJob(record: JobRecord) {
    const id = jobId(record);
    if (!id) return;
    setResults((current) => current.some((job) => job.id === id) ? current : [...current, selectableJob(record, originPoint || undefined)]);
    setSelectedIds((current) => current.includes(id) ? current : [...current, id]);
    setJobSearch("");
  }

  function addLateJob(job: PlannedJob) {
    setResults((current) => current.some((value) => value.id === job.id) ? current : [...current, job]);
    setSelectedIds((current) => current.includes(job.id) ? current : [...current, job.id]);
  }

  function moveJob(id: string, direction: -1 | 1) {
    setResults((current) => {
      const index = current.findIndex((job) => job.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function updateAreaChoice(value: string) {
    if (value === "nearby") {
      setPlan((current) => ({ ...current, areaMode: "nearby", boroughs: [], startMode: "current_location", routePreference: "shortest_drive" }));
      return;
    }
    if (value === "all") {
      setPlan((current) => ({ ...current, areaMode: "all", boroughs: [] }));
      return;
    }
    setPlan((current) => ({
      ...current,
      areaMode: "borough",
      boroughs: [value],
      avoidBoroughs: current.avoidBoroughs.filter((borough) => borough !== value),
    }));
  }

  function applyChoices() {
    const area = plan.areaMode === "nearby" ? "near me" : plan.areaMode === "borough" ? "in " + plan.boroughs[0] : "in all boroughs";
    const days = plan.daysBack === null ? "from any time" : "from the last " + plan.daysBack + " days";
    void handleMessage("Plan " + plan.stopCount + " jobs " + area + ", " + days);
  }

  return (
    <aside className={`plan-my-day ${open ? "is-open" : ""} ${mediaPaused ? "is-media-paused" : ""}`} aria-label="Free local AI day planner">
      <button type="button" className="plan-my-day__toggle" onClick={() => { if (mediaPaused) { setMediaPaused(false); setOpen(true); } else setOpen((value) => !value); }} aria-expanded={open}>
        <span>AI</span><strong>{mediaPaused ? "Return to Route" : "Plan My Day"}</strong><b>{mediaPaused ? "Resume" : open ? "Close" : "Open"}</b>
      </button>

      {open ? (
        <div className={`plan-my-day__panel ${viewingJob ? "is-job-view" : ""}`}>
          <header className="plan-my-day__header">
            <div>
              <span>FREE LOCAL PLANNER</span>
              <h2>Plan by chatting</h2>
              <small className="plan-my-day__offline-state" role="status" aria-live="polite">
                {!offlineStatus
                  ? "Checking offline storage…"
                  : !offlineStatus.available || !offlineStatus.enabled
                    ? "Offline storage unavailable"
                    : offlineStatus.errors
                      ? `${offlineStatus.errors} offline item${offlineStatus.errors === 1 ? "" : "s"} need attention`
                      : offlineStatus.queued
                        ? `${offlineStatus.queued} saved locally · waiting for cloud`
                        : offlineStatus.lastSyncedAt
                          ? "Cloud synced · offline copy safe"
                          : "Offline storage ready"}
              </small>
            </div>
            <div>
              <button type="button" onClick={() => { voiceAllowed.current = !voiceAllowed.current; setVoiceEnabled(voiceAllowed.current); if (!voiceAllowed.current) { stopVoice(); setVoiceStatus("Voice off"); } else readLastReply(); }} aria-pressed={voiceEnabled}>
                {voiceEnabled ? "Voice on" : "Voice off"}
              </button>
              <button type="button" onClick={newChat}>Reset Route</button>
              <button type="button" onClick={backToMap}>Back to Map</button>
            </div>
          </header>

          {viewingJob ? <section className="plan-my-day__job-view" aria-label={`Job ${viewingJob.id} details`}>
            <div className="plan-my-day__job-view-head"><button type="button" onClick={() => setViewingJobId(null)}>← Back to Route</button><strong>{viewingJob.id}</strong><span>{viewingJob.status}</span></div>
            <h3>{viewingJob.address || "Address unavailable"}</h3>
            <p><b>Unit:</b> {viewingJob.unit || "Not listed"}</p>
            <p><b>Contact:</b> {viewingJob.contactName || "Not listed"}</p>
            <p><b>Phone:</b> {viewingJob.contactPhone ? <a href={`tel:${viewingJob.contactPhone.replace(/[^+\d]/g, "")}`}>{viewingJob.contactPhone}</a> : "Not listed"}</p>
            <div className="plan-my-day__itb"><b>ITB Job Description</b><p>{viewingJob.description || "ITB description unavailable."}</p></div>
            <div className="plan-my-day__go-here"><a href={routeUrl(viewingJob, "google")} target="_blank" rel="noreferrer">Google Maps</a><a href={routeUrl(viewingJob, "waze")} target="_blank" rel="noreferrer">Waze</a></div>
            <section className="plan-my-day__field-flow" aria-label="Field job status">
              <span>FIELD VISIT</span>
              {(!fieldSteps[viewingJob.id] || fieldSteps[viewingJob.id] === "ready") ? <><p>When you reach this job, confirm arrival to begin.</p><button type="button" className="primary" onClick={() => updateFieldStep(viewingJob, "arrived")}>I Have Arrived</button></> : null}
              {fieldSteps[viewingJob.id] === "arrived" ? <><p>You are at the job. Start work or record the access outcome. Evidence is required before the status can close.</p><div className="plan-my-day__status-grid"><button type="button" className="primary" onClick={() => setFieldSteps((current) => ({ ...current, [viewingJob.id]: "before_media" }))}>Start Job</button><button type="button" onClick={() => setFieldSteps((current) => ({ ...current, [viewingJob.id]: "no_access_media" }))}>No Access</button><button type="button" onClick={() => setFieldSteps((current) => ({ ...current, [viewingJob.id]: "refused_access_media" }))}>Refused Access</button><button type="button" onClick={() => setFieldSteps((current) => ({ ...current, [viewingJob.id]: "completed_by_others_media" }))}>Completed by Others</button></div></> : null}
              {fieldSteps[viewingJob.id] === "before_media" ? <><p>Capture BEFORE evidence before work begins.</p><button type="button" className="primary" onClick={() => openRequiredMedia(viewingJob, "before")}>Open Before Media</button><button type="button" onClick={() => void confirmRequiredMedia(viewingJob, "before", "work_started")}>Before Media Saved · Begin Work</button></> : null}
              {fieldSteps[viewingJob.id] === "work_started" ? <><p>Work is in progress. When finished, capture AFTER evidence before choosing completion status.</p><button type="button" className="primary" onClick={() => openRequiredMedia(viewingJob, "after")}>Open After Media</button><button type="button" onClick={() => void confirmRequiredMedia(viewingJob, "after", "after_media")}>After Media Saved · Continue</button></> : null}
              {fieldSteps[viewingJob.id] === "after_media" ? <><p>After evidence confirmed. Choose the final work result.</p><div className="plan-my-day__status-grid"><button type="button" className="primary" onClick={() => updateFieldStep(viewingJob, "work_completed")}>Work Completed</button><button type="button" onClick={() => updateFieldStep(viewingJob, "partial_work")}>Partial Work</button></div></> : null}
              {fieldSteps[viewingJob.id] === "no_access_media" ? <><p>Capture evidence showing the No Access attempt before saving.</p>{viewingJob.contactPhone ? <><button type="button" onClick={() => { const j = viewingJob; setNoShow((c) => ({ ...c, [j.id]: { at: c[j.id]?.at || Date.now(), tries: (c[j.id]?.tries || 0) + 1 } })); window.location.href = noShowSmsHref(j.contactPhone, j.address || ""); }}>📵 Nobody answered: text the tenant</button><a className="button" href={`tel:${viewingJob.contactPhone.replace(/[^+\d]/g, "")}`} onClick={() => setNoShow((c) => ({ ...c, [viewingJob.id]: { at: c[viewingJob.id]?.at || Date.now(), tries: (c[viewingJob.id]?.tries || 0) + 1 } }))}>📞 Call the tenant</a>{noShow[viewingJob.id] ? <p>⏱ Waiting {noShowWait(noShow[viewingJob.id].at, noShowNow)} · {noShow[viewingJob.id].tries} call/text {noShow[viewingJob.id].tries === 1 ? "try" : "tries"} saved as proof</p> : null}</> : null}<button type="button" className="primary" onClick={() => openRequiredMedia(viewingJob, "no_access")}>Open No Access Media</button><button type="button" onClick={() => void confirmRequiredMedia(viewingJob, "no_access", "no_access")}>Evidence Saved · Confirm No Access</button></> : null}
              {fieldSteps[viewingJob.id] === "refused_access_media" ? <><p>Capture evidence supporting Refused Access before saving.</p><button type="button" className="primary" onClick={() => openRequiredMedia(viewingJob, "refused_access")}>Open Refused Access Media</button><button type="button" onClick={() => void confirmRequiredMedia(viewingJob, "refused_access", "refused_access")}>Evidence Saved · Confirm Refused Access</button></> : null}
              {fieldSteps[viewingJob.id] === "completed_by_others_media" ? <><p>Capture evidence showing work completed by others before saving.</p><button type="button" className="primary" onClick={() => openRequiredMedia(viewingJob, "completed_by_others")}>Open Completed-by-Others Media</button><button type="button" onClick={() => void confirmRequiredMedia(viewingJob, "completed_by_others", "completed_by_others")}>Evidence Saved · Confirm Outcome</button></> : null}
              {["no_access", "refused_access", "work_completed", "partial_work", "completed_by_others"].includes(fieldSteps[viewingJob.id] || "") ? <div className="plan-my-day__outcome-saved"><strong>Status saved: {(fieldSteps[viewingJob.id] || "").replaceAll("_", " ")}</strong>{fieldSteps[viewingJob.id] === "no_access" ? (secondTry[viewingJob.id] ? <><p data-hpd-smoke="plan-second-try-saved">✓ {secondTryNote(secondTry[viewingJob.id])}</p>{viewingJob.contactPhone ? <a className="button" data-hpd-smoke="plan-second-try-text" href={secondTrySmsHref(viewingJob.contactPhone, viewingJob.address || "", secondTry[viewingJob.id])}>💬 Text the tenant the new day</a> : null}</> : <button type="button" data-hpd-smoke="plan-second-try" onClick={() => { const j = viewingJob; const day = secondTryDay(new Date()); try { addJobNote(j.id, secondTryNote(day)); } catch { /* note is a bonus */ } setSecondTry((c) => ({ ...c, [j.id]: day })); }}>📅 Plan a second try (3 days later, a weekday)</button>) : null}{nextSelectedStop(viewingJob.id) ? <button type="button" onClick={() => setViewingJobId(nextSelectedStop(viewingJob.id)!.id)}>Next Stop · {nextSelectedStop(viewingJob.id)!.id}</button> : <button type="button" onClick={backToMap}>Route Finished · Back to Map</button>}</div> : null}
            </section>
          </section> : null}

          <div ref={chatRef} className="plan-my-day__chat" aria-live="polite">
            {messages.map((message, index) => (
              <article key={`${message.role}-${index}`} className={`plan-my-day__bubble is-${message.role}`}>
                <b>{message.role === "assistant" ? "Planner" : "You"}</b><p style={{ whiteSpace: "pre-line" }}>{message.text}</p>
                {message.jobId ? <a href={`/map/?omo=${encodeURIComponent(message.jobId)}`}>Open {message.jobId}</a> : null}
              </article>
            ))}
            {busy ? <article className="plan-my-day__bubble is-assistant"><b>Planner</b><p>Planning…</p></article> : null}
          </div>

          {dueTodayJobs.length && !viewingJob ? (
            <section className="plan-my-day__due" aria-label="Due today" data-hpd-smoke="plan-due-today">
              <strong>📅 Due today ({dueTodayJobs.length})</strong>
              <ul>
                {dueTodayJobs.slice(0, 8).map(({ job, due }) => (
                  <li key={jobId(job)}><b>{jobId(job)}</b> <span>{due.label}</span><small>{textValue(job, ["BuildingAddress", "Building Address", "Address", "address"])}</small></li>
                ))}
              </ul>
              <button type="button" className="primary" data-hpd-smoke="plan-due-first" disabled={busy}
                onClick={() => void handleMessage(`Plan ${Math.min(12, Math.max(5, dueTodayJobs.length))} jobs near me, include ${dueTodayJobs.slice(0, 12).map(({ job }) => jobId(job)).join(", ")}`)}>
                Plan today: due jobs first
              </button>
            </section>
          ) : null}

          <div className="plan-my-day__suggestions">
            {["Plan 5 jobs near me", "Which jobs are oldest overdue?", "What is the next step?", "Nearest jobs first"].map((suggestion) => (
              <button type="button" key={suggestion} onClick={() => void handleMessage(suggestion)}>{suggestion}</button>
            ))}
          </div>

          <section className="plan-my-day__choices" aria-label="Choose route area and job days">
            <label htmlFor="plan-area-choice">Choose area
              <select id="plan-area-choice" value={plan.areaMode === "borough" ? plan.boroughs[0] || "all" : plan.areaMode} onChange={(event) => updateAreaChoice(event.target.value)} disabled={busy}>
                <option value="nearby">Nearby me</option>
                <option value="all">All boroughs</option>
                {BOROUGHS.map((borough) => <option key={borough} value={borough}>{borough}</option>)}
              </select>
            </label>
            <label htmlFor="plan-days-choice">Choose job days
              <select id="plan-days-choice" value={plan.daysBack === null ? "any" : String(plan.daysBack)} onChange={(event) => setPlan((current) => ({ ...current, daysBack: event.target.value === "any" ? null : Number(event.target.value) }))} disabled={busy}>
                <option value="any">Any time</option>
                {[1, 3, 7, 14, 30, 60, 90, 180, 365].map((days) => <option key={days} value={days}>Last {days} day{days === 1 ? "" : "s"}</option>)}
              </select>
            </label>
            <button type="button" onClick={applyChoices} disabled={busy}>Apply choices</button>
          </section>

          <div className="plan-my-day__voice-row">
            <label><input type="checkbox" checked={micConsent} onChange={(event) => { setMicConsent(event.target.checked); if (!event.target.checked) stopVoice(); }} /> Allow browser speech service to process my microphone audio</label>
            <button type="button" onClick={dictate} disabled={busy || listening || !micConsent}>Talk</button>
            <button type="button" onClick={readLastReply} disabled={!lastAssistantReply || listening}>Read Reply</button>
            <button type="button" onClick={() => { stopVoice(); setVoiceStatus("Stopped"); }} disabled={!listening && !speaking}>Stop</button>
            <small role="status">{voiceStatus}</small>
          </div>

          <form className="plan-my-day__composer" onSubmit={submit}>
            <label htmlFor="plan-chat-input">Message the planner</label>
            <div>
              <textarea
                id="plan-chat-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder="Example: Plan 6 urgent jobs near me, include EQ24929, finish by 3 PM."
                rows={3}
                disabled={busy || listening}
              />
              <button type="submit" disabled={busy || listening || !input.trim()}>{busy ? "Working…" : "Send"}</button>
            </div>
          </form>

          <section className="plan-my-day__working-plan">
            <span>WORKING PLAN · {selectedResults.length} SELECTED</span><p>{planSummary}</p>
          </section>

          <section className="plan-my-day__job-picker" aria-label="Add jobs to route">
            <label htmlFor="plan-job-search">Add a job you need</label>
            <input id="plan-job-search" value={jobSearch} onChange={(event) => setJobSearch(event.target.value)} placeholder="Search OMO, address, or borough" />
            {searchMatches.length ? <div className="plan-my-day__search-results">
              {searchMatches.map((record) => <button type="button" key={jobId(record)} onClick={() => addJob(record)}>
                <strong>{jobId(record)}</strong><span>{textValue(record, ["BuildingAddress", "Building Address", "Address", "address"])}</span><b>Add</b>
              </button>)}
            </div> : null}
          </section>

          {results.length ? (
            <div className="plan-my-day__results">
              {results.map((job, index, list) => {
                const joined = index > 0 && job.sameBuildingAs === list[index - 1].id;
                return (
                <article key={job.id} className={`${selectedIds.includes(job.id) ? "is-selected" : "is-unselected"}${joined ? " is-same-building" : ""}`} data-hpd-smoke={joined ? "plan-same-building" : undefined}>
                  <label className="plan-my-day__select"><input type="checkbox" checked={selectedIds.includes(job.id)} onChange={() => toggleJob(job.id)} /><b>{stopNumbers(list)[index]}</b></label>
                  <div>{joined ? <b className="plan-my-day__same-building" data-hpd-smoke="plan-same-building-note">🏢 Same building as {list[index - 1].id}: one stop, park once</b> : null}<strong>{job.id}</strong><span>{job.address || "Address unavailable"}</span><small>{job.borough || "Unknown borough"} · {job.distance === null ? "distance unavailable" : `${job.distance.toFixed(1)} mi`}</small><em>Why AI selected it: {job.reason}</em>
                    {job.shootPlaces?.length ? <p className="plan-my-day__shoot" data-hpd-smoke="plan-shoot-places" data-count={job.shootPlaces.length}>📷 Shoot the after photo of: <b>{job.shootPlaces.join(" · ")}</b></p> : null}
                    {job.shootPlaces?.length && onSendPlaces ? (placesSend[job.id] === "sent"
                      ? <p className="plan-my-day__send-places is-done" data-hpd-smoke="plan-places-sent" data-omo={job.id}>📤 Sent to your worker: the address and {job.shootPlaces.length} place{job.shootPlaces.length === 1 ? "" : "s"}.</p>
                      : <button type="button" className="plan-my-day__send-places" data-hpd-smoke="plan-send-places" data-omo={job.id} disabled={placesSend[job.id] === "busy"} onClick={async () => {
                        setPlacesSend((s) => ({ ...s, [job.id]: "busy" }));
                        const ok = await onSendPlaces(job.id, `📅 Return visit: ${job.address || "see the job"}. Shoot the after photo of: ${(job.shootPlaces || []).join(" · ")} (job ${job.id})`);
                        setPlacesSend((s) => ({ ...s, [job.id]: ok ? "sent" : "failed" }));
                      }}>{placesSend[job.id] === "busy" ? "Sending…" : "📤 Send him the address and places"}</button>) : null}
                    {placesSend[job.id] === "failed" ? <p className="plan-my-day__send-note" role="alert" data-hpd-smoke="plan-send-places-note">{sendNote || "Couldn't send. Try again."}</p> : null}
                    {job.stuckDays !== null && job.stuckDays !== undefined ? <button type="button" className="plan-my-day__ask-after" data-hpd-smoke="plan-stuck-ask-after" data-omo={job.id} onClick={async () => {
                      // 📷 Ask for After from Plan my day (plan, 29 Nov): the same note as the Home card (job number, address, finish date only).
                      const text = afterAskText({ omo: job.id, due: job.finishDue || "", days: 0, given: null }, job.address, nyToday());
                      try {
                        if (navigator.share) { await navigator.share({ title: `After photos for ${job.id}`, text }); setAskAfterNote((n) => ({ ...n, [job.id]: `Asked for ${job.id}'s After photos ✓` })); return; }
                        await navigator.clipboard.writeText(text); setAskAfterNote((n) => ({ ...n, [job.id]: `Copied ✓ Paste it in a text to your worker (${job.id}).` }));
                      } catch (e) { if ((e as Error)?.name !== "AbortError") setAskAfterNote((n) => ({ ...n, [job.id]: "Couldn't share. Try again." })); }
                    }} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", margin: "8px 0", minHeight: 48, borderRadius: 12, border: "none", background: "#c2410c", color: "#fff", fontSize: 18, fontWeight: 800, cursor: "pointer" }}>📷 Ask worker for the After photo</button> : null}
                    {askAfterNote[job.id] ? <small data-hpd-smoke="plan-stuck-ask-after-note" style={{ display: "block", fontSize: 16, fontWeight: 700 }}>{askAfterNote[job.id]}</small> : null}
                    <nav><button type="button" onClick={() => setViewingJobId(job.id)}>View Job</button><a href={`/jobs/${encodeURIComponent(job.id)}/`}>Full Page</a><a href={routeUrl(job, "google")} target="_blank" rel="noreferrer">Go Here</a><button type="button" onClick={() => moveJob(job.id, -1)} disabled={index === 0}>Move up</button><button type="button" onClick={() => moveJob(job.id, 1)} disabled={index === results.length - 1}>Move down</button></nav>
                  </div>
                </article>
                );
              })}
              {lateLeftOut.length ? <section className="plan-my-day__late-left" data-hpd-smoke="plan-late-left" aria-label="Late jobs that didn't fit">
                <strong>⏳ {lateLeftOut.length} late {lateLeftOut.length === 1 ? "job" : "jobs"} didn&apos;t fit</strong>
                <ul>{lateLeftOut.slice(0, 6).map((job) => <li key={job.id}><div><b>{job.id}</b><span>{job.address || "Address unavailable"}</span><small>{job.reason}{job.distance === null ? "" : ` · ${job.distance.toFixed(1)} mi`}</small></div><button type="button" data-hpd-smoke="plan-late-left-add" aria-label={`Add ${job.id} to the plan`} onClick={() => addLateJob(job)}>Add</button></li>)}</ul>
                {lateLeftOut.length > 6 ? <small>+{lateLeftOut.length - 6} more late. Ask for more stops to see them.</small> : null}
              </section> : null}
              <button type="button" className="plan-my-day__accept" onClick={acceptPlan} disabled={!selectedResults.length}>Build Route with {selectedResults.length} Selected</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
