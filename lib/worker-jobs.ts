// 👷 The worker's phone asks for the job list with the passes of his own jobs, and gets those jobs only (server/data-door.mjs).
export async function fetchWorkerRows(jobs: { id: string; pass?: string }[], fetcher: typeof fetch = fetch): Promise<Record<string, unknown>[]> {
  const passes = jobs.filter((x) => x.id && x.pass).map((x) => `${x.id}~${x.pass}`).slice(0, 60).join(",");
  const r = await fetcher("/data/COA_Fetcher_2026.json", passes ? { headers: { "X-HPD-Worker": passes }, cache: "no-store" } : undefined);
  if (!r.ok) throw new Error(`job list ${r.status}`);
  const d = await r.json();
  return Array.isArray(d) ? d : d?.jobs || [];
}
