// 📞 17 Dec: the tenant written at the end of HPD's description is found; HPD's staff and fax lines are not.
import assert from "node:assert/strict";
import { loadLib } from "./daily-report.mjs";
const { tenantFromDescription } = await loadLib("desc-tenant");
const staff = "NOTE: CONTRACTOR MUST CONTACT HPD WITH START DATE: R. BUSHRA- 212-863-6046; B. CARR- 212-863-5518; ";
const end = "IF NO WORK IS PERFORMED ... AN AFFIDAVIT COPY MUST BE FAXED TO OUR SITE OFFICE - 212-863-6008 ";
assert.deepEqual(tenantFromDescription(`REPAIR DOOR. ${staff}______ ${end}MARISOL (718-555-0100)`), { name: "MARISOL", phone: "(718) 555-0100" });
assert.deepEqual(tenantFromDescription(`${staff}${end}TENANT: JOHN DOE 347 555 0199`), { name: "JOHN DOE", phone: "(347) 555-0199" });
assert.equal(tenantFromDescription(`${staff}${end}`), null, "only HPD's lines: no tenant");
assert.equal(tenantFromDescription("REPAIR THE DOOR."), null);
console.log("PASS description tenant: name + phone after HPD's affidavit note; HPD staff / fax lines skipped");
