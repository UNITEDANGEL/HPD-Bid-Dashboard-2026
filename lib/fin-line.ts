// 📤 / ✅ One clear line for a finished job (owner, 1 Dec: "if it's refused access sent, you need to write refused access
// as sent to HPD on this date ... we have to be very clear"): the outcome and where it stands, in one label, instead of
// an outcome chip and a Sent / Done tag fighting on the pin.
//   "📤 Refused access · sent to HPD 12/1", "📤 No access, 2 tries · sent to HPD 12/1", "✅ Work completed · closed by HPD"
import { FIELD_OUTCOMES } from "./field-next-action";

type Job = Record<string, unknown>;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const md = (iso: string) => {
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric" }) : "";
};

export function finOutcome(job: Job) {
  const o = str(job.FieldOutcome || job.fieldOutcome);
  const label = FIELD_OUTCOMES[o] || "";
  if (!label || o === "APPOINTMENT_REQUESTED") return "";
  if (o === "NO_ACCESS_1_WAITING_72H" && str(job.NoAccessSecondAttemptAt || job.noAccessSecondAttemptAt)) return "No access, 2 tries";
  return label;
}

export function finLine(job: Job, mark: "sent" | "done" | "", sentAt = "", closedByHpd = false) {
  if (!mark) return "";
  const what = finOutcome(job);
  if (mark === "done") return what ? `✅ ${what} · ${closedByHpd ? "closed by HPD" : "done"}` : `✅ Done${closedByHpd ? " · closed by HPD" : ""}`;
  const when = md(str(job.PackageEmailedAt || job.packageEmailedAt) || sentAt || str(job.PaperworkSentAt));
  return `📤 ${what ? `${what} · s` : "S"}ent to HPD${when ? ` ${when}` : ""}`;
}
