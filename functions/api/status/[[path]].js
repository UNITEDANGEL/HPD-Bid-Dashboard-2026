import { handleStatus } from "../../../server/status-gate.mjs";

// 🔒 Saved job steps, for the signed-in owner only (server/status-gate.mjs).
export function onRequest(context) {
  return handleStatus(context.request, context.env);
}
