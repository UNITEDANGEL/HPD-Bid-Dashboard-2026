"use client";

import { loadJobNotes } from "../../lib/job-notes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PDFDocument, PDFFont, PDFPage, StandardFonts, PDFName, PDFTextField, degrees, rgb } from "pdf-lib";
import { dateInputValue, noAccessAttemptProblem, noTelephoneNote, parseFormDate } from "../../lib/no-access";
import { tenantContactInfo } from "../../lib/tenantContact";
import { loadMeasured } from "../../lib/measured-size";
import { invoiceMaterials, materialsFromText, materialsToText, type InvoiceMaterial } from "../../lib/invoice-materials";
import { drawInvoicePage } from "../../lib/invoice-pdf";
import { invoiceCheck } from "../../lib/invoice-check";
import { removeCorrection, saveCorrection } from "../../lib/correction-store";
import { autoFix, type FixResult } from "../../lib/auto-fix";
import { loadPrivate, withPrivate } from "../../lib/private-data";
import { checkPaperwork } from "../../lib/paperwork-check";
import SentPaperworkLink from "../field-command/SentPaperwork";
import { signJitter } from "../../lib/sign-jitter";
import { naturalSignature } from "../../lib/signature-natural";
import { loadSignature, NOTARY_NAME_KEY, NOTARY_SIGNATURE_KEY, saveSignature, shareSignatureChange, signatureBytes, signatureFromPhoto, signatureFromTypedName } from "../../lib/signature";
import SignatureCard from "./SignatureCard";
import NotaryCard, { type NotaryApproval } from "./NotaryCard";
import "./paperwork.css";
import { paperworkLock, revisionPatch } from "../../lib/paperwork-lock";
import { deliverPackage, googleStatus, sendAddedFiles, sendPackageEmail, type DeliveryFile, type EmailAttachmentSummary, type GoogleStatus } from "../../lib/package-delivery";
import { calendarDay } from "../../lib/job-priority";
import { isTestJob, withTestJob } from "../../lib/test-job";
import { isJunkDescription } from "../../lib/description-quality";
import { emailMediaCopies, fitEmailVideos, assertEmailPackageSize } from "../../lib/email-package";
import { bestPhotos, readGood, readOnlyGood } from "../../lib/best-photos";
import { beforeAfterPairs, beforeAfterPdf, cantDoLines, cantDoPhotos, type CantDoLine } from "../../lib/before-after-pdf";
import { partialReasonFromSkips, skipsFromNote, skipsOf } from "../../lib/worker-outcome";
import { readOrder } from "../../lib/photo-order";
import { bytesToDataUrl, saveFieldPacket } from "../../lib/field-packet-store";
import { type FieldMedia, compactImageDataUrl, dataUrlToBytes, listFieldEvidence, redatePhotoCopies } from "../../lib/field-photo-store";
import { affidavitPhotoDays, outcomeEvidence, photoDateQuestion } from "../../lib/photo-date-match";
import { visitRecordText } from "../../lib/visit-record";
import { flushOverrideOutbox, queueOverrideSync } from "../../lib/override-sync";
import { usePinchZoom } from "../../lib/use-pinch-zoom";
import { oldAttemptCheck, oldJobDateCheck } from "../../lib/old-job-dates";
import { isoDay, usDay } from "../../lib/affidavit-line2";
import { fixSteps } from "../../lib/notice-fix";
import HpdMarked from "../field-command/HpdMarked";
import { backupVideoNow, getVideoEntry } from "../../lib/video-backup";
import {
  type PaperworkOutcome,
  HPD_STATUS_WORKER_URL,
  affidavitReasonForOutcome,
  affidavitTemplateLabel,
  applySavedWorkflowStatuses,
  fetchServerWorkflowOverrides,
  defaultPaperworkInvoiceNo,
  formatCurrency,
  getJobAddress,
  getJobAmount,
  getJobBorough,
  getJobDate,
  getJobDescription,
  getJobId,
  getJobLocation,
  getJobWorkflowStatus,
  invoiceDescriptionForOutcome,
  invoiceChangeAmount,
  isNoWorkOutcome,
  noWorkServiceChargeForJob,
  noWorkServiceChargeForAmount,
  paperworkOutcomeFromJob,
  paperworkOutcomeFromValue,
} from "../../lib/paperwork";

type JobRecord = Record<string, unknown>;

type PackageForm = {
  invoiceNo: string;
  invoiceDate: string;
  contractor: string;
  customer: string;
  jobId: string;
  address: string;
  location: string;
  borough: string;
  amount: string;
  bidAmount: string;
  description: string;
  affidavitType: string;
  affidavitReason: string;
  fieldDate: string;
  firstAttempt: string;
  secondAttempt: string;
  deniedName: string;
  deniedRelationship: string;
  deniedDescription: string;
  deniedPhone: string;
  tenantPhone: string;
  phone1Date: string;
  phone2Date: string;
  phoneNote: string;
  partialReason: string;
  partialWorkDone: string;
  materialsText: string;
  workStart: string;
  workComplete: string;
  signer: string;
  sourceStatus: string;
  notes: string;
};

const WORK_AFFIDAVIT_TEMPLATE = "/templates/work-performed-affidavit.pdf";
const NO_WORK_AFFIDAVIT_TEMPLATE = "/templates/no-work-performed-affidavit.pdf";
// Jobs awarded before August 28, 2026 use HPD's earlier forms (12.2024 Rev. 01.21.2025), with the boxes
// named like the current ones (scripts/build_legacy_affidavits.py).
const LEGACY_WORK_AFFIDAVIT_TEMPLATE = "/templates/work-performed-affidavit-2025.pdf";
const LEGACY_NO_WORK_AFFIDAVIT_TEMPLATE = "/templates/no-work-performed-affidavit-2025.pdf";
const NEW_AFFIDAVIT_FROM = "2026-08-28";
// Which affidavit form a job needs, from its award date only (never work dates). null: no award
// date, so nothing is made until it is checked.
function affidavitForm(job: Parameters<typeof getJobDate>[0] | null | undefined): { legacy: boolean; label: string } | null {
  const awardDay = job ? calendarDay(getJobDate(job, "award")) : null;
  if (awardDay === null) return null;
  const legacy = awardDay < calendarDay(NEW_AFFIDAVIT_FROM)!;
  return { legacy, label: legacy ? "Earlier HPD affidavit (Rev. 01.21.2025): awarded before Aug 28, 2026" : "New HPD affidavit: awarded Aug 28, 2026 or later" };
}
const CONTRACTOR_NAME = "UNITED ANGEL CONSTRUCTION CORP";
const DEFAULT_PACKAGE_SIGNER = "JOTJAGRAJ SINGH";
// Default notary name for the notary card. The notary's signature may be saved on the phone,
// but the notary still confirms the date, checks the witness box and approves every affidavit.
const DEFAULT_NOTARY_NAME = "CHETANPREET MALHI";
// Printed stamp text for the emailed/Drive copy of the package (not a wet-ink impression).
// Drawn under "Notary Public" only when a notary has actually approved this package.
const NOTARY_STAMP_LINES = [
  "CHETANPREET MALHI",
  "Notary Public - State of New York",
  "NO. 01MA0022379",
  "Qualified in Queens County",
  "My Commission Expires June 13, 2029",
];
// Diagonal watermark on every page of the emailed/Drive copy only -- it is a digital
// reproduction, not the wet-ink original the notary stamps and the signer keeps.
const COPY_WATERMARK_TEXT = "COPY";
const AFFIDAVIT_NOTARY_COUNTY = "QUEENS";
// One tap fills who refused (owner, 20 Nov: "I need to be able to change anything I want"); the box still takes any words.
const RELATIONSHIP_CHIPS = ["SUPER", "ATTENDANT", "TENANT", "OWNER", "MANAGER", "DOORMAN", "NEIGHBOR"];
const REFUSED_ACCESS_DESCRIPTION_EXAMPLE = "MALE, TALL, DARK HAIR";

type ZipEntry = {
  path: string;
  bytes: Uint8Array;
};

type PackageFileEntry = {
  path: string;
  bytes: Uint8Array;
  mimeType: string;
  label: string;
  section: "pdf" | "manifest" | "record" | "image" | "video" | "pairs";
};

type PackageDownloadLink = {
  path: string;
  name: string;
  url: string;
  size: number;
  mimeType: string;
  label: string;
  section: PackageFileEntry["section"];
};

type GeneratedPdfResult = {
  jobId: string;
  fileName: string;
  bytes: Uint8Array;
  dataUrl: string;
  size: number;
};

type CompletePackagePreview = {
  jobId: string;
  folderName: string;
  folderSize: number;
  folderFileCount: number;
  folderLinks: PackageDownloadLink[];
  zipFileName: string;
  zipSize: number;
  zipUrl: string;
  completeFileName: string;
  completeSize: number;
  applicationFileName: string;
  applicationSize: number;
  applicationMediaCount: number;
  imageCount: number;
  videoCount: number;
  beforeCount: number;
  afterCount: number;
  pdfFileName: string;
  pdfSize: number;
  pdfUrl: string;
  pdfPreviewImageUrl: string;
  pdfPreviewImageUrls: string[];
  pdfPreviewPageCount: number;
  pdfPreviewError: string;
  videoPackageFileName: string;
  videoPackageSize: number;
  videoNames: string[];
  videoLinks: Array<{
    name: string;
    url: string;
    size: number;
  }>;
  skippedMediaCount: number;
  applicationPacketId?: string;
  videoPacketId?: string;
  note: string;
  // Print Copy: no digital signature images, notary stamp/date still filled. Downloaded
  // straight to this device for ink signing -- never routed through Drive/email approval.
  printCopy: boolean;
  // The unsigned print copy made alongside a signed package, shown on the same review screen.
  // Saved to the Drive folder on approve; never emailed.
  unsigned?: { fileName: string; size: number; url: string; imageUrls: string[] };
  // 📋 16 Dec plan (item 29): the worker's 🚫 Can't do places, shown on the review screen (place · reason · photo).
  cantDoLines?: CantDoLine[];
};

type PendingCompletePackage = CompletePackagePreview & {
  // Videos already removed from the phone: linked from the email (originals in Drive).
  driveVideoLinks?: { name: string; url: string }[];
  folderEntries: PackageFileEntry[];
  applicationEntries: PackageFileEntry[];
  videoEntries: PackageFileEntry[];
  zipBytes: Uint8Array;
  completeShareFiles: File[];
  applicationShareFiles: File[];
  videoShareFiles: File[];
  unsignedBytes?: Uint8Array;
};

type GeneratePdfOptions = {
  downloadPdf?: boolean;
  markGenerated?: boolean;
  formOverride?: PackageForm;
  outcomeOverride?: PaperworkOutcome;
  includeSignature?: boolean;
  // Print copy: keep the printed name, leave signature lines blank for ink.
  signatureImage?: boolean;
  // In-person notary approval for this package only. Omitted/null leaves the notary area blank.
  notary?: NotaryApproval | null;
  // The unsigned, ink-ready copy: no "COPY" watermark, and the notary stamp + jurat date
  // always show (dated to today, the moment it's printed) since the notary signs on paper,
  // not through the app.
  printCopy?: boolean;
};

function asArray(value: unknown): JobRecord[] {
  if (Array.isArray(value)) return value as JobRecord[];

  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj.jobs)) return obj.jobs as JobRecord[];
    if (Array.isArray(obj.data)) return obj.data as JobRecord[];
    if (Array.isArray(obj.records)) return obj.records as JobRecord[];
  }

  return [];
}

// The phone's own calendar day. toISOString() is UTC, which in New York is already tomorrow
// from 8 PM (7 PM in winter) and put the next day's date on evening affidavits and invoices.
function todayIsoDate() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function parseDateValue(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return null;

  const dateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    return new Date(Number(year), Number(month) - 1, Number(day));
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function displayDate(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const parsed = parseDateValue(raw);
  if (!parsed) return raw;
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  const year = String(parsed.getFullYear()).slice(-2);
  return `${month}/${day}/${year}`;
}

// The calendar day (YYYY-MM-DD) of a saved date, for comparing a start with a finish; "" when unreadable.
function calendarDayOf(value: unknown) {
  const parsed = parseDateValue(String(value || "").trim());
  return parsed ? `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}` : "";
}

const MONTH_NAMES = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

function ordinal(day: number) {
  if (day % 10 === 1 && day % 100 !== 11) return `${day}ST`;
  if (day % 10 === 2 && day % 100 !== 12) return `${day}ND`;
  if (day % 10 === 3 && day % 100 !== 13) return `${day}RD`;
  return `${day}TH`;
}

// Large, faint, diagonal text centered on the page. Rotation pivots around the text's own
// origin, not the page center, so the anchor point is offset backwards by the (rotated) half
// width/height of the text to land the visual center on the page's center.
function drawCenteredWatermark(page: PDFPage, text: string, font: PDFFont, size: number, angleDeg: number) {
  const { width, height } = page.getSize();
  const textWidth = font.widthOfTextAtSize(text, size);
  const textHeight = font.heightAtSize(size);
  const angle = (angleDeg * Math.PI) / 180;
  const offsetX = (textWidth / 2) * Math.cos(angle) - (textHeight / 2) * Math.sin(angle);
  const offsetY = (textWidth / 2) * Math.sin(angle) + (textHeight / 2) * Math.cos(angle);
  page.drawText(text, {
    x: width / 2 - offsetX,
    y: height / 2 - offsetY,
    size,
    font,
    color: rgb(0.78, 0.1, 0.1),
    opacity: 0.16,
    rotate: degrees(angleDeg),
  });
}

// Notary jurat date, ISO ("2026-10-02") in, affidavit-ready pieces out.
function notaryDateParts(isoDate: string) {
  const parsed = parseDateValue(isoDate);
  if (!parsed) return { day: "", month: "", year: "" };
  return {
    day: ordinal(parsed.getDate()),
    month: MONTH_NAMES[parsed.getMonth()],
    year: String(parsed.getFullYear()).slice(-2),
  };
}

function monthName(value: string) {
  const parsed = parseDateValue(value);
  return parsed ? parsed.toLocaleString("en-US", { month: "long" }).toUpperCase() : "";
}

function dayOfMonth(value: string) {
  const parsed = parseDateValue(value);
  return parsed ? String(parsed.getDate()).padStart(2, "0") : "";
}

function initialForm(): PackageForm {
  return {
    invoiceNo: defaultPaperworkInvoiceNo(),
    invoiceDate: todayIsoDate(),
    contractor: "United Angel Construction Corp.",
    customer: "HPD / OMO",
    jobId: "",
    address: "",
    location: "",
    borough: "",
    amount: "",
    bidAmount: "",
    description: "Select a job and field outcome to prepare paperwork.",
    affidavitType: affidavitTemplateLabel("pending"),
    affidavitReason: affidavitReasonForOutcome("pending"),
    fieldDate: todayIsoDate(),
    firstAttempt: "",
    secondAttempt: "",
    deniedName: "",
    deniedRelationship: "",
    deniedDescription: "",
    deniedPhone: "",
    tenantPhone: "",
    phone1Date: "",
    phone2Date: "",
    phoneNote: "",
    partialReason: "",
    partialWorkDone: "",
    materialsText: "",
    workStart: "",
    workComplete: "",
    signer: DEFAULT_PACKAGE_SIGNER,
    sourceStatus: "",
    notes: "",
  };
}

function cleanRefusedName(value: string) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^(super|superintendent|building super|unknown|n\/a|na|none)$/i.test(raw)) return "";
  return raw;
}

function refusedAccessRelationship(job: JobRecord, outcome: PaperworkOutcome) {
  const explicit = jobText(job, [
    "RelationshipToBuilding",
    "relationshipToBuilding",
    "BuildingRelationship",
    "buildingRelationship",
    "DeniedRelationship",
    "deniedRelationship",
    "RefusedRelationship",
    "refusedRelationship",
    "RefusedByRelationship",
    "refusedByRelationship",
    "DeniedByRelationship",
    "deniedByRelationship",
    "IndividualRelationship",
    "individualRelationship",
  ]);
  if (explicit) return explicit;
  return outcome === "refused_access" ? "SUPER" : "";
}

function refusedAccessDescription(value: string) {
  return String(value || "").trim();
}

function workDatesProblem(form: PackageForm) {
  const start = parseFormDate(form.workStart || form.workComplete || form.fieldDate);
  const complete = parseFormDate(form.workComplete || form.fieldDate);
  if (start && complete && start.getTime() > complete.getTime()) {
    return `Work start (${displayDate(form.workStart)}) is after work completion (${displayDate(form.workComplete || form.fieldDate)}). Fix the work dates before generating.`;
  }
  return "";
}

function noAccessDetailsProblem(form: PackageForm) {
  const attemptProblem = noAccessAttemptProblem(form.firstAttempt, form.secondAttempt);
  if (attemptProblem) return attemptProblem;
  if (form.tenantPhone && !form.phone1Date && !form.firstAttempt) return `Enter the date you called the tenant at ${form.tenantPhone} (item 4b).`;
  return "";
}

function refusedAccessNeedsDescription(outcome: PaperworkOutcome, form: PackageForm) {
  return outcome === "refused_access" && !refusedAccessDescription(form.deniedDescription);
}

function formFromJob(job: JobRecord, outcome: PaperworkOutcome): PackageForm {
  const jobId = getJobId(job);
  const firstAttemptAt = String(job.NoAccessFirstAttemptAt || job.noAccessFirstAttemptAt || "").trim();
  const secondAttemptAt = String(job.NoAccessSecondAttemptAt || job.noAccessSecondAttemptAt || "").trim();
  const refusedAt = String(job.RefusalDate || job.refusalDate || "").trim();
  const verifiedByOthersAt = String(job.VerifiedByOthersDate || job.verifiedByOthersDate || job.CompletedByOthersDate || job.completedByOthersDate || "").trim();
  const actualStartAt = String(job.ActualWorkStartDate || job.actualWorkStartDate || "").trim();
  const actualCompleteAt = String(job.ActualWorkCompletionDate || job.actualWorkCompletionDate || "").trim();
  const lastEvidenceAt = String(job.LastEvidenceCapturedAt || job.lastEvidenceCapturedAt || "").trim();
  const deniedRelationship = refusedAccessRelationship(job, outcome);
  // 25 Nov (owner, ER00332: "I should have been able to pick Tenant instead of the super"): when someone else refused
  // (tenant, manager...), the super's name and phone are not filled in for them.
  const refuserIsSuper = !deniedRelationship.trim() || /^(SUPER|SUPERINTENDENT)$/i.test(deniedRelationship.trim());
  const deniedName = cleanRefusedName(jobText(job, [
    "DeniedName",
    "deniedName",
    "DeniedByName",
    "deniedByName",
    "RefusedByName",
    "refusedByName",
    "AccessDeniedByName",
    "accessDeniedByName",
    ...(refuserIsSuper ? [
    "SuperName",
    "superName",
    "BuildingSuperName",
    "buildingSuperName",
    "SuperintendentName",
    "superintendentName",
    "OwnerEmployeeName",
    "ownerEmployeeName",
    "AgentName",
    "agentName",
    ] : []),
  ]));
  const deniedDescription = jobText(job, [
    "DeniedDescription",
    "deniedDescription",
    "DeniedByDescription",
    "deniedByDescription",
    "RefusedAccessDescription",
    "refusedAccessDescription",
    "RefusedByDescription",
    "refusedByDescription",
    "DescriptionOfIndividual",
    "descriptionOfIndividual",
    "IndividualDescription",
    "individualDescription",
    "PersonDescription",
    "personDescription",
  ]) || (outcome === "refused_access" ? REFUSED_ACCESS_DESCRIPTION_EXAMPLE : "");
  const deniedPhone = jobText(job, [
    "DeniedPhone",
    "deniedPhone",
    "DeniedByPhone",
    "deniedByPhone",
    "RefusedPhone",
    "refusedPhone",
    "RefusedByPhone",
    "refusedByPhone",
    "IndividualPhone",
    "individualPhone",
    ...(refuserIsSuper ? [
    "SuperPhone",
    "superPhone",
    "SuperintendentPhone",
    "superintendentPhone",
    ] : []),
  ]);
  const lockedAt = String(job.OutcomeLockedAt || job.outcomeLockedAt || "").trim();
  const sourceStatus = getJobWorkflowStatus(job);
  const fieldDate = lastEvidenceAt || lockedAt || secondAttemptAt || refusedAt || verifiedByOthersAt || actualCompleteAt || firstAttemptAt;
  // The day picked on the job card for a refusal / done by others / 2nd try comes first (30 Oct: a past refusal closed
  // today keeps its past date; photos taken later don't move it).
  const noWorkCompleteAt = (outcome === "refused_access" ? refusedAt : outcome === "completed_by_others" ? verifiedByOthersAt : outcome === "no_access" ? secondAttemptAt : "")
    || lastEvidenceAt || secondAttemptAt || refusedAt || verifiedByOthersAt || lockedAt;
  const bidAmount = formatCurrency(getJobAmount(job));
  const chargeAmount = isNoWorkOutcome(outcome) ? formatCurrency(noWorkServiceChargeForJob(job)) : bidAmount;

  const tenant = tenantContactInfo(job);

  return {
    ...initialForm(),
    invoiceNo: defaultPaperworkInvoiceNo(jobId),
    jobId,
    address: getJobAddress(job),
    location: getJobLocation(job),
    borough: getJobBorough(job),
    amount: chargeAmount,
    bidAmount,
    description: invoiceDescriptionForOutcome(job, outcome),
    affidavitType: affidavitTemplateLabel(outcome),
    affidavitReason: affidavitReasonForOutcome(outcome),
    fieldDate: displayDate(fieldDate) || todayIsoDate(),
    firstAttempt: displayDate(firstAttemptAt || (outcome === "no_access" ? lockedAt : "")),
    secondAttempt: displayDate(noWorkCompleteAt),
    deniedName,
    deniedRelationship,
    deniedDescription,
    deniedPhone,
    tenantPhone: tenant.phone,
    phoneNote: tenant.phone ? "" : noTelephoneNote(tenant.accessType === "common_area", tenant.apartment),
    // Work packages: completed = the day the work was finished in the field (recorded on the job
    // card), so a job closed out later keeps its real date; today only if nothing was recorded.
    // Started = the recorded start (the day of the before photos), else the completion day. Both
    // stay editable, and the notary date follows the completion date.
    // 30 Nov (ER03886): a start saved after the finish day (an older "work started" tap) can't be: the finish day is used.
    workStart: (outcome === "work_completed" || outcome === "partial_work_completed") && actualStartAt && actualCompleteAt && calendarDayOf(actualStartAt) > calendarDayOf(actualCompleteAt)
      ? displayDate(actualCompleteAt)
      : displayDate(actualStartAt) || (outcome === "work_completed" || outcome === "partial_work_completed" ? displayDate(actualCompleteAt) || displayDate(todayIsoDate()) : ""),
    workComplete: outcome === "work_completed" || outcome === "partial_work_completed" ? displayDate(actualCompleteAt) || displayDate(todayIsoDate()) : displayDate(noWorkCompleteAt),
    sourceStatus,
    notes: getJobDescription(job).slice(0, 650),
    // 📝 Your words on the invoice (plan item 29): on a partial job, what you told the helper ("How did it go?") fills
    // "What work was completed?" to check before anything is made.
    partialWorkDone: outcome === "partial_work_completed" ? lastFieldNote(jobId, String(actualCompleteAt || "")) : "",
  };
}

function isFallbackPackageDescription(value: string) {
  const raw = String(value || "").trim();
  return !raw || raw === "Work completed per HPD bid / work order." || raw === "Select a job and field outcome to prepare paperwork.";
}

function formWithLoadedJobData(current: PackageForm, job: JobRecord, outcome: PaperworkOutcome) {
  const pulled = formFromJob(job, outcome);
  const sameJob = current.jobId === pulled.jobId;
  if (!sameJob) return pulled;

  return {
    ...current,
    jobId: pulled.jobId,
    address: current.address || pulled.address,
    location: current.location || pulled.location,
    borough: current.borough || pulled.borough,
    amount: current.amount || pulled.amount,
    bidAmount: current.bidAmount || pulled.bidAmount,
    fieldDate: current.fieldDate || pulled.fieldDate,
    firstAttempt: current.firstAttempt || pulled.firstAttempt,
    secondAttempt: current.secondAttempt || pulled.secondAttempt,
    workStart: current.workStart || pulled.workStart,
    workComplete: current.workComplete || pulled.workComplete,
    sourceStatus: current.sourceStatus || pulled.sourceStatus,
    tenantPhone: current.tenantPhone || pulled.tenantPhone,
    phoneNote: current.phoneNote || pulled.phoneNote,
    description: isFallbackPackageDescription(current.description) ? pulled.description : current.description,
    notes: current.notes || pulled.notes,
  };
}

function workflowPatchFromQuery(params: URLSearchParams, outcome: PaperworkOutcome) {
  const status = String(params.get("fieldStatus") || "").trim().toUpperCase();
  const arrivedAt = String(params.get("arrivedAt") || "").trim();
  const visitStartedAt = String(params.get("visitStartedAt") || "").trim();
  const workStartedAt = String(params.get("workStartedAt") || "").trim();
  const workCompletedAt = String(params.get("workCompletedAt") || "").trim();
  const refusedAt = String(params.get("refusedAt") || "").trim();
  const noAccessAt = String(params.get("noAccessAt") || "").trim();
  const patch: Record<string, unknown> = {};

  if (arrivedAt) {
    patch.FieldArrivedAt = arrivedAt;
    patch.fieldArrivedAt = arrivedAt;
    patch.LastFieldVisitAt = arrivedAt;
    patch.lastFieldVisitAt = arrivedAt;
  }
  if (visitStartedAt) {
    patch.VisitStartedAt = visitStartedAt;
    patch.visitStartedAt = visitStartedAt;
  }
  if (workStartedAt) {
    patch.JobStartedAt = workStartedAt;
    patch.jobStartedAt = workStartedAt;
    patch.ActualWorkStartDate = workStartedAt;
    patch.actualWorkStartDate = workStartedAt;
  }

  // The outcome from the link; a date only when the link has one (30 Oct: the job card's "Make the package" link set
  // today here, over the past refusal / attempt / finish date saved on the job, so a past date never reached the
  // affidavit and the invoice).
  if (status === "REFUSED_ACCESS" || outcome === "refused_access") {
    return {
      ...patch,
      WorkflowStatus: "REFUSED_ACCESS",
      workflowStatus: "REFUSED_ACCESS",
      FieldOutcome: "REFUSED_ACCESS",
      fieldOutcome: "REFUSED_ACCESS",
      StatusOverride: "Refused Access",
      status: "Refused Access",
      ...(refusedAt ? { RefusalDate: refusedAt, refusalDate: refusedAt, OutcomeLockedAt: refusedAt, outcomeLockedAt: refusedAt } : {}),
    };
  }

  if (status === "NO_ACCESS_1_WAITING_72H" || outcome === "no_access") {
    return {
      ...patch,
      WorkflowStatus: "NO_ACCESS_1_WAITING_72H",
      workflowStatus: "NO_ACCESS_1_WAITING_72H",
      FieldOutcome: "NO_ACCESS_1_WAITING_72H",
      fieldOutcome: "NO_ACCESS_1_WAITING_72H",
      StatusOverride: "No Access 1st - Waiting 72h",
      status: "No Access 1st - Waiting 72h",
      ...(noAccessAt ? { NoAccessFirstAttemptAt: noAccessAt, noAccessFirstAttemptAt: noAccessAt, OutcomeLockedAt: noAccessAt, outcomeLockedAt: noAccessAt } : {}),
    };
  }

  if (status === "WORK_COMPLETED" || outcome === "work_completed") {
    return {
      ...patch,
      WorkflowStatus: "WORK_COMPLETED",
      workflowStatus: "WORK_COMPLETED",
      FieldOutcome: "WORK_COMPLETED",
      fieldOutcome: "WORK_COMPLETED",
      StatusOverride: "Work Completed",
      status: "Work Completed",
      ...(workCompletedAt ? { ActualWorkCompletionDate: workCompletedAt, actualWorkCompletionDate: workCompletedAt, JobFinishedAt: workCompletedAt, jobFinishedAt: workCompletedAt, OutcomeLockedAt: workCompletedAt, outcomeLockedAt: workCompletedAt } : {}),
    };
  }

  return patch;
}

function jobText(job: JobRecord | null | undefined, keys: string[]) {
  if (!job) return "";

  for (const key of keys) {
    const value = job[key];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return String(value).trim();
    }
  }

  return "";
}

function latestEvidenceCapturedAt(rows: FieldMedia[]) {
  return rows.reduce((latest, media) => {
    const parsed = parseDateValue(media.capturedAt);
    if (!parsed) return latest;
    const current = latest ? parseDateValue(latest) : null;
    return !current || parsed.getTime() > current.getTime() ? media.capturedAt : latest;
  }, "");
}

function firstDateText(job: JobRecord | null | undefined, keys: string[]) {
  for (const key of keys) {
    const value = jobText(job, [key]);
    if (value && parseDateValue(value)) return value;
  }

  return "";
}

function statusEventDateForJob(job: JobRecord | null | undefined, outcome: PaperworkOutcome) {
  const common = ["LastEvidenceCapturedAt", "lastEvidenceCapturedAt", "OutcomeLockedAt", "outcomeLockedAt", "updatedAt", "UpdatedAt"];

  if (outcome === "work_completed" || outcome === "partial_work_completed") {
    return firstDateText(job, [
      "AfterPhotosCapturedAt",
      "afterPhotosCapturedAt",
      "ActualWorkCompletionDate",
      "actualWorkCompletionDate",
      "JobFinishedAt",
      "jobFinishedAt",
      ...common,
    ]);
  }

  if (outcome === "refused_access") {
    return firstDateText(job, ["RefusalDate", "refusalDate", "RefusedEvidenceCapturedAt", "refusedEvidenceCapturedAt", ...common]);
  }

  if (outcome === "completed_by_others") {
    return firstDateText(job, [
      "VerifiedByOthersDate",
      "verifiedByOthersDate",
      "CompletedByOthersEvidenceCapturedAt",
      "completedByOthersEvidenceCapturedAt",
      ...common,
    ]);
  }

  if (outcome === "no_access") {
    return firstDateText(job, [
      "NoAccessSecondAttemptAt",
      "noAccessSecondAttemptAt",
      "NoAccessEvidenceCapturedAt",
      "noAccessEvidenceCapturedAt",
      ...common,
      "NoAccessFirstAttemptAt",
      "noAccessFirstAttemptAt",
    ]);
  }

  return firstDateText(job, common);
}

function fieldEventDateForPackage(job: JobRecord | null | undefined, outcome: PaperworkOutcome, rows: FieldMedia[]) {
  return statusEventDateForJob(job, outcome) || latestEvidenceCapturedAt(rows);
}

function formWithFieldEventDate(form: PackageForm, outcome: PaperworkOutcome, eventDate: string, job: JobRecord | null) {
  const fieldDate = displayDate(eventDate);
  if (!fieldDate) return form;

  const actualStartAt = jobText(job, ["ActualWorkStartDate", "actualWorkStartDate", "JobStartedAt", "jobStartedAt"]);
  const noAccessFirstAt = jobText(job, ["NoAccessFirstAttemptAt", "noAccessFirstAttemptAt"]);
  const next: PackageForm = {
    ...form,
    // The invoice is dated the day the package is generated.
    invoiceDate: displayDate(todayIsoDate()),
    fieldDate: form.fieldDate || fieldDate,
  };

  if (outcome === "work_completed" || outcome === "partial_work_completed") {
    return {
      ...next,
      workStart: form.workStart || displayDate(actualStartAt),
      workComplete: form.workComplete || fieldDate,
    };
  }

  if (isNoWorkOutcome(outcome)) {
    return {
      ...next,
      firstAttempt: form.firstAttempt || displayDate(noAccessFirstAt) || fieldDate,
      secondAttempt: form.secondAttempt || fieldDate,
      workComplete: form.workComplete || fieldDate,
    };
  }

  return next;
}

// A real scope, not empty and not the stand-in used when the ITB text couldn't be read.
// The latest note you said or typed on the job (not an HPD call note), in capitals like the rest of the invoice.
// Only notes from the day the work was recorded or later (not an older "gate code" note).
function lastFieldNote(jobId: string, workDay = "") {
  try {
    // The work day, else the last 2 days.
    const from = new Date(Date.parse(workDay) || Date.now() - 2 * 86400000).toISOString().slice(0, 10);
    const notes = loadJobNotes(jobId).filter((n) => n.text && !/^☎️/.test(n.text) && String(n.at || "").slice(0, 10) >= from);
    return notes.length ? notes[notes.length - 1].text.trim().toUpperCase().slice(0, 400) : "";
  } catch { return ""; }
}

// 📷 16 Dec plan (item 27): the places the worker marked 🚫 Can't do, with his reason: from his ⛔ chat lines (newest wins,
// ↩ Undo drops one) and from a "Not done: …" note (his Job done note, or the package's text). Read only; no chat line is sent.
async function cantDoSkips(jobId: string, texts: string[]) {
  const out: Record<string, string> = {};
  for (const t of texts) Object.assign(out, skipsFromNote(t));
  try {
    const r = await fetch("/api/drive/worker-chat-boss", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobId }) });
    const d = r.ok ? await r.json().catch(() => ({})) : {};
    const lines = Array.isArray(d.messages) ? d.messages.filter((m: { from?: string }) => m?.from === "worker").map((m: { text?: string }) => String(m?.text || "")) : [];
    Object.assign(out, skipsOf(jobId, lines));
  } catch { /* not signed in to Google / no signal: the notes still count */ }
  return out;
}

function hasWorkDescription(form: PackageForm) {
  const text = form.description.trim();
  return Boolean(text) && text !== "Work completed per HPD bid / work order." && !isJunkDescription(text);
}

function cleanAmount(value: string) {
  const cleaned = String(value || "").replace(/[$,\s]/g, "").trim();
  return cleaned || "0";
}

function amountNumber(value: string) {
  const parsed = Number(cleanAmount(value).replace(/[()]/g, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pdfMoney(value: number | string, negativeStyle = false) {
  const numeric = typeof value === "number" ? value : amountNumber(value);
  const formatted = Math.abs(numeric).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (negativeStyle && numeric < 0) return `(${formatted})`;
  return formatted;
}

function upper(value: string) {
  return String(value || "").toUpperCase();
}

function pdfLocationFontSize(value: string) {
  const length = upper(value).replace(/\s+/g, " ").trim().length;
  if (length > 26) return 7.2;
  if (length > 20) return 7.8;
  if (length > 14) return 8.4;
  return 10;
}

const NO_WORK_MATERIALS: InvoiceMaterial[] = [{ name: "TRASH BAG", qty: "1" }];

// Partial work lists materials for the part that was done; full work reads the whole scope.
// measured: the sizes the owner measured on the bid for this job (📏 kept with the job), full work only.
function packageMaterials(form: PackageForm, outcome: PaperworkOutcome, measured: Record<string, number> = {}): InvoiceMaterial[] {
  if (outcome !== "work_completed" && outcome !== "partial_work_completed") return NO_WORK_MATERIALS;
  if (form.materialsText.trim()) return materialsFromText(form.materialsText);
  return outcome === "partial_work_completed" ? invoiceMaterials(form.partialWorkDone) : invoiceMaterials(form.description, measured);
}

function partialInvoiceDescription(form: PackageForm) {
  return `PARTIAL WORK COMPLETED:\n${upper(form.partialWorkDone.trim())}`;
}

const PARTIAL_REASON_PRESETS = [
  "ADDITIONAL WORK WAS NEEDED BEYOND THE ORIGINAL SCOPE",
  "CONTRACTOR WAS PREVENTED FROM COMPLETING THE WORK BY ANOTHER PERSON",
  "MATERIAL WAS ON BACKORDER / DELAYED",
  "LIMITED ACCESS PREVENTED COMPLETING ALL WORK",
  "TENANT REQUESTED WORK BE RESCHEDULED",
];

function safeFilename(value: string) {
  return String(value || "HPD")
    .replace(/[^a-z0-9_-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function packetSizeLabel(size: number) {
  const value = Number(size || 0);
  if (!value) return "0 KB";
  if (value < 1024 * 1024) return `${Math.max(1, Math.round(value / 1024))} KB`;
  return `${(value / 1024 / 1024).toFixed(value > 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function zipTextBytes(value: string) {
  return new TextEncoder().encode(value);
}

function zipSafePart(value: string, fallback = "file") {
  const cleaned = String(value || "")
    .replace(/[^\x20-\x7E]+/g, " ")
    .replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
  return cleaned || fallback;
}

let zipCrcTable: Uint32Array | null = null;

function zipCrc32(bytes: Uint8Array) {
  if (!zipCrcTable) {
    zipCrcTable = new Uint32Array(256);
    for (let index = 0; index < 256; index += 1) {
      let crc = index;
      for (let bit = 0; bit < 8; bit += 1) {
        crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
      }
      zipCrcTable[index] = crc >>> 0;
    }
  }

  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = zipCrcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipDosTimeDate(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    dosTime: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    dosDate: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function concatZipChunks(chunks: Uint8Array[]) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    output.set(chunk, offset);
    offset += chunk.length;
  });
  return output;
}

function buildStoredZip(entries: ZipEntry[]) {
  const chunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  const { dosTime, dosDate } = zipDosTimeDate();
  let localOffset = 0;

  entries.forEach((entry) => {
    const path = entry.path.split("/").map((part) => zipSafePart(part, "item")).join("/");
    const nameBytes = zipTextBytes(path);
    const bytes = entry.bytes;
    const crc = zipCrc32(bytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, bytes.length, true);
    localView.setUint32(22, bytes.length, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, 0, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, bytes.length, true);
    centralView.setUint32(24, bytes.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(nameBytes, 46);

    chunks.push(localHeader, bytes);
    centralChunks.push(centralHeader);
    localOffset += localHeader.length + bytes.length;
  });

  const centralOffset = localOffset;
  centralChunks.forEach((chunk) => chunks.push(chunk));
  const centralSize = centralChunks.reduce((sum, chunk) => sum + chunk.length, 0);

  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralOffset, true);
  chunks.push(end);

  return concatZipChunks(chunks);
}

function safeAttachmentName(name: string, fallback: string) {
  return String(name || fallback)
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^a-z0-9._-]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || fallback;
}

function mediaExtension(media: FieldMedia) {
  const name = String(media.name || "");
  const match = name.match(/\.[a-z0-9]+$/i);
  if (match) return match[0].toLowerCase();
  const type = String(media.type || "").toLowerCase();
  if (type.includes("quicktime")) return ".mov";
  if (type.includes("webm")) return ".webm";
  if (type.includes("3gpp")) return ".3gp";
  if (type.includes("mp4")) return ".mp4";
  if (type.includes("png")) return ".png";
  if (type.includes("webp")) return ".webp";
  if (type.includes("heic")) return ".heic";
  if (type.includes("heif")) return ".heif";
  return media.mediaType === "video" ? ".mp4" : ".jpg";
}

function fieldEvidenceKindClass(kind = "general") {
  return kind.replace(/_/g, "-");
}

function packageStatusSlug(outcome: PaperworkOutcome) {
  if (outcome === "work_completed") return "work-completed";
  if (outcome === "partial_work_completed") return "partial-work-completed";
  if (outcome === "no_access") return "no-access";
  if (outcome === "refused_access") return "refused-access";
  if (outcome === "completed_by_others") return "work-completed-by-others";
  return "pending";
}

function packageStatusLabel(outcome: PaperworkOutcome) {
  if (outcome === "work_completed") return "Work Completed";
  if (outcome === "partial_work_completed") return "Partial Work Completed";
  if (outcome === "no_access") return "No Access";
  if (outcome === "refused_access") return "Refused Access";
  if (outcome === "completed_by_others") return "Work Completed By Others";
  return "Pending";
}

function fullPackageMediaPath(jobId: string, media: FieldMedia, index: number, statusSlug = "field-status") {
  const mediaFolder = media.mediaType === "video" ? "videos" : "images";
  const folder = media.kind === "general" && media.evidenceLabel === "Building exterior" ? "building" : fieldEvidenceKindClass(media.kind || "general");
  const label = zipSafePart(media.evidenceLabel || "Field Evidence", "evidence");
  const fallbackName = `${safeFilename(jobId)}-${statusSlug}-${String(index + 1).padStart(2, "0")}-${folder}${mediaExtension(media)}`;
  const fileName = safeAttachmentName(media.name, fallbackName);
  return `${mediaFolder}/${folder}/${String(index + 1).padStart(2, "0")}-${statusSlug}-${label}-${fileName}`;
}

function titleCase(value: string) {
  return value.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

// The day the package is about: work finished, or the last access attempt; today if not set.
function packageDay(form: PackageForm, outcome: PaperworkOutcome) {
  const raw = outcome === "work_completed" || outcome === "partial_work_completed"
    ? form.workComplete || form.fieldDate
    : form.secondAttempt || form.firstAttempt || form.fieldDate;
  return dateInputValue(raw) || todayIsoDate();
}

// Google Drive filing: HPD Packages / 2026 / 10 - October / Manhattan / 2026-10-02 - ER05729 - address - outcome
function driveFiling(form: PackageForm, jobId: string, outcome: PaperworkOutcome) {
  const day = packageDay(form, outcome);
  const [year, month] = day.split("-");
  const borough = titleCase(String(form.borough || "").trim()) || "Borough not listed";
  const address = String(form.address || "").replace(/\s+/g, " ").trim().slice(0, 60);
  // Test packages are filed apart from real work: HPD Packages / TEST jobs / ...
  if (isTestJob(jobId)) return { path: ["TEST jobs", jobId], folderName: [day, jobId, packageStatusLabel(outcome)].join(" - ") };
  return {
    path: [year, `${month} - ${titleCase(MONTH_NAMES[Number(month) - 1] || month)}`, borough],
    folderName: [day, jobId, address, packageStatusLabel(outcome)].filter(Boolean).join(" - "),
  };
}

function packageFolderName(form: PackageForm, jobId: string, outcome: PaperworkOutcome) {
  const location = safeFilename(form.location || form.address || form.borough || "LOCATION");
  const stamp = todayIsoDate().replace(/-/g, "");
  return `${safeFilename(jobId)}_${packageStatusSlug(outcome)}_${location}_package_${stamp}`;
}

function packageZipFileName(form: PackageForm, jobId: string, outcome: PaperworkOutcome) {
  return `${packageFolderName(form, jobId, outcome)}.zip`;
}

function completePackageFileName(form: PackageForm, jobId: string) {
  const location = safeFilename(form.location || form.address || form.borough || "LOCATION");
  const stamp = todayIsoDate().replace(/-/g, "");
  return `${safeFilename(jobId)}_${location}_complete-package_${stamp}.zip`;
}

function splitPackageFileName(form: PackageForm, jobId: string, suffix: "application-package" | "video-package") {
  const location = safeFilename(form.location || form.address || form.borough || "LOCATION");
  const stamp = todayIsoDate().replace(/-/g, "");
  return `${safeFilename(jobId)}_${location}_${suffix}_${stamp}.zip`;
}

function bytesToFile(bytes: Uint8Array, fileName: string, mimeType = "application/octet-stream") {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new File([buffer], fileName, { type: mimeType });
}

function bytesToObjectUrl(bytes: Uint8Array, mimeType = "application/octet-stream") {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return URL.createObjectURL(new Blob([buffer], { type: mimeType }));
}

function packageFlatFileName(path: string) {
  return path
    .split("/")
    .map((part) => zipSafePart(part, "file"))
    .filter(Boolean)
    .join("__");
}

function packageEntriesSize(entries: PackageFileEntry[]) {
  return entries.reduce((sum, entry) => sum + entry.bytes.byteLength, 0);
}

function packageEntryToDownloadLink(entry: PackageFileEntry, folderName: string): PackageDownloadLink {
  return {
    path: entry.path,
    name: packageFlatFileName(`${folderName}/${entry.path}`),
    url: bytesToObjectUrl(entry.bytes, entry.mimeType),
    size: entry.bytes.byteLength,
    mimeType: entry.mimeType,
    label: entry.label,
    section: entry.section,
  };
}

function packageEntryToFile(entry: PackageFileEntry, folderName: string) {
  return bytesToFile(entry.bytes, packageFlatFileName(`${folderName}/${entry.path}`), entry.mimeType);
}

function canSaveRegularFolder() {
  return typeof window !== "undefined" && typeof (window as any).showDirectoryPicker === "function";
}

async function writePackageEntryToDirectory(rootHandle: any, entry: PackageFileEntry) {
  const parts = entry.path.split("/").filter(Boolean).map((part) => zipSafePart(part, "file"));
  if (!parts.length) return;

  let directory = rootHandle;
  for (const folder of parts.slice(0, -1)) {
    directory = await directory.getDirectoryHandle(folder, { create: true });
  }

  const fileHandle = await directory.getFileHandle(parts[parts.length - 1], { create: true });
  const writable = await fileHandle.createWritable();
  const buffer = entry.bytes.buffer.slice(entry.bytes.byteOffset, entry.bytes.byteOffset + entry.bytes.byteLength) as ArrayBuffer;
  await writable.write(new Blob([buffer], { type: entry.mimeType }));
  await writable.close();
}

async function saveEntriesAsRegularFolder(folderName: string, entries: PackageFileEntry[]) {
  if (!canSaveRegularFolder()) {
    throw new Error("This browser cannot save a real folder. Use Download Files or Share Files.");
  }

  const rootHandle = await (window as any).showDirectoryPicker({ mode: "readwrite" });
  const packageHandle = await rootHandle.getDirectoryHandle(zipSafePart(folderName, "HPD-package"), { create: true });
  for (const entry of entries) {
    await writePackageEntryToDirectory(packageHandle, entry);
  }
}

async function renderPdfFirstPageImage(bytes: Uint8Array): Promise<{ imageUrl: string; imageUrls?: string[]; pageCount: number; error: string }> {
  const renderer = await import("./pdf-preview-renderer");
  return renderer.renderPdfFirstPageImage(bytes);
}

// When a photo/video was saved on this phone (its id carries the save time; a hand-changed date doesn't move it).
function mediaSavedAt(media: FieldMedia) {
  return /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z/.exec(media.id || "")?.[0] || media.originalCapturedAt || media.capturedAt || "";
}

// "1 after video", "2 after photos and 1 after video"
function lateSummary(rows: FieldMedia[]) {
  const groups: Record<string, number> = {};
  for (const m of rows) { const k = `${m.kind} ${m.mediaType === "video" ? "video" : "photo"}`; groups[k] = (groups[k] || 0) + 1; }
  return Object.entries(groups).map(([k, n]) => `${n} ${k}${n === 1 ? "" : "s"}`).join(" and ");
}

function mediaHasPackageBytes(media: FieldMedia) {
  const dataUrl = String(media.dataUrl || "");
  const commaIndex = dataUrl.indexOf(",");
  return dataUrl.startsWith("data:") && commaIndex > 0 && dataUrl.slice(commaIndex + 1).trim().length > 0;
}

function packageManifestText(
  jobId: string,
  pdf: GeneratedPdfResult,
  includedMedia: FieldMedia[],
  skippedMedia: FieldMedia[],
  driveVideoLinks: { name: string; url: string }[] = []
) {
  const lines = [
    "HPD COMPLETE PACKAGE",
    `OMO / WORK #: ${jobId}`,
    `Generated: ${displayDate(todayIsoDate())}`,
    "",
    "PDF",
    `- ${pdf.fileName} (${packetSizeLabel(pdf.size)})`,
    "",
    `MEDIA INCLUDED (${includedMedia.length})`,
    ...includedMedia.map((media, index) => {
      const label = media.mediaType === "video" ? "VIDEO" : "IMAGE";
      const stamp = media.mediaType === "video" ? (media.stamped === false ? "ORIGINAL VIDEO" : "STAMPED VIDEO") : "STAMPED IMAGE";
      const captured = displayDate(media.capturedAt) || media.capturedAt || "date not saved";
      return `- ${String(index + 1).padStart(2, "0")} ${label}: ${media.name || "unnamed"} | ${media.evidenceLabel || media.kind} | ${captured} | ${stamp} | ${packetSizeLabel(media.size)}`;
    }),
  ];

  if (driveVideoLinks.length) {
    lines.push("", `VIDEOS IN GOOGLE DRIVE (${driveVideoLinks.length})`, ...driveVideoLinks.map((video) => `- ${video.name}: ${video.url}`));
  }

  if (skippedMedia.length) {
    lines.push(
      "",
      `MEDIA NOT INCLUDED (${skippedMedia.length})`,
      ...skippedMedia.map((media, index) => {
        const label = media.mediaType === "video" ? "VIDEO" : "IMAGE";
        return `- ${String(index + 1).padStart(2, "0")} ${label}: ${media.name || "unnamed"} had no original bytes saved in browser storage.`;
      })
    );
  }

  return lines.join("\n");
}

function videoPackageManifestText(jobId: string, videos: FieldMedia[]) {
  return [
    "HPD VIDEO PACKAGE",
    `OMO / WORK #: ${jobId}`,
    `Generated: ${displayDate(todayIsoDate())}`,
    "",
    `VIDEOS INCLUDED (${videos.length})`,
    ...videos.map((media, index) => {
      const stamp = media.stamped === false ? "ORIGINAL VIDEO - label is in filename and manifest" : "STAMPED VIDEO";
      const captured = displayDate(media.capturedAt) || media.capturedAt || "date not saved";
      return `- ${String(index + 1).padStart(2, "0")} VIDEO: ${media.name || "unnamed"} | ${media.evidenceLabel || media.kind} | ${captured} | ${stamp} | ${packetSizeLabel(media.size)}`;
    }),
  ].join("\n");
}

function findJob(rows: JobRecord[], id: string) {
  const target = id.trim().toLowerCase();
  if (!target) return null;

  return (
    rows.find((job) => {
      const candidates = [getJobId(job), String(job.OMO || ""), String(job.omo || ""), String(job.id || "")];
      return candidates.some((candidate) => candidate.trim().toLowerCase() === target);
    }) || null
  );
}

function savedOutcomeForPackage(job: JobRecord | null, packageType: "work" | "no_work", current: PaperworkOutcome = "pending") {
  const saved = job ? paperworkOutcomeFromJob(job) : "pending";

  if (packageType === "work") {
    return saved === "partial_work_completed" ? saved : "work_completed";
  }

  if (isNoWorkOutcome(saved)) return saved;
  if (isNoWorkOutcome(current)) return current;
  return "no_access";
}

function packageTypeForOutcome(outcome: PaperworkOutcome) {
  return isNoWorkOutcome(outcome) ? "no_work" : "work";
}

function noWorkSourceLine(outcome: PaperworkOutcome, form: PackageForm) {
  if (!isNoWorkOutcome(outcome)) return "No access, refused access, or done by others from saved JSON.";
  if (outcome === "refused_access") {
    const who = [form.deniedName, form.deniedRelationship].filter(Boolean).join(" / ");
    return `Refused access${who ? ` by ${who}` : ""}${form.secondAttempt ? ` on ${form.secondAttempt}` : ""}.`;
  }
  if (outcome === "completed_by_others") {
    return `Work completed by others${form.secondAttempt ? ` verified ${form.secondAttempt}` : ""}.`;
  }
  return `No access${form.firstAttempt ? ` 1st ${form.firstAttempt}` : ""}${form.secondAttempt ? ` / 2nd ${form.secondAttempt}` : ""}.`;
}

function saveLocalPackageOverride(jobId: string, patch: Record<string, unknown>) {
  if (typeof window === "undefined" || !jobId) return;

  try {
    const key = "hpd-job-workflow-overrides-v2";
    const raw = window.localStorage.getItem(key);
    const rows = raw ? JSON.parse(raw) : {};
    rows[jobId] = {
      ...(rows[jobId] || {}),
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(key, JSON.stringify(rows));
    queueOverrideSync(jobId);
  } catch {}
}

export default function PaperworkPage() {
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  // 📏 Sizes measured on the bid (kept with the job): the invoice's sheetrock / paint / tile amounts use them.
  const [measuredAll, setMeasuredAll] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => { let live = true; void loadMeasured(HPD_STATUS_WORKER_URL).then((m) => { if (live) setMeasuredAll(m); }); return () => { live = false; }; }, []);
  const [outcome, setOutcome] = useState<PaperworkOutcome>("pending");
  // Today's dates are filled in on the phone after the page loads: the page is pre-built (on a UTC clock, on
  // an earlier day), and a date baked in there didn't match the phone's ("React error 418" on load).
  const [form, setForm] = useState<PackageForm>(() => ({ ...initialForm(), invoiceNo: "", invoiceDate: "", fieldDate: "" }));
  // The form as it is on screen now: a build that waited (the signatures take a moment the first time) uses this, so a
  // date you changed while it was building is kept, not put back to what it was at the tap (15 Nov).
  const formRef = useRef(form);
  formRef.current = form;
  useEffect(() => {
    setForm((current) => ({ ...current, invoiceNo: current.invoiceNo || defaultPaperworkInvoiceNo(), invoiceDate: current.invoiceDate || todayIsoDate(), fieldDate: current.fieldDate || todayIsoDate() }));
  }, []);
  const [queryWorkflowPatch, setQueryWorkflowPatch] = useState<Record<string, unknown>>({});
  const [loadedQuery, setLoadedQuery] = useState(false);
  // Correcting a payment paperwork rejection (opened from "Fix & resend"): HPD needs original ink
  // signatures, so the corrected package has no signature pictures, keeps the notary stamp, and the
  // notary date is the day of the correction.
  const [correction, setCorrection] = useState<{ rejectedAt: string; reason: string; attempt: string } | null>(null);
  // 📅 A correction's affidavit is dated the day you redo it (owner, 3 Dec, EQ28775: "the AFFIDAVIT needs to look like it's
  // done today ... be able to update the date"): today unless you pick another day; remembered per job on this phone.
  const [fixDay, setFixDayState] = useState("");
  // The email thread HPD's marked-up PDF came in (from the notice's Auto-fix link), to show it next to the fix.
  const [markedThread, setMarkedThread] = useState("");
  useEffect(() => { try { const m = new URLSearchParams(window.location.search).get("marked") || ""; if (/^[A-Za-z0-9_-]{10,200}$/.test(m)) setMarkedThread(m); } catch { /* no params */ } }, []);
  // The corrected package once you've checked the preview and saved it to print (ISO time), or an error.
  const [correctionSaved, setCorrectionSaved] = useState("");
  // "Fix them one by one" (owner, 19 Oct): the rejections still to fix, in order (session storage "hpd-fix-queue"),
  // so after this one is saved the next one is one tap away.
  const [fixQueue, setFixQueue] = useState<{ omo: string; at: string; href?: string }[]>([]);
  useEffect(() => { try { setFixQueue(JSON.parse(sessionStorage.getItem("hpd-fix-queue") || "[]")); } catch { /* private mode */ } }, []);
  const queueAfter = (omo: string) => { const i = fixQueue.findIndex((q) => q.omo === omo.toUpperCase()); return i >= 0 ? fixQueue.slice(i + 1) : []; };
  // Skip (owner, 20 Nov): the skipped job goes to the END of the line (it's skipped for a reason), saved before the next one opens.
  const skipToEnd = (omo: string) => { try { const o = omo.toUpperCase(); const cur = fixQueue.find((q) => q.omo === o); if (!cur) return; sessionStorage.setItem("hpd-fix-queue", JSON.stringify([...fixQueue.filter((q) => q.omo !== o), cur])); } catch { /* private mode */ } };
  // From the notices board the link carries HPD's words and marked copy too (10 Nov "fix all").
  const nextFixHref = (q: { omo: string; at: string; href?: string }) => (q.href && q.href.startsWith("/paperwork/") ? q.href : `/paperwork/?job=${encodeURIComponent(q.omo)}&fix=${encodeURIComponent(q.at)}&auto=1`);
  // The outcome HPD's closing status shows, picked for you once the job has loaded (same as tapping it).
  const [hpdOutcome, setHpdOutcome] = useState("");
  // The dates on the paperwork you already sent HPD (Gmail Sent, scripts/fetch_sent_paperwork_dates.py).
  type SentDates = { awardDate?: string; outcome?: string; workStart?: string; workComplete?: string; attempt1?: string; attempt2?: string; call1?: string; call2?: string; refused?: string; doneByOthers?: string; sentAt?: string };
  const [sentDates, setSentDates] = useState<SentDates | null>(null);
  const [sentDatesUsed, setSentDatesUsed] = useState(false);
  // Stop double sends (owner idea, 14 Nov): jobs already emailed to HPD (public/data/sent_paperwork.json: OMO numbers and dates only).
  const [alreadySentMap, setAlreadySentMap] = useState<Record<string, { sentAt?: string; count?: number }>>({});
  useEffect(() => { fetch("/data/sent_paperwork.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.jobs) setAlreadySentMap(d.jobs); }).catch(() => {}); }, []);
  // Auto-fix from HPD's reason (lib/auto-fix): what was changed (and the old values, so Reject puts them back).
  const [autoFixed, setAutoFixed] = useState<FixResult | null>(null);
  const autoFixBefore = useRef<Partial<PackageForm> | null>(null);
  const autoFixAsked = useRef(false);
  const previewButton = useRef<HTMLButtonElement | null>(null);
  const [autoGeneratePackage, setAutoGeneratePackage] = useState(false);
  // Opened for one job (from the job card): a short summary instead of the job list and type tiles.
  const [showJobPicker, setShowJobPicker] = useState(false);
  const packageBusyRef = useRef(false);
  // The charge on the last invoice built, saved on the job with the package (field stats use it).
  const lastChargeRef = useRef<{ jobId: string; amount: number } | null>(null);
  const [packageBusy, setPackageBusy] = useState(false);
  const [packageReviewed, setPackageReviewed] = useState(false);
  const [packageApproved, setPackageApproved] = useState(false);
  // Opened inside the map's job card (a sheet over the map): no top bar, and the map is told when
  // the package is approved so it can close the sheet and show the job as done.
  const [embedded, setEmbedded] = useState(false);
  useEffect(() => {
    try { setEmbedded(window.parent !== window && new URLSearchParams(window.location.search).get("embed") === "1"); } catch {}
  }, []);
  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  // Signer's saved signature (this device only); read by PDF generation.
  const signatureRef = useRef("");
  const [signerReady, setSignerReady] = useState(false);
  const rememberSignature = useCallback((dataUrl: string) => { signatureRef.current = dataUrl; setSignerReady(Boolean(dataUrl)); }, []);
  // Notary's approval for this affidavit only (the signature image may be saved; the approval never is).
  const notaryRef = useRef<NotaryApproval | null>(null);
  const [notaryKey, setNotaryKey] = useState(0);
  const [notaryApproved, setNotaryApproved] = useState(false);
  const rememberNotary = useCallback((notary: NotaryApproval | null) => { notaryRef.current = notary; setNotaryApproved(Boolean(notary)); }, []);
  const autoWaitScrolledRef = useRef(false);
  // ✍️ Signatures by themselves (owner, 9 Nov: "I don't need to do all the things ... ask me to notarize. That should
  // be automatic. My signature is just a copy ... the notary should be for the same date as the work completion date,
  // even for the past ones"): making the package puts on your saved signature and the notary's (made from the printed
  // names once if none is saved yet), the notary dated the job's last day (work completed / 2nd attempt), not today.
  const [savedBoth, setSavedBoth] = useState(false);
  // 📷 The real signature from a photo (10 Nov).
  const realSigFile = useRef<HTMLInputElement | null>(null);
  const [realSigTyped, setRealSigTyped] = useState(false);
  const [realSigPreview, setRealSigPreview] = useState("");
  const [realSigMsg, setRealSigMsg] = useState("");
  useEffect(() => {
    try { const sig = loadSignature(); setRealSigPreview(sig); setRealSigTyped(!sig || localStorage.getItem("hpd-signature-typed") === "1"); } catch { /* private mode */ }
  }, []);
  // The real signature kept in the private files (signed in only): used once, then saved on this phone.
  // The notary's real ink signature (2 Dec), like yours: a PNG kept encrypted, served to the signed-in owner only.
  async function loadRealNotarySignature(): Promise<string> {
    try {
      const r = await fetch("/api/private/notary-signature", { credentials: "same-origin", cache: "no-store" });
      if (!r.ok || !/image\/png/.test(r.headers.get("content-type") || "")) return "";
      const blob = await r.blob();
      const url = await new Promise<string>((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result || "")); fr.onerror = () => bad(fr.error); fr.readAsDataURL(blob); });
      return url.startsWith("data:image/png") ? url : "";
    } catch { return ""; }
  }
  async function loadRealSignature(): Promise<string> {
    try {
      const r = await fetch("/api/private/signature", { credentials: "same-origin", cache: "no-store" });
      if (!r.ok || !/image\/png/.test(r.headers.get("content-type") || "")) return "";
      const blob = await r.blob();
      const url = await new Promise<string>((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result || "")); fr.onerror = () => bad(fr.error); fr.readAsDataURL(blob); });
      if (!url.startsWith("data:image/png")) return "";
      saveSignature(url);
      try { localStorage.removeItem("hpd-signature-typed"); } catch { /* private mode */ }
      return url;
    } catch { return ""; }
  }
  useEffect(() => {
    if (!realSigTyped) return;
    void loadRealSignature().then((real) => { if (real) { rememberSignature(real); setRealSigPreview(real); setRealSigTyped(false); } });
  }, [realSigTyped]); // eslint-disable-line react-hooks/exhaustive-deps
  async function useRealSignature(file?: File) {
    if (!file) return;
    setRealSigMsg("Reading your signature…");
    try {
      const sig = await signatureFromPhoto(file);
      saveSignature(sig);
      shareSignatureChange({ signer: sig });
      try { localStorage.removeItem("hpd-signature-typed"); localStorage.setItem("hpd-signature-photo", "1"); } catch { /* private mode */ }
      rememberSignature(sig);
      setRealSigPreview(sig);
      setRealSigTyped(false);
      setRealSigMsg("✓ Saved. Every copy from now on carries this signature (on every phone).");
    } catch (e) {
      setRealSigMsg(e instanceof Error ? e.message : "That picture could not be used.");
    } finally {
      if (realSigFile.current) realSigFile.current.value = "";
    }
  }
  useEffect(() => { setSavedBoth(Boolean(loadSignature() && loadSignature(NOTARY_SIGNATURE_KEY))); }, []);
  async function ensureSignatures(activeForm: PackageForm, activeOutcome: PaperworkOutcome) {
    // Your real ink signature (owner, 10 Nov: from the signed ER05228 copy) in place of typed letters.
    // 1 Dec (owner: "I gave you a sample of my signature that was original ... just paste my real signature"): the
    // original always wins, even when a typed stand-in was copied over from another phone; only a photo you uploaded
    // yourself on this phone (📷 Change it) comes first.
    let photoSig = false;
    try { photoSig = localStorage.getItem("hpd-signature-photo") === "1"; } catch { /* private mode */ }
    if (!photoSig || !signatureRef.current) {
      const real = await loadRealSignature();
      if (real) { rememberSignature(real); setRealSigPreview(real); setRealSigTyped(false); }
    }
    if (!signatureRef.current) {
      let sig = loadSignature();
      if (!sig) { sig = await signatureFromTypedName(activeForm.signer || DEFAULT_PACKAGE_SIGNER).catch(() => ""); if (sig) try { saveSignature(sig); localStorage.setItem("hpd-signature-typed", "1"); } catch { /* still used for this one */ } }
      if (sig) rememberSignature(sig);
    }
    const day = packageDay(activeForm, activeOutcome);
    let name = DEFAULT_NOTARY_NAME;
    try { name = localStorage.getItem(NOTARY_NAME_KEY) || DEFAULT_NOTARY_NAME; } catch { /* private mode */ }
    // 2 Dec (owner: "I need the notary signature to be the one I sent you earlier, the real looking one"): the notary's
    // real ink signature (cut from the notarized ER05228 copy, kept encrypted, signed in only) in place of the typed-name
    // stand-in; only a notary signature drawn / uploaded on this phone in the Notary card comes first.
    let ownNotary = false;
    try { ownNotary = localStorage.getItem("hpd-notary-own") === "1"; } catch { /* private mode */ }
    if (!ownNotary) {
      const realNotary = await loadRealNotarySignature();
      if (realNotary) try { saveSignature(realNotary, NOTARY_SIGNATURE_KEY); localStorage.setItem(NOTARY_NAME_KEY, name); } catch { /* still used below */ }
      // 2 Dec (owner, 72-hour notice close-out: "the notary signature should look like original ... it didn't work"): the
      // Notary card had already put on the typed stand-in saved on this phone by itself, so the real one was never used.
      // The real one now replaces it even after the card approved (same name and date).
      if (realNotary) { notaryRef.current = { signature: realNotary, name: notaryRef.current?.name || name, date: day }; setSavedBoth(true); return; }
    }
    if (notaryRef.current) { notaryRef.current = { ...notaryRef.current, date: day }; return; }
    let notarySig = loadSignature(NOTARY_SIGNATURE_KEY);
    if (!notarySig) { notarySig = await signatureFromTypedName(name).catch(() => ""); if (notarySig) try { saveSignature(notarySig, NOTARY_SIGNATURE_KEY); localStorage.setItem(NOTARY_NAME_KEY, name); } catch { /* still used */ } }
    if (notarySig) notaryRef.current = { signature: notarySig, name, date: day };
    setSavedBoth(true);
  }
  // Editing after review: the approval and media choice the package was built with, so it can be
  // rebuilt with corrected details without signing again. Cleared when the job changes.
  const packageNotaryRef = useRef<NotaryApproval | null>(null);
  const lastIncludeMediaRef = useRef(true);
  const [editingPackage, setEditingPackage] = useState(false);
  const [delivery, setDelivery] = useState<{ working: boolean; message: string; folderLink: string; emailed: boolean; error: string } | null>(null);
  useEffect(() => {
    if (!embedded || !packageApproved || delivery?.working) return;
    try {
      window.parent.postMessage({ type: "hpd-package-approved", job: form.jobId, emailed: Boolean(delivery?.emailed), message: delivery?.message || "" }, window.location.origin);
    } catch {}
  }, [embedded, packageApproved, delivery, form.jobId]);
  // ⚡ 18 Dec: a quick close-out (No access / Refused / Done by others) opened on its own page: emailed → back to the map.
  const quickBackRef = useRef(false);
  useEffect(() => {
    if (embedded || !packageApproved || !delivery?.emailed || delivery.working || quickBackRef.current) return;
    if (!["no_access", "refused_access", "completed_by_others"].includes(String(outcome)) || correction) return;
    quickBackRef.current = true;
    setPdfStatus(`✅ ${form.jobId} closed out: the package is in your email and Drive. Back to the map…`);
    const t = window.setTimeout(() => { window.location.href = "/map/?view=all&map=1"; }, 2200);
    return () => window.clearTimeout(t);
  }, [embedded, packageApproved, delivery, outcome, correction, form.jobId]);
  const [includePackageMedia, setIncludePackageMedia] = useState(true);
  const [includePackageSignature, setIncludePackageSignature] = useState(true);
  const [pdfStatus, setPdfStatus] = useState("");
  const [packagePreview, setPackagePreview] = useState<CompletePackagePreview | null>(null);
  // Opened from the 24 / 72-hour board (?vt=1; who to send to is in session storage "hpd-vt-send"): once the package is
  // made, email the signed copy to the vendor tracking person who sent the notice (two taps), and tick the board.
  const [vtSend, setVtSend] = useState<{ to: string; name: string; notice: string; subject: string; text: string; armed: boolean; status: string; sent: boolean } | null>(null);
  // ⚡ 18 Dec (owner: "when I close out a refused affidavit it takes a while ... it doesn't need to show me all these extra
  // steps, everything is in, I already told you everything is good"): No access / Refused / Done by others = the send button
  // right under the job, no photo choice, no checklist, no form; once it's emailed, back to the map by itself.
  const quickClose = !correction && !vtSend && ["no_access", "refused_access", "completed_by_others"].includes(String(outcome));
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const job = String(q.get("job") || "").toUpperCase();
    if (q.get("vt") !== "1") return;
    let saved: { omo?: string; to?: string; name?: string; notice?: string; subject?: string } = {};
    try { saved = JSON.parse(sessionStorage.getItem("hpd-vt-send") || "{}"); } catch { /* private mode */ }
    const to = String(saved.to || "").trim().toLowerCase();
    if (String(saved.omo || "").toUpperCase() !== job || !/^[a-z0-9._%+-]+@hpd\.nyc\.gov$/.test(to)) return;
    const name = String(saved.name || "").slice(0, 80);
    const first = name.split(/\s+/)[0] || "";
    setVtSend({ to, name, notice: String(saved.notice || "").slice(0, 120), subject: String(saved.subject || `OMO# ${job}`).replace(/[\r\n]/g, " ").slice(0, 200), armed: false, status: "", sent: false,
      text: `Hello${first ? ` ${first}` : ""},\n\nRe: OMO# ${job}\n\nAttached is the affidavit and invoice for this job. Please let us know if you need anything else.\n\nThank you,\nJot Singh\nUnited Angel Construction Corp` });
  }, []);
  async function sendToVendorTracking(toSelf: boolean) {
    if (!vtSend || !packagePreview) return;
    if (!toSelf && !vtSend.armed) { setVtSend({ ...vtSend, armed: true }); return; }
    setVtSend({ ...vtSend, status: "Sending…" });
    try {
      let bytes = new Uint8Array(await (await fetch(packagePreview.pdfUrl)).arrayBuffer());
      // Emailed = a copy: the COPY watermark goes on every page (the print preview is made without it, for ink).
      if (packagePreview.printCopy) {
        const doc = await PDFDocument.load(bytes);
        const font = await doc.embedFont(StandardFonts.HelveticaBold);
        doc.getPages().forEach((page) => drawCenteredWatermark(page, COPY_WATERMARK_TEXT, font, 90, 45));
        bytes = new Uint8Array(await doc.save());
      }
      if (bytes.byteLength > 9_500_000) throw new Error(`the PDF is ${(bytes.byteLength / 1_000_000).toFixed(1)} MB, too big to attach; use Save PDF only and attach it in Gmail`);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const attachment = { name: packagePreview.pdfFileName.replace(/[^A-Za-z0-9 _.,()-]/g, "-").slice(0, 96).replace(/\.pdf$/i, "") + ".pdf", data: btoa(bin) };
      const r = await fetch("/api/drive/hpd-reply", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(toSelf ? { toSelf: true, subject: vtSend.subject, text: vtSend.text, attachment } : { to: vtSend.to, subject: vtSend.subject, text: vtSend.text, attachment }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.sent) throw new Error(d.error || `HTTP ${r.status}`);
      if (toSelf) { setVtSend({ ...vtSend, armed: false, status: `✓ Sent to you (${d.to}) with the PDF. Nothing went to HPD.` }); return; }
      // A correction that went back to HPD counts as fixed: kept with the job like "save to print" did.
      if (correction && !correctionSaved) void saveCorrectionForPrinting();
      if (vtSend.notice) {
        try {
          const marks = JSON.parse(localStorage.getItem("hpd-notice-board-v1") || "{}");
          const now = new Date().toISOString();
          marks[vtSend.notice] = { ...(marks[vtSend.notice] || {}), replied: marks[vtSend.notice]?.replied || now, made: marks[vtSend.notice]?.made || now, sent: now };
          localStorage.setItem("hpd-notice-board-v1", JSON.stringify(marks));
        } catch { /* private mode */ }
      }
      // ✅ Fixed and sent (owner, 10 Nov: "when we made a correction it should auto mark fixed and sent and archive from
      // board"): the notice goes to ✅ Done on the board, on every phone (HANDLED-<job> on the status server).
      const doneOmo = String(selectedId || "").toUpperCase();
      if (correction && doneOmo) {
        const at = new Date().toISOString();
        try { const h = JSON.parse(localStorage.getItem("hpd-handled-v1") || "{}"); h[doneOmo] = at; localStorage.setItem("hpd-handled-v1", JSON.stringify(h)); } catch { /* private mode */ }
        void fetch(`${HPD_STATUS_WORKER_URL.replace(/\/$/, "")}/override`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: `HANDLED-${doneOmo}`, patch: { at, how: `auto: corrected copy sent back to ${d.to}` } }) }).catch(() => {});
      }
      setVtSend({ ...vtSend, armed: false, sent: true, status: correction ? `✓ Sent to ${d.to} with ${d.attached || "the PDF"}. Marked fixed and sent: it moved to ✅ Done on the board.` : `✓ Sent to ${d.to} with ${d.attached || "the PDF"}. The board shows 📤 Sent.` });
    } catch (e) {
      setVtSend({ ...vtSend, armed: false, status: `Not sent: ${e instanceof Error ? e.message : "error"}. Nothing went out.` });
    }
  }
  // ⏭ After a fixed copy goes back: 4 s, then the next fix in the line (Stay stops it).
  const [autoNextIn, setAutoNextIn] = useState(0);
  useEffect(() => {
    if (!vtSend?.sent || !correction || !selectedId) return;
    const next = queueAfter(selectedId)[0];
    if (!next) return;
    setAutoNextIn(4);
  }, [vtSend?.sent]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (autoNextIn <= 0) return;
    const t = window.setTimeout(() => {
      if (autoNextIn === 1) {
        const next = selectedId ? queueAfter(selectedId)[0] : undefined;
        if (next) window.location.href = nextFixHref(next);
        setAutoNextIn(0);
      } else setAutoNextIn(autoNextIn - 1);
    }, 1000);
    return () => window.clearTimeout(t);
  }, [autoNextIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the package carries, shown on the review screen before approving.
  // Email choice on the review screen: before + after media, or after only (Drive always gets all).
  const [emailBeforeMedia, setEmailBeforeMedia] = useState(() => {
    try { return localStorage.getItem("hpd-email-before-media-v1") !== "no"; } catch { return true; }
  });
  function chooseEmailBeforeMedia(include: boolean) {
    setEmailBeforeMedia(include);
    try { localStorage.setItem("hpd-email-before-media-v1", include ? "yes" : "no"); } catch {}
  }
  const [packageContents, setPackageContents] = useState<{ photos: number; videos: number; videoBytes: number; savedVideos: number; beforePhotos: number; beforeVideos: number; beforeVideoBytes: number } | null>(null);
  const [packagePreviewOpen, setPackagePreviewOpen] = useState(false);
  const packageLeftOutRef = useRef(0);
  const [fullScreenPdfOpen, setFullScreenPdfOpen] = useState(false);
  const pdfZoom = usePinchZoom(); // pinch / double-tap zoom on the pages (the app itself doesn't zoom)
  // Old-job date check (20 Oct, after EP27382): the dates the owner said are right, for this job.
  const [datesOkKey, setDatesOkKey] = useState("");
  // ✨ Dates fixed by themselves (owner, 10 Nov: "auto fix all dates ... I want to see preview of paperwork"): what was
  // changed, with Undo (your own dates back, kept as they are).
  const [autoDates, setAutoDates] = useState<{ text: string; undo: () => void } | null>(null);
  const pendingCompletePackageRef = useRef<PendingCompletePackage | null>(null);
  // Drive links of the files saved on approve, so a resent email can still link a big video.
  const deliveredFileLinksRef = useRef<Record<string, string>>({});
  const autoGenerateStartedRef = useRef(false);
  const packagePreviewPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (packagePreview?.pdfUrl) URL.revokeObjectURL(packagePreview.pdfUrl);
      if (packagePreview?.pdfPreviewImageUrl) URL.revokeObjectURL(packagePreview.pdfPreviewImageUrl);
      packagePreview?.pdfPreviewImageUrls.slice(1).forEach((url) => URL.revokeObjectURL(url));
      if (packagePreview?.zipUrl) URL.revokeObjectURL(packagePreview.zipUrl);
      packagePreview?.folderLinks.forEach((link) => URL.revokeObjectURL(link.url));
      packagePreview?.videoLinks.forEach((link) => URL.revokeObjectURL(link.url));
    };
  }, [packagePreview]);

  useEffect(() => {
    if (!packagePreview || !packagePreviewOpen || typeof window === "undefined") return;

    const focusTimer = window.setTimeout(() => {
      packagePreviewPanelRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 120);

    return () => window.clearTimeout(focusTimer);
  }, [packagePreview, packagePreviewOpen]);

  useEffect(() => {
    let cancelled = false;

    async function loadJobs() {
      try {
        // Every file at once (18 Nov: one after another, Generate sat on "Loading Job Data..." for over 30 s on the
        // live site). "no-cache" asks the server if a file changed instead of downloading it again each time.
        const json = (url: string) => fetch(url, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
        const serverOverrides = fetchServerWorkflowOverrides();
        const [data, olderRaw, pipRaw, hpdRaw, priv] = await Promise.all([
          json("/data/COA_Fetcher_2026.json"),
          // Older jobs (2024-2025, scripts/fetch_older_jobs.py): to correct their rejected paperwork.
          json("/data/COA_older.json"),
          // No award amount read from the COA (common on 2024-2025 jobs): HPD's agreed amount from PIP
          // (paid + still open), so the invoice isn't missing its charge.
          json("/data/pip_paid.json"),
          // ...or HPD's own award amount (NYC Open Data, hpd_job_status.json).
          json("/data/hpd_job_status.json"),
          // Tenant name / phone (the no-access affidavit's call dates need it) from the signed-in private route.
          loadPrivate(),
        ]);
        if (!data) return;
        const older = olderRaw || [];
        const pip = ((pipRaw as { jobs?: unknown } | null)?.jobs || {}) as Record<string, { paid?: number; outstanding?: number }>;
        const hpdStatus = ((hpdRaw as { jobs?: unknown } | null)?.jobs || {}) as Record<string, { amount?: number }>;
        const have = new Set(asArray(data).map((j) => String((j as Record<string, unknown>).OMO || "").toUpperCase()));
        const withAmount = (j: unknown) => {
          const row = j as Record<string, unknown>;
          const omo = String(row.OMO || "").toUpperCase();
          const p = pip[omo];
          const total = p ? Number(p.paid || 0) + Number(p.outstanding || 0) : 0;
          const hpd = Number(hpdStatus[omo]?.amount || 0);
          if (getJobAmount(row)) return row;
          if (total > 0) return { ...row, AwardAmount: total.toFixed(2), AwardAmountSource: "PIP" };
          return hpd > 0 ? { ...row, AwardAmount: hpd.toFixed(2), AwardAmountSource: "HPD" } : row;
        };
        const rows = await applySavedWorkflowStatuses(withTestJob(withPrivate([...asArray(data), ...asArray(older).filter((j) => !have.has(String((j as Record<string, unknown>).OMO || "").toUpperCase()))].map(withAmount) as Record<string, unknown>[], priv?.jobs)), serverOverrides);
        if (!cancelled) setJobs(rows);
      } catch (error) {
        console.error(error);
      }
    }

    loadJobs();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || loadedQuery) return;

    const params = new URLSearchParams(window.location.search);
    const job = params.get("job") || "";
    const packageParam = String(params.get("package") || params.get("type") || "").toLowerCase();
    const autoParam = String(params.get("auto") || params.get("generate") || "").toLowerCase();
    const mediaParam = String(params.get("media") || params.get("evidence") || "").toLowerCase();
    const signatureParam = String(params.get("signature") || params.get("signatures") || params.get("signer") || "").toLowerCase();
    const queryIncludesSignature = !["none", "no", "0", "false", "unsigned", "without"].includes(signatureParam);
    const shouldAutoGeneratePackage = ["package", "1", "true", "yes"].includes(autoParam);
    let nextOutcome = paperworkOutcomeFromValue(params.get("outcome") || "");

    if (nextOutcome === "pending") {
      if (packageParam.includes("no")) nextOutcome = "no_access";
      else if (packageParam.includes("work")) nextOutcome = "work_completed";
    }

    const fixFor = params.get("fix") || "";
    if (job && fixFor) {
      setCorrection({ rejectedAt: fixFor, reason: String(params.get("reason") || "").slice(0, 300), attempt: "" });
      fetch("/data/correction_dates.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
        const got = d?.jobs?.[job.toUpperCase()];
        if (got) setSentDates(got);
      }).catch(() => {});
      // HPD's own closing status tells what happened, when the phone has no outcome for the job.
      if (nextOutcome === "pending") {
        fetch("/data/hpd_job_status.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
          const reason = String(d?.jobs?.[job.toUpperCase()]?.closedReason || "");
          const fromHpd = /no access/i.test(reason) ? "no_access" : /refus/i.test(reason) ? "refused_access" : /others/i.test(reason) ? "completed_by_others" : /complet/i.test(reason) ? "work_completed" : "";
          if (fromHpd) setHpdOutcome(fromHpd);
        }).catch(() => {});
      }
      fetch("/data/hpd_requests.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
        const r = d?.jobs?.[job.toUpperCase()];
        // HPD's words from the notice (in the link) win: the record can hold only their PDF's file name ("INACCURATE&
        // INCOMPLETE DOCS.pdf", ER04312, 9 Nov), which auto-fix can't read.
        const fromLink = String(params.get("reason") || "").trim();
        const recorded = String(r?.rejectedReason || "").trim();
        const words = fromLink && (!recorded || /\.pdf$/i.test(recorded) || fromLink.length > recorded.length) ? fromLink : recorded || fromLink;
        if (r && (recorded || !fromLink)) setCorrection({ rejectedAt: r.rejectedAt || fixFor, reason: words.slice(0, 300), attempt: r.rejectedAttempt || "" });
      }).catch(() => {});
    }
    setSelectedId(job);
    setOutcome(nextOutcome);
    setQueryWorkflowPatch(workflowPatchFromQuery(params, nextOutcome));
    setIncludePackageMedia(!["none", "no", "0", "false", "pdf", "pdf-only"].includes(mediaParam));
    setIncludePackageSignature(queryIncludesSignature);
    setAutoGeneratePackage(shouldAutoGeneratePackage);
    setForm((current) => ({
      ...current,
      affidavitType: affidavitTemplateLabel(nextOutcome),
      affidavitReason: affidavitReasonForOutcome(nextOutcome),
      description: invoiceDescriptionForOutcome(null, nextOutcome),
      signer: queryIncludesSignature ? current.signer || DEFAULT_PACKAGE_SIGNER : "",
    }));
    setLoadedQuery(true);
  }, [loadedQuery]);

  useEffect(() => {
    if (!selectedId || !jobs.length) return;
    const job = findJob(jobs, selectedId);
    if (!job) return;
    const jobWithQueryPatch = Object.keys(queryWorkflowPatch).length ? { ...job, ...queryWorkflowPatch } : job;
    const selectedOutcome =
      outcome === "pending"
        ? paperworkOutcomeFromJob(jobWithQueryPatch)
        : isNoWorkOutcome(outcome)
          ? savedOutcomeForPackage(jobWithQueryPatch, "no_work", outcome)
          : outcome;
    setOutcome(selectedOutcome);
    const nextForm = formFromJob(jobWithQueryPatch, selectedOutcome);
    setForm(includePackageSignature ? nextForm : { ...nextForm, signer: "" });
  }, [jobs, selectedId, includePackageSignature, queryWorkflowPatch]);

  const selectedJob = useMemo(() => {
    const job = findJob(jobs, selectedId);
    return job && Object.keys(queryWorkflowPatch).length ? { ...job, ...queryWorkflowPatch } : job;
  }, [jobs, selectedId, queryWorkflowPatch]);
  const selectedJobId = selectedJob ? getJobId(selectedJob) : "";
  const packageJobLoading = Boolean(selectedId && (!selectedJob || form.jobId !== selectedJobId));
  // Sent paperwork is locked (read-only) until "Revise paperwork"; revisedFor unlocks at once on this page.
  const [revisedFor, setRevisedFor] = useState("");
  // The lock and the kept version come from the job as saved, not from the outcome in the page's link.
  const savedJob = useMemo(() => findJob(jobs, selectedId), [jobs, selectedId]);
  const lock = paperworkLock(savedJob);
  // Photos/videos saved on this phone after the package was emailed (and not sent since): offered as one tap.
  // 📅 18 Dec (owner, ER00862: "I need you to clearly ask me to update the no access image for the same date as the second try"):
  // when a photo's printed date isn't the affidavit's day, ask before the package: put the try's date on it, or keep its own.
  const [photoDate, setPhotoDate] = useState<{ jobId: string; from: string; to: string; count: number } | null>(null);
  const [photoDateChoice, setPhotoDateChoice] = useState<Record<string, "match" | "keep">>({});
  const photoDateKey = (id: string, q: { to: string }) => `hpd-photo-date-${id.toUpperCase()}-${q.to}`;
  const chosenPhotoDate = (id: string, q: { to: string } | null) => { if (!q) return ""; const k = photoDateKey(id, q); if (photoDateChoice[k]) return photoDateChoice[k]; try { return (localStorage.getItem(k) || "") as "" | "match" | "keep"; } catch { return ""; } };
  const pickPhotoDate = (id: string, q: { to: string }, v: "match" | "keep") => { const k = photoDateKey(id, q); setPhotoDateChoice((o) => ({ ...o, [k]: v })); try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  const shortDay = (d: Date) => `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
  useEffect(() => {
    if (!selectedId || outcome === "pending") { setPhotoDate(null); return; }
    let live = true;
    listFieldEvidence(selectedId).then((rows) => {
      const q = photoDateQuestion(rows.map((m) => ({ id: m.id, kind: m.kind, mediaType: m.mediaType, capturedAt: m.capturedAt })), {
        outcome, firstAttempt: parseFormDate(form.firstAttempt), secondAttempt: parseFormDate(form.secondAttempt),
        workStart: parseFormDate(form.workStart), workComplete: parseFormDate(form.workComplete || form.fieldDate),
      });
      if (live) setPhotoDate(q ? { jobId: selectedId.toUpperCase(), from: shortDay(q.from), to: shortDay(q.to), count: q.count } : null);
    }).catch(() => { if (live) setPhotoDate(null); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, outcome, form.firstAttempt, form.secondAttempt, form.workStart, form.workComplete, form.fieldDate]);
  const [lateMedia, setLateMedia] = useState<FieldMedia[]>([]);
  const [lateSend, setLateSend] = useState<{ working: boolean; message: string; error: string } | null>(null);
  const [lateSentAt, setLateSentAt] = useState("");
  const lateCutoff = [String(lock.emailedAt || ""), String((savedJob as Record<string, unknown> | null | undefined)?.AddedMediaSentAt || ""), lateSentAt].sort().pop() || "";
  useEffect(() => {
    if (!lock.locked || !selectedId || !lock.emailedAt) { setLateMedia([]); return; }
    let live = true;
    listFieldEvidence(selectedId).then((rows) => {
      if (live) setLateMedia(rows.filter((m) => (m.kind === "before" || m.kind === "after") && mediaSavedAt(m) > lateCutoff && mediaHasPackageBytes(m)));
    }).catch(() => undefined);
    return () => { live = false; };
  }, [lock.locked, lock.emailedAt, selectedId, lateCutoff]);
  async function sendLateMedia() {
    if (!lateMedia.length || !selectedId || lateSend?.working) return;
    const id = selectedId.toUpperCase();
    setLateSend({ working: true, message: "Getting ready...", error: "" });
    try {
      const status = await googleStatus();
      if (!status.connected) throw new Error("Google isn't connected on this phone: connect it in Storage, then tap Send again.");
      const counters: Record<string, number> = {};
      const files: DeliveryFile[] = lateMedia.map((m) => {
        const video = m.mediaType === "video";
        const key = `${m.kind}-${video ? "video" : "photo"}`;
        counters[key] = (counters[key] || 0) + 1;
        const ext = (/\.[a-z0-9]{2,4}$/i.exec(m.name || "")?.[0] || (video ? ".mp4" : ".jpg")).toLowerCase();
        const label = `${m.kind === "before" ? "BEFORE" : "AFTER"} ${video ? "VIDEO" : "PHOTO"}-ADDED-${String(counters[key]).padStart(2, "0")}`;
        const mimeType = video && !String(m.type || "").startsWith("video/") ? (ext === ".mov" ? "video/quicktime" : "video/mp4") : m.type || (video ? "video/mp4" : "image/jpeg");
        return { name: `${label} - ${id}${ext}`, mimeType, bytes: dataUrlToBytes(m.dataUrl), subfolder: `${m.kind === "before" ? "Before" : "After"} ${video ? "videos" : "photos"}` };
      });
      const what = lateSummary(lateMedia);
      const text = (_link: string, _attached: boolean, summary: EmailAttachmentSummary) => [
        `ADDED TO THE PACKAGE - ${id}: ${what} taken after the signed package was sent.`,
        "",
        `HPD package: ${id}`,
        `Address: ${[form.address, form.location, form.borough].filter(Boolean).join(", ") || "not listed"}`,
        "",
        `Attached: ${[summary.photos ? `${summary.photos} photo(s)` : "", summary.videos ? `${summary.videos} video(s)` : ""].filter(Boolean).join(", ") || "none"}.`,
        ...(summary.linked.length ? ["", "Too large to attach (open with the link):", ...summary.linked.map((f) => `- ${f.name}: ${f.url || "saved in the package folder"}`)] : []),
      ].join("\n");
      const subject = `${isTestJob(id) ? "TEST - " : ""}ADDED - ${id} - ${what} - ${form.address || "HPD package"}`;
      const onProgress = (message: string) => setLateSend({ working: true, message, error: "" });
      const result = lock.driveLink
        ? await sendAddedFiles({ folderLink: lock.driveLink, files, emailSubject: subject, emailText: text, onProgress })
        : await (async () => { const filing = driveFiling(form, id, outcome); return deliverPackage({ folderName: `${filing.folderName} - ADDED`, folderPath: filing.path, files, emailSubject: subject, emailText: text, sendEmail: true, onProgress }); })();
      if (!result.emailed) throw new Error(result.emailError || "The email could not be sent.");
      const sentAt = new Date().toISOString();
      saveLocalPackageOverride(selectedId, { AddedMediaSentAt: sentAt });
      setLateSentAt(sentAt);
      setLateSend({ working: false, message: `Sent ${what} to ${result.emailTo.join(", ") || "your email"} and saved it in the package's Drive folder. Forward that email to HPD.`, error: "" });
    } catch (error) {
      setLateSend({ working: false, message: "", error: error instanceof Error ? error.message : "Could not send them. They are still on this phone." });
    }
  }
  // A correction is a new version by definition: the "sent" lock doesn't apply to it.
  const locked = lock.locked && revisedFor !== selectedJobId && !correction;
  useEffect(() => {
    // What you sent HPD says which affidavit it was (refused vs no access...): it goes first.
    const sentOutcome = sentDates?.outcome && sentDates.outcome !== "no_work" ? sentDates.outcome : "";
    if ((sentOutcome || hpdOutcome) && outcome === "pending" && selectedJob) chooseOutcome(sentOutcome || hpdOutcome);
  }, [hpdOutcome, sentDates, outcome, selectedJob]); // eslint-disable-line react-hooks/exhaustive-deps
  // A correction keeps the original's dates (owner, 5 Nov: "go to the original we sent: the work started, work
  // completion or refused access dates have to stay the same; you might have made a mistake on something else"): the
  // dates on the paperwork you sent HPD always win over the phone's, and they lock (🔒) until you say HPD asked to
  // change a date. Calls are filled only where the phone has none.
  const [datesUnlocked, setDatesUnlocked] = useState(true); // 20 Nov (owner: "not letting me update the start and completion date"): open by default; "Put the original dates back" locks them
  useEffect(() => {
    if (!correction || !sentDates || sentDatesUsed || !selectedJob || outcome === "pending") return;
    const us = (iso?: string) => (iso ? displayDate(iso) : "");
    const last = sentDates.attempt2 || sentDates.refused || sentDates.doneByOthers;
    setForm((current) => ({
      ...current,
      workStart: sentDates.workStart ? us(sentDates.workStart) : current.workStart,
      workComplete: sentDates.workComplete ? us(sentDates.workComplete) : current.workComplete,
      firstAttempt: sentDates.attempt1 ? us(sentDates.attempt1) : current.firstAttempt,
      secondAttempt: last ? us(last) : current.secondAttempt,
      phone1Date: !current.phone1Date && sentDates.call1 ? us(sentDates.call1) : current.phone1Date,
      phone2Date: !current.phone2Date && sentDates.call2 ? us(sentDates.call2) : current.phone2Date,
    }));
    setSentDatesUsed(true);
  }, [correction, sentDates, sentDatesUsed, selectedJob, outcome]);
  const datesLocked = Boolean(correction && sentDatesUsed && sentDates && !datesUnlocked && (sentDates.workStart || sentDates.workComplete || sentDates.attempt1 || sentDates.attempt2 || sentDates.refused || sentDates.doneByOthers));
  // ↩ Pick up where you left off (owner, 9 Nov: "everything should pick up where I left off"): what you picked and
  // typed on a job (what happened, the dates, names, notes) is kept on this phone; opening the job again (a reload,
  // coming back to the app) puts it back. Not for a correction (it uses the dates you sent HPD). Cleared once the
  // package is approved, or with "Start over".
  const DRAFT_KEY = "hpd-paperwork-draft-v1";
  const DRAFT_FIELDS: (keyof PackageForm)[] = ["workStart", "workComplete", "fieldDate", "firstAttempt", "secondAttempt", "phone1Date", "phone2Date", "deniedName", "deniedRelationship", "deniedDescription", "deniedPhone", "tenantPhone", "phoneNote", "partialReason", "partialWorkDone", "materialsText", "notes", "location"];
  type Draft = { outcome: string; at: string; fields: Partial<Record<keyof PackageForm, string>> };
  const readDrafts = (): Record<string, Draft> => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}") || {}; } catch { return {}; } };
  const writeDrafts = (all: Record<string, Draft>) => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 40)))); } catch { /* private mode */ } };
  const clearDraft = (omo: string) => { const all = readDrafts(); if (all[omo.toUpperCase()]) { delete all[omo.toUpperCase()]; writeDrafts(all); } };
  const editedRef = useRef<Set<keyof PackageForm>>(new Set());
  const outcomeTouchedRef = useRef(false);
  const draftDoneRef = useRef("");
  const [resumed, setResumed] = useState<Draft | null>(null);
  useEffect(() => {
    if (!selectedId || packageJobLoading || draftDoneRef.current === selectedId) return;
    draftDoneRef.current = selectedId;
    editedRef.current = new Set();
    outcomeTouchedRef.current = false;
    setResumed(null);
    const q = new URLSearchParams(window.location.search);
    if (q.get("fix") || correction) return;
    const d = readDrafts()[selectedId.toUpperCase()];
    if (!d || Date.now() - Date.parse(d.at) > 30 * 86400000) return;
    const keys = (Object.keys(d.fields) as (keyof PackageForm)[]).filter((k) => DRAFT_FIELDS.includes(k) && typeof d.fields[k] === "string");
    const urlOutcome = q.get("outcome") || q.get("package") || "";
    const sameOutcome = !urlOutcome || paperworkOutcomeFromValue(urlOutcome) === paperworkOutcomeFromValue(d.outcome);
    if (!sameOutcome) return; // you opened it for something else this time
    if (!urlOutcome && d.outcome && d.outcome !== "pending") { setOutcome(paperworkOutcomeFromValue(d.outcome)); outcomeTouchedRef.current = true; }
    if (keys.length) setForm((cur) => ({ ...cur, ...Object.fromEntries(keys.map((k) => [k, d.fields[k] as string])) }));
    editedRef.current = new Set(keys);
    setResumed(d);
  }, [selectedId, packageJobLoading]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!selectedId || packageJobLoading || draftDoneRef.current !== selectedId || correction) return;
    if (!editedRef.current.size && !outcomeTouchedRef.current) return;
    const t = window.setTimeout(() => {
      const all = readDrafts();
      all[selectedId.toUpperCase()] = { outcome, at: new Date().toISOString(), fields: Object.fromEntries([...editedRef.current].map((k) => [k, String(form[k] ?? "")])) };
      writeDrafts(all);
    }, 400);
    return () => window.clearTimeout(t);
  }, [form, outcome, selectedId, packageJobLoading]); // eslint-disable-line react-hooks/exhaustive-deps
  const canGeneratePackage = Boolean((form.jobId || selectedId) && outcome !== "pending" && !packageJobLoading && !packageBusy && !locked);
  // Revise on the page (owner, 19 Oct: the iPhone app blocks pop-up boxes, so "Revise paperwork" did nothing): pick why
  // (e.g. "It was completed"), tap again to confirm; the sent version is kept and the new outcome is set.
  const [revise, setRevise] = useState<{ reason: string; outcome: string; armed: boolean } | null>(null);
  const REVISE_PICKS = [
    ["completed", "✅ It was completed", "Work was completed", "work_completed"],
    ["access", "🔁 Got access later, work done", "Got access later, work done", "work_completed"],
    ["refused", "🚫 It was refused access", "It was refused access", "refused_access"],
    ["noaccess", "🚪 It was no access", "It was no access", "no_access"],
    ["dates", "📅 Wrong dates", "Wrong dates on the paperwork", ""],
  ] as const;
  async function revisePaperwork() {
    if (!savedJob || !selectedJobId || !revise || !revise.reason.trim()) return;
    if (!revise.armed) { setRevise({ ...revise, armed: true }); return; }
    const patch = revisionPatch(savedJob, revise.reason);
    saveLocalPackageOverride(selectedJobId, patch);
    setRevisedFor(selectedJobId);
    const next = revise.outcome;
    setRevise(null);
    if (next) chooseOutcome(next);
    try { await flushOverrideOutbox(HPD_STATUS_WORKER_URL); } catch { /* queued; sent when back online */ }
  }
  const mapBackHref = selectedId ? `/map/?omo=${encodeURIComponent(selectedId)}&view=all&map=1` : "/map/?view=all&map=1";

  useEffect(() => {
    void googleStatus().then(setGoogle);
  }, []);

  useEffect(() => {
    if (!autoGeneratePackage || autoGenerateStartedRef.current) return;
    if (!selectedId || !jobs.length || !selectedJob || !form.jobId) return;
    if (outcome === "pending") {
      const savedOutcome = paperworkOutcomeFromJob(selectedJob);
      if (savedOutcome !== "pending") {
        setOutcome(savedOutcome);
        setForm((current) => ({
          ...current,
          ...formFromJob(selectedJob, savedOutcome),
          signer: includePackageSignature ? current.signer || DEFAULT_PACKAGE_SIGNER : "",
        }));
        setPdfStatus("Saved field status found. Preparing the package.");
        return;
      }
      setPdfStatus("Pick Work Completed or No Work Completed before generating this package.");
      return;
    }

    // Already made and emailed for this outcome (owner, 2 Nov: "a very smooth transaction"): opening the package again
    // (close-out list, a link, the voice helper, a second tap while the first was going) must not build and email it a
    // second time by itself; the page shows it as sent and locked, with Revise for a real change. Saving an outcome sets
    // the review back to Pending, so a changed outcome or date builds and sends as usual.
    if (String(selectedJob.PackageEmailedAt || "") && /approved/i.test(String(selectedJob.PackageReviewStatus || ""))) {
      autoGenerateStartedRef.current = true;
      setPdfStatus("");
      return;
    }

    // The emailed copy needs the signer's signature and the notary's approval. Wait on this
    // screen for both, then build the package by itself -- no extra Generate tap.
    if (includePackageSignature && (!signerReady || !notaryApproved)) {
      setPdfStatus(
        !signerReady
          ? "Putting your saved signature on… (none saved on this phone or in Drive yet? Sign once below: it's kept for every affidavit after this)."
          : "Putting the notary's saved signature on… (none saved yet? The notary signs once below: it's kept for every affidavit after this)."
      );
      if (!autoWaitScrolledRef.current && typeof document !== "undefined") {
        autoWaitScrolledRef.current = true;
        window.setTimeout(() => {
          document.querySelector(signerReady ? '[data-hpd-smoke="paperwork-notary-card"]' : '[data-hpd-smoke="paperwork-signature-card"]')?.scrollIntoView({ behavior: "smooth", block: "center" });
        }, 400);
      }
      return;
    }

    autoGenerateStartedRef.current = true;
    setPdfStatus(
      includePackageSignature
        ? "Auto-generating package. If no media is saved, I will create the affidavit/invoice folder files so the first tap still finishes."
        : "Auto-generating unsigned package. Signer fields will stay blank in the affidavit/invoice PDF."
    );
    window.setTimeout(() => {
      void generateCompletePackage(includePackageMedia, includePackageSignature);
    }, 250);
  }, [autoGeneratePackage, selectedId, jobs.length, selectedJob, form.jobId, includePackageMedia, includePackageSignature, outcome, signerReady, notaryApproved]);

  // Opened without auto=package: the notary's approval is the last step, so build the signed
  // package (and its unsigned print copy) right then instead of waiting for a Generate tap.
  // The auto=package flow has its own trigger above.
  // Waits for the job's details to finish loading, and builds once per notary approval.
  const notaryBuildRef = useRef<NotaryApproval | null>(null);
  useEffect(() => {
    if (autoGeneratePackage || !notaryApproved || !signerReady || packagePreview || packageBusyRef.current) return;
    if (!canGeneratePackage) {
      if (packageJobLoading) setPdfStatus("Notary approved. Loading the job details, then the package builds...");
      return;
    }
    if (!notaryRef.current || notaryBuildRef.current === notaryRef.current) return;
    notaryBuildRef.current = notaryRef.current;
    setPdfStatus("Notary approved. Building the signed and unsigned copies...");
    void (async () => {
      // With no photos saved on this phone, still make the affidavit + invoice.
      let hasMedia = false;
      try {
        hasMedia = (await listFieldEvidence(form.jobId || selectedId)).length > 0;
      } catch {}
      await generateCompletePackage(includePackageMedia && hasMedia, true);
    })();
  }, [notaryApproved, signerReady, canGeneratePackage]);

  // Signed package built: it waits on screen with its checklist (before/after photos and videos) until you tap Send.
  // Owner, 4 Nov (ER07663): it used to email itself while he was still taking after videos; nothing goes out by itself now.
  useEffect(() => {
    if (!packagePreview || packagePreview.printCopy || packageApproved || packageBusy) return;
    setPdfStatus("Package ready, not sent. Look it over, then tap 📤 Send package. ✏️ Review / change opens the details. Still taking photos or videos? Go back to the job first.");
  }, [packagePreview, packageApproved, packageBusy]);

  // Review -> Edit: back to the details with the signatures kept, then one tap rebuilds both copies.
  // Fix the paperwork from HPD's reason, list what changed, and make the preview.
  function runAutoFix() {
    if (!correction || !selectedJob) return;
    const iso = (d?: string) => (d ? displayDate(d) : "");
    const result = autoFix(correction.reason, {
      omo: selectedId.toUpperCase(),
      address: getJobAddress(selectedJob), borough: getJobBorough(selectedJob), location: getJobLocation(selectedJob),
      amount: Number(String(form.bidAmount || form.amount || "").replace(/[^0-9.]/g, "")) || 0,
      workStart: iso(sentDates?.workStart) || form.workStart, workComplete: iso(sentDates?.workComplete) || form.workComplete,
      tenantPhone: form.tenantPhone,
      award: (() => { const a = isoDay(getJobDate(selectedJob, "award")); return a ? `${a.slice(5, 7)}/${a.slice(8, 10)}/${a.slice(0, 4)}` : ""; })(),
      newForm: affidavitForm(selectedJob)?.legacy === false,
      current: { address: form.address, borough: form.borough, location: form.location, amount: form.amount, workStart: form.workStart, workComplete: form.workComplete, invoiceDate: form.invoiceDate, tenantPhone: form.tenantPhone },
    });
    autoFixBefore.current = Object.fromEntries(result.changes.map((c) => [c.field, form[c.field as keyof PackageForm]])) as Partial<PackageForm>;
    for (const c of result.changes) update(c.field as keyof PackageForm, c.to);
    setAutoFixed(result);
    setCorrectionSaved("");
    // The preview button reads the updated fields on the next render.
    window.setTimeout(() => previewButton.current?.click(), 350);
  }
  // Reject: the preview and anything saved for it are thrown away, the old values come back; start again.
  async function rejectAutoFix() {
    if (correctionSaved && !correctionSaved.startsWith("error:")) {
      try { await removeCorrection(selectedId.toUpperCase()); } catch { /* not saved on this phone */ }
    }
    const before = autoFixBefore.current || {};
    for (const [k, v] of Object.entries(before)) update(k as keyof PackageForm, String(v ?? ""));
    autoFixBefore.current = null;
    setAutoFixed(null);
    setCorrectionSaved("");
    clearPackagePreview();
    setPdfStatus("Rejected: the fixed copy was deleted and the old details are back. Change what's needed and preview again, or tap Auto-fix to try again.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Still taking photos/videos: nothing is sent; back to the job card (or the map) to finish.
  function notDoneYet() {
    clearPackagePreview();
    setPdfStatus("Not sent. Take the rest of your photos and videos, then open the package again.");
    if (embedded) {
      try { window.parent.postMessage({ type: "hpd-package-back", job: form.jobId }, window.location.origin); } catch {}
      return;
    }
    window.location.href = mapBackHref;
  }

  function editPackageDetails() {
    clearPackagePreview();
    setEditingPackage(true);
    setPdfStatus("Edit any details or dates below, then tap Update package. Your signatures and the notary's approval are kept.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function rebuildPackage() {
    setEditingPackage(false);
    notaryRef.current = packageNotaryRef.current;
    void generateCompletePackage(lastIncludeMediaRef.current, true);
  }

  // You checked the preview: keep the PDF on this phone to print, sign in ink and have notarized,
  // and note on the job that the rejection was corrected (synced like every job change).
  useEffect(() => {
    if (autoFixAsked.current || !correction?.reason || !selectedJob || !canGeneratePackage || packageBusy || packagePreview) return;
    if (new URLSearchParams(window.location.search).get("auto") !== "1") return;
    autoFixAsked.current = true;
    runAutoFix();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // 📤 Send the fix back to who asked (owner, 9 Nov: "after fix I should be able to resend the fixed back to the requested
  // source, I want easy flow"): a correction's review shows the same Send box. From a notice it goes to whoever sent
  // it; otherwise to vendor tracking for the job (Lewis for ERP, Gafur for AEP), and you can change the address.
  useEffect(() => {
    if (!correction || !selectedJob || !selectedId) return;
    const job = selectedId.toUpperCase();
    const why = String(correction.reason || "").replace(/\s+/g, " ").trim();
    // What was fixed, in short lines from HPD's own words (not their whole email back).
    const awardIso = isoDay(getJobDate(selectedJob, "award"));
    const done = why && !/\.pdf$/i.test(why) ? fixSteps(why, usDay(awardIso)).steps.filter((x) => !/^Keep the same dates|^Open their email/.test(x))
      .map((x) => x.replace(/^Open their copy: fix every highlighted spot\.$/, "Every highlighted spot is fixed.").replace(/^Fill in every empty box\.$/, "Every box is filled in.").replace(/^Line 2 date \("directed by HPD on"\) = (.*?), the award confirmation date, not the work date\.$/, affidavitForm(selectedJob)?.legacy === false ? "Made on HPD's current affidavit form (line 2: directed by HPD in the Confirmation of Award)." : "Line 2 shows the Confirmation of Award date, $1.").replace(/^Notary stamp and notary signature on every page \(a real notary\)\.$/, "Notarized, with the notary stamp.")) : [];
    const fixedText = (first: string) => `Hello${first ? ` ${first}` : ""},\n\nRe: OMO# ${job}\n\nAttached is the corrected affidavit and invoice for this job.${done.length ? `\n${done.map((x) => `- ${x}`).join("\n")}` : ""}\n\nPlease let us know if anything else is needed.\n\nThank you,\nJot Singh\nUnited Angel Construction Corp`;
    setVtSend((cur) => {
      if (cur) return cur.text.includes("corrected affidavit") ? cur : { ...cur, text: fixedText(cur.name.split(/\s+/)[0] || "") };
      const aep = /AEP|alternative enforcement/i.test(String(selectedJob.JobDescription || selectedJob.Job_Description || ""));
      const who = aep ? { to: "gafurd@hpd.nyc.gov", name: "Deoranie Gafur" } : { to: "lewisj@hpd.nyc.gov", name: "Joy-Ann Lewis" };
      return { ...who, notice: "", subject: `OMO# ${job} - corrected affidavit and invoice`, armed: false, status: "", sent: false, text: fixedText(who.name.split(/\s+/)[0]) };
    });
  }, [correction?.reason, selectedJob, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function saveCorrectionForPrinting() {
    if (!packagePreview || !correction || !selectedId) return;
    try {
      const pdf = await (await fetch(packagePreview.pdfUrl)).blob();
      const savedAt = new Date().toISOString();
      await saveCorrection({ omo: selectedId.toUpperCase(), savedAt, rejectedAt: correction.rejectedAt, reason: correction.reason, fileName: packagePreview.pdfFileName, pdf,
        changes: (autoFixed?.changes || []).map((c) => ({ label: c.label, from: c.from, to: c.to })) });
      saveLocalPackageOverride(selectedId, { RejectionCorrectedAt: todayIsoDate(), RejectionCorrectedFor: correction.rejectedAt, CorrectionSavedAt: savedAt, CorrectionReason: correction.reason });
      setCorrectionSaved(savedAt);
    } catch (error) {
      setCorrectionSaved(`error:${error instanceof Error ? error.message : String(error)}`);
    }
  }

  function clearPackagePreview() {
    setPackageReviewed(false);
    setPackageApproved(false);
    setPackagePreview(null);
    setPackageContents(null);
    setDelivery(null);
    setPackagePreviewOpen(false);
    setFullScreenPdfOpen(false);
    pendingCompletePackageRef.current = null;
  }

  function chooseJob(id: string) {
    clearPackagePreview();
    packageNotaryRef.current = null;
    setEditingPackage(false);
    setSelectedId(id);
    const job = findJob(jobs, id);
    if (!job) return;

    const nextOutcome =
      outcome === "pending"
        ? paperworkOutcomeFromJob(job)
        : savedOutcomeForPackage(job, packageTypeForOutcome(outcome), outcome);
    setOutcome(nextOutcome);
    const nextForm = formFromJob(job, nextOutcome);
    setForm(includePackageSignature ? nextForm : { ...nextForm, signer: "" });
  }

  // 💵 18 Dec (ER11031 / ER10695): the screen shows the service charge for a no-work outcome even when the page first filled
  // in the bid (it opened before the outcome was known).
  useEffect(() => {
    if (!isNoWorkOutcome(outcome)) return;
    const bid = amountNumber(form.bidAmount), now = amountNumber(form.amount);
    if (bid && (!now || now === bid)) setForm((f) => ({ ...f, amount: formatCurrency(noWorkServiceChargeForAmount(bid)) }));
  }, [outcome, form.bidAmount, form.amount]); // eslint-disable-line react-hooks/exhaustive-deps

  function chooseOutcome(value: string) {
    outcomeTouchedRef.current = true;
    clearPackagePreview();
    const nextOutcome = paperworkOutcomeFromValue(value);
    setOutcome(nextOutcome);
    setForm((current) => ({
      ...current,
      amount: isNoWorkOutcome(nextOutcome) ? formatCurrency(noWorkServiceChargeForJob(selectedJob)) : current.bidAmount || current.amount,
      description: invoiceDescriptionForOutcome(selectedJob, nextOutcome),
      affidavitType: affidavitTemplateLabel(nextOutcome),
      affidavitReason: affidavitReasonForOutcome(nextOutcome),
      signer: includePackageSignature ? current.signer : "",
    }));
  }

  function choosePackage(packageType: "work" | "no_work") {
    const nextOutcome = savedOutcomeForPackage(selectedJob, packageType, outcome);
    chooseOutcome(nextOutcome);
  }

  // ✨ Auto-fix the dates (10 Nov): an old job's work dates outside the award window take HPD's own start / complete
  // dates when HPD has them; otherwise (an old job closed out later) they're kept as they are. No access: the attempts
  // take HPD's window too. Only an attempt before the award still stops (it can't be). Undo puts yours back.
  useEffect(() => {
    if (correction || !selectedJob || !selectedId) return;
    const award = getJobDate(selectedJob, "award"), hpdStart = getJobDate(selectedJob, "start"), hpdComplete = getJobDate(selectedJob, "complete");
    if (outcome === "work_completed" || outcome === "partial_work_completed") {
      const old = oldJobDateCheck({ omo: selectedId, award, start: form.workStart, complete: form.workComplete || form.fieldDate, hpdStart, hpdComplete });
      if (!old || datesOkKey === old.key) return;
      // Only a date left at today's default is replaced (what went wrong on 20 Oct); a date you typed is kept.
      const todayShown = displayDate(new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
      // 30 Nov (ER03886: "let me pick the dates"): a finish day saved on the job (picked on the job card) is never swapped.
      const picked = jobText(selectedJob, ["ActualWorkCompletionDate", "actualWorkCompletionDate"]);
      if (old.suggest && !picked && displayDate(form.workComplete || form.fieldDate) === todayShown) {
        // Undo puts back exactly the dates that were showing (start, complete) and lets them through.
        const was = { start: form.workStart || form.workComplete || form.fieldDate, complete: form.workComplete || form.fieldDate };
        setForm((f) => ({ ...f, workStart: old.suggest!.start, workComplete: old.suggest!.complete }));
        setAutoDates({ text: `Work dates set to HPD's: ${old.suggest.start} – ${old.suggest.complete} (yours said ${old.work}, ${old.months} month${old.months === 1 ? "" : "s"} after the award).`, undo: () => { setForm((f) => ({ ...f, workStart: was.start, workComplete: was.complete })); setDatesOkKey(oldJobDateCheck({ omo: selectedId, award, start: was.start, complete: was.complete, hpdStart, hpdComplete })?.key || old.key); setAutoDates(null); } });
      } else {
        setDatesOkKey(old.key);
        const hpd = old.suggest;
        setAutoDates({ text: hpd ? `Old job: your work dates ${old.work} are kept (HPD's are ${hpd.start} – ${hpd.complete}; Undo uses HPD's).` : `Old job: work dates kept as ${old.work} (HPD has no start / complete dates to use).`,
          undo: () => { if (hpd) setForm((f) => ({ ...f, workStart: hpd.start, workComplete: hpd.complete })); setAutoDates(null); } });
      }
      return;
    }
    if (outcome === "no_access" || outcome === "refused_access") {
      const old = oldAttemptCheck({ omo: selectedId, award, first: outcome === "no_access" ? form.firstAttempt : "", second: form.secondAttempt || form.fieldDate, hpdStart, hpdComplete });
      if (!old || old.before || datesOkKey === old.key) return;
      const todayShown = displayDate(new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" }));
      if (old.attempts && outcome === "no_access" && displayDate(form.secondAttempt || form.fieldDate) === todayShown) {
        const was = { first: form.firstAttempt, second: form.secondAttempt };
        setForm((f) => ({ ...f, firstAttempt: old.attempts!.first, secondAttempt: old.attempts!.second, phone1Date: old.attempts!.first, phone2Date: old.attempts!.second }));
        setAutoDates({ text: `Access attempts set to HPD's window: ${old.attempts.first} and ${old.attempts.second}.`, undo: () => { setForm((f) => ({ ...f, firstAttempt: was.first, secondAttempt: was.second })); setDatesOkKey(old.key); setAutoDates(null); } });
      } else {
        setDatesOkKey(old.key);
        setAutoDates({ text: `Old job: the date ${old.work} is kept (closed out later).`, undo: () => setAutoDates(null) });
      }
    }
  }, [correction, selectedJob, selectedId, outcome, form.workStart, form.workComplete, form.fieldDate, form.firstAttempt, form.secondAttempt, datesOkKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setAutoDates(null); }, [selectedId]);
  // 🚫 16 Dec plan: on a partial job, an empty "why partial" box fills itself with the worker's Can't do places and his
  // reasons (his ⛔ chat lines and the job notes), once per job; the owner can still change or clear it.
  const [partialAuto, setPartialAuto] = useState("");
  useEffect(() => {
    const jobId = String(selectedId || "").toUpperCase();
    if (outcome !== "partial_work_completed" || !jobId || packageJobLoading || draftDoneRef.current !== selectedId || form.partialReason.trim() || editedRef.current.has("partialReason")) return;
    let gone = false;
    cantDoSkips(jobId, [form.partialWorkDone, form.notes, ...loadJobNotes(jobId).map((n) => String(n.text || ""))]).then((skips) => {
      const text = partialReasonFromSkips(skips);
      if (gone || !text) return;
      setPartialAuto(jobId);
      setForm((current) => (current.partialReason.trim() ? current : { ...current, partialReason: text }));
    }).catch(() => { /* no signal: the box stays for the owner */ });
    return () => { gone = true; };
  }, [selectedId, packageJobLoading, outcome, form.partialReason, form.partialWorkDone]); // eslint-disable-line react-hooks/exhaustive-deps

  function update(key: keyof PackageForm, value: string) {
    if (DRAFT_FIELDS.includes(key)) editedRef.current.add(key);
    clearPackagePreview();
    // No access (owner, 2 Dec: "the call date and the visit date are the same"): the 1st call is on the 1st try's day and
    // the 2nd call on the 2nd try's day, so picking a try's date sets its call date too.
    const call = key === "firstAttempt" ? "phone1Date" : key === "secondAttempt" ? "phone2Date" : "";
    setForm((current) => ({ ...current, [key]: value, ...(call && value ? { [call]: value } : {}) }));
  }
  // Who refused (25 Nov, ER00332): switching from the super to a tenant / manager / anyone clears the super's name and
  // phone that were filled in, so they don't print under someone else.
  function pickRefuser(relationship: string) {
    const was = (form.deniedRelationship || "SUPER").trim().toUpperCase();
    update("deniedRelationship", relationship);
    if (was === "SUPER" && relationship !== "SUPER") { update("deniedName", ""); update("deniedPhone", ""); }
  }

  const fixDayKey = () => `hpd-fix-day:${String(selectedId || "").toUpperCase()}`;
  useEffect(() => { try { setFixDayState(correction ? localStorage.getItem(fixDayKey()) || "" : ""); } catch { setFixDayState(""); } }, [correction, selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  const setFixDay = (day: string) => { setFixDayState(day); try { if (day) localStorage.setItem(fixDayKey(), day); else localStorage.removeItem(fixDayKey()); } catch { /* private mode */ } };
  // The notary / affidavit date: the job's last day, or on a correction the day it is redone.
  const affidavitDay = (f: PackageForm, o: PaperworkOutcome) => (correction ? fixDay || todayIsoDate() : packageDay(f, o));
  async function markPackageGenerated(jobId: string, approved = false, delivery?: { driveLink: string; emailed: boolean; emailTo?: string[]; receipt?: { messageId: string; inInbox: boolean } }) {
    if (!jobId) return "Package generated.";
    if (approved) clearDraft(jobId); // done: nothing left to pick up

    const generatedAt = new Date().toISOString();
    const emailNote = delivery?.emailed ? "Emailed" : "Not emailed";
    const approvedMessage = delivery ? `Paperwork approved. Saved to Google Drive. ${emailNote}.` : "Paperwork approved. Not emailed.";
    // Approval no longer archives: the job stays on the map as completed until you archive it
    // yourself from the job card after checking everything.
    const patch = {
      ...(approved ? { PackageApprovedAt: generatedAt } : {}),
      // 📜 17 Dec (owner: "the job card should've followed whatever I wrote in the no access affidavit, because that was the
      // truth ... you should've put the back date"): the affidavit's own dates go on the job, so its timeline shows each
      // visit and call on the day the affidavit says, not the day the papers were made.
      ...(approved ? { AffidavitOutcome: outcome, AffidavitDates: JSON.stringify({
        attempt1: form.firstAttempt || "", attempt2: form.secondAttempt || "", call1: form.phone1Date || "", call2: form.phone2Date || "",
        workStart: form.workStart || "", workComplete: form.workComplete || "", field: form.fieldDate || "",
      }) } : {}),
      ...(delivery ? { PackageDriveLink: delivery.driveLink, ...(delivery.emailed ? {
        PackageEmailedAt: generatedAt,
        // Gmail's receipt: shown on the job card as "Emailed to you ✓", and needed before the
        // phone's copies of this job's videos are removed (they are in the job's Drive folder).
        ...(delivery.emailTo?.length ? { PackageEmailedTo: delivery.emailTo.join(", ") } : {}),
        ...(delivery.receipt?.messageId ? { PackageEmailId: delivery.receipt.messageId, PackageEmailInInbox: delivery.receipt.inInbox } : {}),
      } : {}) } : {}),
      ...(lastChargeRef.current?.jobId === jobId ? { PackageChargeAmount: lastChargeRef.current.amount.toFixed(2) } : {}),
      PackageReviewStatus: approved ? "Approved" : "Pending review",
      PackageGeneratedAt: generatedAt,
      packageGeneratedAt: generatedAt,
      PackageReadyMessage: approved ? approvedMessage : "Draft saved. Review affidavit, invoice and media before approval.",
      packageReadyMessage: approved ? approvedMessage : "Draft saved. Review affidavit, invoice and media before approval.",
    };

    saveLocalPackageOverride(jobId, patch);

    try {
      // The job's full saved entry goes to the status server (queued if there's no signal).
      const { waiting } = await flushOverrideOutbox(HPD_STATUS_WORKER_URL);
      if (waiting) throw new Error("Status server didn't answer; queued for when the phone is back online.");
      return approved ? (delivery ? "Paperwork approved." : "Paperwork approved. Not emailed.") : "Draft saved for review. Not emailed.";
    } catch (error) {
      console.error(error);
      return approved ? `Approved on this device; server sync needs retry.${delivery ? "" : " Not emailed."}` : "Draft saved on this device; server sync needs retry. Not emailed.";
    }
  }

  async function generateAffidavitPdf(options: GeneratePdfOptions = {}): Promise<GeneratedPdfResult | null> {
    const downloadPdf = options.downloadPdf !== false;
    const markGenerated = options.markGenerated !== false;
    const activeForm = options.formOverride || form;
    const activeOutcome = options.outcomeOverride || outcome;
    const includeSignature = options.includeSignature !== false;
    const includeSignatureImage = includeSignature && options.signatureImage !== false;
    const printCopy = Boolean(options.printCopy);
    // The notary's stamp text and jurat date are filled whenever a notary approved this
    // package, independent of whether signature IMAGES are drawn. A print copy never has
    // signature pictures (signed in ink instead) and never waits on a digital notary approval
    // either -- the notary signs on paper, so the stamp always shows. Its jurat date is the
    // job's last event (work completed, or the 2nd no-access / refusal date, as edited on this
    // page), not the day the copy is printed: a job closed out days later keeps its real date.
    const notary = printCopy && !(correction && options.notary?.signature && options.signatureImage !== false)
      ? { signature: "", name: options.notary?.name || DEFAULT_NOTARY_NAME, date: affidavitDay(activeForm, activeOutcome) }
      : options.notary ? { ...options.notary, date: affidavitDay(activeForm, activeOutcome) } : null;
    const includeNotaryImage = includeSignatureImage && notary;
    const useWorkTemplate = activeOutcome === "work_completed" || activeOutcome === "partial_work_completed";
    const formVersion = affidavitForm(selectedJob);
    if (!formVersion) {
      setPdfStatus("Verify the job award date before generating an affidavit. Work dates cannot select the affidavit version.");
      return null;
    }
    const legacyForm = formVersion.legacy;
    const templateUrl = legacyForm
      ? (useWorkTemplate ? LEGACY_WORK_AFFIDAVIT_TEMPLATE : LEGACY_NO_WORK_AFFIDAVIT_TEMPLATE)
      : (useWorkTemplate ? WORK_AFFIDAVIT_TEMPLATE : NO_WORK_AFFIDAVIT_TEMPLATE);
    const jobId = activeForm.jobId || selectedId || "HPD";
    const archiveJobId = activeForm.jobId || selectedId;
    const borough = activeForm.borough || (selectedJob ? getJobBorough(selectedJob) : "");
    const bidValue = amountNumber(activeForm.bidAmount || activeForm.amount);
    // 💵 18 Dec (owner, ER11031: "the invoice was supposed to be 100 instead of the bid amount ... the service charge"):
    // a no-work package (refused / no access / done by others) charges the service charge, not the bid, unless an amount
    // other than the bid was typed in.
    const typedCharge = amountNumber(activeForm.amount || activeForm.bidAmount);
    const chargeValue = isNoWorkOutcome(outcome) && (!typedCharge || typedCharge === bidValue)
      ? noWorkServiceChargeForAmount(bidValue || typedCharge) : typedCharge;
    const bidAmount = pdfMoney(bidValue);
    const chargeAmount = pdfMoney(chargeValue);
    lastChargeRef.current = { jobId, amount: chargeValue };
    const changeAmount = pdfMoney(invoiceChangeAmount(bidValue, chargeValue), true);
    const fieldDate = activeForm.fieldDate || activeForm.workComplete || todayIsoDate();
    // Dates print as MM/DD/YY on HPD paperwork; the form state keeps ISO dates.
    const firstAttempt = displayDate(activeForm.firstAttempt || fieldDate);
    const secondAttempt = displayDate(activeForm.secondAttempt || fieldDate);
    const workStart = displayDate(activeForm.workStart || activeForm.workComplete || activeForm.fieldDate);
    const workComplete = displayDate(activeForm.workComplete || activeForm.fieldDate);
    const invoiceDate = useWorkTemplate ? workComplete || displayDate(fieldDate) : secondAttempt;
    // Refused access / done by others (owner, 30 Oct: "I'm closing a refused access today but it was in the past; I need
    // the past date, and the past invoice"): the invoice starts on the refusal date you picked, or on an earlier real
    // 1st attempt; never on a later day (a default of today made HPD's "start after completed" stop the package).
    const noWorkStart = (() => {
      if (activeOutcome === "no_access") return firstAttempt;
      const first = parseFormDate(activeForm.firstAttempt), second = parseFormDate(secondAttempt);
      return activeForm.firstAttempt && first && second && first.getTime() <= second.getTime() ? firstAttempt : secondAttempt;
    })();
    const signer = includeSignature ? activeForm.signer || DEFAULT_PACKAGE_SIGNER : "";
    const locationText = upper(activeForm.location);
    const locationFontSize = pdfLocationFontSize(locationText);

    if (refusedAccessNeedsDescription(activeOutcome, activeForm)) {
      setPdfStatus(`Refused access needs section 7b description of the person. Enter what you observed, for example: ${REFUSED_ACCESS_DESCRIPTION_EXAMPLE}.`);
      return null;
    }

    const datesProblem = useWorkTemplate ? workDatesProblem(activeForm) : "";
    if (datesProblem) {
      setPdfStatus(datesProblem);
      return null;
    }
    const oldDates = useWorkTemplate && !correction ? oldJobDateCheck({ omo: jobId, award: getJobDate(selectedJob, "award"), start: activeForm.workStart, complete: activeForm.workComplete || activeForm.fieldDate, hpdStart: getJobDate(selectedJob, "start"), hpdComplete: getJobDate(selectedJob, "complete") }) : null;
    if (oldDates && datesOkKey !== oldDates.key) {
      setPdfStatus(`Check the work dates first: ${oldDates.text} Fix them, or tap "These dates are right".`);
      return null;
    }
    // No access / refused on an old job (9 Nov): attempts inside the award window, or confirmed.
    const oldTries = (activeOutcome === "no_access" || activeOutcome === "refused_access") && !correction
      ? oldAttemptCheck({ omo: jobId, award: getJobDate(selectedJob, "award"), first: activeOutcome === "no_access" ? activeForm.firstAttempt : "", second: activeForm.secondAttempt || activeForm.fieldDate, hpdStart: getJobDate(selectedJob, "start"), hpdComplete: getJobDate(selectedJob, "complete") }) : null;
    if (oldTries && (oldTries.before || datesOkKey !== oldTries.key)) {
      setPdfStatus(oldTries.before ? oldTries.text : `Check the attempt dates first: ${oldTries.text} Fix them, or tap "These dates are right".`);
      return null;
    }

    // Never print the blank-form labels or a stand-in as the scope of work.
    if (activeOutcome === "work_completed" && !hasWorkDescription(activeForm)) {
      setPdfStatus("The work description is missing: the scope couldn't be read from this job's ITB. Type it in Work description, then generate.");
      return null;
    }

    if (activeOutcome === "partial_work_completed" && !activeForm.partialWorkDone.trim()) {
      setPdfStatus("Enter what partial work was completed. It prints as the invoice description.");
      return null;
    }

    if (activeOutcome === "partial_work_completed" && !activeForm.partialReason.trim()) {
      setPdfStatus("Enter why the work was only partially completed (item 6) before generating the package.");
      return null;
    }

    const noAccessProblem = activeOutcome === "no_access" ? noAccessDetailsProblem(activeForm) : "";
    if (noAccessProblem) {
      setPdfStatus(noAccessProblem);
      return null;
    }

    setPdfStatus(downloadPdf ? "Preparing affidavit PDF..." : "Preparing invoice/affidavit for package...");

    try {
      const affidavitResponse = await fetch(templateUrl, { cache: "no-store" });
      if (!affidavitResponse.ok) throw new Error(`Template returned HTTP ${affidavitResponse.status}`);

      const affidavitDoc = await PDFDocument.load(await affidavitResponse.arrayBuffer());
      const affidavitForm = affidavitDoc.getForm();
      const affidavitBoldFont = await affidavitDoc.embedFont(StandardFonts.HelveticaBold);

      // The invoice is drawn fresh (lib/invoice-pdf.ts); these collect its values by the old template field names.
      const invoiceValues: Record<string, string> = {};
      const invoiceChecks = new Set<string>();
      const setInvoiceText = (name: string, value: string, _fontSize?: number) => {
        invoiceValues[name] = value || "";
      };

      // What's printed on the affidavit, for the check against HPD's rejection reasons.
      const affidavitValues: Record<string, string> = {};
      // One-line blanks print at one size and shrink only if the value would run past the line.
      const setAffidavitText = (name: string, value: string, fontSize = 10.5) => {
        affidavitValues[name] = value || "";
        try {
          const field = affidavitForm.getTextField(name);
          const text = value || "";
          const singleLine = field.acroField.getWidgets()[0].getRectangle().height < 20;
          if (singleLine) {
            field.disableMultiline();
            field.setFontSize(fitFontSize(affidavitForm, name, text, affidavitBoldFont, fontSize));
          } else {
            field.enableMultiline();
            field.setFontSize(fontSize);
          }
          field.setText(text);
        } catch {}
      };

      const check = (name: string) => {
        invoiceChecks.add(name);
      };

      const clearFieldBackground = (form: typeof affidavitForm, name: string) => {
        try {
          const widgets = form.getField(name).acroField.getWidgets();
          widgets.forEach((widget) => {
            const mk = widget.dict.lookup(PDFName.of("MK"));
            if (!mk || !("delete" in mk)) return;
            // Drop the border colour too: without a background, pdf-lib draws the template's black BC as a box.
            const appearance = mk as { delete: (key: ReturnType<typeof PDFName.of>) => void };
            appearance.delete(PDFName.of("BG"));
            appearance.delete(PDFName.of("BC"));
          });
        } catch {}
      };

      const widenField = (form: typeof affidavitForm, name: string, extraWidth: number) => {
        try {
          const widgets = form.getField(name).acroField.getWidgets();
          widgets.forEach((widget) => {
            const rect = widget.getRectangle();
            widget.setRectangle({ ...rect, width: rect.width + extraWidth });
          });
        } catch {}
      };

      const showUnderline = (form: typeof affidavitForm, name: string) => {
        clearFieldBackground(form, name);
        try {
          form.getTextField(name).disableMultiline();
        } catch {}
      };

      const adjustFieldRect = (form: typeof affidavitForm, name: string, delta: { dx?: number; dy?: number; dw?: number }) => {
        try {
          const widgets = form.getField(name).acroField.getWidgets();
          widgets.forEach((widget) => {
            const rect = widget.getRectangle();
            widget.setRectangle({
              x: rect.x + (delta.dx || 0),
              y: rect.y + (delta.dy || 0),
              width: rect.width + (delta.dw || 0),
              height: rect.height,
            });
          });
        } catch {}
      };

      // Largest font size (down to minSize) at which a single-line value fits its field. The floor
      // is low on purpose: an unusually long value shrinks rather than running into the form's text.
      const fitFontSize = (form: typeof affidavitForm, name: string, value: string, font: typeof affidavitBoldFont, maxSize: number, minSize = 4.5) => {
        let width = 0;
        try {
          // pdf-lib insets text by the border and padding on both sides; leave room so it's never
          // clipped. Short boxes (a 2-digit year) keep the smaller inset so they don't shrink needlessly.
          const fieldWidth = form.getField(name).acroField.getWidgets()[0].getRectangle().width;
          width = fieldWidth - (fieldWidth < 40 ? 4 : 8);
        } catch {
          return maxSize;
        }
        let size = maxSize;
        while (size > minSize && font.widthOfTextAtSize(value, size) > width) size -= 0.5;
        return size;
      };

      const clearMaterialRows = () => {
        for (let index = 1; index <= 12; index += 1) {
          setInvoiceText(`M${index}`, "");
          setInvoiceText(`Q${index}`, "");
        }
      };

      clearMaterialRows();
      packageMaterials(activeForm, activeOutcome, measuredAll[String(selectedId || "").toUpperCase()]).forEach((material, index) => {
        setInvoiceText(`M${index + 1}`, material.name);
        setInvoiceText(`Q${index + 1}`, material.qty);
      });
      setInvoiceText("OMO", jobId);
      setInvoiceText("TAX ID", "203444624");
      setInvoiceText("INVOICE #", activeForm.invoiceNo);
      setInvoiceText("TRADE", "GENERAL CONSTRUCTION");
      setInvoiceText("Boro", upper(borough), 10);
      setInvoiceText("Borough", upper(borough), 10);
      setInvoiceText("Apt #", locationText, locationFontSize);
      const invoiceAddress = upper(activeForm.address);
      setInvoiceText("Building Address", invoiceAddress);
      setInvoiceText("BID AMOUNT", bidAmount);
      setInvoiceText("INCREASE DECREASE AMOUNT", changeAmount);
      setInvoiceText("TOTAL CHARGE", chargeAmount);
      setInvoiceText("NAME Please Print", signer.toUpperCase());
      setInvoiceText("TITLE", signer ? "VP" : "");
      check("RC MINI NO");
      check("APPROVED INCREASE DECREASE NO");
      check("PERMIT REQUIRED NO");

      // The earlier form has no contractor-name box: the name line carries the company (as HPD accepted it).
      const deponentLine = legacyForm ? `I, ${signer.toUpperCase()}/${CONTRACTOR_NAME.toUpperCase()}` : `I, ${signer.toUpperCase()}`;

      widenField(affidavitForm, "Name of Contractor", 50);
      setAffidavitText("Name of Contractor", CONTRACTOR_NAME, 9);
      showUnderline(affidavitForm, "Name of Contractor");
      if (!legacyForm) adjustFieldRect(affidavitForm, "OMO", { dy: 2 });
      setAffidavitText("OMO", jobId);
      setAffidavitText("OMO Header2", jobId);
      // Earlier form only: "3. ... Open Market Order # ___" and "2. That on ___ I was directed by HPD" (the award date).
      setAffidavitText("OMO Body", jobId);
      setAffidavitText("Award Date", (() => { const a = getJobDate(selectedJob, "award"); const d = a ? parseDateValue(a) : null; return d ? `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}` : ""; })());
      const fullBuildingAddress = [activeForm.address, activeForm.location, activeForm.borough ? `${activeForm.borough}, NY` : "NY"]
        .filter(Boolean)
        .join(", ");
      const affidavitAddress = upper(fullBuildingAddress);
      setAffidavitText("Building Address", affidavitAddress, fitFontSize(affidavitForm, "Building Address", affidavitAddress, affidavitBoldFont, 11));
      showUnderline(affidavitForm, "Building Address");
      setAffidavitText("State", "NEW YORK");
      setAffidavitText("County Of", "QUEENS");
      setAffidavitText("Type or Print Name", signer.toUpperCase());

      if (useWorkTemplate) {
        const workDate = activeForm.workComplete || fieldDate;
        setAffidavitText("Deponent Name", deponentLine);
        showUnderline(affidavitForm, "Deponent Name");
        setAffidavitText("Start Date", activeOutcome === "work_completed" ? workStart : "");
        showUnderline(affidavitForm, "Start Date");
        if (!legacyForm) adjustFieldRect(affidavitForm, "Complete Date", { dx: -20, dy: 2.5 });
        setAffidavitText("Complete Date", activeOutcome === "work_completed" ? workComplete : "");
        showUnderline(affidavitForm, "Complete Date");
        setAffidavitText(
          "Partial Reason",
          activeOutcome === "partial_work_completed" ? upper(activeForm.partialReason) : "",
          9
        );
        showUnderline(affidavitForm, "Partial Reason");
        setAffidavitText("Partial Amount", activeOutcome === "partial_work_completed" ? chargeAmount : "");
        if (!legacyForm) adjustFieldRect(affidavitForm, "Partial Reason", { dy: 4 });
        if (!legacyForm) adjustFieldRect(affidavitForm, "Partial Amount", { dx: 5 });
        showUnderline(affidavitForm, "Partial Amount");
        const notaryDate = notary ? notaryDateParts(notary.date) : { day: "", month: "", year: "" };
        setAffidavitText("Notary Day Month", notary ? `${notaryDate.day} ${notaryDate.month}` : "");
        setAffidavitText("Notary Year", notary ? notaryDate.year : "");
        // The earlier form has separate day and month blanks.
        setAffidavitText("Notary Day", notary ? notaryDate.day : "");
        setAffidavitText("Notary Month", notary ? notaryDate.month : "");

        if (activeOutcome === "partial_work_completed") {
          setAffidavitText("Denied Name", upper(activeForm.deniedName));
          setAffidavitText("Denied Relationship", upper(activeForm.deniedRelationship));
          setAffidavitText("Denied Description", upper(activeForm.deniedDescription));
          setAffidavitText("Denied Actions", activeForm.deniedName ? upper(activeForm.partialReason) : "", 9);
          // Earlier form: "Answer 6, 7 OR 8": interrupted and ordered to leave is line 8 with its own amount.
          if (legacyForm && activeForm.deniedName) {
            setAffidavitText("Partial Reason", "");
            setAffidavitText("Partial Amount", "");
            setAffidavitText("Interrupted Amount", chargeAmount);
          }
        }

        // Partial work too: HPD wants the work dates on every invoice.
        setInvoiceText("START DATE", workStart);
        setInvoiceText("COMPLETE DATE", workComplete);
        setInvoiceText(
          "Work Description",
          activeOutcome === "partial_work_completed"
            ? partialInvoiceDescription(activeForm)
            : activeForm.description || activeForm.notes || "Work completed per HPD bid / work order."
        );
      } else {
        const noWorkReason = activeForm.affidavitReason || affidavitReasonForOutcome(activeOutcome);
        const isRefusedAccess = activeOutcome === "refused_access";
        // The form says to write "did not provide" for anything the person would not give.
        const deniedName = isRefusedAccess ? cleanRefusedName(activeForm.deniedName) || "DID NOT PROVIDE" : "";
        const deniedRelationship = isRefusedAccess ? activeForm.deniedRelationship || "SUPER" : "";
        const deniedDescription = isRefusedAccess ? activeForm.deniedDescription : "";
        const deniedPhone = isRefusedAccess ? activeForm.deniedPhone || "DID NOT PROVIDE" : "";

        setAffidavitText("Deponent Name", deponentLine);
        showUnderline(affidavitForm, "Deponent Name");
        setAffidavitText("Service Charge Amount", chargeAmount);
        showUnderline(affidavitForm, "Service Charge Amount");
        const notaryDateNoWork = notary ? notaryDateParts(notary.date) : { day: "", month: "", year: "" };
        setAffidavitText("Notary Day", notary ? notaryDateNoWork.day : "");
        setAffidavitText("Notary Month", notary ? notaryDateNoWork.month : "");
        setAffidavitText("Notary Year", notary ? notaryDateNoWork.year : "");

        if (activeOutcome === "no_access") {
          setAffidavitText("Inaccessible Reason", noWorkReason || "NO ACCESS TO MAKE REPAIRS", 9);
          setAffidavitText("Attempt1 Date", firstAttempt);
          setAffidavitText("Attempt2 Date", secondAttempt);
          if (activeForm.tenantPhone) {
            // The calls are made on the visit days (owner, 2 Dec): the printed call dates are the attempt dates.
            setAffidavitText("Phone1 Date", activeForm.firstAttempt ? firstAttempt : displayDate(activeForm.phone1Date));
            setAffidavitText("Phone2 Date", activeForm.secondAttempt ? secondAttempt : displayDate(activeForm.phone2Date));
          } else {
            // No number to call: the note spans the whole "___ and ___" line.
            const phoneNote = upper(activeForm.phoneNote || noTelephoneNote(false));
            widenField(affidavitForm, "Phone1 Date", 150);
            setAffidavitText("Phone1 Date", phoneNote, fitFontSize(affidavitForm, "Phone1 Date", phoneNote, affidavitBoldFont, 10.5));
            showUnderline(affidavitForm, "Phone1 Date");
            setAffidavitText("Phone2 Date", "");
          }
        }

        if (activeOutcome === "completed_by_others") {
          if (!legacyForm) adjustFieldRect(affidavitForm, "WorkSite Date5", { dx: 14, dw: -14 });
          setAffidavitText("WorkSite Date5", secondAttempt);
        }

        if (isRefusedAccess) {
          // 7a: the template's boxes start partway along their blanks, and the relationship box starts
          // inside the line above. Start each at its blank and keep the relationship on its own line,
          // so answers never run into "their name(s) as:", "and stated" or "(e.g.".
          if (!legacyForm) adjustFieldRect(affidavitForm, "Denied Name", { dx: -7, dw: 5 });
          if (!legacyForm) adjustFieldRect(affidavitForm, "Denied Relationship", { dx: -14, dy: -2.5, dw: 13 });
          setAffidavitText("Denied Date", secondAttempt);
          setAffidavitText("Denied Phone", deniedPhone);
          setAffidavitText("Denied Name", upper(deniedName));
          setAffidavitText("Denied Description", upper(deniedDescription));
          setAffidavitText("Denied Relationship", upper(deniedRelationship));
        }

        // Every outcome: HPD rejects an invoice without dates. Work started = the first day you attempted
        // the job, work completed = the last day (the 2nd attempt / refusal / verified date).
        setInvoiceText("START DATE", noWorkStart);
        setInvoiceText("COMPLETE DATE", secondAttempt);
        setInvoiceText("Work Description", activeForm.description || noWorkReason, 12);
      }

      // HPD's rejection reasons, checked on what's printed: stop here rather than send paperwork HPD will reject.
      const issues = checkPaperwork({
        outcome: activeOutcome,
        affidavit: affidavitValues,
        invoice: invoiceValues,
        // A print copy or an unsigned package is signed and notarized in ink: not checked here.
        signature: printCopy || !includeSignature ? null : includeSignatureImage ? Boolean(signatureRef.current) : false,
        notaryDate: printCopy || !includeSignature ? null : notary ? String(notary.date || "") : "",
        location: activeForm.location,
      });
      if (issues.length) {
        setPdfStatus(`Fix before sending (HPD rejects paperwork for this): ${issues.map((i, n) => `${n + 1}) ${i.message}`).join(" ")}`);
        return null;
      }

      // The template's opaque white field backgrounds hide printed form text and lines next to the fields.
      affidavitForm.getFields().forEach((field) => clearFieldBackground(affidavitForm, field.getName()));
      // A field left blank keeps the template's own white-box appearance, which flatten would paint
      // over the form's words ("date]", "name as:") and blank lines. Drop blank fields instead.
      affidavitForm.getFields().forEach((field) => {
        if (field instanceof PDFTextField && !(field.getText() || "").trim()) affidavitForm.removeField(field);
      });

      affidavitForm.updateFieldAppearances(affidavitBoldFont);
      affidavitForm.flatten();


      // Signer's signature above the page 2 "Signature" line. The notary block is left for the notary.
      if (includeSignatureImage && signatureRef.current) {
        const signatureImage = await affidavitDoc.embedPng(signatureBytes(await naturalSignature(signatureRef.current, `${form.jobId || selectedId || ""}|affidavit`)));
        // Above the "Signature" line (page 2); the earlier forms have it higher up the page.
        const box = legacyForm
          ? useWorkTemplate ? { x: 398, y: 570, width: 128, height: 30 } : { x: 362, y: 468, width: 150, height: 25 }
          : useWorkTemplate ? { x: 398, y: 262, width: 150, height: 28 } : { x: 362, y: 348, width: 160, height: 35 };
        // (17 Dec: the signature is trimmed to its ink now, so these heights are the ink's: never up into the words above.)
        // A little different on every job, like a real hand (owner, 10 Nov; lib/sign-jitter.ts).
        const jit = signJitter(form.jobId || selectedId || "", "affidavit");
        const scale = Math.min(box.width / signatureImage.width, box.height / signatureImage.height) * jit.scale;
        affidavitDoc.getPages()[1]?.drawImage(signatureImage, { x: box.x + jit.dx, y: box.y + jit.dy, width: signatureImage.width * scale * jit.stretch, height: signatureImage.height * scale, rotate: degrees(jit.rotate), xSkew: degrees(jit.skew), opacity: jit.ink });
      }

      // Notary's own in-person signature above the "Notary Public" line (email/Drive copy
      // only -- a print copy leaves this blank for wet ink), and the printed stamp text
      // centered below it, which is filled on BOTH copies since it's just typed info, not a
      // signature. The notary's name is not drawn next to "Notary Public" since it's already
      // the first line of the stamp.
      if (notary) {
        const box = legacyForm
          ? useWorkTemplate ? { x: 36, y: 461, width: 150, height: 28 } : { x: 36, y: 319, width: 150, height: 25 }
          : useWorkTemplate ? { x: 36, y: 148, width: 146, height: 28 } : { x: 36, y: 182, width: 153, height: 26 };
        // (17 Dec: on the No work form the notary sat 17 pt above its line, up in "Sworn to me this"; now on the line.)
        const page2 = affidavitDoc.getPages()[1];
        if (includeNotaryImage) {
          const notaryImage = await affidavitDoc.embedPng(signatureBytes(notary.signature));
          // The notary's hand is a little different on every job too (owner, 2 Dec: "look natural every time").
          const njit = signJitter(form.jobId || selectedId || "", "notary");
          const scale = Math.min(box.width / notaryImage.width, box.height / notaryImage.height) * njit.scale;
          page2?.drawImage(notaryImage, { x: box.x + njit.dx, y: box.y + njit.dy, width: notaryImage.width * scale * njit.stretch, height: notaryImage.height * scale, rotate: degrees(njit.rotate), xSkew: degrees(njit.skew), opacity: njit.ink });
        }

        const stampSize = 7;
        const stampWidths = NOTARY_STAMP_LINES.map((line) => affidavitBoldFont.widthOfTextAtSize(line, stampSize));
        const stampCenterX = box.x + Math.max(...stampWidths) / 2;
        // Just under "Notary Public".
        const stampTop = legacyForm ? (useWorkTemplate ? 417 : 277) : useWorkTemplate ? 104 : 142;
        NOTARY_STAMP_LINES.forEach((line, index) => {
          page2?.drawText(line, { x: stampCenterX - stampWidths[index] / 2, y: stampTop - index * 9, size: stampSize, font: affidavitBoldFont });
        });
      }

      // Flattened template widgets can leave dangling annotation references.
      for (const document of [affidavitDoc]) {
        for (const page of document.getPages()) {
          const annotations = page.node.Annots();
          if (!annotations) continue;
          for (let index = annotations.size() - 1; index >= 0; index -= 1) {
            if (!document.context.lookup(annotations.get(index))) annotations.remove(index);
          }
        }
      }

      // Invoice dates: work packages use the work dates; no-work packages use the attempt dates.
      const invoiceStart = useWorkTemplate ? workStart : noWorkStart;
      const invoiceComplete = useWorkTemplate ? workComplete : secondAttempt;

      const pdfDoc = await PDFDocument.create();
      const affidavitPages = await pdfDoc.copyPages(affidavitDoc, affidavitDoc.getPageIndices());
      affidavitPages.forEach((page) => pdfDoc.addPage(page));
      await drawInvoicePage(pdfDoc, {
        omo: invoiceValues["OMO"],
        invoiceNo: invoiceValues["INVOICE #"],
        invoiceDate: invoiceDate,
        taxId: invoiceValues["TAX ID"],
        trade: invoiceValues["TRADE"],
        borough: invoiceValues["Borough"],
        address: invoiceValues["Building Address"],
        location: invoiceValues["Apt #"],
        dateStarted: invoiceStart,
        dateCompleted: invoiceComplete,
        permitRequired: !invoiceChecks.has("PERMIT REQUIRED NO"),
        approvedChange: !invoiceChecks.has("APPROVED INCREASE DECREASE NO"),
        rcMini: !invoiceChecks.has("RC MINI NO"),
        description: invoiceValues["Work Description"],
        materials: Array.from({ length: 12 }, (_, index) => ({ name: invoiceValues[`M${index + 1}`] || "", qty: invoiceValues[`Q${index + 1}`] || "" })).filter((row) => row.name),
        bidAmount: invoiceValues["BID AMOUNT"],
        changeAmount: invoiceValues["INCREASE DECREASE AMOUNT"],
        totalCharge: invoiceValues["TOTAL CHARGE"],
        signerName: invoiceValues["NAME Please Print"],
        title: invoiceValues["TITLE"],
        signature: includeSignatureImage && signatureRef.current ? signatureBytes(await naturalSignature(signatureRef.current, `${form.jobId || selectedId || ""}|invoice`)) : undefined,
        signatureSeed: form.jobId || selectedId || "",
      });

      // Mark every page of the emailed/Drive copy as a reproduction, not the wet-ink original.
      if (!printCopy) {
        const watermarkFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
        pdfDoc.getPages().forEach((page) => drawCenteredWatermark(page, COPY_WATERMARK_TEXT, watermarkFont, 90, 45));
      }

      const bytes = await pdfDoc.save();
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const pdfBytes = new Uint8Array(buffer);
      const dataUrl = bytesToDataUrl(pdfBytes, "application/pdf");
      const fileName = printCopy
        ? `${safeFilename(jobId)}-${packageStatusSlug(activeOutcome)}-PRINT-COPY-unsigned-affidavit-invoice.pdf`
        : `${safeFilename(jobId)}-${packageStatusSlug(activeOutcome)}-affidavit-invoice.pdf`;

      // The print copy never replaces the signed package PDF saved on this device.
      if (!printCopy) try {
        await saveFieldPacket({
          jobId,
          fileName,
          mimeType: "application/pdf",
          dataUrl,
          size: bytes.byteLength,
          evidenceCount: 0,
          imageCount: 0,
          videoCount: 0,
          packetType: "affidavit_invoice_pdf",
          note: "Invoice/affidavit PDF saved on this device and included when you generate the complete package.",
        });
      } catch (error) {
        console.error(error);
      }

      if (downloadPdf) {
        const blob = new Blob([buffer], { type: "application/pdf" });
        const href = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = href;
        anchor.download = fileName;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(href);
      }

      if (markGenerated) {
        const archiveMessage = await markPackageGenerated(archiveJobId);
        setPdfStatus(`Invoice/affidavit PDF saved${downloadPdf ? " and downloaded" : ""}. ${archiveMessage}`);
      }

      return {
        jobId,
        fileName,
        bytes: pdfBytes,
        dataUrl,
        size: bytes.byteLength,
      };
    } catch (error) {
      console.error(error);
      setPdfStatus(error instanceof Error ? error.message : "Could not generate affidavit PDF.");
      return null;
    }
  }

  async function generateCompletePackage(includeMediaOverride = includePackageMedia, includeSignatureOverride = includePackageSignature, printCopy = false) {
    if (packageBusyRef.current) return;
    const activeOutcome = outcome;
    const activeJob = selectedJob;
    if (selectedId && !activeJob) {
      setPdfStatus("Still loading COA/ITB job data. Wait a moment, then generate the package.");
      return;
    }

    const includeSignature = includeSignatureOverride !== false;
    const activeFormBase = activeJob ? formWithLoadedJobData(form, activeJob, activeOutcome) : form;
    let activeForm = includeSignature ? activeFormBase : { ...activeFormBase, signer: "" };
    if (activeJob && activeForm !== form) setForm(activeForm);
    const jobId = activeForm.jobId || selectedId;
    if (!jobId) {
      setPdfStatus("Select a job before generating the package.");
      return;
    }
    if (activeOutcome === "pending") {
      setPdfStatus("Pick Work Completed or No Work Completed before generating this package.");
      return;
    }
    // Your signature and the notary go on by themselves (corrections too: a copy, not ink).
    if (includeSignature && (!printCopy || correction)) await ensureSignatures(activeForm, activeOutcome);
    if (includeSignature && !printCopy && !signatureRef.current) {
      setPdfStatus("Add your signature first (Your Signature card above). Email packages are always signed; use Print Copy to sign in ink.");
      return;
    }

    clearPackagePreview();
    setFullScreenPdfOpen(false);
    const includeMedia = Boolean(includeMediaOverride);
    const isWorkOutcome = activeOutcome === "work_completed" || activeOutcome === "partial_work_completed";
    const mediaOptionalForOutcome = isWorkOutcome || isNoWorkOutcome(activeOutcome);
    setIncludePackageMedia(includeMedia);
    setIncludePackageSignature(includeSignature);
    const allowPdfOnlyPackage = !includeMedia || mediaOptionalForOutcome;
    setPdfStatus(
      !includeMedia
        ? includeSignature
          ? "Generating affidavit and invoice only. No images or videos will be attached."
          : "Generating unsigned affidavit and invoice only. No images or videos will be attached."
        : mediaOptionalForOutcome
          ? includeSignature
            ? "Generating package. If no saved media exists, I will create the affidavit/invoice folder files."
            : "Generating unsigned package. Signer fields will stay blank in the affidavit/invoice PDF."
        : includeSignature
          ? "Generating package: affidavit, invoice, images, and videos..."
          : "Generating unsigned package: affidavit, invoice, images, and videos..."
    );

    try {
      packageBusyRef.current = true;
      setPackageBusy(true);
      const evidenceRows = includeMedia ? await listFieldEvidence(jobId) : [];
      if (!evidenceRows.length && !allowPdfOnlyPackage) {
        setPdfStatus("No saved images or videos were found for this OMO on this device. Capture evidence first, then Generate Package.");
        return;
      }

      // Videos already removed from this phone (the job was sent before): their originals are in
      // the job's Drive folder, so the email links to them instead of attaching them.
      const driveVideos = evidenceRows.filter((media) => media.mediaType === "video" && media.freedAt && media.driveFileId);
      const phoneRows = evidenceRows.filter((media) => !driveVideos.includes(media));
      const driveVideoLinks = driveVideos.map((media) => ({ name: media.name || "video", url: `https://drive.google.com/file/d/${encodeURIComponent(String(media.driveFileId))}/view` }));
      // 📄 Room by room, 👍 first; "Only 👍" (set in 👁 See on the job card) leaves out the rest of a room you picked from.
      const onlyGood = readOnlyGood(jobId);
      const ready = phoneRows.filter(mediaHasPackageBytes);
      const photoOrder = { before: readOrder(jobId, "before"), after: readOrder(jobId, "after") }; // 🔢 1 Dec: your numbers
      const best = bestPhotos(ready, readGood(jobId), onlyGood, photoOrder);
      packageLeftOutRef.current = ready.length - best.length;
      let includedMedia = await emailMediaCopies(best);
      const skippedMedia = phoneRows.filter((media) => !mediaHasPackageBytes(media));
      if (skippedMedia.length) {
        setPdfStatus(`${skippedMedia.length} saved media file(s) are missing their original bytes. Package stopped. Restore or re-upload these files before generating the complete package.`);
        return;
      }
      const skippedVideos = skippedMedia.filter((media) => media.mediaType === "video");
      if (skippedVideos.length && !allowPdfOnlyPackage) {
        setPdfStatus(
          `${skippedVideos.length} saved video(s) had no original video bytes in browser storage, so I stopped the package instead of sending it without video. Retake or re-upload the video from the job card, then Generate Package again.`
        );
        return;
      }
      if (!includedMedia.length && !driveVideos.length && !allowPdfOnlyPackage) {
        setPdfStatus("No package-ready image or video bytes were found for this OMO. Retake or upload evidence from the job card.");
        return;
      }

      if (formRef.current !== activeForm) {
        // Changed while it was building: use what's on screen now.
        const latest = activeJob ? formWithLoadedJobData(formRef.current, activeJob, activeOutcome) : formRef.current;
        activeForm = includeSignature ? latest : { ...latest, signer: "" };
      }
      const packageEventDate = fieldEventDateForPackage(activeJob, activeOutcome, includedMedia);
      const packageForm = formWithFieldEventDate(activeForm, activeOutcome, packageEventDate, activeJob);
      setForm(packageForm);
      // 3 Dec (owner, EQ30674): the photos print the same date as the affidavit (refused / no access tries /
      // done by others / work start and finish), even when the photo was taken on another day.
      const photoDays = {
        outcome: activeOutcome,
        firstAttempt: parseFormDate(packageForm.firstAttempt),
        secondAttempt: parseFormDate(packageForm.secondAttempt),
        workStart: parseFormDate(packageForm.workStart),
        workComplete: parseFormDate(packageForm.workComplete || packageForm.fieldDate),
      };
      const dateAsk = photoDateQuestion(includedMedia, photoDays);
      if (dateAsk) {
        const ask = { to: shortDay(dateAsk.to) };
        const choice = chosenPhotoDate(jobId, ask);
        if (!choice) {
          setPhotoDate({ jobId: jobId.toUpperCase(), from: shortDay(dateAsk.from), to: ask.to, count: dateAsk.count });
          setPdfStatus(`📅 First answer the photo date question: the photo says ${shortDay(dateAsk.from)}, the affidavit says ${ask.to}.`);
          window.setTimeout(() => document.querySelector('[data-hpd-smoke="paperwork-photo-date"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
          return;
        }
        if (choice === "match") {
          // His BEFORE photo on a No access / Refused / Done by others package is that outcome's photo: its title too.
          const LABEL: Record<string, string> = { no_access: "No Access Evidence", refused_access: "Refused Access Evidence", completed_by_others: "Completed By Others Evidence" };
          includedMedia = outcomeEvidence(includedMedia, activeOutcome).map((m) => (LABEL[m.kind] && m.evidenceLabel !== LABEL[m.kind] ? { ...m, evidenceLabel: LABEL[m.kind] } : m));
          includedMedia = await redatePhotoCopies(includedMedia, affidavitPhotoDays(includedMedia, photoDays));
        }
      }

      const pdf = await generateAffidavitPdf({
        downloadPdf: false,
        markGenerated: false,
        formOverride: packageForm,
        outcomeOverride: activeOutcome,
        includeSignature,
        signatureImage: !printCopy || Boolean(correction),
        notary: notaryRef.current,
        printCopy,
      });
      if (!pdf) return;
      // Fresh for every affidavit: never carry an approval into the next package.
      packageNotaryRef.current = notaryRef.current;
      lastIncludeMediaRef.current = includeMedia;
      rememberNotary(null);
      setNotaryKey((key) => key + 1);

      // Signed packages also get the unsigned print copy (sign and notarize in ink), built from
      // the same details so both can be checked together on the review screen.
      const unsignedPdf = includeSignature && !printCopy
        ? await generateAffidavitPdf({
            downloadPdf: false,
            markGenerated: false,
            formOverride: packageForm,
            outcomeOverride: activeOutcome,
            includeSignature: true,
            signatureImage: false,
            printCopy: true,
          })
        : null;

      const fitted: typeof includedMedia & { leftOut?: string[]; leftOutRows?: typeof includedMedia } = await fitEmailVideos(includedMedia, pdf.bytes.byteLength + 64_000 + includedMedia.length * 2048, setPdfStatus, undefined,
        async (row) => { const e = await getVideoEntry(row.id).catch(() => undefined); return Boolean(e?.uploadedAt && e.driveFileId); });
      includedMedia = fitted;
      // ER09330 (1 Dec): a video this phone could not shrink is left out of the email copy (still saved on the job card).
      // 2 Dec (owner, ER09330: "it's not letting me send the package, images etc"): a video left out of the email goes
      // in as its Google Drive link when the video backup already put it in Drive, so HPD still gets the video.
      let linked = 0;
      for (const row of fitted.leftOutRows || []) {
        const entry = await getVideoEntry(row.id).catch(() => undefined);
        let fileId = entry?.uploadedAt && entry.driveFileId ? String(entry.driveFileId) : "";
        // Not in Drive yet: put it there now (a few minutes at most), so the email can still carry the video's link.
        if (!fileId) {
          setPdfStatus(`☁️ Putting ${row.name || "the video"} in Google Drive so HPD gets its link... Keep this screen open.`);
          fileId = await backupVideoNow(row.id).catch(() => "");
        }
        if (fileId && !driveVideoLinks.some((v) => v.url.includes(fileId))) {
          driveVideoLinks.push({ name: row.name || "video", url: `https://drive.google.com/file/d/${encodeURIComponent(fileId)}/view` });
          linked += 1;
        }
      }
      const linkedNote = linked ? ` 🔗 ${linked === fitted.leftOut?.length ? "It goes" : `${linked} go`} in the email as a Google Drive link instead, so HPD still sees the video.` : "";
      const leftOutNote = (fitted.leftOut?.length ? ` 🎥 ${fitted.leftOut.length} video${fitted.leftOut.length === 1 ? " was" : "s were"} too big for the email and stay${fitted.leftOut.length === 1 ? "s" : ""} saved on the job card (${fitted.leftOut.join(", ")}).` : "") + linkedNote;

      const imageMedia = includedMedia.filter((media) => media.mediaType === "image");
      const videoMedia = includedMedia.filter((media) => media.mediaType === "video");
      const folderName = packageFolderName(packageForm, pdf.jobId, activeOutcome);
      const zipFileName = packageZipFileName(packageForm, pdf.jobId, activeOutcome);
      const statusLabel = packageStatusLabel(activeOutcome);
      const applicationFileName = `${folderName}_application-files`;
      const videoPackageFileName = videoMedia.length ? `${folderName}_video-files` : "";

      const pdfEntry: PackageFileEntry = {
        path: `invoice-affidavit-package/${safeAttachmentName(pdf.fileName, "invoice-affidavit.pdf")}`,
        bytes: pdf.bytes,
        mimeType: "application/pdf",
        label: "Invoice / Affidavit PDF",
        section: "pdf",
      };

      const manifestEntry: PackageFileEntry = {
        path: "PACKAGE-MANIFEST.txt",
        bytes: zipTextBytes(packageManifestText(pdf.jobId, pdf, includedMedia, skippedMedia, driveVideoLinks)),
        mimeType: "text/plain",
        label: "Package manifest",
        section: "manifest",
      };

      const mediaEntries: PackageFileEntry[] = includedMedia.map((media, index) => ({
        path: fullPackageMediaPath(pdf.jobId, media, index, packageStatusSlug(activeOutcome)),
        bytes: dataUrlToBytes(media.dataUrl),
        mimeType: media.type || (media.mediaType === "video" ? "video/mp4" : "image/jpeg"),
        label: media.evidenceLabel || (media.mediaType === "video" ? "Video evidence" : "Image evidence"),
        section: media.mediaType === "video" ? "video" : "image",
      }));

      const applicationManifestEntry: PackageFileEntry = {
        path: "PACKAGE-MANIFEST.txt",
        bytes: zipTextBytes(packageManifestText(pdf.jobId, pdf, imageMedia, skippedMedia.filter((media) => media.mediaType !== "video"))),
        mimeType: "text/plain",
        label: "Application manifest",
        section: "manifest",
      };

      const videoManifestEntry: PackageFileEntry | null = videoMedia.length
        ? {
            path: "VIDEO-MANIFEST.txt",
            bytes: zipTextBytes(videoPackageManifestText(pdf.jobId, videoMedia)),
            mimeType: "text/plain",
            label: "Video manifest",
            section: "manifest",
          }
        : null;

      // Internal proof of every trip, arrival and try (times and GPS): Drive folder only, never emailed.
      const buildingLat = Number(activeJob?.Latitude ?? activeJob?.latitude);
      const buildingLng = Number(activeJob?.Longitude ?? activeJob?.longitude);
      const visitRecordEntry: PackageFileEntry | null = activeJob
        ? {
            path: "VISIT-RECORD.txt",
            bytes: zipTextBytes(visitRecordText(
              { jobId: pdf.jobId, address: [packageForm.address, packageForm.location].filter(Boolean).join(", ") },
              activeJob,
              evidenceRows,
              Number.isFinite(buildingLat) && Number.isFinite(buildingLng) && buildingLat && buildingLng ? { lat: buildingLat, lng: buildingLng } : null,
            )),
            mimeType: "text/plain",
            label: "Visit record (internal)",
            section: "record",
          }
        : null;
      // 🖼 1 Dec idea 4: one extra PDF with each room's best Before and After side by side (👍 first), so HPD sees the fix
      // at a glance. Small copies of the photos; left out when the email would get too big.
      let pairsEntry: PackageFileEntry | null = null;
      let skipLines: CantDoLine[] = [];
      try {
        // 📷 16 Dec plan: plus one page per 🚫 Can't do place with its proof photo, the place and the reason.
        const skips = /work_completed/.test(activeOutcome)
          ? await cantDoSkips(jobId, [packageForm.partialReason, packageForm.partialWorkDone, packageForm.notes, ...loadJobNotes(jobId).map((n) => String(n.text || ""))])
          : {};
        const cantDo = cantDoPhotos(includedMedia, skips, readGood(jobId), photoOrder);
        skipLines = cantDoLines(includedMedia, skips, cantDo);
        const pairBytes = await beforeAfterPdf(beforeAfterPairs(includedMedia, readGood(jobId), 8, photoOrder), { jobId: pdf.jobId, address: [packageForm.address, packageForm.borough].filter(Boolean).join(", ") }, (d) => compactImageDataUrl(d, 1100, 0.66), cantDo);
        if (pairBytes && pairBytes.byteLength < 2_500_000) pairsEntry = { path: `BEFORE-AFTER-${pdf.jobId}.pdf`, bytes: pairBytes, mimeType: "application/pdf", label: cantDo.length ? `Before and after side by side + ${cantDo.length} Can't do proof photo${cantDo.length === 1 ? "" : "s"}` : "Before and after side by side", section: "pairs" };
      } catch { /* the single photos are still in the package */ }
      if (pairsEntry && packageEntriesSize([pdfEntry, manifestEntry, ...mediaEntries, pairsEntry]) > 17_500_000) pairsEntry = null;
      const folderEntries: PackageFileEntry[] = [pdfEntry, ...(pairsEntry ? [pairsEntry] : []), manifestEntry, ...(visitRecordEntry ? [visitRecordEntry] : []), ...mediaEntries];
      const applicationEntries: PackageFileEntry[] = [
        pdfEntry,
        ...(pairsEntry ? [pairsEntry] : []),
        applicationManifestEntry,
        ...mediaEntries.filter((entry) => entry.section === "image"),
      ];
      const videoEntries: PackageFileEntry[] = videoManifestEntry
        ? [videoManifestEntry, ...mediaEntries.filter((entry) => entry.section === "video")]
        : [];

      const zipBytes = buildStoredZip(folderEntries.map((entry) => ({
        path: `${folderName}/${entry.path}`,
        bytes: entry.bytes,
      })));
      assertEmailPackageSize(zipBytes.byteLength);
      await saveFieldPacket({
        jobId: pdf.jobId,
        fileName: zipFileName,
        mimeType: "application/zip",
        dataUrl: bytesToDataUrl(zipBytes, "application/zip"),
        size: zipBytes.byteLength,
        evidenceCount: includedMedia.length,
        imageCount: imageMedia.length,
        videoCount: videoMedia.length,
        packetType: "full_evidence_zip",
        note: "Email copy under 18 MB ZIP budget; media compressed when needed, originals retained separately. Review labels, video/audio and paperwork before forwarding to HPD.",
      });
      const zipUrl = bytesToObjectUrl(zipBytes, "application/zip");
      const pdfUrl = bytesToObjectUrl(pdf.bytes, "application/pdf");
      const pdfPreview = await renderPdfFirstPageImage(pdf.bytes);
      const unsignedPreview = unsignedPdf ? await renderPdfFirstPageImage(unsignedPdf.bytes) : null;
      const imageCount = imageMedia.length;
      const videoCount = videoMedia.length;
      const beforeCount = includedMedia.filter((media) => media.kind === "before").length;
      const afterCount = includedMedia.filter((media) => media.kind === "after").length;
      const folderLinks = folderEntries.map((entry) => packageEntryToDownloadLink(entry, folderName));
      // The share sheet can go to email, so the internal visit record stays out of it.
      const completeShareFiles = folderEntries.filter((entry) => entry.section !== "record").map((entry) => packageEntryToFile(entry, folderName));
      const applicationShareFiles = applicationEntries.map((entry) => packageEntryToFile(entry, folderName));
      const videoFiles = videoEntries.map((entry) => packageEntryToFile(entry, folderName));
      const videoNames = videoFiles.map((file) => file.name);
      const videoLinks = videoFiles.map((file) => ({
        name: file.name,
        size: file.size,
        url: URL.createObjectURL(file),
      }));
      const folderSize = packageEntriesSize(folderEntries);
      const applicationSize = packageEntriesSize(applicationEntries);
      const videoPackageSize = packageEntriesSize(videoEntries);
      const note = includedMedia.length
        ? videoCount
          ? "Regular folder package is ready with the affidavit/invoice PDF, labeled images, labeled videos, and manifest."
          : "Regular folder package is ready with the affidavit/invoice PDF and labeled images. No videos were found for this OMO."
        : includeSignature
          ? "PDF-only folder package is ready. No images or videos were attached."
          : "Unsigned PDF-only folder package is ready. No images or videos were attached.";

      const preview: CompletePackagePreview = {
        jobId: pdf.jobId,
        cantDoLines: skipLines,
        folderName,
        folderSize,
        folderFileCount: folderEntries.length,
        folderLinks,
        zipFileName,
        zipSize: zipBytes.byteLength,
        zipUrl,
        completeFileName: folderName,
        completeSize: folderSize,
        applicationFileName,
        applicationSize,
        applicationMediaCount: imageMedia.length,
        imageCount,
        videoCount,
        beforeCount,
        afterCount,
        pdfFileName: pdf.fileName,
        pdfSize: pdf.size,
        pdfUrl,
        pdfPreviewImageUrl: pdfPreview.imageUrl,
        pdfPreviewImageUrls: pdfPreview.imageUrls?.length ? pdfPreview.imageUrls : pdfPreview.imageUrl ? [pdfPreview.imageUrl] : [],
        pdfPreviewPageCount: pdfPreview.pageCount,
        pdfPreviewError: pdfPreview.error,
        videoPackageFileName,
        videoPackageSize,
        videoNames,
        videoLinks,
        skippedMediaCount: skippedMedia.length,
        note,
        printCopy,
        unsigned: unsignedPdf
          ? {
              fileName: unsignedPdf.fileName,
              size: unsignedPdf.size,
              url: bytesToObjectUrl(unsignedPdf.bytes, "application/pdf"),
              imageUrls: unsignedPreview?.imageUrls?.length ? unsignedPreview.imageUrls : unsignedPreview?.imageUrl ? [unsignedPreview.imageUrl] : [],
            }
          : undefined,
      };

      pendingCompletePackageRef.current = {
        ...preview,
        driveVideoLinks,
        folderEntries,
        applicationEntries,
        videoEntries,
        zipBytes,
        completeShareFiles,
        applicationShareFiles,
        videoShareFiles: videoFiles,
        unsignedBytes: unsignedPdf?.bytes,
      };
      const packageVideos = folderEntries.filter((entry) => entry.section === "video");
      const savedVideos = includeMedia
        ? evidenceRows.filter((media) => media.mediaType === "video").length
        : (await listFieldEvidence(jobId).catch(() => [])).filter((media) => media.mediaType === "video").length;
      setPackageContents({
        photos: folderEntries.filter((entry) => entry.section === "image" && /^images\/(before|after)\//.test(entry.path)).length,
        videos: packageVideos.length,
        videoBytes: packageVideos.reduce((sum, entry) => sum + entry.bytes.byteLength, 0),
        savedVideos,
        beforePhotos: folderEntries.filter((entry) => entry.section === "image" && entry.path.startsWith("images/before/")).length,
        beforeVideos: packageVideos.filter((entry) => entry.path.startsWith("videos/before/")).length,
        beforeVideoBytes: packageVideos.filter((entry) => entry.path.startsWith("videos/before/")).reduce((sum, entry) => sum + entry.bytes.byteLength, 0),
      });
      setPackagePreview(preview);
      setPackagePreviewOpen(true);
      const archiveMessage = await markPackageGenerated(pdf.jobId);
      setPdfStatus(`${includedMedia.length ? "Folder Package Created" : "PDF-only Folder Created"} for ${statusLabel}. Review the PDF, then save/share the folder files or optional ZIP. ${archiveMessage}${leftOutNote}`);
    } catch (error) {
      console.error(error);
      setPdfStatus(error instanceof Error ? error.message : "Could not generate complete package.");
    } finally {
      packageBusyRef.current = false;
      setPackageBusy(false);
    }
  }

  function canSharePackageFiles(files: File[]) {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
    if (!navigator.canShare) return true;
    try {
      return navigator.canShare({ files });
    } catch (error) {
      console.error(error);
      return false;
    }
  }

  function showPackageShareFallback(message: string) {
    const pending = pendingCompletePackageRef.current;
    setPackagePreviewOpen(true);
    setPdfStatus(
      `${message} Preview is open with Save Folder, Share Files, and Download Files buttons.`
    );
  }

  async function sharePackageFiles(files: File[], title: string, text: string, successMessage: string) {
    const canShareFiles = canSharePackageFiles(files);

    if (!canShareFiles) {
      const canShareSeparately = files.length > 1 && files.some((file) => canSharePackageFiles([file]));
      showPackageShareFallback(
        canShareSeparately
          ? "Android cannot send all attachments in one share sheet. Send Application Files and Video Files one at a time from Preview."
          : "Android blocked direct sending."
      );
      return;
    }

    try {
      await navigator.share({ title, text, files });
      setPdfStatus(successMessage);
    } catch (error) {
      console.error(error);
      showPackageShareFallback("Send was cancelled or blocked.");
    }
  }

  async function shareAndroidEvidenceFiles(
    files: File[],
    title: string,
    text: string,
    successMessage: string,
    emptyMessage: string
  ) {
    if (!files.length) {
      setPdfStatus(emptyMessage);
      return;
    }

    await sharePackageFiles(files, title, text, successMessage);
  }

  async function sendZipPackage() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then send the ZIP.");
      return;
    }

    const zipFile = bytesToFile(pending.zipBytes, pending.zipFileName, "application/zip");
    const fileToShare = canSharePackageFiles([zipFile])
      ? zipFile
      : bytesToFile(pending.zipBytes, pending.zipFileName, "application/octet-stream");

    if (!canSharePackageFiles([fileToShare])) {
      showPackageShareFallback("This device blocked ZIP sharing.");
      return;
    }

    try {
      await navigator.share({
        title: `${pending.jobId} HPD optional ZIP`,
        text: `Optional ZIP for ${pending.jobId}. File name includes status: ${pending.zipFileName}.`,
        files: [fileToShare],
      });
      setPdfStatus(`Optional ZIP opened in share sheet: ${pending.zipFileName}`);
    } catch (error) {
      console.error(error);
      showPackageShareFallback("ZIP send was cancelled or blocked.");
    }
  }

  async function saveCompletePackageFolder() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then save the folder.");
      return;
    }

    try {
      await saveEntriesAsRegularFolder(pending.folderName, pending.folderEntries);
      setPdfStatus(`Saved regular folder: ${pending.folderName}`);
    } catch (error) {
      console.error(error);
      setPackagePreviewOpen(true);
      setPdfStatus(error instanceof Error ? error.message : "Could not save the regular folder. Use Download Files.");
    }
  }

  // Shared by the first send and "Send email again" so both emails match.
  function packageEmailParts(pending: PendingCompletePackage) {
    const statusLabel = packageStatusLabel(outcome);
    const address = [form.address, form.location, form.borough].filter(Boolean).join(", ");
    const filing = driveFiling(form, pending.jobId, outcome);
    // Drive gets every file, neatly named; photos go into Before / After / Other photos folders.
    const counters: Record<string, number> = {};
    const files: DeliveryFile[] = pending.folderEntries.map((entry) => {
      const original = entry.path.split("/").pop() || entry.path;
      if (entry.section === "pdf") return { name: `SIGNED - ${pending.jobId} - ${statusLabel}.pdf`, mimeType: entry.mimeType, bytes: entry.bytes };
      if (entry.section === "manifest") return { name: "Package contents.txt", mimeType: entry.mimeType, bytes: entry.bytes };
      if (entry.section === "record") return { name: `Visit record - ${pending.jobId}.txt`, mimeType: entry.mimeType, bytes: entry.bytes };
      if (entry.section === "pairs") return { name: `BEFORE AND AFTER - ${pending.jobId}.pdf`, mimeType: entry.mimeType, bytes: entry.bytes, subfolder: "Before and after" };
      const stage = /^(images|videos)\/before\//.test(entry.path) ? "before" : /^(images|videos)\/after\//.test(entry.path) ? "after" : "other";
      const kind = `${stage}${entry.section === "video" ? "-video" : ""}` as "before" | "after" | "other" | "before-video" | "after-video" | "other-video";
      counters[kind] = (counters[kind] || 0) + 1;
      const extension = original.includes(".") ? original.slice(original.lastIndexOf(".")) : "";
      const label = { before: "BEFORE", after: "AFTER", other: "PHOTO", "before-video": "BEFORE VIDEO", "after-video": "AFTER VIDEO", "other-video": "VIDEO" }[kind];
      const subfolder = { before: "Before photos", after: "After photos", other: "Other photos", "before-video": "Before videos", "after-video": "After videos", "other-video": "Videos" }[kind];
      // A video must travel as video/*, even when the phone gave no file type, or the email skips it.
      const lowerExt = extension.toLowerCase();
      const mimeType = entry.section === "video" && !entry.mimeType.startsWith("video/")
        ? lowerExt === ".mov" ? "video/quicktime" : lowerExt === ".webm" ? "video/webm" : "video/mp4"
        : entry.mimeType;
      return { name: `${label}-${String(counters[kind]).padStart(2, "0")} - ${pending.jobId}${extension || (entry.section === "video" ? ".mp4" : "")}`, mimeType, bytes: entry.bytes, subfolder };
    });
    // The email carries the signed PDF, the before/after photos and every video.
    // "After only" leaves the before photos/videos out of the email; Drive still gets them.
    const isBefore = (file: DeliveryFile) => file.subfolder === "Before photos" || file.subfolder === "Before videos";
    const emailFiles = files.filter((file) => file.mimeType === "application/pdf" || file.subfolder === "Before photos" || file.subfolder === "After photos" || file.mimeType.startsWith("video/"))
      .filter((file) => emailBeforeMedia || (!isBefore(file) && file.subfolder !== "Before and after"));
    return {
      folderName: filing.folderName,
      folderPath: filing.path,
      files,
      // The SIGNED email: the signed PDF and the before/after photos only.
      emailFiles,
      emailSubject: `${isTestJob(pending.jobId) ? "TEST - " : ""}SIGNED - ${pending.jobId} - ${statusLabel} - ${form.address || "HPD package"}`,
      // This is the email that gets forwarded, so it carries no Drive folder link; only a video or
      // photo too big to attach gets its own link.
      emailText: (_folderLink: string, _attachedPhotos: boolean, summary: EmailAttachmentSummary) => [
        "SIGNED COPY - signed by the principal and the notary. This is the copy to forward.",
        "",
        `HPD package: ${pending.jobId}`,
        `Outcome: ${statusLabel}`,
        `Address: ${address || "not listed"}`,
        `Total charge: ${form.amount || "$0.00"}`,
        "",
        `Attached: signed affidavit/invoice PDF${summary.photos ? `, ${summary.photos} before/after photo(s)` : ""}${summary.videos ? `, ${summary.videos} video(s)` : ""}.`,
        ...(summary.linked.length ? ["", "Too large to attach (open with the link):", ...summary.linked.map((file) => `- ${file.name}: ${file.url || "saved in the package folder"}`)] : []),
        ...(pending.driveVideoLinks?.length ? ["", "Videos (in Google Drive, open with the link):", ...pending.driveVideoLinks.map((file) => `- ${file.name}: ${file.url}`)] : []),
      ].filter((line, index, lines) => line || lines[index - 1]).join("\n"),
    };
  }

  // "Signed copy emailed to x: PDF, 4 photos, 2 videos" -- says exactly what went, and what didn't.
  function emailedMessage(to: string[], summary?: EmailAttachmentSummary) {
    if (!summary) return `Signed copy emailed to ${to.join(", ")}`;
    const parts = ["signed PDF", summary.photos ? `${summary.photos} photo(s)` : "", summary.videos ? `${summary.videos} video(s)` : ""].filter(Boolean);
    const linked = summary.linked.length ? ` ${summary.linked.length} file(s) too big to attach were sent as links: ${summary.linked.map((file) => file.name).join(", ")}.` : "";
    return `Signed copy emailed to ${to.join(", ")}: ${parts.join(", ")}.${linked}`;
  }

  function unsignedFile(pending: PendingCompletePackage) {
    return pending.unsigned && pending.unsignedBytes ? { fileName: pending.unsigned.fileName, bytes: pending.unsignedBytes } : null;
  }

  // Resend only the email(s) that didn't go (Drive already has the package), e.g. after reconnecting Google.
  async function retryPackageEmail() {
    const pending = pendingCompletePackageRef.current;
    const folderLink = delivery?.folderLink;
    if (!pending || !folderLink || packageBusyRef.current) return;
    packageBusyRef.current = true;
    setPackageBusy(true);
    setDelivery((current) => current && { ...current, working: true, message: "Sending email...", error: "" });
    try {
      setGoogle(await googleStatus());
      const result = await sendPackageEmail({ ...packageEmailParts(pending), folderLink, fileLinks: deliveredFileLinksRef.current });
      if (result.emailed) await markPackageGenerated(pending.jobId, true, { driveLink: folderLink, emailed: true, emailTo: result.emailTo, receipt: result.emailReceipt });
      setDelivery({ working: false, folderLink, emailed: result.emailed, message: result.emailed ? emailedMessage(result.emailTo, result.emailSummary) : "", error: result.emailError });
    } catch (error) {
      setDelivery({ working: false, folderLink, emailed: false, message: "", error: error instanceof Error ? error.message : "The email could not be sent." });
    } finally {
      packageBusyRef.current = false;
      setPackageBusy(false);
    }
  }

  // Approve & Save: with Google connected, save the whole package to Drive and email the PDF and
  // photos, then record the approval. Without it, fall back to saving/sharing the files on the device.
  async function approveAndSavePackage() {
    const pending = pendingCompletePackageRef.current;
    if (!pending || packageBusyRef.current) return;
    const status = google || (await googleStatus());
    if (!status.connected) {
      if (canSaveRegularFolder()) await saveCompletePackageFolder();
      else await sendCompletePackage();
      if (packageApproved) return;
      setPackageBusy(true);
      try {
        setPdfStatus(`Approved. ${await markPackageGenerated(pending.jobId, true)}`);
        setPackageApproved(true);
      } catch (error) {
        setPdfStatus(error instanceof Error ? error.message : "Approval could not be saved.");
      } finally {
        setPackageBusy(false);
      }
      return;
    }

    packageBusyRef.current = true;
    setPackageBusy(true);
    setDelivery({ working: true, message: "Making the unsigned print copy...", folderLink: "", emailed: false, error: "" });
    try {
      // The unsigned print copy is saved to the same Drive folder only -- never emailed. It was made
      // with the package and shown on the review screen; rebuild only if it's missing.
      const printCopy = unsignedFile(pending)
        || await generateAffidavitPdf({
            downloadPdf: false,
            markGenerated: false,
            formOverride: form,
            outcomeOverride: outcome,
            includeSignature: true,
            signatureImage: false,
            printCopy: true,
          });
      const result = await deliverPackage({
        ...packageEmailParts(pending),
        driveOnlyFiles: printCopy ? [{ name: `NOT SIGNED - print copy - ${pending.jobId} - ${packageStatusLabel(outcome)}.pdf`, mimeType: "application/pdf", bytes: printCopy.bytes }] : [],
        sendEmail: true,
        onProgress: (message) => setDelivery((current) => ({ ...(current || { folderLink: "", emailed: false, error: "" }), working: true, message })),
      });
      deliveredFileLinksRef.current = result.fileLinks || {};
      const archive = await markPackageGenerated(pending.jobId, true, { driveLink: result.folderLink, emailed: result.emailed, emailTo: result.emailTo, receipt: result.emailReceipt });
      // The job is safe in Drive and emailed: free the phone's copies of its videos now.
      if (result.emailed) window.dispatchEvent(new Event("hpd-package-sent"));
      setPackageApproved(true);
      setDelivery({
        working: false,
        message: result.emailed ? emailedMessage(result.emailTo, result.emailSummary) : "",
        folderLink: result.folderLink,
        emailed: result.emailed,
        error: result.emailError,
      });
      setPdfStatus(`Approved. Saved ${result.uploaded} file(s) to Google Drive (signed, unsigned print copy and photos)${result.emailed ? " and emailed the SIGNED copy" : ""}. ${archive}`);
    } catch (error) {
      setDelivery({ working: false, message: "", folderLink: "", emailed: false, error: error instanceof Error ? error.message : "Google Drive save failed." });
      setPdfStatus("Not approved yet: the package could not be saved to Google Drive. It is still on this device; try again.");
    } finally {
      packageBusyRef.current = false;
      setPackageBusy(false);
    }
  }

  function downloadPackageEntries(entries: PackageFileEntry[], folderName: string, message: string) {
    if (!entries.length || typeof document === "undefined") {
      setPdfStatus("No package files are ready. Generate Package again.");
      return;
    }

    entries.forEach((entry, index) => {
      window.setTimeout(() => {
        const url = bytesToObjectUrl(entry.bytes, entry.mimeType);
        const link = document.createElement("a");
        link.href = url;
        link.download = packageFlatFileName(`${folderName}/${entry.path}`);
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      }, index * 250);
    });

    setPdfStatus(message);
  }

  function downloadCompletePackageFiles() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then download the files.");
      return;
    }

    downloadPackageEntries(
      pending.folderEntries,
      pending.folderName,
      `Downloading ${pending.folderEntries.length} regular package file(s): PDF, manifest, images, and videos.`
    );
  }

  async function sendCompletePackage() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then send.");
      return;
    }

    await sharePackageFiles(
      pending.completeShareFiles,
      `${pending.jobId} HPD package files`,
      `HPD package files for ${pending.jobId}: affidavit/invoice PDF, images, videos, and manifests.`,
      `Regular package files opened in share sheet: ${pending.folderFileCount} file(s).`
    );
  }

  async function sendApplicationPackage() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then send.");
      return;
    }

    await sharePackageFiles(
      pending.applicationShareFiles,
      `${pending.jobId} HPD application package`,
      `HPD application files for ${pending.jobId}: affidavit/invoice PDF plus images.`,
      `Application files opened in share sheet: ${pending.applicationShareFiles.length} file(s).`
    );
  }

  async function sendVideoPackage() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then send.");
      return;
    }
    if (!pending.videoShareFiles.length) {
      setPdfStatus("No video files were generated for this OMO.");
      return;
    }

    await sharePackageFiles(
      pending.videoShareFiles,
      `${pending.jobId} HPD video files`,
      `HPD video files for ${pending.jobId}: ${pending.videoCount} video(s).`,
      `Video files opened in share sheet: ${pending.videoShareFiles.length} file(s).`
    );
  }

  async function sendEvidenceFilesBackup() {
    const pending = pendingCompletePackageRef.current;
    if (!pending) {
      setPdfStatus("Generate Package first, review it, then send.");
      return;
    }

    await shareAndroidEvidenceFiles(
      [...pending.applicationShareFiles, ...pending.videoShareFiles],
      `${pending.jobId} HPD evidence files`,
      `Backup evidence files for ${pending.jobId}: affidavit/invoice PDF, images, and ${pending.videoCount} video(s).`,
      `Backup files opened in share sheet: PDF, ${pending.imageCount} image(s), and ${pending.videoCount} video(s).`,
      "No application or video files were generated. Generate Package again."
    );
  }

  const packageTone = outcome === "work_completed" || outcome === "partial_work_completed" ? "work" : outcome === "pending" ? "pending" : "no-work";

  return (
    <main className="hpd-paperwork-shell">
      <style jsx global>{`
        html,
        body {
          margin: 0;
          background: #07111f;
          color: #f8fbff;
          font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        }

        * {
          box-sizing: border-box;
        }

        a {
          color: inherit;
          text-decoration: none;
        }

        .hpd-paperwork-shell {
          min-height: 100dvh;
          padding: max(16px, env(safe-area-inset-top)) 16px max(28px, env(safe-area-inset-bottom));
          background:
            linear-gradient(180deg, rgba(7, 17, 31, 0.98), rgba(5, 9, 20, 1)),
            #07111f;
        }

        .paperwork-wrap {
          max-width: 1120px;
          margin: 0 auto;
          display: grid;
          grid-template-columns: minmax(300px, 0.88fr) minmax(0, 1.12fr);
          gap: 14px;
        }

        .paperwork-top {
          grid-column: 1 / -1;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }

        .paperwork-top h1 {
          margin: 8px 0 4px;
          font-size: clamp(34px, 8vw, 58px);
          line-height: 1;
          letter-spacing: 0;
        }

        .paperwork-top p,
        .paperwork-card p,
        .paperwork-field span,
        .preview-muted {
          color: #aebbd0;
        }

        .paperwork-nav {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 8px;
        }

        .paperwork-nav a,
        .paperwork-print,
        .paperwork-secondary {
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.08);
          border-radius: 10px;
          padding: 10px 12px;
          color: #f8fbff;
          font-weight: 850;
          cursor: pointer;
        }

        .paperwork-print {
          background: #53e69c;
          color: #03120b;
          border-color: transparent;
        }

        .paperwork-generate-choice button:disabled {
          cursor: wait;
          opacity: 0.58;
          filter: saturate(0.65);
        }

        .paperwork-package-review {
          display: grid;
          gap: 14px;
          border: 1px solid rgba(148, 163, 184, 0.24);
          background:
            linear-gradient(180deg, rgba(15, 23, 42, 0.98), rgba(8, 13, 24, 0.98)),
            #0f172a;
          border-radius: 8px;
          padding: 14px;
          box-shadow: 0 18px 42px rgba(0, 0, 0, 0.24);
        }

        .paperwork-package-review h3,
        .paperwork-package-review p {
          margin: 0;
        }

      .paperwork-package-review p {
        color: #cfe7da;
        line-height: 1.35;
      }

        .package-review-strip {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }

        .package-review-strip span {
          display: grid;
          gap: 3px;
          border: 1px solid rgba(125, 211, 252, 0.22);
          background: rgba(224, 242, 254, 0.07);
          border-radius: 8px;
          padding: 10px;
        }

        .package-review-strip b {
          color: #93c5fd;
          font-size: 10px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .package-review-strip strong {
          color: #ffffff;
          font-size: 13px;
          line-height: 1.15;
        }

      .package-created-head {
        display: flex;
          align-items: start;
          justify-content: space-between;
          gap: 12px;
        }

        .package-created-head span {
          flex: 0 0 auto;
          border-radius: 999px;
          background: #e0f2fe;
          color: #03120b;
          padding: 7px 10px;
          font-size: 12px;
          font-weight: 950;
        }

        .package-created-head .package-kicker {
          display: inline-flex;
          width: fit-content;
          margin-bottom: 5px;
          border-radius: 999px;
          background: rgba(83, 230, 156, 0.15);
          color: #8ff0bf;
          padding: 5px 8px;
          text-transform: uppercase;
          letter-spacing: 0;
        }

        .package-created-head h3 {
          font-size: 24px;
          line-height: 1.05;
        }

        .package-review-grid {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 8px;
        }

        .package-review-grid span {
          display: grid;
          gap: 4px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.08);
          border-radius: 8px;
          padding: 10px;
          color: #aebbd0;
          font-size: 11px;
          font-weight: 850;
        }

        .package-review-grid strong {
          color: #ffffff;
          font-size: 18px;
        }

        .package-review-actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
        }

        .package-main-actions {
          grid-template-columns: 1fr;
        }

        .package-delivery-actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          border: 1px solid rgba(83, 230, 156, 0.22);
          background: rgba(83, 230, 156, 0.08);
          border-radius: 8px;
          padding: 10px;
        }

        .package-delivery-actions button,
        .package-delivery-actions a {
          min-height: 44px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 8px;
          border: 1px solid rgba(83, 230, 156, 0.38);
          background: rgba(15, 23, 42, 0.78);
          color: #dfffea;
          padding: 0 10px;
          text-align: center;
          text-decoration: none;
          font-size: 12px;
          font-weight: 950;
          line-height: 1.2;
          cursor: pointer;
        }

        .package-delivery-actions button:first-child {
          background: #53e69c;
          color: #03120b;
          border-color: transparent;
        }

        .package-delivery-actions .package-backup-send {
          background: rgba(224, 242, 254, 0.08);
          color: #bfdbfe;
          border-color: rgba(147, 197, 253, 0.32);
        }

        .package-preview-panel {
          display: grid;
          gap: 12px;
        }

        .package-pdf-preview-card {
          display: grid;
          gap: 10px;
          border: 1px solid rgba(83, 230, 156, 0.28);
          border-radius: 8px;
          background:
            linear-gradient(135deg, rgba(83, 230, 156, 0.10), rgba(125, 211, 252, 0.08)),
            rgba(2, 6, 23, 0.72);
          padding: 12px;
        }

        .package-pdf-preview-head {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 10px;
          align-items: center;
        }

        .package-pdf-preview-head span {
          display: block;
          color: #53e69c;
          font-size: 11px;
          font-weight: 950;
          letter-spacing: 0;
          text-transform: uppercase;
        }

        .package-pdf-preview-head strong {
          display: block;
          margin-top: 3px;
          color: #ffffff;
          font-size: 14px;
          line-height: 1.25;
          overflow-wrap: anywhere;
        }

        .package-pdf-preview-head small {
          display: block;
          margin-top: 3px;
          color: #cbd5e1;
          line-height: 1.35;
        }

        .package-pdf-preview-head a,
        .package-pdf-preview-head button,
        .package-pdf-actions a,
        .package-pdf-actions button {
          min-height: 42px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 8px;
          border: 1px solid rgba(125, 211, 252, 0.38);
          background: rgba(224, 242, 254, 0.10);
          color: #e0f2fe;
          padding: 0 12px;
          text-decoration: none;
          font-size: 12px;
          font-weight: 950;
          text-align: center;
          font-family: inherit;
          cursor: pointer;
        }

        .package-pdf-frame {
          width: 100%;
          min-height: 520px;
          border: 1px solid rgba(226, 232, 240, 0.20);
          border-radius: 8px;
          background: #ffffff;
          overflow: hidden;
        }

        .package-pdf-frame iframe {
          width: 100%;
          min-height: 520px;
          border: 0;
        }

        .package-pdf-fallback-card,
        .fullscreen-pdf-fallback {
          display: grid;
          gap: 10px;
          align-content: center;
          justify-items: center;
          min-height: 320px;
          border: 1px solid rgba(226, 232, 240, 0.20);
          border-radius: 8px;
          background: linear-gradient(135deg, rgba(15, 23, 42, 0.90), rgba(8, 47, 73, 0.72));
          color: #f8fbff;
          text-align: center;
          padding: 22px;
        }

        .package-pdf-fallback-card strong,
        .fullscreen-pdf-fallback strong {
          font-size: 16px;
        }

        .package-pdf-fallback-card span,
        .fullscreen-pdf-fallback span {
          max-width: 520px;
          color: #c8d7eb;
          line-height: 1.45;
        }

        .package-pdf-fallback-card a,
        .fullscreen-pdf-fallback a {
          min-height: 40px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border-radius: 8px;
          background: #53e69c;
          color: #041316;
          padding: 0 16px;
          font-weight: 950;
          text-decoration: none;
        }

        .package-pdf-image {
          width: 100%;
          display: block;
          border: 1px solid rgba(226, 232, 240, 0.24);
          border-radius: 8px;
          background: #ffffff;
          box-shadow: 0 18px 40px rgba(0, 0, 0, 0.28);
        }

        .package-pdf-fallback-note {
          display: block;
          color: #fde68a;
          line-height: 1.35;
        }

        .package-pdf-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .fullscreen-pdf-overlay {
          position: fixed;
          inset: 0;
          z-index: 80;
          display: grid;
          background: rgba(2, 6, 23, 0.94);
          backdrop-filter: blur(10px);
          padding: 12px;
        }

        .fullscreen-pdf-shell {
          min-height: 0;
          display: grid;
          grid-template-rows: auto minmax(0, 1fr);
          gap: 10px;
          border: 1px solid rgba(125, 211, 252, 0.26);
          border-radius: 8px;
          background: #07111f;
          box-shadow: 0 30px 80px rgba(0, 0, 0, 0.4);
          overflow: hidden;
        }

        .fullscreen-pdf-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px;
          border-bottom: 1px solid rgba(148, 163, 184, 0.18);
        }

        .fullscreen-pdf-bar span {
          color: #93c5fd;
          font-size: 11px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .fullscreen-pdf-bar strong {
          display: block;
          color: #ffffff;
          font-size: 13px;
          line-height: 1.2;
          overflow-wrap: anywhere;
        }

        .fullscreen-pdf-close {
          min-height: 42px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          color: #ffffff;
          padding: 0 14px;
          font-weight: 950;
          font-family: inherit;
          cursor: pointer;
        }

        .fullscreen-pdf-body {
          min-height: 0;
          overflow: auto;
          padding: 10px;
          text-align: center;
        }

        .fullscreen-pdf-body img {
          width: min(100%, 980px);
          height: auto;
          border-radius: 8px;
          background: #ffffff;
        }

        .fullscreen-pdf-body object,
        .fullscreen-pdf-body iframe {
          width: min(100%, 980px);
          min-height: 80vh;
          border: 0;
          border-radius: 8px;
          background: #ffffff;
        }

        .package-content-list {
          display: grid;
          gap: 8px;
        }

        .package-content-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 12px;
          align-items: center;
          border: 1px solid rgba(148, 163, 184, 0.2);
          background: rgba(255, 255, 255, 0.055);
          border-radius: 8px;
          padding: 11px;
        }

        .package-content-row.primary-package-row {
          border-color: rgba(83, 230, 156, 0.42);
          background: rgba(83, 230, 156, 0.10);
        }

        .package-content-row span {
          display: block;
          margin-bottom: 4px;
          color: #93c5fd;
          font-size: 11px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .package-content-row strong {
          display: block;
          color: #ffffff;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .package-content-row small {
          display: block;
          margin-top: 4px;
          color: #aebbd0;
          line-height: 1.35;
        }

        .package-content-row b {
          color: #dfffea;
          font-size: 13px;
          white-space: nowrap;
        }

        .package-folder-list {
          display: grid;
          gap: 7px;
          border: 1px solid rgba(124, 246, 198, 0.22);
          background: rgba(2, 13, 24, 0.58);
          border-radius: 10px;
          padding: 10px;
        }

        .package-folder-list-head,
        .package-folder-file {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto;
          gap: 10px;
          align-items: center;
        }

        .package-folder-list-head strong {
          color: #ffffff;
          font-size: 13px;
        }

        .package-folder-list-head span {
          color: #7cf6c6;
          font-size: 12px;
          font-weight: 900;
        }

        .package-folder-file {
          min-height: 38px;
          padding: 8px 9px;
          border-radius: 8px;
          border: 1px solid rgba(148, 163, 184, 0.16);
          background: rgba(255, 255, 255, 0.045);
          color: #e8f7ff;
          text-decoration: none;
        }

        .package-folder-file span {
          overflow-wrap: anywhere;
          font-size: 12px;
          line-height: 1.25;
        }

        .package-folder-file b {
          color: #dfffea;
          font-size: 12px;
          white-space: nowrap;
        }

        .package-review-split {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .package-review-card {
          display: grid;
          gap: 9px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(3, 18, 11, 0.18);
          border-radius: 8px;
          padding: 10px;
        }

        .package-review-card h4,
        .package-review-card p {
          margin: 0;
        }

        .package-review-card h4 {
          color: #ffffff;
          font-size: 14px;
        }

        .package-review-card p {
          color: #cfe7da;
          font-size: 12px;
          line-height: 1.35;
          overflow-wrap: anywhere;
        }

        .package-review-files {
          display: grid;
          gap: 6px;
        }

        .package-review-files strong,
        .package-review-files span,
        .package-review-files a {
          overflow-wrap: anywhere;
        }

        .package-review-files span,
        .package-review-files a {
          color: #dfffea;
          font-size: 12px;
          line-height: 1.3;
        }

        .package-review-files a {
          display: inline-flex;
          width: fit-content;
          border-radius: 7px;
          border: 1px solid rgba(83, 230, 156, 0.35);
          padding: 6px 8px;
          text-decoration: none;
          font-weight: 900;
        }

        .package-video-preview {
          display: grid;
          gap: 11px;
          border: 1px solid rgba(148, 163, 184, 0.22);
          background: rgba(3, 18, 11, 0.12);
          border-radius: 8px;
          padding: 11px;
        }

        .package-video-preview h4,
        .package-video-preview p {
          margin: 0;
        }

        .package-video-preview h4 {
          color: #ffffff;
          font-size: 14px;
        }

        .package-video-head {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          align-items: start;
        }

        .package-video-head p {
          color: #aebbd0;
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .package-video-head span {
          flex: 0 0 auto;
          color: #dfffea;
          font-size: 12px;
          font-weight: 950;
        }

        .package-video-list {
          display: grid;
          gap: 10px;
        }

        .package-video-item {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(160px, 0.85fr);
          gap: 10px;
          align-items: center;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.08);
          padding: 9px;
        }

        .package-video-item video {
          width: 100%;
          max-height: 240px;
          border-radius: 8px;
          background: #000000;
        }

        .package-video-meta {
          display: grid;
          gap: 5px;
          min-width: 0;
        }

        .package-video-meta strong {
          color: #ffffff;
        }

        .package-video-meta span,
        .package-video-meta small,
        .package-video-empty {
          color: #dfffea;
          overflow-wrap: anywhere;
          line-height: 1.35;
        }

        .package-video-meta a {
          display: inline-flex;
          width: fit-content;
          border-radius: 7px;
          border: 1px solid rgba(83, 230, 156, 0.45);
          color: #dfffea;
          padding: 7px 9px;
          text-decoration: none;
          font-weight: 950;
        }

        .package-review-actions button {
          min-height: 48px;
          border: 0;
          border-radius: 8px;
          background: #e0f2fe;
          color: #07111f;
          font-weight: 950;
          cursor: pointer;
        }

        .package-review-actions button:last-child {
          background: #53e69c;
          color: #03120b;
        }

        .paperwork-card,
        .paperwork-preview {
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(16, 28, 48, 0.94);
          border-radius: 8px;
          padding: 16px;
          box-shadow: 0 18px 54px rgba(0, 0, 0, 0.24);
        }

        .paperwork-card {
          display: grid;
          gap: 12px;
          align-content: start;
        }

        .paperwork-field {
          display: grid;
          gap: 7px;
          font-weight: 800;
          font-size: 13px;
        }

        .paperwork-field input,
        .paperwork-field select,
        .paperwork-field textarea {
          width: 100%;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(255, 255, 255, 0.08);
          color: #f8fbff;
          border-radius: 8px;
          padding: 12px;
          font-size: 16px;
          outline: none;
        }

        .paperwork-field textarea {
          min-height: 96px;
          resize: vertical;
        }

        .paperwork-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .paperwork-package-badge {
          display: inline-flex;
          width: fit-content;
          border-radius: 999px;
          padding: 7px 10px;
          font-size: 12px;
          font-weight: 950;
          color: #07111f;
        }

        .paperwork-package-badge.work {
          background: #53e69c;
        }

        .paperwork-package-badge.no-work {
          background: #ffd166;
        }

        .paperwork-package-badge.pending {
          background: #cbd5e1;
        }

        .paperwork-package-actions {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .package-choice {
          min-height: 86px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(255, 255, 255, 0.075);
          color: #f8fbff;
          border-radius: 8px;
          padding: 13px;
          text-align: left;
          cursor: pointer;
        }

        .package-choice strong,
        .package-choice span {
          display: block;
        }

        .package-choice strong {
          font-size: 16px;
          line-height: 1.1;
        }

        .package-choice span {
          margin-top: 7px;
          color: #aebbd0;
          font-size: 12px;
          line-height: 1.35;
        }

        .package-choice.active {
          border-color: transparent;
          color: #03120b;
          background: #53e69c;
        }

        .package-choice.no-work.active {
          background: #ffd166;
          color: #151006;
        }

        .package-choice.active span {
          color: rgba(3, 18, 11, 0.74);
        }

        .paperwork-summary-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }

        .paperwork-summary-tile {
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.07);
          border-radius: 8px;
          padding: 10px;
          min-width: 0;
        }

        .paperwork-summary-tile span,
        .paperwork-summary-tile small {
          color: #aebbd0;
        }

        .paperwork-summary-tile span {
          display: block;
          font-size: 10px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .paperwork-summary-tile strong {
          display: block;
          margin-top: 5px;
          overflow-wrap: anywhere;
        }

        .paperwork-summary-tile small {
          display: block;
          margin-top: 4px;
          line-height: 1.3;
        }

        .paperwork-form-part { display: contents; }
        .paperwork-form-part.is-folded { display: none; }
        .paperwork-advanced {
          border: 1px solid rgba(255, 255, 255, 0.12);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.05);
          overflow: hidden;
        }

        .paperwork-advanced summary {
          cursor: pointer;
          padding: 12px;
          font-weight: 950;
          color: #d9e9ff;
        }

        .paperwork-advanced-body {
          display: grid;
          gap: 12px;
          padding: 0 12px 12px;
        }

        .paperwork-pdf-status {
          margin: 0;
          border: 1px solid rgba(83, 230, 156, 0.28);
          background: rgba(83, 230, 156, 0.1);
          color: #caffdf;
          border-radius: 8px;
          padding: 10px;
          font-weight: 850;
        }

        .paperwork-source-status {
          margin: 0;
          border: 1px solid rgba(255, 209, 102, 0.28);
          background: rgba(255, 209, 102, 0.1);
          color: #ffe8a3;
          border-radius: 8px;
          padding: 10px;
          font-weight: 850;
        }

        .refused-access-required {
          display: grid;
          gap: 12px;
          border: 1px solid rgba(255, 209, 102, 0.34);
          background:
            linear-gradient(135deg, rgba(255, 209, 102, 0.14), rgba(255, 255, 255, 0.055)),
            rgba(255, 255, 255, 0.05);
          border-radius: 12px;
          padding: 13px;
        }

        .refused-access-required.ready {
          border-color: rgba(83, 230, 156, 0.34);
          background:
            linear-gradient(135deg, rgba(83, 230, 156, 0.14), rgba(255, 255, 255, 0.055)),
            rgba(255, 255, 255, 0.05);
        }

        .refused-access-required span,
        .refused-access-required small {
          display: block;
          color: #ffe8a3;
          line-height: 1.35;
        }

        .refused-access-required.ready span,
        .refused-access-required.ready small {
          color: #caffdf;
        }

        .refused-access-required span {
          font-size: 11px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .refused-access-required strong {
          display: block;
          margin-top: 4px;
          color: #ffffff;
          font-size: 16px;
          line-height: 1.15;
        }

        .paperwork-affidavit-version {
          margin: 0;
          padding: 8px 12px;
          border-radius: 10px;
          background: #eef4ff;
          color: #1d3a6e;
          font-size: 14px;
          font-weight: 600;
        }
        .paperwork-affidavit-version[data-legacy="1"] {
          background: #fff4e0;
          color: #6b4300;
        }
        .sig-card {
          gap: 10px;
        }

        .sig-preview {
          max-width: 100%;
          max-height: 90px;
          border-radius: 10px;
          background: #ffffff;
          padding: 8px 12px;
          justify-self: start;
        }

        .sig-pad {
          width: 100%;
          height: 190px;
          border-radius: 12px;
          /* A signature line to sign on; it is page styling, not part of the saved image. */
          background:
            linear-gradient(#9aa7bd, #9aa7bd) 24px calc(100% - 48px) / calc(100% - 48px) 1.5px no-repeat,
            #ffffff;
          touch-action: none;
          cursor: crosshair;
        }

        .sig-hint {
          color: #c9d4e3;
          font-weight: 600;
        }

        .sig-type {
          display: grid;
          gap: 6px;
          color: #ffffff;
          font-weight: 800;
        }

        .sig-type input {
          min-height: 50px;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.3);
          background: #ffffff;
          color: #0b1f4d;
          padding: 0 12px;
          font-size: 18px;
        }

        .sig-type small {
          color: #c9d4e3;
          font-weight: 600;
        }

        .sig-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .sig-actions button {
          flex: 1 1 auto;
          min-height: 50px;
          border-radius: 12px;
          border: 1px solid rgba(255, 255, 255, 0.25);
          background: rgba(255, 255, 255, 0.08);
          color: #ffffff;
          font-size: 15px;
          font-weight: 800;
          cursor: pointer;
        }

        .sig-actions .sig-primary {
          border-color: rgba(83, 230, 156, 0.7);
          background: rgba(83, 230, 156, 0.18);
          color: #caffdf;
        }

        .pkg-review {
          display: grid;
          gap: 14px;
        }

        .pkg-review-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }

        .pkg-review-head h3 {
          margin: 4px 0 2px;
          color: #ffffff;
          font-size: 24px;
          line-height: 1.05;
        }

        .pkg-review-head p {
          margin: 0;
          color: #c9d4e3;
          font-size: 14px;
        }

        .pkg-review-status {
          display: inline-block;
          border-radius: 999px;
          padding: 4px 10px;
          background: rgba(255, 209, 102, 0.16);
          color: #ffe8a3;
          font-size: 11px;
          font-weight: 900;
          text-transform: uppercase;
        }

        .pkg-review-status.approved {
          background: rgba(83, 230, 156, 0.18);
          color: #caffdf;
        }

        .pkg-edit {
          min-height: 40px;
          border: 1px solid rgba(255, 255, 255, 0.24);
          border-radius: 10px;
          background: transparent;
          color: #ffffff;
          padding: 0 14px;
          font-weight: 800;
          cursor: pointer;
        }

        .pkg-pages {
          display: grid;
          grid-auto-flow: column;
          grid-auto-columns: 86%;
          gap: 10px;
          overflow-x: auto;
          scroll-snap-type: x mandatory;
          padding-bottom: 4px;
        }

        .pkg-page {
          scroll-snap-align: start;
          display: grid;
          gap: 6px;
          border: 0;
          padding: 0;
          background: transparent;
          cursor: zoom-in;
          text-align: left;
        }

        .pkg-page img {
          width: 100%;
          height: auto;
          border-radius: 6px;
          background: #ffffff;
          box-shadow: 0 1px 0 rgba(255, 255, 255, 0.08);
        }

        .pkg-page span {
          color: #c9d4e3;
          font-size: 12px;
          font-weight: 800;
        }

        .pkg-update-bar {
          position: sticky;
          bottom: 10px;
          z-index: 30;
          display: grid;
          gap: 6px;
          padding: 12px;
          border-radius: 16px;
          border: 1px solid rgba(83, 230, 156, 0.6);
          background: rgba(8, 20, 30, 0.96);
          box-shadow: 0 8px 26px rgba(0, 0, 0, 0.45);
        }

        .pkg-update-bar small {
          color: #caffdf;
          font-weight: 800;
        }

        .pkg-contents {
          margin: 0 0 10px;
          padding: 10px 12px;
          border-radius: 12px;
          background: rgba(37, 99, 235, 0.12);
          border: 1px solid rgba(37, 99, 235, 0.45);
          font-weight: 700;
          font-size: 14px;
          line-height: 1.4;
        }
        .pkg-contents b { color: #dc2626; }
        .pkg-contents p { margin: 8px 0 0; }
        .pkg-cantdo { margin: 0 0 10px; padding: 10px 12px; border-radius: 12px; background: rgba(239, 68, 68, 0.12); border: 1px solid rgba(239, 68, 68, 0.5); font-size: 15px; line-height: 1.4; }
        .pkg-cantdo ul { margin: 6px 0 0; padding-left: 18px; display: grid; gap: 4px; }
        .pkg-cantdo li { font-weight: 600; }
        .pkg-cantdo li.is-missing { color: #f59e0b; font-weight: 800; }
        .pkg-cantdo small { display: block; margin-top: 6px; color: #fbbf24; font-weight: 700; }
        .pkg-email-choice { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .pkg-email-choice button { min-height: 40px; border-radius: 10px; border: 1px solid rgba(37, 99, 235, 0.45); background: transparent; font-weight: 800; font-size: 14px; color: inherit; }
        .pkg-email-choice button.is-on { background: #2563eb; color: #ffffff; border-color: #2563eb; }
        .pkg-copy-head {
          display: grid;
          gap: 2px;
          color: #ffffff;
        }

        .pkg-copy-head strong {
          font-size: 16px;
          font-weight: 900;
        }

        .pkg-copy-head small {
          color: #c9d4e3;
          font-weight: 700;
        }

        .pkg-unsigned {
          display: grid;
          gap: 10px;
          border-top: 1px solid rgba(255, 255, 255, 0.14);
          padding-top: 12px;
        }

        .pkg-unsigned-download {
          min-height: 46px;
          display: grid;
          place-items: center;
          border-radius: 12px;
          border: 1px solid rgba(255, 209, 102, 0.55);
          background: rgba(255, 209, 102, 0.12);
          color: #ffe8a3;
          font-weight: 900;
          text-decoration: none;
        }

        .pkg-page-missing {
          display: grid;
          gap: 8px;
          border: 1px dashed rgba(255, 255, 255, 0.3);
          border-radius: 10px;
          padding: 14px;
          color: #ffffff;
        }

        .pkg-page-missing a {
          color: #8fd3ff;
          font-weight: 800;
        }

        .pkg-photos {
          display: grid;
          gap: 8px;
          color: #ffffff;
        }

        .pkg-photos small {
          color: #c9d4e3;
        }

        .pkg-photo-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }

        .pkg-photo-grid figure {
          margin: 0;
          display: grid;
          gap: 4px;
        }

        .pkg-photo-grid img {
          width: 100%;
          aspect-ratio: 1;
          object-fit: cover;
          border-radius: 8px;
        }

        .pkg-photo-grid figcaption {
          color: #c9d4e3;
          font-size: 11px;
          line-height: 1.2;
          overflow-wrap: anywhere;
        }

        .pkg-checklist { display: grid; gap: 6px; padding: 12px 14px; border-radius: 14px; background: #0f172a; border: 1px solid rgba(148, 163, 184, 0.35); color: #e2e8f0; animation: pkgIn 0.35s ease-out; }
        .pkg-checklist ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; font: 700 16px/1.35 system-ui, sans-serif; }
        .pkg-checklist li.is-missing { color: #fbbf24; }
        .pkg-checklist li.is-none { color: #94a3b8; font-weight: 600; }
        .pkg-checklist small { color: #cbd5e1; }
        .pkg-send-row { display: grid; gap: 8px; }
        .pkg-not-done { min-height: 48px; }
        .paperwork-late-media { display: grid; gap: 6px; padding: 12px; border-radius: 12px; background: #422006; border: 1px solid #f59e0b; color: #fef3c7; animation: pkgIn 0.35s ease-out; }
        .paperwork-late-media .is-error { color: #fca5a5; }
        @keyframes pkgIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        .pkg-confirm {
          display: flex;
          align-items: center;
          gap: 10px;
          color: #ffffff;
          font-weight: 800;
        }

        .pkg-confirm input {
          width: 22px;
          height: 22px;
        }

        .pkg-approve:disabled {
          opacity: 0.45;
        }

        .pkg-delivery {
          display: grid;
          gap: 8px;
          border: 1px solid rgba(83, 230, 156, 0.4);
          border-radius: 12px;
          padding: 12px;
          color: #caffdf;
          font-weight: 800;
        }

        .pkg-delivery.has-error {
          border-color: rgba(255, 209, 102, 0.5);
          color: #ffe8a3;
        }

        .pkg-delivery a {
          display: block;
          border-radius: 10px;
          padding: 12px;
          background: #ffffff;
          color: #0b1b33;
          text-align: center;
          font-weight: 900;
          text-decoration: none;
        }

        .pkg-retry-email {
          min-height: 52px;
          border: 1px solid rgba(255, 209, 102, 0.6);
          border-radius: 12px;
          background: rgba(255, 209, 102, 0.14);
          color: #ffe8a3;
          font-size: 16px;
          font-weight: 900;
          cursor: pointer;
        }

        .pkg-google-note {
          color: #c9d4e3;
        }

        .pkg-google-note a {
          color: #8fd3ff;
          font-weight: 800;
        }

        .pkg-more summary {
          color: #c9d4e3;
          font-weight: 800;
          cursor: pointer;
        }

        .pkg-more-body {
          display: grid;
          gap: 10px;
          margin-top: 10px;
        }

        .refused-description-default {
          min-height: 46px;
          border: 0;
          border-radius: 10px;
          background: #ffd166;
          color: #151006;
          font-size: 13px;
          font-weight: 950;
          cursor: pointer;
        }

        .paperwork-sheet {
          background: #ffffff;
          color: #111827;
          border-radius: 8px;
          padding: 22px;
          display: grid;
          gap: 18px;
        }

        .preview-head {
          display: flex;
          justify-content: space-between;
          gap: 14px;
          border-bottom: 1px solid #d1d5db;
          padding-bottom: 14px;
        }

        .preview-head h2,
        .preview-section h3 {
          margin: 0;
          letter-spacing: 0;
        }

        .preview-head p,
        .preview-section p {
          margin: 4px 0 0;
        }

        .preview-section {
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          padding: 14px;
        }

        .preview-table {
          display: grid;
          border: 1px solid #e5e7eb;
          border-radius: 8px;
          overflow: hidden;
        }

        .preview-row {
          display: grid;
          grid-template-columns: 1fr 170px;
        }

        .preview-row > div {
          padding: 12px;
          border-bottom: 1px solid #e5e7eb;
        }

        .preview-row:last-child > div {
          border-bottom: 0;
        }

        .preview-row.header {
          background: #f3f4f6;
          font-weight: 950;
        }

        .preview-total {
          margin-left: auto;
          font-size: 24px;
          font-weight: 950;
        }

        @media (max-width: 880px) {
          .paperwork-wrap {
            grid-template-columns: 1fr;
          }

          .paperwork-top {
            display: grid;
          }

          .paperwork-nav {
            justify-content: stretch;
          }

          .paperwork-nav a,
          .paperwork-nav button {
            flex: 1 1 auto;
            text-align: center;
          }
        }

        @media (max-width: 560px) {
          .paperwork-grid,
          .paperwork-package-actions,
          .paperwork-summary-grid,
          .package-review-grid,
          .package-review-split,
          .package-review-strip,
          .package-review-actions,
          .package-delivery-actions,
          .package-content-row,
          .package-video-item,
          .preview-row,
          .preview-head {
            grid-template-columns: 1fr;
            display: grid;
          }

          .package-created-head,
          .package-video-head {
            display: grid;
          }
        }

        /* VISUAL_FLOW_V1_1_PACKAGE */
        .paperwork-print {
          min-height: 58px;
          font-size: 17px;
          border-radius: 12px;
          box-shadow: 0 16px 36px rgba(83, 230, 156, 0.20);
        }

        .paperwork-package-review {
          gap: 16px;
          border-color: rgba(83, 230, 156, 0.30);
          background:
            linear-gradient(180deg, rgba(16, 28, 48, 0.98), rgba(8, 13, 24, 0.98)),
            #101c30;
          padding: 18px;
        }

        .package-created-head {
          align-items: center;
          padding: 14px;
          border: 1px solid rgba(83, 230, 156, 0.22);
          border-radius: 12px;
          background: rgba(83, 230, 156, 0.08);
        }

        .package-created-head h3 {
          margin-top: 4px;
          font-size: clamp(28px, 8vw, 44px);
          line-height: 1;
        }

        .package-created-head > span:last-child {
          min-height: 42px;
          display: inline-flex;
          align-items: center;
          background: #53e69c;
          color: #03120b;
        }

        .package-main-actions {
          gap: 10px;
        }

        .package-main-actions button {
          min-height: 62px;
          border-radius: 12px;
          font-size: 16px;
        }

        .package-main-actions button:first-child {
          background: #e0f2fe;
          color: #07111f;
        }

        .package-main-actions button:last-child {
          background: linear-gradient(135deg, #53e69c, #7dd3fc);
          color: #03120b;
          box-shadow: 0 16px 34px rgba(83, 230, 156, 0.22);
        }

        .package-preview-panel {
          gap: 14px;
        }

        .package-content-row {
          border-radius: 12px;
          padding: 14px;
        }

        .package-content-row.primary-package-row {
          border-color: rgba(83, 230, 156, 0.56);
          background:
            linear-gradient(135deg, rgba(83, 230, 156, 0.18), rgba(125, 211, 252, 0.10)),
            rgba(255, 255, 255, 0.05);
        }

        .package-content-row.primary-package-row strong {
          font-size: 15px;
        }

        .package-primary-delivery {
          grid-template-columns: 1.35fr 0.85fr;
          padding: 12px;
          border-radius: 12px;
        }

        .package-primary-delivery button,
        .package-primary-delivery a {
          min-height: 58px;
          border-radius: 12px;
          font-size: 14px;
        }

        .package-backup-details {
          border: 1px solid rgba(148, 163, 184, 0.20);
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.045);
          overflow: hidden;
        }

        .package-backup-details summary {
          cursor: pointer;
          padding: 12px 14px;
          color: #bfdbfe;
          font-size: 12px;
          font-weight: 950;
          text-transform: uppercase;
        }

        .package-secondary-delivery {
          margin: 0 12px 12px;
          border-color: rgba(147, 197, 253, 0.20);
          background: rgba(147, 197, 253, 0.06);
        }

        @media (max-width: 560px) {
          .paperwork-package-review {
            padding: 14px;
          }

          .package-main-actions,
          .package-primary-delivery,
          .package-secondary-delivery {
            grid-template-columns: 1fr;
          }

          .package-main-actions button,
          .package-primary-delivery button,
          .package-primary-delivery a {
            min-height: 58px;
          }
        }

        /* SIMPLE_PACKAGE_UI_V1_2 */
        .paperwork-wrap {
          gap: 16px;
        }

        .paperwork-top {
          border-radius: 18px;
        }

        .paperwork-card {
          border-radius: 20px;
          padding: 16px;
        }

        .paperwork-package-badge {
          min-height: 38px;
          display: inline-flex;
          align-items: center;
          width: max-content;
          max-width: 100%;
          padding: 0 12px;
          border-radius: 999px;
        }

        .paperwork-source-status,
        .paperwork-pdf-status {
          border-radius: 14px;
          padding: 12px 13px;
          line-height: 1.35;
        }

        .paperwork-package-actions {
          grid-template-columns: 1fr;
          gap: 10px;
        }

        .package-choice {
          min-height: 72px;
          border-radius: 16px;
          padding: 14px;
        }

        .package-choice strong {
          font-size: 20px;
        }

        .paperwork-summary-grid {
          grid-template-columns: 1fr;
          gap: 10px;
        }

        .paperwork-summary-tile {
          min-height: 76px;
          border-radius: 16px;
          padding: 13px;
        }

        .paperwork-summary-tile strong {
          font-size: 21px;
          line-height: 1.08;
        }

        .refused-access-required {
          border-radius: 16px;
          padding: 14px;
        }

        .paperwork-field input,
        .paperwork-field textarea,
        .paperwork-field select {
          min-height: 50px;
          border-radius: 14px;
          font-size: 16px;
        }

        .paperwork-print {
          min-height: 70px;
          border-radius: 18px;
          font-size: 20px;
        }

        .paperwork-generate-choice {
          display: grid;
          grid-template-columns: 1fr;
          gap: 10px;
        }

        .paperwork-generate-choice .paperwork-print,
        .paperwork-generate-choice .paperwork-secondary {
          width: 100%;
          min-height: 70px;
          border-radius: 18px;
          font-size: 20px;
        }

        .paperwork-generate-choice small {
          color: #aebbd0;
          line-height: 1.35;
        }

        .paperwork-pdf-only {
          background: rgba(250, 204, 21, 0.16);
          border-color: rgba(250, 204, 21, 0.32);
          color: #fef3c7;
        }

        .paperwork-package-review {
          border-radius: 22px;
          padding: 16px;
          background:
            linear-gradient(180deg, rgba(15, 23, 42, 0.98), rgba(9, 15, 25, 0.98)),
            #0f172a;
        }

        .package-created-head {
          grid-template-columns: 1fr;
          align-items: start;
          gap: 10px;
          border-radius: 18px;
          padding: 15px;
          background:
            linear-gradient(135deg, rgba(52, 211, 153, 0.16), rgba(56, 189, 248, 0.12)),
            rgba(248, 250, 252, 0.04);
        }

        .package-created-head h3 {
          font-size: clamp(34px, 10vw, 54px);
        }

        .package-created-head p {
          font-size: 14px;
          line-height: 1.38;
        }

        .package-created-head > span:last-child {
          justify-self: start;
          min-height: 40px;
          border-radius: 999px;
          padding: 0 13px;
        }

        .package-main-actions {
          grid-template-columns: 1fr;
          gap: 10px;
        }

        .package-main-actions button {
          min-height: 72px;
          border-radius: 18px;
          font-size: 20px;
        }

        .package-preview-panel {
          border-radius: 18px;
          padding: 0;
        }

        .package-pdf-preview-card {
          border-radius: 18px;
          padding: 12px;
        }

        .package-pdf-preview-head {
          grid-template-columns: 1fr;
        }

        .package-pdf-preview-head a,
        .package-pdf-preview-head button,
        .package-pdf-actions a,
        .package-pdf-actions button {
          min-height: 52px;
          border-radius: 14px;
          font-size: 14px;
        }

        .package-pdf-frame {
          min-height: 460px;
          border-radius: 12px;
        }

        .package-pdf-frame iframe {
          min-height: 460px;
        }

        .package-pdf-image {
          border-radius: 12px;
        }

        .package-pdf-actions {
          grid-template-columns: 1fr;
        }

        .package-content-list {
          gap: 10px;
        }

        .package-content-row {
          grid-template-columns: minmax(0, 1fr);
          gap: 8px;
          border-radius: 16px;
          padding: 14px;
        }

        .package-content-row strong {
          font-size: 16px;
          line-height: 1.2;
          overflow-wrap: anywhere;
        }

        .package-content-row b {
          justify-self: start;
          min-height: 32px;
          display: inline-flex;
          align-items: center;
          padding: 0 10px;
          border-radius: 999px;
        }

        .package-folder-list {
          border-radius: 16px;
          padding: 12px;
        }

        .package-folder-list-head,
        .package-folder-file {
          grid-template-columns: minmax(0, 1fr);
          gap: 5px;
        }

        .package-folder-file {
          min-height: 48px;
          border-radius: 14px;
        }

        .package-folder-file span {
          font-size: 13px;
        }

        .package-primary-delivery,
        .package-secondary-delivery {
          grid-template-columns: 1fr;
          gap: 10px;
          border-radius: 16px;
        }

        .package-primary-delivery button,
        .package-primary-delivery a,
        .package-secondary-delivery button,
        .package-secondary-delivery a {
          min-height: 64px;
          border-radius: 16px;
          font-size: 16px;
        }

        .package-backup-details {
          border-radius: 16px;
        }

        .package-video-preview {
          border-radius: 16px;
        }

        .package-video-list {
          gap: 10px;
        }

        .package-video-item {
          border-radius: 16px;
          padding: 10px;
        }

        @media (max-width: 720px) {
          .hpd-paperwork-shell {
            width: 100%;
            max-width: 100vw;
            overflow-x: hidden;
            padding-inline: 12px;
          }

          .paperwork-wrap {
            width: 100%;
            max-width: 100%;
            min-width: 0;
            grid-template-columns: minmax(0, 1fr);
          }

          .paperwork-top {
            min-width: 0;
            display: grid;
            grid-template-columns: minmax(0, 1fr);
            gap: 12px;
          }

          .paperwork-top > div,
          .paperwork-card,
          .paperwork-package-review,
          .package-created-head,
          .package-content-row {
            min-width: 0;
          }

          .paperwork-top h1 {
            max-width: 100%;
            overflow-wrap: anywhere;
            font-size: clamp(32px, 10vw, 44px);
            line-height: 1.04;
          }

          .paperwork-top p {
            max-width: 100%;
            overflow-wrap: anywhere;
          }

          .paperwork-nav {
            width: 100%;
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            justify-content: stretch;
          }

          .paperwork-nav a {
            min-width: 0;
            text-align: center;
          }

          .package-created-head h3 {
            font-size: clamp(30px, 10vw, 44px);
          }
        }

        @media (max-width: 720px) {
          .paperwork-readable-phone-guard {
            --readable: 1;
          }

          .hpd-paperwork-shell {
            padding: max(14px, env(safe-area-inset-top)) 10px max(24px, env(safe-area-inset-bottom));
            font-size: 17px;
          }

          .paperwork-wrap {
            gap: 12px;
          }

          .paperwork-top {
            border-radius: 18px;
            padding: 16px;
          }

          .paperwork-top h1 {
            font-size: 38px;
            line-height: 1.02;
          }

          .paperwork-top p,
          .paperwork-card p,
          .paperwork-field span,
          .preview-muted,
          .paperwork-package-review p {
            font-size: 16px;
            line-height: 1.4;
          }

          .paperwork-nav {
            grid-template-columns: 1fr;
          }

          .paperwork-nav a,
          .paperwork-nav button,
          .paperwork-print,
          .paperwork-secondary {
            min-height: 58px;
            border-radius: 16px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            padding: 0 14px;
            font-size: 16px;
            line-height: 1.15;
          }

          .paperwork-card,
          .paperwork-preview,
          .paperwork-package-review {
            border-radius: 22px;
            padding: 18px;
          }

          .paperwork-package-badge {
            min-height: 42px;
            padding: 0 13px;
            font-size: 15px;
          }

          .package-choice {
            min-height: 94px;
            border-radius: 18px;
            padding: 17px;
          }

          .package-choice strong {
            font-size: 22px;
            line-height: 1.1;
          }

          .package-choice span {
            font-size: 15px;
            line-height: 1.35;
          }

          .paperwork-summary-tile {
            min-height: 88px;
            border-radius: 18px;
            padding: 15px;
          }

          .paperwork-summary-tile span,
          .paperwork-summary-tile small {
            font-size: 13px;
            line-height: 1.32;
          }

          .paperwork-summary-tile strong {
            font-size: 22px;
            line-height: 1.1;
          }

          .paperwork-field input,
          .paperwork-field textarea,
          .paperwork-field select {
            min-height: 56px;
            border-radius: 16px;
            font-size: 17px;
          }

          .paperwork-generate-choice .paperwork-print,
          .paperwork-generate-choice .paperwork-secondary {
            min-height: 76px;
            border-radius: 20px;
            font-size: 21px;
          }

          .paperwork-generate-choice small {
            font-size: 14px;
            line-height: 1.35;
          }

          .package-created-head h3 {
            font-size: 40px;
            line-height: 1.02;
          }

          .package-main-actions button {
            min-height: 76px;
            border-radius: 20px;
            font-size: 21px;
          }

          .package-content-row strong {
            font-size: 17px;
            line-height: 1.22;
          }

          .package-content-row span,
          .package-content-row small,
          .package-content-row b,
          .package-folder-file span,
          .package-folder-file b {
            font-size: 14px;
            line-height: 1.35;
          }

          .package-primary-delivery button,
          .package-primary-delivery a,
          .package-secondary-delivery button,
          .package-secondary-delivery a {
            min-height: 68px;
            border-radius: 18px;
            font-size: 17px;
          }

          .package-pdf-preview-head strong {
            font-size: 17px;
          }

          .package-pdf-preview-head small {
            font-size: 14px;
          }

          .package-pdf-preview-head a,
          .package-pdf-preview-head button,
          .package-pdf-actions a,
          .package-pdf-actions button {
            min-height: 58px;
            border-radius: 16px;
            font-size: 15px;
          }
        }

        @media (max-width: 390px) {
          .paperwork-top h1 {
            font-size: 34px;
          }

          .package-created-head h3 {
            font-size: 36px;
          }
        }
        @media print {
          .paperwork-top,
          .paperwork-card {
            display: none !important;
          }

          .hpd-paperwork-shell {
            background: #ffffff !important;
            padding: 0 !important;
          }

          .paperwork-wrap {
            display: block !important;
            max-width: none !important;
          }

          .paperwork-preview {
            border: 0 !important;
            box-shadow: none !important;
            padding: 0 !important;
            background: #ffffff !important;
          }

          .paperwork-sheet {
            border-radius: 0 !important;
          }
        }
        /* Tidy layout */
        .paperwork-topbar { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; margin: 0 0 12px; padding: 10px 2px; }
        .paperwork-topbar h1 { margin: 0; font-size: 19px; line-height: 1.2; text-align: center; color: #f8fafc; }
        .paperwork-back, .paperwork-archive { padding: 8px 12px; border-radius: 999px; border: 1px solid rgba(148, 163, 184, 0.35); color: #e2e8f0; font-weight: 800; font-size: 14px; text-decoration: none; }
        .paperwork-archive { font-weight: 700; color: #94a3b8; }
        .paperwork-topbar-right { display: flex; gap: 6px; }
        .paperwork-job-summary { display: grid; gap: 8px; margin: 0 0 14px; padding: 14px; border-radius: 16px; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(148, 163, 184, 0.25); }
        .paperwork-job-summary strong { display: block; font-size: 22px; color: #f8fafc; }
        .paperwork-job-summary span { color: #cbd5e1; font-size: 14px; font-weight: 600; }
        .paperwork-job-summary-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .paperwork-job-summary-row b { font-size: 20px; color: #f8fafc; }
        .paperwork-outcome-chip { padding: 5px 12px; border-radius: 999px; background: #10b981; color: #052e1f !important; font-weight: 800 !important; }
        .paperwork-outcome-chip.no-work, .paperwork-outcome-chip.warning { background: #f59e0b; color: #1f1300 !important; }
        .paperwork-job-summary button { justify-self: start; padding: 6px 0; background: transparent; border: 0; color: #93c5fd; font-weight: 700; font-size: 14px; text-decoration: underline; }
        .paperwork-more-options, .paperwork-preview-toggle { margin: 12px 0; }
        .paperwork-more-options > summary, .paperwork-preview-toggle > summary { cursor: pointer; padding: 12px 14px; border-radius: 12px; border: 1px solid rgba(148, 163, 184, 0.3); color: #cbd5e1; font-weight: 800; font-size: 15px; list-style: none; }
        .paperwork-more-options[open] > summary { margin-bottom: 10px; }
        .paperwork-preview-toggle { max-width: 960px; margin-left: auto; margin-right: auto; }
        /* Sent paperwork: only the locked summary shows until "Revise paperwork". */
        .paperwork-card.is-locked > :not(.paperwork-locked) { display: none !important; }
        .paperwork-locked { display: grid; gap: 8px; padding: 14px; border-radius: 14px; background: #052e16; border: 1px solid #22c55e; color: #dcfce7; font: 500 14px/1.45 system-ui, sans-serif; }
        .paperwork-locked strong { color: #fff; font: 800 17px system-ui, sans-serif; }
        .paperwork-locked dl { display: grid; gap: 4px; margin: 4px 0; }
        .paperwork-locked dl div { display: grid; grid-template-columns: 140px 1fr; gap: 8px; }
        .paperwork-locked dt { color: #86efac; font-weight: 700; }
        .paperwork-locked dd { margin: 0; color: #f0fdf4; }
        .paperwork-locked a { color: #93c5fd; font-weight: 700; }
        .paperwork-locked small { color: #bbf7d0; }
        .paperwork-revise { display: grid; gap: 8px; padding: 10px; border-radius: 12px; background: #0b2e1b; border: 1px solid #4ade80; }
        .paperwork-revise b { font: 800 16px system-ui, sans-serif; color: #fff; }
        .paperwork-revise-picks { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
        .paperwork-revise-picks button { min-height: 48px; padding: 4px 8px; border-radius: 12px; border: 1px solid #4ade80; background: #052e16; color: #f0fdf4; font: 800 14px/1.2 system-ui, sans-serif; }
        .paperwork-revise-picks button.is-on { background: #f0fdf4; color: #052e16; }
        .paperwork-revise label { display: grid; gap: 4px; font: 700 13px system-ui, sans-serif; color: #bbf7d0; }
        .paperwork-revise input { min-height: 46px; padding: 0 10px; border-radius: 10px; border: 1px solid #4ade80; background: #fff; color: #111827; font: 500 16px system-ui, sans-serif; }
        .paperwork-revise-actions { display: grid; grid-template-columns: 2fr 1fr; gap: 8px; }
        .paperwork-revise-actions button { min-height: 50px; border-radius: 12px; border: 0; background: #2563eb; color: #fff; font: 900 16px system-ui, sans-serif; }
        .paperwork-revise-actions button + button { background: #475569; }
        .paperwork-revise-actions button.is-armed { background: #16a34a; }
        .paperwork-revise-actions button:disabled { opacity: 0.5; }
        .paperwork-locked button { justify-self: start; }
      `}</style>

      <section className={`paperwork-wrap${correction && packagePreview ? " is-fix-review" : ""}${quickClose && packagePreview && !packagePreview.printCopy ? " is-quick-close" : ""}`} data-hpd-smoke="paperwork-package-page">
        {embedded ? null : <header className="paperwork-topbar">
          <a className="paperwork-back" data-hpd-smoke="paperwork-map-link" href={mapBackHref}>← Map</a>
          <h1>{form.jobId ? `${form.jobId} package` : "Affidavit + invoice"}</h1>
          <div className="paperwork-topbar-right">
            <a className="paperwork-archive" data-hpd-smoke="paperwork-dashboard-link" href="/">Dashboard</a>
            <a className="paperwork-archive" data-hpd-smoke="paperwork-archive-link" href="/outputs">Archive</a>
          </div>
        </header>}

        <section className={`paperwork-card${locked ? " is-locked" : ""}`} data-hpd-smoke="paperwork-package-card">
          {locked ? (
            <div className="paperwork-locked" data-hpd-smoke="paperwork-locked">
              <strong>🔒 Paperwork sent to HPD{lock.approvedAt && lock.approvedAt !== "approved" ? ` on ${new Date(lock.approvedAt).toLocaleDateString("en-US")}` : ""}</strong>
              <span>Locked: this is the version HPD has. The outcome and dates can&apos;t be changed by accident. To change a date, tap Revise paperwork below: every date opens up again.</span>
              <dl>
                <div><dt>Job</dt><dd>{selectedJobId} · {form.address}</dd></div>
                <div><dt>Outcome sent</dt><dd>{form.affidavitType || lock.outcome || "-"}</dd></div>
                {lock.emailedAt ? <div><dt>Emailed</dt><dd>{new Date(lock.emailedAt).toLocaleString("en-US")}{lock.emailedTo ? ` to ${lock.emailedTo}` : ""}</dd></div> : null}
                {form.workStart ? <div><dt>Work started</dt><dd>{form.workStart}</dd></div> : null}
                {form.workComplete ? <div><dt>Work completed</dt><dd>{form.workComplete}</dd></div> : null}
                {form.firstAttempt ? <div><dt>1st attempt</dt><dd>{form.firstAttempt}</dd></div> : null}
                {form.secondAttempt ? <div><dt>2nd attempt / refusal</dt><dd>{form.secondAttempt}</dd></div> : null}
              </dl>
              {lock.driveLink ? <a href={lock.driveLink} target="_blank" rel="noreferrer" data-hpd-smoke="paperwork-locked-drive">Open the sent package in Google Drive</a> : null}
              {selectedJobId ? <SentPaperworkLink omo={selectedJobId.toUpperCase()} /> : null}
              {lateMedia.length || lateSend ? (
                <div className="paperwork-late-media" data-hpd-smoke="paperwork-late-media">
                  {lateMedia.length ? <>
                    <b>📎 Taken after the package was sent: {lateSummary(lateMedia)}</b>
                    <small>They are on this phone, not in the email HPD has. Send them now: they go into the same Drive package folder and to your email, ready to forward.</small>
                    <button type="button" className="paperwork-print" data-hpd-smoke="paperwork-late-send" disabled={Boolean(lateSend?.working)} onClick={() => void sendLateMedia()}>
                      {lateSend?.working ? lateSend.message : `📤 Send the ${lateMedia.length === 1 ? (lateMedia[0].mediaType === "video" ? "video" : "photo") : `${lateMedia.length} files`}`}
                    </button>
                  </> : null}
                  {lateSend && !lateSend.working ? <span className={lateSend.error ? "is-error" : ""} data-hpd-smoke="paperwork-late-result">{lateSend.error || `✓ ${lateSend.message}`}</span> : null}
                </div>
              ) : null}
              {lock.revisions.length ? <small>Revised {lock.revisions.length}x before: {lock.revisions.map((r) => `${r.revisedAt.slice(0, 10)} (${r.reason})`).join("; ")}</small> : null}
              {!revise ? <button type="button" className="paperwork-print" data-hpd-smoke="paperwork-revise" onClick={() => setRevise({ reason: "", outcome: "", armed: false })}>Revise paperwork</button> : (
                <div className="paperwork-revise" data-hpd-smoke="paperwork-revise-box">
                  <b>Why are you revising {selectedJobId}?</b>
                  <div className="paperwork-revise-picks">
                    {REVISE_PICKS.map(([k, label, reason, out]) => (
                      <button key={k} type="button" className={revise.reason === reason ? "is-on" : ""} data-hpd-smoke={`paperwork-revise-pick-${k}`} onClick={() => setRevise({ reason, outcome: out, armed: false })}>{label}</button>
                    ))}
                  </div>
                  <label>Reason (kept with the sent version)<input data-hpd-smoke="paperwork-revise-reason" value={revise.reason} placeholder="e.g. Checked WhatsApp: work completed 10/14" onChange={(e) => setRevise({ ...revise, reason: e.target.value, armed: false })} /></label>
                  {revise.outcome ? <small>The new paperwork will be: <b>{affidavitTemplateLabel(paperworkOutcomeFromValue(revise.outcome))}</b>. Then put the dates and check the preview.</small> : null}
                  <div className="paperwork-revise-actions">
                    <button type="button" className={revise.armed ? "is-armed" : ""} disabled={!revise.reason.trim()} data-hpd-smoke="paperwork-revise-go" onClick={() => void revisePaperwork()}>{revise.armed ? "✅ Tap again: revise it" : "Revise"}</button>
                    <button type="button" onClick={() => setRevise(null)}>Cancel</button>
                  </div>
                </div>
              )}
              <small>Revise when something changed after sending, e.g. no access was sent and later you got access. The sent version stays in the job&apos;s record.</small>
            </div>
          ) : null}
          {!selectedId || showJobPicker ? <span className={`paperwork-package-badge ${packageTone}`}>{affidavitTemplateLabel(outcome)}</span> : null}
          {pdfStatus ? (
            <p className="paperwork-pdf-status" aria-live="polite">
              {pdfStatus}
            </p>
          ) : null}

          {/* Built: the finished copy and Send come first; the form folds away until "✏️ Review / change" (owner,
              10 Nov: "with one click I should be able to generate the affidavit; a button to review everything,
              but not a long page or another page"). */}
          <div className={`paperwork-form-part${packagePreview ? " is-folded" : ""}`} data-hpd-smoke="paperwork-form-part">
          {selectedId && !showJobPicker ? (
            <div className="paperwork-job-summary" data-hpd-smoke="paperwork-job-summary">
              <div>
                <strong>{form.jobId}</strong>
                <span>{form.address || "Address not listed"}</span>
              </div>
              <div className="paperwork-job-summary-row">
                <span className={`paperwork-outcome-chip ${packageTone}`}>{packageStatusLabel(outcome)}</span>
                <b>{form.amount || "$0.00"}</b>
              </div>
              <button type="button" data-hpd-smoke="paperwork-change-job" onClick={() => setShowJobPicker(true)}>Change job or type</button>
            </div>
          ) : null}
          {/* ❓ 18 Dec (owner, ER10695: the package said Pending; the outcome was never saved): no outcome = ask it first, big. */}
          {selectedId && !showJobPicker && outcome === "pending" ? (
            <div className="paperwork-ask-outcome" data-hpd-smoke="paperwork-ask-outcome">
              <b>What happened at {form.jobId}?</b>
              <div>
                {([["refused_access", "⛔ Refused access"], ["no_access", "🔒 No access"], ["completed_by_others", "👥 Done by others"], ["work_completed", "✅ Work done"]] as const).map(([k, label]) => (
                  <button key={k} type="button" data-hpd-smoke={`paperwork-ask-${k}`} onClick={() => chooseOutcome(k)}>{label}</button>
                ))}
              </div>
            </div>
          ) : null}
          <div style={selectedId && !showJobPicker ? { display: "none" } : undefined}>
          <label className="paperwork-field">
            Select Job
            <select data-hpd-smoke="paperwork-job-select" value={selectedId} onChange={(event) => chooseJob(event.target.value)}>
              <option value="">Manual package</option>
              {jobs.slice(0, 700).map((job, index) => {
                const id = getJobId(job, `JOB-${index + 1}`);
                return (
                  <option value={id} key={`${id}-${index}`}>
                    {id} - {getJobAddress(job) || getJobBorough(job) || "No address"}
                  </option>
                );
              })}
            </select>
          </label>

          <div className="paperwork-package-actions" data-hpd-smoke="paperwork-package-type" aria-label="Package type">
            <button
              className={`package-choice ${outcome === "work_completed" || outcome === "partial_work_completed" ? "active" : ""}`}
              data-hpd-smoke="paperwork-type-work"
              type="button"
              onClick={() => choosePackage("work")}
            >
              <strong>Work Completed</strong>
              <span>Uses ITB description and work-completed affidavit.</span>
            </button>
            <button
              className={`package-choice no-work ${isNoWorkOutcome(outcome) ? "active" : ""}`}
              data-hpd-smoke="paperwork-type-no-work"
              type="button"
              onClick={() => choosePackage("no_work")}
            >
              <strong>No Work Completed</strong>
              <span>{noWorkSourceLine(outcome, form)}</span>
            </button>
          </div>

          </div>
          <div className="paperwork-summary-grid" style={selectedId && !showJobPicker ? { display: "none" } : undefined}>
            <div className="paperwork-summary-tile">
              <span>Job</span>
              <strong>{form.jobId || "Select job"}</strong>
              <small>{form.address || "Address from JSON"}</small>
            </div>
            <div className="paperwork-summary-tile">
              <span>Status</span>
              <strong>{form.affidavitReason}</strong>
              <small>{form.sourceStatus || "Choose package"}</small>
            </div>
            <div className="paperwork-summary-tile">
              <span>Charge</span>
              <strong>{form.amount || "$0.00"}</strong>
              <small>{isNoWorkOutcome(outcome) ? "Service charge from bid amount" : "Bid amount from ITB/COA"}</small>
            </div>
          </div>

          {/* Each outcome asks only what its affidavit needs (owner, 30 Oct: "for refused access you only need to fill the
              refused access part; why open everything ... make the affidavit a good flow; the invoice always goes with the
              affidavit"). Refused access: 1. the date, 2. who refused; name / relationship / phone are optional (the form
              prints DID NOT PROVIDE / SUPER). The date prints on the affidavit and on the invoice made with it. */}
          {outcome === "refused_access" ? (
            <div className={`refused-access-required ${refusedAccessNeedsDescription(outcome, form) ? "needs-description" : "ready"}`} data-hpd-smoke="paperwork-date-card">
              <div>
                <span>⛔ Refused access: 2 things for the affidavit</span>
                <strong>{refusedAccessNeedsDescription(outcome, form) ? "Describe the person who refused access" : `Refused on ${displayDate(form.secondAttempt || form.fieldDate) || "-"}`}</strong>
              </div>
              <label className="paperwork-field">
                1. Date refused
                <input
                  type="date"
                  data-hpd-smoke="paperwork-refused-date"
                  value={dateInputValue(form.secondAttempt || form.fieldDate)}
                  disabled={datesLocked} onChange={(event) => update("secondAttempt", displayDate(event.target.value))}
                />
                <small>Pick the real day, a past day too. It prints on the affidavit and on the invoice.</small>
              </label>
                {autoDates ? <p className="paperwork-auto-dates" role="status" data-hpd-smoke="paperwork-auto-dates">✨ Dates fixed: {autoDates.text} <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-auto-dates-undo" onClick={autoDates.undo}>Undo</button></p> : null}
                {(() => {
                  // 🗓 Old job, no access / refused (owner, 9 Nov): attempts inside the award window, or say they're right.
                  if (outcome !== "refused_access" || correction) return null;
                  const old = oldAttemptCheck({ omo: selectedId || "", award: getJobDate(selectedJob, "award"), first: "", second: form.secondAttempt || form.fieldDate, hpdStart: getJobDate(selectedJob, "start"), hpdComplete: getJobDate(selectedJob, "complete") });
                  if (!old) return null;
                  if (!old.before && datesOkKey === old.key) return <small className="paperwork-old-dates-ok" data-hpd-smoke="paperwork-old-attempts-ok">✓ You said these dates are right ({old.work}).</small>;
                  return (
                    <div className="paperwork-old-dates" role="alert" data-hpd-smoke="paperwork-old-attempts">
                      <p>{old.text}</p>
                      {old.before ? null : <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-old-attempts-ok-btn" onClick={() => setDatesOkKey(old.key)}>These dates are right (old job closed out later)</button>}
                    </div>
                  );
                })()}
              <label className="paperwork-field">
                2. Person who refused (description, item 7b)
                <input
                  data-hpd-smoke="paperwork-refused-who"
                  value={form.deniedDescription}
                  onChange={(event) => update("deniedDescription", event.target.value)}
                  placeholder={`Example: ${REFUSED_ACCESS_DESCRIPTION_EXAMPLE}`}
                />
                <button type="button" className="refused-description-default" onClick={() => update("deniedDescription", REFUSED_ACCESS_DESCRIPTION_EXAMPLE)}>
                  Use Male Tall Dark Hair
                </button>
              </label>
              {/* 3-4. Who they are (owner, 25 Nov, ER00332: "I should have been able to pick Tenant instead of the super ... it
                  could be the super, the tenant, the manager, and they could have a phone number I can provide"): out in the
                  open, not folded. Picking someone other than the super clears the super's name and phone. */}
              <div className="paperwork-refused-whois" data-hpd-smoke="paperwork-refused-more">
                <label className="paperwork-field">
                  3. Who refused: Super, Tenant, Manager… (7a)
                  <input data-hpd-smoke="paperwork-refused-relationship" value={form.deniedRelationship} onChange={(event) => update("deniedRelationship", event.target.value)} placeholder="SUPER (or type anyone)" />
                  <span className="paperwork-rel-chips" data-hpd-smoke="paperwork-rel-chips">{RELATIONSHIP_CHIPS.map((r) => <button key={r} type="button" className={(form.deniedRelationship || "SUPER").toUpperCase() === r ? "is-on" : undefined} onClick={() => pickRefuser(r)}>{r}</button>)}</span>
                </label>
                <div className="paperwork-grid">
                  <label className="paperwork-field">
                    4. Their name (optional)
                    <input data-hpd-smoke="paperwork-refused-name" value={form.deniedName} onChange={(event) => update("deniedName", event.target.value)} placeholder="DID NOT PROVIDE" />
                  </label>
                  <label className="paperwork-field">
                    Their phone (optional)
                    <input data-hpd-smoke="paperwork-refused-phone" type="tel" inputMode="tel" value={form.deniedPhone} onChange={(event) => update("deniedPhone", event.target.value)} placeholder="DID NOT PROVIDE" />
                  </label>
                </div>
              </div>
              <small>🧾 The invoice is made with this affidavit, dated {displayDate(form.secondAttempt || form.fieldDate) || "the refusal day"}.</small>
            </div>
          ) : null}

          {outcome === "completed_by_others" ? (
            <div className="refused-access-required ready" data-hpd-smoke="paperwork-date-card">
              <div>
                <span>👥 Done by others: 1 thing for the affidavit</span>
                <strong>{form.secondAttempt || form.fieldDate ? `Found done on ${displayDate(form.secondAttempt || form.fieldDate)}` : "Pick the date"}</strong>
              </div>
              <label className="paperwork-field">
                Date found done
                <input
                  type="date"
                  data-hpd-smoke="paperwork-by-others-date"
                  value={dateInputValue(form.secondAttempt || form.fieldDate)}
                  disabled={datesLocked} onChange={(event) => update("secondAttempt", displayDate(event.target.value))}
                />
                <small>Pick the real day, a past day too. It prints on the affidavit and on the invoice made with it.</small>
              </label>
            </div>
          ) : null}

          {outcome === "work_completed" || outcome === "partial_work_completed" ? (
            <div
              className={`refused-access-required package-charge-card ${workDatesProblem(form) || (outcome === "work_completed" && !hasWorkDescription(form)) || (outcome === "partial_work_completed" && (!form.partialReason.trim() || !form.partialWorkDone.trim())) ? "needs-description" : "ready"}`}
              data-hpd-smoke="paperwork-charge-card"
            >
              <div>
                <span>{outcome === "partial_work_completed" ? "Partial Work Charge" : "Work Completed Charge"}</span>
                <strong>Charge and work dates</strong>
                <small>Bid amount {form.bidAmount || "not listed"}. Change the charge if it differs from the bid.</small>
              </div>
              <label className="paperwork-field">
                Charge Amount
                <input
                  data-hpd-smoke="paperwork-charge-amount"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(event) => update("amount", event.target.value)}
                  placeholder={form.bidAmount || "$0.00"}
                />
              </label>
              {/* 🧾 Invoice check (idea list): the amount against the award, and the invoice date, before it goes out. */}
              {(() => {
                const lines = invoiceCheck({ outcome, amount: form.amount, bidAmount: form.bidAmount, invoiceDate: form.invoiceDate, workComplete: form.workComplete });
                return lines.length ? (
                  <ul className="paperwork-invoice-check" data-hpd-smoke="paperwork-invoice-check" aria-label="Invoice check">
                    {lines.map((l, i) => <li key={i} className={`is-${l.tone}`}>{l.tone === "ok" ? "✅" : "⚠️"} {l.text}</li>)}
                  </ul>
                ) : null;
              })()}
              {outcome === "work_completed" ? (
                <label className="paperwork-field">
                  Work description (prints on the invoice; from the ITB, edit if needed)
                  <textarea
                    data-hpd-smoke="paperwork-work-description"
                    rows={5}
                    value={isFallbackPackageDescription(form.description) ? "" : form.description}
                    onChange={(event) => update("description", event.target.value)}
                    placeholder="Type the scope of work from the ITB"
                  />
                  {hasWorkDescription(form) ? null : (
                    <small role="alert" data-hpd-smoke="paperwork-description-missing">The scope couldn&apos;t be read from this job&apos;s ITB. Open the ITB and type the scope here before generating.</small>
                  )}
                </label>
              ) : null}
              <div className="paperwork-grid">
                <label className="paperwork-field">
                  Work Started
                  <input
                    type="date"
                    data-hpd-smoke="paperwork-work-start"
                    value={dateInputValue(form.workStart || form.workComplete)}
                    disabled={datesLocked} onChange={(event) => update("workStart", displayDate(event.target.value))}
                  />
                </label>
                <label className="paperwork-field">
                  Work Completed
                  <input
                    type="date"
                    data-hpd-smoke="paperwork-work-complete"
                    value={dateInputValue(form.workComplete || form.fieldDate)}
                    disabled={datesLocked} onChange={(event) => update("workComplete", displayDate(event.target.value))}
                  />
                </label>
              </div>
              {workDatesProblem(form) ? <small data-hpd-smoke="paperwork-work-dates-status">{workDatesProblem(form)}</small> : null}
              {autoDates ? <p className="paperwork-auto-dates" role="status" data-hpd-smoke="paperwork-auto-dates">✨ Dates fixed: {autoDates.text} <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-auto-dates-undo" onClick={autoDates.undo}>Undo</button></p> : null}
              {(() => {
                if (correction) return null;
                const old = oldJobDateCheck({ omo: selectedId || "", award: getJobDate(selectedJob, "award"), start: form.workStart, complete: form.workComplete || form.fieldDate, hpdStart: getJobDate(selectedJob, "start"), hpdComplete: getJobDate(selectedJob, "complete") });
                if (!old) return null;
                if (datesOkKey === old.key) return <small className="paperwork-old-dates-ok" data-hpd-smoke="paperwork-old-dates-ok">✓ {autoDates ? "Kept as old-job dates" : "You said these dates are right"} ({old.work}).</small>;
                return (
                  <div className="paperwork-old-dates" role="alert" data-hpd-smoke="paperwork-old-dates">
                    <b>⚠️ Check the dates</b>
                    <p>{old.text}</p>
                    <p className="paperwork-old-dates-tip">Look at your photos or WhatsApp for the day you did it. HPD asks to confirm dates that don&apos;t match.</p>
                    {old.suggest ? <button type="button" className="paperwork-print" data-hpd-smoke="paperwork-old-dates-use" onClick={() => { update("workStart", old.suggest!.start); update("workComplete", old.suggest!.complete); }}>Use HPD&apos;s dates: {old.suggest.start} – {old.suggest.complete}</button> : null}
                    <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-old-dates-ok-btn" onClick={() => setDatesOkKey(old.key)}>These dates are right</button>
                  </div>
                );
              })()}
              {outcome === "partial_work_completed" ? (
                <label className="paperwork-field">
                  What work was completed? (invoice description)
                  <textarea
                    data-hpd-smoke="paperwork-partial-done"
                    value={form.partialWorkDone}
                    onChange={(event) => update("partialWorkDone", event.target.value)}
                    placeholder="Example: INSTALLED 3 SELF CLOSING HINGES AT APT 1B ENTRANCE DOOR"
                  />
                </label>
              ) : null}
              <label className="paperwork-field">
                Invoice materials - one per line, name only (no quantity needed)
                <textarea
                  data-hpd-smoke="paperwork-materials"
                  rows={8}
                  value={form.materialsText || materialsToText(packageMaterials(form, outcome, measuredAll[String(selectedId || "").toUpperCase()]))}
                  onChange={(event) => update("materialsText", event.target.value)}
                />
                <small>Filled from the {outcome === "partial_work_completed" ? "work completed" : "job scope"}, item by item (which door or place each one is for). Edit, add or remove lines; max 12.</small>
                {form.materialsText ? (
                  <button type="button" className="refused-description-default" onClick={() => update("materialsText", "")}>
                    Rebuild From Scope
                  </button>
                ) : null}
              </label>
              {outcome === "partial_work_completed" ? (
                <label className="paperwork-field">
                  Why was the work only partially completed? (item 6)
                  <select
                    data-hpd-smoke="paperwork-partial-reason-preset"
                    value=""
                    onChange={(event) => {
                      if (event.target.value) update("partialReason", event.target.value);
                      event.target.value = "";
                    }}
                  >
                    <option value="">Pick a common reason...</option>
                    {PARTIAL_REASON_PRESETS.map((reason) => (
                      <option key={reason} value={reason}>{reason}</option>
                    ))}
                  </select>
                  <textarea
                    data-hpd-smoke="paperwork-partial-reason"
                    value={form.partialReason}
                    onChange={(event) => update("partialReason", event.target.value)}
                    placeholder="Example: ADDITIONAL WORK WAS NEEDED"
                  />
                  {partialAuto === String(selectedId || "").toUpperCase() && form.partialReason.startsWith("NOT DONE:") ? (
                    <small data-hpd-smoke="paperwork-partial-reason-auto">🚫 Filled from your worker's Can't do places. Change it if you want.</small>
                  ) : null}
                </label>
              ) : null}
            </div>
          ) : null}

          {outcome === "no_access" ? (() => {
            const problem = noAccessDetailsProblem(form);
            return (
              <div className={`refused-access-required no-access-card ${problem ? "needs-description" : "ready"}`} data-hpd-smoke="paperwork-no-access-card">
                <div>
                  <span>No Access - Items 4a and 4b</span>
                  <strong>{problem ? "Attempt details needed" : "Attempt details ready"}</strong>
                  <small data-hpd-smoke="paperwork-no-access-status">{problem || "Attempts are at least 72 hours apart."}</small>
                </div>
                <div className="paperwork-grid">
                  <label className="paperwork-field">
                    1st Attempt
                    <input
                      type="date"
                      data-hpd-smoke="paperwork-attempt-1"
                      value={dateInputValue(form.firstAttempt)}
                      disabled={datesLocked} onChange={(event) => update("firstAttempt", displayDate(event.target.value))}
                    />
                  </label>
                  <label className="paperwork-field">
                    2nd Attempt (72+ hrs later)
                    <input
                      type="date"
                      data-hpd-smoke="paperwork-attempt-2"
                      value={dateInputValue(form.secondAttempt)}
                      disabled={datesLocked} onChange={(event) => update("secondAttempt", displayDate(event.target.value))}
                    />
                  </label>
                </div>
                {outcome === "no_access" || outcome === "refused_access" ? autoDates ? <p className="paperwork-auto-dates" role="status" data-hpd-smoke="paperwork-auto-dates">✨ Dates fixed: {autoDates.text} <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-auto-dates-undo" onClick={autoDates.undo}>Undo</button></p> : null : null}
                {(() => {
                  // 🗓 Old job, no access / refused (owner, 9 Nov): attempts inside the award window, or say they're right.
                  if (outcome !== "no_access" || correction) return null;
                  const old = oldAttemptCheck({ omo: selectedId || "", award: getJobDate(selectedJob, "award"), first: outcome === "no_access" ? form.firstAttempt : "", second: form.secondAttempt || form.fieldDate, hpdStart: getJobDate(selectedJob, "start"), hpdComplete: getJobDate(selectedJob, "complete") });
                  if (!old) return null;
                  if (!old.before && datesOkKey === old.key) return <small className="paperwork-old-dates-ok" data-hpd-smoke="paperwork-old-attempts-ok">✓ You said these dates are right ({old.work}).</small>;
                  return (
                    <div className="paperwork-old-dates" role="alert" data-hpd-smoke="paperwork-old-attempts">
                      <p>{old.text}</p>
                      {old.attempts && outcome === "no_access" ? <button type="button" className="paperwork-print" data-hpd-smoke="paperwork-old-attempts-use" onClick={() => { update("firstAttempt", old.attempts!.first); update("secondAttempt", old.attempts!.second); }}>Use HPD&apos;s window: {old.attempts.first} and {old.attempts.second}</button> : null}
                      {old.before ? null : <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-old-attempts-ok-btn" onClick={() => setDatesOkKey(old.key)}>These dates are right (old job closed out later)</button>}
                    </div>
                  );
                })()}
                {form.tenantPhone ? (
                  <>
                    <small>Tenant phone {form.tenantPhone}. Enter the dates you called.</small>
                    <div className="paperwork-grid">
                      <label className="paperwork-field">
                        1st Call
                        <input
                          type="date"
                          data-hpd-smoke="paperwork-call-1"
                          value={dateInputValue(form.phone1Date)}
                          onChange={(event) => update("phone1Date", displayDate(event.target.value))}
                        />
                      </label>
                      <label className="paperwork-field">
                        2nd Call
                        <input
                          type="date"
                          data-hpd-smoke="paperwork-call-2"
                          value={dateInputValue(form.phone2Date)}
                          onChange={(event) => update("phone2Date", displayDate(event.target.value))}
                        />
                      </label>
                    </div>
                  </>
                ) : (
                  <label className="paperwork-field">
                    No phone number - prints on item 4b
                    <input
                      data-hpd-smoke="paperwork-phone-note"
                      value={form.phoneNote}
                      onChange={(event) => update("phoneNote", event.target.value)}
                      placeholder={noTelephoneNote(true)}
                    />
                  </label>
                )}
              </div>
            );
          })() : null}

          <details className="paperwork-advanced">
            <summary>More details (invoice number, contractor, addresses)</summary>
            <div className="paperwork-advanced-body">
          <div className="paperwork-grid">
            <label className="paperwork-field">
              Invoice Number
              <input value={form.invoiceNo} onChange={(event) => update("invoiceNo", event.target.value)} />
            </label>
            <label className="paperwork-field">
              Invoice Date (prints as the closing date: work completed, the refusal or the last attempt)
              <input readOnly data-hpd-smoke="paperwork-invoice-date" value={displayDate(isNoWorkOutcome(outcome) ? form.secondAttempt || form.fieldDate : form.workComplete || form.fieldDate)} />
            </label>
          </div>

          <label className="paperwork-field">
            Job / OMO
            <input value={form.jobId} onChange={(event) => update("jobId", event.target.value)} />
          </label>

          <label className="paperwork-field">
            Address
            <input value={form.address} onChange={(event) => update("address", event.target.value)} />
          </label>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              Location
              <input value={form.location} onChange={(event) => update("location", event.target.value)} />
            </label>
            <label className="paperwork-field">
              Borough
              <input value={form.borough} onChange={(event) => update("borough", event.target.value)} />
            </label>
          </div>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              Bid Amount
              <input value={form.bidAmount} onChange={(event) => update("bidAmount", event.target.value)} placeholder="$0.00" />
            </label>
            <label className="paperwork-field">
              Charge Amount
              <input value={form.amount} onChange={(event) => update("amount", event.target.value)} placeholder="$0.00" />
            </label>
          </div>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              Signer
              <input value={form.signer} onChange={(event) => update("signer", event.target.value)} placeholder="Printed name" />
            </label>
          </div>

          <label className="paperwork-field">
            Invoice Description
            <textarea value={form.description} onChange={(event) => update("description", event.target.value)} />
          </label>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              Work Start
              <input value={form.workStart} disabled={datesLocked} onChange={(event) => update("workStart", event.target.value)} />
            </label>
            <label className="paperwork-field">
              Work Complete / Field Date
              <input value={form.workComplete} disabled={datesLocked} onChange={(event) => update("workComplete", event.target.value)} />
            </label>
          </div>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              No Access 1st Attempt
              <input value={form.firstAttempt} disabled={datesLocked} onChange={(event) => update("firstAttempt", event.target.value)} />
            </label>
            <label className="paperwork-field">
              No Access 2nd / Refusal Date
              <input value={form.secondAttempt} disabled={datesLocked} onChange={(event) => update("secondAttempt", event.target.value)} />
            </label>
          </div>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              Denied By Name
              <input value={form.deniedName} onChange={(event) => update("deniedName", event.target.value)} />
            </label>
            <label className="paperwork-field">
              Relationship
              <input value={form.deniedRelationship} onChange={(event) => update("deniedRelationship", event.target.value)} placeholder="SUPER" /><span className="paperwork-rel-chips" data-hpd-smoke="paperwork-rel-chips">{RELATIONSHIP_CHIPS.map((r) => <button key={r} type="button" className={form.deniedRelationship.toUpperCase() === r ? "is-on" : undefined} onClick={() => update("deniedRelationship", r)}>{r}</button>)}</span>
            </label>
          </div>

          <div className="paperwork-grid">
            <label className="paperwork-field">
              Individual Description
              <input value={form.deniedDescription} onChange={(event) => update("deniedDescription", event.target.value)} placeholder="MALE TALL DARK HAIR" />
            </label>
            <label className="paperwork-field">
              Telephone
              <input value={form.deniedPhone} onChange={(event) => update("deniedPhone", event.target.value)} />
            </label>
          </div>

          <label className="paperwork-field">
            Affidavit Reason
            <input value={form.affidavitReason} onChange={(event) => update("affidavitReason", event.target.value)} />
          </label>

          <label className="paperwork-field">
            Notes / Scope
            <textarea value={form.notes} onChange={(event) => update("notes", event.target.value)} />
          </label>
            </div>
          </details>
          </div>

          {!packagePreview && editingPackage && packageNotaryRef.current ? (
            <div className="pkg-update-bar" data-hpd-smoke="paperwork-update-package">
              <small>Signatures and the notary&apos;s approval are kept.</small>
              <button type="button" className="paperwork-print" disabled={!canGeneratePackage} onClick={rebuildPackage}>
                Update package
              </button>
            </div>
          ) : null}

          {resumed && !packagePreview ? (
            <p className="paperwork-resumed" data-hpd-smoke="paperwork-resumed">
              ↩ Picked up where you left off ({new Date(resumed.at).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}): what happened and the dates you entered are back.
              <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-start-over" onClick={() => { clearDraft(selectedId); window.location.reload(); }}>Start over</button>
            </p>
          ) : null}
          {selectedJob && !packagePreview ? (
            <p className="paperwork-affidavit-version" data-hpd-smoke="paperwork-affidavit-version" data-legacy={affidavitForm(selectedJob)?.legacy ? "1" : "0"}>
              📄 {affidavitForm(selectedJob)?.label || "Award date missing: check it before the affidavit is made"}
            </p>
          ) : null}

          {/* ✍️ Signatures (9 Nov): they go on by themselves when the package is made; the cards fold away once both are
              saved (open them to change). Corrections use the same saved copies. */}
          {!packagePreview ? (
            <>
            {/* 📷 Your real signature (owner, 10 Nov: "make my signature more real; can I upload a sample"): a photo of it
                on white paper becomes the ink on every copy. Shown up front while the typed stand-in is in use. */}
            <div className={`paperwork-real-sig${realSigTyped ? " is-typed" : ""}`} data-hpd-smoke="paperwork-real-sig">
              {realSigPreview ? <img src={realSigPreview} alt="Your signature" /> : null}
              <span>{realSigTyped ? "✍️ Your signature is typed letters now. Upload a photo of your real one (sign on white paper):" : "✍️ Your signature on every copy."}</span>
              <button type="button" className={realSigTyped ? "paperwork-print" : "paperwork-secondary"} data-hpd-smoke="paperwork-real-sig-upload" onClick={() => realSigFile.current?.click()}>📷 {realSigTyped ? "Upload my real signature" : "Change it (photo)"}</button>
              <input ref={realSigFile} hidden type="file" accept="image/*" data-hpd-smoke="paperwork-real-sig-file" onChange={(e) => void useRealSignature(e.target.files?.[0])} />
              {realSigMsg ? <small data-hpd-smoke="paperwork-real-sig-msg">{realSigMsg}</small> : null}
            </div>
            </>
          ) : null}
          {!packagePreview && !correction && savedBoth ? (
            <details className="paperwork-sign-auto" data-hpd-smoke="paperwork-sign-auto">
              <summary>✍️ Your signature and the notary go on by themselves · notary dated {displayDate(packageDay(form, outcome))} · tap to change</summary>
          {!packagePreview && !correction ? <SignatureCard signer={form.signer} onChange={rememberSignature} /> : null}

              {!packagePreview && !correction && !(editingPackage && packageNotaryRef.current) ? (
                <NotaryCard
                  key={notaryKey}
                  minDate={
                    (outcome === "work_completed" || outcome === "partial_work_completed"
                      ? dateInputValue(form.workComplete || form.fieldDate)
                      : dateInputValue(form.secondAttempt || form.fieldDate)) || todayIsoDate()
                  }
                  defaultName={DEFAULT_NOTARY_NAME}
                  onApprove={rememberNotary}
                  autoApprove={autoGeneratePackage}
                />
              ) : null}

            </details>
          ) : (
            <>
          {!packagePreview && !correction ? <SignatureCard signer={form.signer} onChange={rememberSignature} /> : null}

          {!packagePreview && !correction && !(editingPackage && packageNotaryRef.current) ? (
            <NotaryCard
              key={notaryKey}
              minDate={
                (outcome === "work_completed" || outcome === "partial_work_completed"
                  ? dateInputValue(form.workComplete || form.fieldDate)
                  : dateInputValue(form.secondAttempt || form.fieldDate)) || todayIsoDate()
              }
              defaultName={DEFAULT_NOTARY_NAME}
              onApprove={rememberNotary}
              autoApprove={autoGeneratePackage}
            />
          ) : null}

            </>
          )}

          {correction && !packagePreview ? (
            <div className="paperwork-correction" data-hpd-smoke="paperwork-correction">
              <b>❗ Correcting HPD&apos;s rejection of {correction.rejectedAt}{correction.attempt ? ` (${correction.attempt} ATTEMPT)` : ""}</b>
              {selectedId && fixQueue.some((q) => q.omo === selectedId.toUpperCase()) ? (
                <div className="pkg-fix-next" data-hpd-smoke="paperwork-fix-progress">
                  <small>Fixing one by one · {fixQueue.findIndex((q) => q.omo === selectedId.toUpperCase()) + 1} of {fixQueue.length}</small>
                  {queueAfter(selectedId).length ? <a className="paperwork-secondary" data-hpd-smoke="paperwork-fix-skip-early" href={nextFixHref(queueAfter(selectedId)[0])} onClick={() => skipToEnd(selectedId)}>Skip this one → {queueAfter(selectedId)[0].omo}</a> : null}
                </div>
              ) : null}
              {correction.reason ? <span>HPD: {correction.reason}</span> : null}
              {/* 🔎 HPD's marked-up copy right on the fix page (9 Nov). */}
              <HpdMarked threadId={markedThread} omo={selectedJobId} light />
              {/* 🗓 Line 2 (owner, 9 Nov: "line 2 date needs to be the confirmation of award date"): shown on every
                  correction, with what the original said when it was read from your sent email. */}
              {(() => {
                const form = affidavitForm(selectedJob);
                const award = getJobDate(selectedJob, "award");
                if (!form || !(outcome === "work_completed" || outcome === "partial_work_completed")) return null;
                const was = isoDay(sentDates?.awardDate);
                return form.legacy ? (
                  <p className="paperwork-line2" data-hpd-smoke="paperwork-line2">🗓 Line 2 (&quot;That on ___ I was directed by HPD&quot;) = <b>{usDay(isoDay(award))}</b>, the Confirmation of Award date.{was && was !== isoDay(award) ? <> The one you sent said <s>{usDay(was)}</s>: this fixes it.</> : null}</p>
                ) : <p className="paperwork-line2" data-hpd-smoke="paperwork-line2">🗓 New HPD form: line 2 names the Confirmation of Award (awarded {usDay(isoDay(award))}); there is no date to fill there.</p>;
              })()}
              <small>Fix the details above, then preview the corrected package. Nothing is marked or sent until you check the preview and save it. Your signature and the notary&apos;s go on by themselves (a copy), with the affidavit and notary stamp dated the day you redo it (<b>{displayDate(affidavitDay(form, outcome))}</b>). Everything else stays as sent. The paperwork check runs first.</small>
              <label className="paperwork-fix-day" data-hpd-smoke="paperwork-fix-day" style={{ display: "grid", gap: 4, fontSize: 17, fontWeight: 700 }}>📅 Affidavit date (the day of the correction)
                <input type="date" value={fixDay || todayIsoDate()} onChange={(e) => setFixDay(e.target.value)} style={{ fontSize: 18, minHeight: 44 }} />
              </label>
              {outcome === "pending" ? (
                <div className="paperwork-correction-outcome" data-hpd-smoke="paperwork-correction-outcome">
                  <b>What happened on this job?</b>
                  <div>
                    {([["work_completed", "Work done"], ["partial_work_completed", "Partial work"], ["no_access", "No access"], ["refused_access", "Refused access"], ["completed_by_others", "Done by others"]] as const).map(([value, label]) => (
                      <button key={value} type="button" onClick={() => chooseOutcome(value)}>{label}</button>
                    ))}
                  </div>
                </div>
              ) : null}
              {sentDatesUsed && sentDates ? (
                <div className={`paperwork-correction-sent${datesLocked ? " is-locked" : ""}`} data-hpd-smoke="paperwork-correction-sent">
                  <p>{datesLocked ? "🔒" : "📨"} Same dates as the original you sent HPD{sentDates.sentAt ? ` on ${displayDate(sentDates.sentAt)}` : ""}: {[sentDates.workStart ? `work started ${displayDate(sentDates.workStart)}` : "", sentDates.workComplete ? `completed ${displayDate(sentDates.workComplete)}` : "", sentDates.attempt1 ? `1st attempt ${displayDate(sentDates.attempt1)}` : "", sentDates.attempt2 ? `2nd attempt ${displayDate(sentDates.attempt2)}` : "", sentDates.refused ? `refused ${displayDate(sentDates.refused)}` : "", sentDates.doneByOthers ? `found done ${displayDate(sentDates.doneByOthers)}` : ""].filter(Boolean).join(", ") || "the dates on it"}.{datesLocked ? " They stay the same: only fix the mistake HPD pointed out." : " Unlocked: change only the date HPD asked about."}</p>
                  {datesLocked ? <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-dates-unlock" onClick={() => setDatesUnlocked(true)}>HPD asked to change a date</button>
                    : <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-dates-relock" onClick={() => { setDatesUnlocked(false); setSentDatesUsed(false); }}>🔒 Put the original dates back</button>}
                </div>
              ) : null}
              {outcome === "work_completed" || outcome === "partial_work_completed" ? (
                <div className="paperwork-correction-dates" data-hpd-smoke="paperwork-correction-dates">
                  <b>Work dates on this correction</b>
                  <small>Use the real dates (the ones on the paperwork you sent HPD), not today.</small>
                  <div>
                    <label>Work started<input type="date" data-hpd-smoke="paperwork-correction-start" value={dateInputValue(form.workStart)} disabled={datesLocked} onChange={(e) => update("workStart", displayDate(e.target.value))} /></label>
                    <label>Work completed<input type="date" data-hpd-smoke="paperwork-correction-complete" value={dateInputValue(form.workComplete)} disabled={datesLocked} onChange={(e) => update("workComplete", displayDate(e.target.value))} /></label>
                  </div>
                </div>
              ) : null}
              {outcome === "no_access" || outcome === "refused_access" || outcome === "completed_by_others" ? (
                <div className="paperwork-correction-dates" data-hpd-smoke="paperwork-correction-nowork">
                  <b>{outcome === "no_access" ? "Access attempts on this correction" : outcome === "refused_access" ? "The refusal on this correction" : "When you found the work done"}</b>
                  <small>Use the real dates (the ones on the paperwork you sent HPD), not today.</small>
                  <div>
                    {outcome === "no_access" ? <label>1st attempt<input type="date" data-hpd-smoke="paperwork-correction-attempt1" value={dateInputValue(form.firstAttempt)} disabled={datesLocked} onChange={(e) => update("firstAttempt", displayDate(e.target.value))} /></label> : null}
                    <label>{outcome === "no_access" ? "2nd attempt" : outcome === "refused_access" ? "Date refused" : "Date found done"}<input type="date" data-hpd-smoke="paperwork-correction-attempt2" value={dateInputValue(form.secondAttempt)} disabled={datesLocked} onChange={(e) => update("secondAttempt", displayDate(e.target.value))} /></label>
                    {outcome === "no_access" && form.tenantPhone ? <label>1st call to tenant<input type="date" data-hpd-smoke="paperwork-correction-call1" value={dateInputValue(form.phone1Date)} onChange={(e) => update("phone1Date", displayDate(e.target.value))} /></label> : null}
                    {outcome === "no_access" && form.tenantPhone ? <label>2nd call<input type="date" value={dateInputValue(form.phone2Date)} onChange={(e) => update("phone2Date", displayDate(e.target.value))} /></label> : null}
                  </div>
                  {outcome === "refused_access" ? (
                    <div className="paperwork-correction-text">
                      <label>Name given<input value={form.deniedName} placeholder="or DID NOT PROVIDE" onChange={(e) => update("deniedName", e.target.value)} /></label>
                      <label>Relationship<input value={form.deniedRelationship} placeholder="SUPER, TENANT, OWNER…" onChange={(e) => update("deniedRelationship", e.target.value)} /><span className="paperwork-rel-chips" data-hpd-smoke="paperwork-rel-chips">{RELATIONSHIP_CHIPS.map((r) => <button key={r} type="button" className={form.deniedRelationship.toUpperCase() === r ? "is-on" : undefined} onClick={() => update("deniedRelationship", r)}>{r}</button>)}</span></label>
                      <label>Description<input data-hpd-smoke="paperwork-correction-described" value={form.deniedDescription} placeholder={REFUSED_ACCESS_DESCRIPTION_EXAMPLE} onChange={(e) => update("deniedDescription", e.target.value)} /></label>
                      <label>Their phone<input value={form.deniedPhone} placeholder="or DID NOT PROVIDE" onChange={(e) => update("deniedPhone", e.target.value)} /></label>
                    </div>
                  ) : null}
                </div>
              ) : null}
              {correction.reason ? <button className="paperwork-print is-autofix" data-hpd-smoke="paperwork-autofix" type="button" disabled={!canGeneratePackage || packageBusy} onClick={runAutoFix}>✨ Auto-fix from HPD&apos;s reason</button> : null}
              {autoFixed ? (
                <div className="paperwork-autofixed" data-hpd-smoke="paperwork-autofixed">
                  <b>✨ Auto-fixed{autoFixed.changes.length ? `: ${autoFixed.changes.length} change${autoFixed.changes.length === 1 ? "" : "s"}` : ": nothing needed changing"}</b>
                  <ul>
                    {autoFixed.changes.map((c) => <li key={c.field} data-hpd-smoke="paperwork-autofix-change">{c.label}: {c.from ? <s>{c.from}</s> : <i>empty</i>} → <b>{c.to}</b></li>)}
                    {autoFixed.notes.map((n) => <li key={n} className="is-note">✓ {n}</li>)}
                    {autoFixed.checks.map((n) => <li key={n} className="is-check" data-hpd-smoke="paperwork-autofix-check">⚠️ {n}</li>)}
                  </ul>
                </div>
              ) : null}
              <button ref={previewButton} className="paperwork-print" data-hpd-smoke="paperwork-generate-correction" type="button" disabled={!canGeneratePackage || packageBusy} onClick={() => {
                setCorrectionSaved("");
                // An older job with no recorded work dates gets today's date by default: never put that on a correction.
                const today = displayDate(todayIsoDate());
                const award = calendarDay(getJobDate(selectedJob, "award"));
                const old = award !== null && calendarDay(todayIsoDate())! - award > 14;
                // The dates that would print (an empty date falls back to the field date, which defaults to today).
                const printedComplete = displayDate(form.workComplete || form.fieldDate);
                const printedStart = displayDate(form.workStart || form.workComplete || form.fieldDate);
                const printedFirst = displayDate(form.firstAttempt || form.fieldDate);
                const printedSecond = displayDate(form.secondAttempt || form.fieldDate);
                if ((outcome === "work_completed" || outcome === "partial_work_completed") && old && (printedComplete === today || printedStart === today)) {
                  setPdfStatus("Enter the real work dates above (the ones on the paperwork you sent HPD). Today's date would be wrong on this job.");
                  return;
                }
                // No access / refused / done by others: an empty date falls back to today, just as wrong.
                if ((outcome === "no_access" || outcome === "refused_access" || outcome === "completed_by_others") && old && (printedSecond === today || (outcome === "no_access" && printedFirst === today))) {
                  setPdfStatus(outcome === "no_access" ? "Enter both access attempt dates above (the real ones, at least 72 hours apart)." : outcome === "refused_access" ? "Enter the date you were refused above." : "Enter the date you found the work done above.");
                  return;
                }
                void generateCompletePackage(false, true, true);
              }}>
                {packageBusy ? "Making the preview…" : "👁 Preview the corrected package"}
              </button>
              {!canGeneratePackage && !packageBusy ? (
                <p className="paperwork-correction-status" data-hpd-smoke="paperwork-correction-why">
                  {packageJobLoading || (selectedId && !selectedJob) ? "Loading this job's details…" : outcome === "pending" ? "Pick what happened on this job (above) to make the preview." : "Can't make the preview yet."}
                </p>
              ) : null}
              {pdfStatus ? <p className="paperwork-correction-status" data-hpd-smoke="paperwork-correction-status" aria-live="polite">{pdfStatus}</p> : null}
            </div>
          ) : null}
          {photoDate && photoDate.jobId === (form.jobId || selectedId).toUpperCase() ? (() => {
            const choice = chosenPhotoDate(photoDate.jobId, photoDate);
            const what = outcome === "no_access" ? "no access" : outcome === "refused_access" ? "refused access" : outcome === "completed_by_others" ? "done by others" : "";
            return (
              <section className="paperwork-photo-date" data-hpd-smoke="paperwork-photo-date" data-choice={choice || "ask"}>
                <b>📅 The {what ? `${what} ` : ""}photo{photoDate.count === 1 ? "" : "s"} say{photoDate.count === 1 ? "s" : ""} <span>{photoDate.from}</span>. Your affidavit says <span>{photoDate.to}</span>.</b>
                <p>Put {photoDate.to} on the photo{photoDate.count === 1 ? "" : "s"} in the email, so they match?</p>
                <div>
                  <button type="button" data-hpd-smoke="paperwork-photo-date-match" aria-pressed={choice === "match"} onClick={() => pickPhotoDate(photoDate.jobId, photoDate, "match")}>✅ Yes, put {photoDate.to}</button>
                  <button type="button" data-hpd-smoke="paperwork-photo-date-keep" aria-pressed={choice === "keep"} onClick={() => pickPhotoDate(photoDate.jobId, photoDate, "keep")}>Keep {photoDate.from}</button>
                </div>
                {choice ? <small data-hpd-smoke="paperwork-photo-date-picked">{choice === "match" ? `✓ The photos in the email will say ${photoDate.to}${what ? ` and ${what.toUpperCase()}` : ""}. Your saved photos don't change.` : `✓ The photos keep ${photoDate.from}.`}</small> : null}
              </section>
            );
          })() : null}
          {!packagePreview ? (
            <details className="paperwork-more-options" open={!autoGeneratePackage} data-hpd-smoke="paperwork-more-options">
            <summary>{autoGeneratePackage ? "More options: build now, PDF only, print copy" : "Make the package"}</summary>
            <div className="paperwork-generate-choice" data-hpd-smoke="paperwork-generate-choice" aria-label="Package media choice">
              <button className="paperwork-print" data-hpd-smoke="paperwork-generate-full-package" type="button" onClick={() => generateCompletePackage(true)} disabled={!canGeneratePackage}>
                {packageJobLoading ? "Loading Job Data..." : "Generate Email Package"}
              </button>
              <button className="paperwork-secondary paperwork-pdf-only" data-hpd-smoke="paperwork-generate-pdf-only" type="button" onClick={() => generateCompletePackage(false)} disabled={!canGeneratePackage}>
                Affidavit + Invoice Only
              </button>
              <button className="paperwork-secondary paperwork-pdf-only" data-hpd-smoke="paperwork-generate-print" type="button" onClick={() => generateCompletePackage(false, true, true)} disabled={!canGeneratePackage}>
                Print Copy (sign in ink + notary)
              </button>
              {/* 1 Dec (owner, EQ31299: "Generate email package is not working"): the reason it stopped showed only at the top of the page,
                  off screen on the phone. It shows here under the buttons, with a jump to the box that needs filling in. */}
              {(() => {
                const missing = outcome === "no_access" ? noAccessDetailsProblem(form) : "";
                const why = pdfStatus || (missing ? `Before the package: ${missing}` : "");
                if (!why) return null;
                const goTo = () => {
                  const field = document.querySelector<HTMLInputElement>(/item 4b/.test(missing) ? '[data-hpd-smoke="paperwork-call-1"]' : '[data-hpd-smoke="paperwork-attempt-1"]');
                  field?.scrollIntoView({ behavior: "smooth", block: "center" });
                  window.setTimeout(() => field?.focus(), 400);
                };
                return (
                  <p className="paperwork-pdf-status" data-hpd-smoke="paperwork-generate-status" aria-live="polite">
                    {why}
                    {missing ? <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-generate-goto" onClick={goTo}>✏️ Fill it in ›</button> : null}
                  </p>
                );
              })()}
              <small>{packageJobLoading ? "Loading COA address and ITB page 3 description before package creation." : "Email ZIP limit: 18 MB. Saved media stays unchanged."}</small>
            </div>
            </details>
          ) : null}
          {packagePreview ? (
            <div className="paperwork-package-review pkg-review" data-hpd-smoke="paperwork-package-review">
              {!correction && !packageApproved && alreadySentMap[String(packagePreview.jobId || "").toUpperCase()]?.sentAt ? <p className="pkg-already-sent" data-hpd-smoke="paperwork-already-sent" role="alert" style={{ background: "#fff4cc", border: "2px solid #e0a800", borderRadius: 10, padding: "10px 12px", margin: "8px 0", fontSize: 17, fontWeight: 700 }}>⚠ {String(packagePreview.jobId).toUpperCase()} was already sent to HPD on {displayDate(alreadySentMap[String(packagePreview.jobId).toUpperCase()].sentAt as string)}{(alreadySentMap[String(packagePreview.jobId).toUpperCase()].count || 0) > 1 ? ` (${alreadySentMap[String(packagePreview.jobId).toUpperCase()].count} times)` : ""}. Only send it again if HPD asked for a fix.</p> : null}
              <div className="pkg-review-head">
                <div>
                  <span className={`pkg-review-status ${packageApproved ? "approved" : ""}`}>{packageApproved ? (delivery?.emailed ? "Emailed & saved to Drive" : "Approved & saved") : delivery?.working ? "Sending..." : "Review before approving"}</span>
                  <h3>{packagePreview.jobId}</h3>
                  <p>{packageStatusLabel(outcome)} · Total {form.amount || "$0.00"}</p>
                </div>
                <button type="button" className="pkg-edit" data-hpd-smoke="paperwork-package-edit" onClick={editPackageDetails}>
                  ✏️ Review / change
                </button>
              </div>

              {vtSend && (!packagePreview.printCopy || correction) ? (
                <div className="pkg-vt-send" data-hpd-smoke="paperwork-vt-send">
                  <b>📤 {correction ? "Send the fixed copy back" : "Send to vendor tracking"}: {vtSend.name || "HPD"} &lt;{vtSend.to}&gt;</b>
                  <small>{correction ? "The corrected copy (shown below) is attached. Look it over first." : "The signed copy (shown below) is attached. Look it over first."}</small>
                  {correction ? <label>To<input type="email" inputMode="email" data-hpd-smoke="paperwork-vt-to" value={vtSend.to} onChange={(e) => setVtSend({ ...vtSend, to: e.target.value.trim().toLowerCase(), name: "", armed: false })} /></label> : null}
                  <label>Subject<input value={vtSend.subject} onChange={(e) => setVtSend({ ...vtSend, subject: e.target.value.replace(/[\r\n]/g, " "), armed: false })} /></label>
                  <label>Message<textarea rows={7} data-hpd-smoke="paperwork-vt-text" value={vtSend.text} onChange={(e) => setVtSend({ ...vtSend, text: e.target.value, armed: false })} /></label>
                  <div className="pkg-vt-actions">
                    <button type="button" className={vtSend.armed ? "is-armed" : ""} data-hpd-smoke="paperwork-vt-send-btn" disabled={vtSend.sent || vtSend.status === "Sending…"} onClick={() => void sendToVendorTracking(false)}>{vtSend.sent ? "✓ Sent" : vtSend.armed ? `✅ Tap again: send to ${vtSend.to}` : "📤 Send with the PDF"}</button>
                    <button type="button" data-hpd-smoke="paperwork-vt-me" disabled={vtSend.status === "Sending…"} onClick={() => void sendToVendorTracking(true)}>📨 Send to me first</button>
                  </div>
                  {vtSend.status ? <p data-hpd-smoke="paperwork-vt-status">{vtSend.status}</p> : null}
                  {vtSend.sent ? (() => {
                    // ✅ Sent, marked, archived → on to the next (owner, 10 Nov: "approve, send, mark it, archive it right
                    // away ... go to the next notice"): the next fix in 4 s by itself (Stay keeps you here); none left →
                    // back to the notices on the map.
                    const next = selectedId ? queueAfter(selectedId)[0] : undefined;
                    const back = () => { try { sessionStorage.setItem("hpd-resume-v1", JSON.stringify({ board: false, withMap: false, filter: "notices", kind: "priority" })); } catch { /* private mode */ } };
                    return next ? (
                      <p className="pkg-vt-next" data-hpd-smoke="paperwork-vt-next">
                        {autoNextIn > 0 ? `✓ Archived. Next: ${next.omo} in ${autoNextIn} s` : `✓ Archived.`}{" "}
                        <a href={nextFixHref(next)} data-hpd-smoke="paperwork-vt-next-go">Next: {next.omo} →</a>
                        {autoNextIn > 0 ? <button type="button" data-hpd-smoke="paperwork-vt-next-stay" onClick={() => setAutoNextIn(-1)}>Stay</button> : null}
                      </p>
                    ) : <a href="/map/?view=all&map=1" onClick={back} data-hpd-smoke="paperwork-vt-back">← Back to the notices on the map</a>;
                  })() : null}
                </div>
              ) : null}

              {packageContents && !quickClose ? (() => {
                const photos = packageContents.photos - (emailBeforeMedia ? 0 : packageContents.beforePhotos);
                const videos = packageContents.videos - (emailBeforeMedia ? 0 : packageContents.beforeVideos);
                const videoBytes = packageContents.videoBytes - (emailBeforeMedia ? 0 : packageContents.beforeVideoBytes);
                return (
                  <div className="pkg-contents" data-hpd-smoke="paperwork-package-contents">
                    <div className="pkg-email-choice" role="group" aria-label="What the email carries">
                      <button type="button" className={emailBeforeMedia ? "is-on" : ""} aria-pressed={emailBeforeMedia} data-hpd-smoke="paperwork-email-before-after" disabled={packageApproved} onClick={() => chooseEmailBeforeMedia(true)}>Before + after</button>
                      <button type="button" className={!emailBeforeMedia ? "is-on" : ""} aria-pressed={!emailBeforeMedia} data-hpd-smoke="paperwork-email-after-only" disabled={packageApproved} onClick={() => chooseEmailBeforeMedia(false)}>After only</button>
                    </div>
                    <p>
                      📎 Email: signed PDF · {photos} photo{photos === 1 ? "" : "s"} · {videos} video{videos === 1 ? "" : "s"}
                      {videos ? ` (${(videoBytes / 1_000_000).toFixed(1)} MB of video)` : ""}
                      {!emailBeforeMedia ? " · before photos/videos go to Drive only" : ""}
                      {!packageContents.videos && packageContents.savedVideos ? <b> · {packageContents.savedVideos} saved video(s) are NOT in this package. Use Edit details and include photos/videos.</b> : null}
                    </p>
                  </div>
                );
              })() : null}
              {packagePreview.cantDoLines?.length ? (
                <div className="pkg-cantdo" data-hpd-smoke="paperwork-cantdo-lines">
                  <strong>🚫 Can&apos;t do places HPD will see</strong>
                  <ul>
                    {packagePreview.cantDoLines.map((l) => (
                      <li key={l.room} className={l.photo || l.done ? "" : "is-missing"} data-hpd-smoke="paperwork-cantdo-line">
                        <b>{l.room}</b> · {l.reason} · {l.done ? "✅ done after all (before + after)" : l.photo ? "📷 photo ✅" : "📷 no photo yet"}
                      </li>
                    ))}
                  </ul>
                  {packagePreview.cantDoLines.some((l) => !l.photo && !l.done) ? <small>Ask your worker for a photo of it, or HPD sees only the reason.</small> : null}
                </div>
              ) : null}
              {packagePreview.unsigned ? (
                <div className="pkg-copy-head" data-hpd-smoke="paperwork-signed-head">
                  <strong>Signed copy</strong>
                  <small>Signed by the principal and the notary. Emailed to you with the before/after photos and saved to Google Drive when you approve. Forward this one.</small>
                </div>
              ) : null}
              {correction && packagePreview.printCopy ? (
                <div className="pkg-correction" data-hpd-smoke="paperwork-correction-review">
                  <b>✅ Fixed: look it over, then send it back</b>
                  <span>HPD rejected this on {correction.rejectedAt}{correction.attempt ? ` (${correction.attempt} attempt)` : ""}{correction.reason ? <>: <em>{correction.reason}</em></> : null}</span>
                  {/* The fixing details step aside (plan item 4, 10 Nov: "you can handle the fixing part in the back; I should be
                      able to see it if I want, I don't need it on screen"): the copy, then Accept / Send; this opens on a tap. */}
                  <details className="pkg-fixed-more" data-hpd-smoke="paperwork-fixed-more">
                  <summary>🔧 See what was fixed{autoFixed && autoFixed.changes.length ? ` (${autoFixed.changes.length} change${autoFixed.changes.length === 1 ? "" : "s"})` : ""}</summary>
                  <HpdMarked threadId={markedThread} omo={selectedJobId} light />
                  {autoFixed ? (
                    <div className="paperwork-autofixed" data-hpd-smoke="paperwork-autofixed-review">
                      <b>✨ Auto-fixed{autoFixed.changes.length ? `: ${autoFixed.changes.length} change${autoFixed.changes.length === 1 ? "" : "s"}` : ": nothing needed changing"}</b>
                      <ul>
                        {autoFixed.changes.map((c) => <li key={c.field} data-hpd-smoke="paperwork-autofix-change">{c.label}: {c.from ? <s>{c.from}</s> : <i>empty</i>} → <b>{c.to}</b></li>)}
                        {autoFixed.notes.map((n) => <li key={n} className="is-note">✓ {n}</li>)}
                        {autoFixed.checks.map((n) => <li key={n} className="is-check" data-hpd-smoke="paperwork-autofix-check">⚠️ {n}</li>)}
                      </ul>
                    </div>
                  ) : null}
                  <ul>
                    <li>Look at every page below and make sure that problem is fixed.</li>
                    <li>The emailed copy carries your signature and the notary and says <b>COPY</b>; &quot;Download PDF for printing&quot; is the original to sign in ink if HPD asks for it.</li>
                    <li>{correction ? "The affidavit and notary date is the day of the correction" : "The notary date is the job's last day"}: <b>{displayDate(affidavitDay(form, outcome))}</b>.</li>
                  </ul>
                  </details>
                  {correctionSaved && !correctionSaved.startsWith("error:") ? (
                    <p className="pkg-correction-done" data-hpd-smoke="paperwork-correction-saved">✓ Saved on this phone {new Date(correctionSaved).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}. It&apos;s in the fixed folder: HPD notices → <b>🖨 To print</b>. Print it, sign in ink with the notary, then mail it to HPD.</p>
                  ) : null}
                  {correctionSaved && !correctionSaved.startsWith("error:") ? (
                    <button type="button" className="paperwork-secondary is-reject" data-hpd-smoke="paperwork-correction-reject" onClick={() => void rejectAutoFix()}>✗ Reject: delete it and start again</button>
                  ) : (
                    <div className="pkg-correction-actions">
                      <button type="button" className="paperwork-print" data-hpd-smoke="paperwork-correction-save" onClick={() => void saveCorrectionForPrinting()}>✓ Accept: save to the fixed folder</button>
                      <button type="button" className="paperwork-secondary" data-hpd-smoke="paperwork-correction-edit" onClick={editPackageDetails}>✏️ Change something</button>
                      <button type="button" className="paperwork-secondary is-reject" data-hpd-smoke="paperwork-correction-reject" onClick={() => void rejectAutoFix()}>✗ Reject: delete it and start again</button>
                    </div>
                  )}
                  {selectedId && queueAfter(selectedId).length ? (
                    <div className="pkg-fix-next" data-hpd-smoke="paperwork-fix-next">
                      <small>Fixing one by one · {fixQueue.length - queueAfter(selectedId).length} of {fixQueue.length}</small>
                      {correctionSaved && !correctionSaved.startsWith("error:")
                        ? <a className="paperwork-print" data-hpd-smoke="paperwork-fix-next-go" href={nextFixHref(queueAfter(selectedId)[0])}>Next: {queueAfter(selectedId)[0].omo} →</a>
                        : <a className="paperwork-secondary" data-hpd-smoke="paperwork-fix-skip" href={nextFixHref(queueAfter(selectedId)[0])} onClick={() => skipToEnd(selectedId)}>Skip this one → {queueAfter(selectedId)[0].omo}</a>}
                    </div>
                  ) : selectedId && fixQueue.some((q) => q.omo === selectedId.toUpperCase()) && correctionSaved && !correctionSaved.startsWith("error:") ? (
                    <p className="pkg-correction-done" data-hpd-smoke="paperwork-fix-done">🎉 That was the last one. <a href="/map/?view=all&map=1">Back to the map</a> to print and mail them (HPD notices → 🖨 Print folder).</p>
                  ) : null}
                  {correctionSaved.startsWith("error:") ? <p className="pkg-correction-error">Couldn&apos;t save it on this phone ({correctionSaved.slice(6)}). Use Download PDF below instead.</p> : null}
                </div>
              ) : null}
              <div className="pkg-pages" data-hpd-smoke="paperwork-package-pages" aria-label="PDF pages">
                {packagePreview.pdfPreviewImageUrls.length ? (
                  packagePreview.pdfPreviewImageUrls.map((url, index) => (
                    <button type="button" className="pkg-page" key={url} onClick={() => setFullScreenPdfOpen(true)}>
                      <img src={url} alt={`${packagePreview.jobId} page ${index + 1}`} />
                      <span>
                        {index === packagePreview.pdfPreviewImageUrls.length - 1 ? "Invoice" : `Affidavit page ${index + 1}`}
                      </span>
                    </button>
                  ))
                ) : (
                  <div className="pkg-page-missing">
                    <strong>Preview not available on this device</strong>
                    <a href={packagePreview.pdfUrl} download={packagePreview.pdfFileName}>Open the PDF to review it</a>
                  </div>
                )}
              </div>

              <div className="pkg-photos" data-hpd-smoke="paperwork-package-photos">
                <strong>
                  Photos in package · {packagePreview.imageCount}
                  {packagePreview.videoCount ? ` · ${packagePreview.videoCount} video(s)` : ""}
                </strong>
                {packagePreview.folderLinks.some((link) => link.section === "image") ? (
                  <div className="pkg-photo-grid">
                    {packagePreview.folderLinks
                      .filter((link) => link.section === "image")
                      .map((link) => (
                        <figure key={link.path}>
                          <img src={link.url} alt={link.label || link.name} />
                          <figcaption>{link.label || link.name}</figcaption>
                        </figure>
                      ))}
                  </div>
                ) : (
                  <small>No photos saved for this OMO on this device.</small>
                )}
              </div>

              {packagePreview.printCopy ? (
                <div className="pkg-print-only" data-hpd-smoke="paperwork-package-print-only">
                  <small>
                    Print copy: no digital signature, kept off Google Drive and out of the email package. Download it,
                    print it, and sign/stamp in ink with your notary.
                  </small>
                  <a
                    className="paperwork-print pkg-approve"
                    data-hpd-smoke="paperwork-download-print-copy"
                    href={packagePreview.pdfUrl}
                    download={packagePreview.pdfFileName}
                  >
                    Download PDF for printing
                  </a>
                </div>
              ) : (
                <>
                  {(() => {
                    if (quickClose) return null;
                    const links = packagePreview.folderLinks;
                    const n = (section: string, stage: string) => links.filter((l) => l.section === section && l.path.startsWith(`${section === "video" ? "videos" : "images"}/${stage}/`)).length;
                    const needsPhotos = outcome === "work_completed" || outcome === "partial_work_completed";
                    const rows: [string, string, number, boolean][] = [
                      ["pdf", "Signed affidavit + invoice", 1, true],
                      ["before-photos", "Before photos", n("image", "before"), needsPhotos],
                      ["after-photos", "After photos", n("image", "after"), needsPhotos],
                      ["before-videos", "Before videos", n("video", "before"), false],
                      ["after-videos", "After videos", n("video", "after"), false],
                    ];
                    return (
                      <div className="pkg-checklist" data-hpd-smoke="paperwork-checklist">
                        <strong>📋 What goes in this package</strong>
                        <ul>
                          {rows.map(([key, label, count, needed]) => (
                            <li key={key} className={count ? "is-ok" : needed ? "is-missing" : "is-none"} data-hpd-smoke={`paperwork-check-${key}`}>
                              <span aria-hidden="true">{count ? "✅" : needed ? "⚠️" : "–"}</span> {label}{key === "pdf" ? "" : `: ${count}`}{!count && needed ? " (none yet)" : ""}
                            </li>
                          ))}
                        </ul>
                        {packageLeftOutRef.current > 0 ? <small data-hpd-smoke="paperwork-only-good">👍 Only your 👍 photos: {packageLeftOutRef.current} other photo{packageLeftOutRef.current === 1 ? "" : "s"} of those rooms left out (change it in 👁 See on the job card).</small> : null}
                        {!packageApproved ? <small>Missing a photo or video? Tap <b>Not done</b>, take it on the job card, then open the package again: it rebuilds with everything.</small> : null}
                      </div>
                    );
                  })()}
                  <div className="pkg-send-row">
                    <button
                      type="button"
                      className="paperwork-print pkg-approve"
                      data-hpd-smoke="paperwork-approve-save"
                      disabled={packageBusy || Boolean(packageApproved && delivery?.folderLink)}
                      onClick={() => { setPackageReviewed(true); void approveAndSavePackage(); }}
                    >
                      {delivery?.working
                        ? delivery.message
                        : packageApproved
                          ? google?.connected ? "✓ Sent" : "Save Copy Again"
                          : google?.connected ? (quickClose ? "📤 Send & close out" : "📤 Everything's in: send package") : "Approve & Save"}
                    </button>
                    {!packageApproved && !delivery?.working && !quickClose ? (
                      <button type="button" className="paperwork-secondary pkg-not-done" data-hpd-smoke="paperwork-not-done" onClick={notDoneYet}>➕ Not done: back to the job</button>
                    ) : null}
                  </div>
                </>
              )}
              {!packagePreview.printCopy && delivery && !delivery.working ? (
                <div className={`pkg-delivery ${delivery.error ? "has-error" : ""}`} data-hpd-smoke="paperwork-delivery">
                  {delivery.folderLink ? (
                    <a href={delivery.folderLink} target="_blank" rel="noopener noreferrer" data-hpd-smoke="paperwork-drive-link">
                      Open package in Google Drive
                    </a>
                  ) : null}
                  {delivery.emailed ? <span>✓ {delivery.message}</span> : null}
                  {delivery.error ? <span>{delivery.error}</span> : null}
                  {delivery.folderLink && !delivery.emailed ? (
                    <button type="button" className="pkg-retry-email" data-hpd-smoke="paperwork-retry-email" disabled={packageBusy} onClick={retryPackageEmail}>
                      Send email again
                    </button>
                  ) : null}
                </div>
              ) : null}
              {google && !google.connected ? (
                <small className="pkg-google-note">
                  To email the package and save it to Google Drive automatically, <a href="/storage/">connect Google</a> on the main app.
                </small>
              ) : google?.connected && !google.canEmail ? (
                <small className="pkg-google-note">
                  Drive is connected. To also email packages, <a href="/storage/">reconnect Google</a> and allow sending email.
                </small>
              ) : null}

              {/* The print copy (sign in ink) after Send: the signed copy and Send come first (11 Nov). */}
              {packagePreview.unsigned ? (
                <div className="pkg-unsigned" data-hpd-smoke="paperwork-unsigned-copy">
                  <div className="pkg-copy-head">
                    <strong>Unsigned print copy</strong>
                    <small>Print, sign and notarize in ink. Saved to the same Google Drive folder when you approve -- not emailed.</small>
                  </div>
                  <div className="pkg-pages" aria-label="Unsigned print copy pages">
                    {packagePreview.unsigned.imageUrls.length ? (
                      packagePreview.unsigned.imageUrls.map((url, index) => (
                        <a className="pkg-page" key={url} href={packagePreview.unsigned!.url} target="_blank" rel="noopener noreferrer">
                          <img src={url} alt={`${packagePreview.jobId} unsigned page ${index + 1}`} />
                          <span>{index === packagePreview.unsigned!.imageUrls.length - 1 ? "Invoice (unsigned)" : `Affidavit page ${index + 1} (unsigned)`}</span>
                        </a>
                      ))
                    ) : null}
                  </div>
                  <a className="pkg-unsigned-download" data-hpd-smoke="paperwork-download-unsigned" href={packagePreview.unsigned.url} download={packagePreview.unsigned.fileName}>
                    Download unsigned copy to print
                  </a>
                </div>
              ) : null}

              <details className="pkg-more" data-hpd-smoke="paperwork-package-more">
                <summary>More options</summary>
                <div className="pkg-more-body">
                  <div className="package-delivery-actions">
                    <a data-hpd-smoke="paperwork-save-pdf" href={packagePreview.pdfUrl} download={packagePreview.pdfFileName}>
                      Save PDF only
                    </a>
                    <button type="button" data-hpd-smoke="paperwork-share-files" onClick={sendCompletePackage}>
                      Share Files
                    </button>
                    <button type="button" data-hpd-smoke="paperwork-save-folder" onClick={saveCompletePackageFolder}>
                      Save Folder
                    </button>
                    <button type="button" data-hpd-smoke="paperwork-download-files" onClick={downloadCompletePackageFiles}>
                      Download Files
                    </button>
                    <a data-hpd-smoke="paperwork-save-zip" href={packagePreview.zipUrl} download={packagePreview.zipFileName}>
                      Save ZIP
                    </a>
                    {packagePreview.videoPackageFileName ? (
                      <button type="button" data-hpd-smoke="paperwork-share-video" onClick={sendVideoPackage}>
                        Share Video Files
                      </button>
                    ) : null}
                  </div>
                  {packagePreview.videoLinks.map((video, index) => (
                    <div className="package-video-item" key={`${video.name}-${index}`}>
                      <video src={video.url} controls preload="metadata" playsInline />
                      <small>{video.name}</small>
                    </div>
                  ))}
                  <div className="package-folder-list" data-hpd-smoke="paperwork-folder-contents" aria-label="Folder contents">
                    {packagePreview.folderLinks.map((link) => (
                      <a href={link.url} download={link.name} key={link.path} className={`package-folder-file folder-file-${link.section}`}>
                        <span>{link.path}</span>
                        <b>{packetSizeLabel(link.size)}</b>
                      </a>
                    ))}
                  </div>
                  {packagePreview.skippedMediaCount ? (
                    <small>{packagePreview.skippedMediaCount} media item(s) were listed in the manifest as not included.</small>
                  ) : null}
                </div>
              </details>
            </div>
          ) : null}
        </section>

        {packagePreview && fullScreenPdfOpen ? (
          <div className="fullscreen-pdf-overlay" role="dialog" aria-modal="true" aria-label={`${packagePreview.jobId} generated PDF viewer`}>
            <div className="fullscreen-pdf-shell">
              <div className="fullscreen-pdf-bar">
                <div>
                  <span>PDF Preview</span>
                  <strong>{packagePreview.pdfFileName}</strong>
                </div>
                <button className="fullscreen-pdf-close" data-hpd-smoke="paperwork-full-screen-close" type="button" onClick={() => setFullScreenPdfOpen(false)}>
                  Close
                </button>
              </div>
              <div className="fullscreen-pdf-body" {...pdfZoom.bind} data-hpd-smoke="paperwork-zoombox">
                {packagePreview.pdfPreviewImageUrls.length ? (
                  packagePreview.pdfPreviewImageUrls.map((url, index) => (
                    <img key={url} src={url} alt={`${packagePreview.jobId} generated PDF page ${index + 1}`} draggable={false} style={pdfZoom.zoom > 1 ? { width: `${pdfZoom.zoom * 100}%`, maxWidth: "none" } : undefined} />
                  ))
                ) : (
                  <div className="fullscreen-pdf-fallback">
                    <strong>PDF created</strong>
                    <span>The PDF preview image could not render cleanly, so the app is hiding the browser PDF object instead of showing an annotation error.</span>
                    <a data-hpd-smoke="paperwork-full-screen-save-pdf" href={packagePreview.pdfUrl} download={packagePreview.pdfFileName}>
                      Save PDF
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : null}

        <details className="paperwork-preview-toggle" hidden={Boolean(packagePreview)}>
          <summary>Preview summary</summary>
        <section className="paperwork-preview">
          <div className="paperwork-sheet">
            <div className="preview-head">
              <div>
                <h2>FIELD DOCUMENT PACKAGE</h2>
                <p className="preview-muted">{form.contractor}</p>
              </div>
              <div>
                <strong>{form.invoiceNo}</strong>
                <p className="preview-muted">{form.invoiceDate}</p>
              </div>
            </div>

            <section className="preview-section">
              <h3>{form.affidavitType}</h3>
              <p>
                <strong>OMO:</strong> {form.jobId || "Not entered"}
              </p>
              <p>
                <strong>Address:</strong> {[form.address, form.location, form.borough].filter(Boolean).join(" - ") || "Not entered"}
              </p>
              <p>
                <strong>{outcome === "work_completed" || outcome === "partial_work_completed" ? "Work status" : "No work reason"}:</strong> {form.affidavitReason}
              </p>
              {outcome === "work_completed" || outcome === "partial_work_completed" ? (
                <p>
                  <strong>Work dates:</strong> {form.workStart || "Start not entered"} to {form.workComplete || "Complete not entered"}
                </p>
              ) : (
                <p>
                  <strong>Access dates:</strong> 1st {form.firstAttempt || "not entered"} / 2nd or refusal {form.secondAttempt || "not entered"}
                </p>
              )}
              <p>
                <strong>Signer:</strong> {form.signer || "Not entered"}
              </p>
            </section>

            <section className="preview-section">
              <h3>Invoice</h3>
              <p>
                <strong>Bill To:</strong> {form.customer}
              </p>
              <div className="preview-table">
                <div className="preview-row header">
                  <div>Description</div>
                  <div>Amount</div>
                </div>
                <div className="preview-row">
                  <div>{form.description}</div>
                  <div>
                    <strong>{form.amount || "$0.00"}</strong>
                  </div>
                </div>
              </div>
              <div className="preview-total">Total: {form.amount || "$0.00"}</div>
            </section>

            <section className="preview-section">
              <h3>Notes</h3>
              <p>{form.notes || "No notes entered."}</p>
            </section>
          </div>
        </section>
        </details>
      </section>
    </main>
  );
}
