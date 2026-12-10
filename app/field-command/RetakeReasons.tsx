"use client";

// 🔁 9 Dec (plan item 13 "One-tap reasons for a retake"): instead of typing why, tap Too dark, Blurry, Show the whole
// wall or Get closer (tap again to take it off). The words go into the same note the worker sees in red on his link.

export const RETAKE_REASONS = ["Too dark", "Blurry", "Show the whole wall", "Get closer"] as const;

const parts = (note: string) => note.split(",").map((s) => s.trim()).filter(Boolean);
const has = (note: string, r: string) => parts(note).some((p) => p.toLowerCase() === r.toLowerCase());

export function toggleReason(note: string, r: string): string {
  const p = parts(note);
  const next = has(note, r) ? p.filter((x) => x.toLowerCase() !== r.toLowerCase()) : [...p, r];
  return next.join(", ").slice(0, 200);
}

export default function RetakeReasons({ note, setNote, disabled }: { note: string; setNote: (s: string) => void; disabled?: boolean }) {
  return (
    <div className="retake-reasons" role="group" aria-label="Why retake?" data-hpd-smoke="retake-reasons">
      {RETAKE_REASONS.map((r) => (
        <button key={r} type="button" disabled={disabled} aria-pressed={has(note, r)} className={`retake-reason${has(note, r) ? " is-on" : ""}`}
          data-hpd-smoke="retake-reason" data-reason={r} onClick={() => setNote(toggleReason(note, r))}>{has(note, r) ? "✓ " : ""}{r}</button>
      ))}
    </div>
  );
}
