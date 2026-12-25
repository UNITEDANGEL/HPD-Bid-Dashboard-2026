"use client";
// 📝 The bid in detail (owner, 1 Dec: "go into more details"): step by step, sizes, materials, watch out, HPD wants,
// time. The same view on HPD's page (📝 Summary) and on the bid card (🔎 More detail). Built by lib/bid-detail.ts.
import type { DetailSection } from "../../lib/bid-detail";

export default function BidDetail({ sections, className = "" }: { sections: DetailSection[]; className?: string }) {
  if (!sections.length) return null;
  return (
    <div className={`fc-bid-detail ${className}`} data-hpd-smoke="fc-bid-detail">
      {sections.map((s) => (
        <section key={s.key} className={`is-${s.key}`} data-hpd-smoke={`fc-bid-detail-${s.key}`}>
          <h4>{s.title}</h4>
          {s.key === "steps" && !s.plain ? (
            <ol>{s.lines.map((l, i) => (l.startsWith("📍") ? <li key={i} className="is-place">{l}</li> : <li key={i}>{l}</li>))}</ol>
          ) : (
            <ul>{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          )}
        </section>
      ))}
    </div>
  );
}
