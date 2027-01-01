import { guard } from "../../server/status-gate.mjs";

// 🔒 Front door of /api: what only the owner may use stops here unless he is signed in.
export async function onRequest(context) {
  return (await guard(context.request, context.env)) || context.next();
}
