import { guardPage } from "../../server/data-door.mjs";

// 🔒 /alerts pages have job details built into them: the signed-in owner only.
export function onRequest(context) {
  return guardPage(context.request, context.env, () => context.next());
}
