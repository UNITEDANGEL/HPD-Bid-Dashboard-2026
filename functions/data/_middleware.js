import { guardData } from "../../server/data-door.mjs";

// 🔒 The job list and every other file under /data: the signed-in owner, or a worker's link for his own jobs only.
export function onRequest(context) {
  return guardData(context.request, context.env, (r) => (r ? context.next(r) : context.next()));
}
