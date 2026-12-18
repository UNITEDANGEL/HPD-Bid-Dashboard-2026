// 3 Dec (owner, EQ30674): "the image the Worker took had a date stamp on it, but I picked a different
// refused access date when I closed out the AFFIDAVIT". The photos in a package print the same date as the
// affidavit: refused / done by others -> the date on the affidavit, no access -> the 1st or 2nd try,
// work done -> before photos = work start, after photos = work completion.

export type DateMatchRow = { id: string; kind: string; mediaType: string; capturedAt: string };
export type AffidavitDays = {
  outcome: string;
  firstAttempt?: Date | null;
  secondAttempt?: Date | null;
  workStart?: Date | null;
  workComplete?: Date | null;
};

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function noon(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
}

function validDate(date: Date | null | undefined): date is Date {
  return Boolean(date) && !Number.isNaN((date as Date).getTime());
}

// id -> the affidavit day (noon local) for each photo whose printed day is different. Videos are left out
// (their label is burned into the recording).
export function affidavitPhotoDays(rows: DateMatchRow[], days: AffidavitDays): Map<string, Date> {
  const out = new Map<string, Date>();
  const photos = rows.filter((row) => row.mediaType === "image");
  const set = (row: DateMatchRow, target: Date | null | undefined) => {
    if (!validDate(target)) return;
    const taken = new Date(row.capturedAt);
    if (!Number.isNaN(taken.getTime()) && dayKey(taken) === dayKey(target)) return;
    out.set(row.id, noon(target));
  };

  if (days.outcome === "refused_access" || days.outcome === "completed_by_others") {
    photos.filter((row) => row.kind === days.outcome).forEach((row) => set(row, days.secondAttempt));
    return out;
  }

  if (days.outcome === "no_access") {
    const door = photos.filter((row) => row.kind === "no_access");
    const first = validDate(days.firstAttempt) ? days.firstAttempt : null;
    const second = validDate(days.secondAttempt) ? days.secondAttempt : null;
    if (!door.length || (!first && !second)) return out;
    // Photos grouped by the day they were taken, oldest first.
    const groups = new Map<string, DateMatchRow[]>();
    for (const row of door) {
      const taken = new Date(row.capturedAt);
      const key = Number.isNaN(taken.getTime()) ? "9999" : dayKey(taken);
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    const ordered = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
    if (ordered.length >= 2 && first && second) {
      // The oldest day's photos are the 1st try, the rest the 2nd try.
      ordered.forEach(([, group], index) => group.forEach((row) => set(row, index === 0 ? first : second)));
      return out;
    }
    // One day of photos: the try it is closest to.
    for (const [, group] of ordered) {
      const taken = new Date(group[0].capturedAt).getTime();
      let target = second || first;
      if (first && second && !Number.isNaN(taken)) {
        target = Math.abs(taken - first.getTime()) < Math.abs(taken - second.getTime()) ? first : second;
      }
      group.forEach((row) => set(row, target));
    }
    return out;
  }

  if (days.outcome === "work_completed" || days.outcome === "partial_work_completed") {
    const start = validDate(days.workStart) ? days.workStart : days.workComplete;
    photos.filter((row) => row.kind === "before").forEach((row) => set(row, start));
    photos.filter((row) => row.kind === "after").forEach((row) => set(row, days.workComplete));
  }
  return out;
}

// 🚪 18 Dec (owner, ER00862: "the image date says the day we took the image ... I need you to clearly ask me to update the no access
// image for the same date as the second try"): on a No access / Refused / Done by others package, the worker's door photo can
// come in as a BEFORE photo (his page saves it on the before side). When the job has no photo of that outcome yet, its before
// photos ARE the outcome's photos: same title (NO ACCESS ...) and the try's date.
export const OUTCOME_PHOTO_KINDS = ["no_access", "refused_access", "completed_by_others"];
export function outcomeEvidence<T extends DateMatchRow>(rows: T[], outcome: string): T[] {
  if (!OUTCOME_PHOTO_KINDS.includes(outcome)) return rows;
  if (rows.some((r) => r.mediaType === "image" && r.kind === outcome)) return rows;
  return rows.map((r) => (r.kind === "before" ? { ...r, kind: outcome } : r));
}
// The question to ask before the package: "the photo says <from>, put <to> on it?" (null = the dates already match).
export function photoDateQuestion(rows: DateMatchRow[], days: AffidavitDays): { from: Date; to: Date; count: number } | null {
  const ev = outcomeEvidence(rows, days.outcome);
  const map = affidavitPhotoDays(ev, days);
  if (!map.size) return null;
  const first = ev.find((r) => map.has(r.id));
  if (!first) return null;
  return { from: new Date(first.capturedAt), to: map.get(first.id) as Date, count: map.size };
}
