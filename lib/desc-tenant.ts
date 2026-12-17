// 📞 17 Dec (owner, ER11127: "the tenant's contact number is on the last page ... at the bottom, sometimes on the second
// page"): HPD often writes the tenant at the very end of the job description, after the affidavit note
// ("... FAXED TO OUR SITE OFFICE - 212-863-6008 MARISOL (718) 555-0100"). When the saved contact is empty, read it from
// there. HPD's own staff lines (212-863-xxxx) and the fax are never taken as the tenant.
export function tenantFromDescription(text: string): { name: string; phone: string } | null {
  const t = String(text || "").replace(/\s+/g, " ");
  if (!t) return null;
  const fax = /AFFIDAVIT[^.]*?(?:FAX|SITE OFFICE)[^0-9]*\(?\d{3}\)?[ .-]*\d{3}[ .-]*\d{4}\)?/gi;
  let cut = -1;
  for (let m = fax.exec(t); m; m = fax.exec(t)) cut = m.index + m[0].length;
  const ten = t.search(/\bTENANT\b[^A-Z]{0,4}(?:NAME|CONTACT|:)/i);
  const tail = cut >= 0 ? t.slice(cut) : ten >= 0 ? t.slice(ten) : "";
  if (!tail) return null;
  const re = /([A-Z][A-Za-z.' ]{1,40}?)\s*[-:,]?\s*\(?\s*(\d{3})\s*\)?[ .-]*(\d{3})[ .-]*(\d{4})\)?/g;
  for (let m = re.exec(tail); m; m = re.exec(tail)) {
    if (`${m[2]}${m[3]}` === "212863") continue;
    const name = m[1].replace(/\b(TENANT|NAME|CONTACT|PHONE|TEL|CALL)\b:?/gi, "").replace(/\s+/g, " ").trim();
    return { name: name.length >= 2 ? name : "", phone: `(${m[2]}) ${m[3]}-${m[4]}` };
  }
  return null;
}
