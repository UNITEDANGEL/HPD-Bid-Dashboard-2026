// 15 Dec (owner: "no more flicker anywhere"): while something loads, quiet grey shapes of what is coming instead of a
// blank space or a "Loading…" line; the real content then fades in once (.fc-fade-once in motion.css).
export default function Skeleton({ rows = 3, label = "Loading", photo = false }: { rows?: number; label?: string; photo?: boolean }) {
  return (
    <div className="fc-skel" role="status" aria-live="polite" aria-label={label} data-hpd-smoke="fc-skel">
      {photo ? <span className="fc-skel-photo" /> : null}
      {Array.from({ length: Math.max(1, rows) }, (_, i) => (
        <span key={i} className="fc-skel-row">
          <i className="fc-skel-dot" />
          <span><b style={{ width: `${[78, 62, 70, 55][i % 4]}%` }} /><b style={{ width: `${[44, 52, 36, 48][i % 4]}%` }} /></span>
        </span>
      ))}
      <span className="fc-skel-sr">{label}…</span>
    </div>
  );
}
