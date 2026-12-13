import type { Metadata } from "next";

// 📲 13 Dec (owner: "the worker gets his own app icon ... your app never opens on top of his"): the worker's page has its
// own Home Screen app ("My jobs", /worker/ only), so adding it to his phone never opens the boss's map.
export const metadata: Metadata = {
  manifest: "/worker.webmanifest",
  appleWebApp: { capable: true, title: "My jobs", statusBarStyle: "black-translucent" },
};

export default function WorkerLayout({ children }: { children: React.ReactNode }) {
  return children;
}
