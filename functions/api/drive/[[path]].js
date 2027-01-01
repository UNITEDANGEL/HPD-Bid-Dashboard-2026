import { handleDriveAuth } from "../../../server/drive-auth.mjs";
import { withStatusKey } from "../../../server/status-gate.mjs";

export function onRequest(context) {
  return handleDriveAuth(context.request, context.env, withStatusKey(context.env, (...a) => fetch(...a))); // 🔒 with the status server's key
}
