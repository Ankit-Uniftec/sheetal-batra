// The rules of the Add / Edit Vendor window, apart from the screen so they can be tested.
const text = (v) => String(v ?? "").trim();
const same = (a, b) => text(a).toLowerCase() === text(b).toLowerCase();
const NUMBERS = [["credit_limit", "Credit Limit"], ["credit_timeline_days", "Credit Timeline"], ["advance_percent", "Advance %"], ["default_markdown_percent", "Default Markdown %"]];

/**
 * null when the partner can be saved, otherwise what to correct.
 * @param {object} before  the partner being edited, if any
 */
export function partnerProblem(form, contact, vendors, before) {
  if (!text(form.legal_name)) return "Legal Name is required.";
  for (const [key, label] of NUMBERS) {
    const n = Number(form[key] || 0);
    if (!Number.isFinite(n) || n < 0) return `${label} can't be below 0.`;
    if (key.endsWith("percent") && n > 100) return `${label} can't be above 100.`;
  }
  const others = (vendors || []).filter((v) => v.id !== before?.id);
  const taken = text(form.vendor_code) && others.find((v) => same(v.vendor_code, form.vendor_code));
  if (taken) return `Vendor code ${text(form.vendor_code)} already belongs to ${taken.store_brand_name || taken.legal_name}.`;
  const name = text(form.store_brand_name) || text(form.legal_name);
  if (!before && others.some((v) => same(v.store_brand_name || v.legal_name, name) && same(v.location, form.location))) {
    return `${name} is already in the list with the same location. If this is another store, write its location.`;
  }
  const email = text(contact?.contact_email);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) return "The contact's email is not complete.";
  return null;
}

/** The row to save. `before` is the partner being edited, if any. */
export function partnerPayload(form, before) {
  const p = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
  NUMBERS.forEach(([k]) => { p[k] = Number(p[k]) || 0; });
  // The partner is shown by this name in every list and in the order form.
  p.store_brand_name = p.store_brand_name || p.legal_name;
  p.contract_date = p.contract_date || null;
  p.size_chart_id = p.size_chart_id || null;
  if (!p.vendor_code) {
    if (before?.vendor_code) p.vendor_code = before.vendor_code;
    else delete p.vendor_code; // the database gives the next code
  }
  return p;
}
