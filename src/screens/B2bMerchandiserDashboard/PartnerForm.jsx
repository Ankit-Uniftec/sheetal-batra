import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { partnerPayload, partnerProblem } from "./partnerRules";

// Add a partner, or edit one (`vendor` given). One window for both, so a field
// or a rule can never exist in only one of them. It closes only with its own
// buttons: a tap outside used to lose everything typed.

const EMPTY = {
  legal_name: "", store_brand_name: "", vendor_code: "", location: "", gst_number: "", contract_date: "", payment_terms: "Credit", payment_type: "",
  credit_limit: 1000000, credit_timeline_days: 30, advance_percent: 0, default_markdown_percent: 0, default_order_type: "Buyout",
  billing_address: "", shipping_address: "", remarks: "", size_chart_id: "",
};
const NO_CONTACT = { contact_name: "", contact_email: "", contact_phone: "" };
// What is blank on the partner gets the usual value, except the credit limit: none means none.
const valuesOf = (vendor) => Object.fromEntries(Object.entries(EMPTY).map(([k, v]) => [k, vendor[k] ?? (k === "credit_limit" ? 0 : v)]));
const grid = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 };

export default function PartnerForm({ vendor, vendors, sizeCharts, onClose, onSaved, showPopup }) {
  const [form, setForm] = useState(() => (vendor ? valuesOf(vendor) : EMPTY));
  const [contact, setContact] = useState(NO_CONTACT);
  const [contactId, setContactId] = useState(null);
  const [contactState, setContactState] = useState(vendor ? "loading" : "ready"); // loading | ready | failed
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const vendorId = vendor?.id;

  useEffect(() => {
    if (!vendorId) return undefined;
    let off = false;
    supabase.from("vendor_contacts").select("*").eq("vendor_id", vendorId).eq("is_primary", true).limit(1).then(({ data, error }) => {
      if (off) return;
      const c = data?.[0];
      if (c) {
        setContactId(c.id);
        setContact(Object.fromEntries(Object.keys(NO_CONTACT).map((k) => [k, c[k] || ""])));
      }
      setContactState(error ? "failed" : "ready");
    });
    return () => { off = true; };
  }, [vendorId]);

  /** @returns {Promise<string>} "" or what went wrong */
  const saveContact = async (partnerId) => {
    if (contactState !== "ready") return "";
    const row = Object.fromEntries(Object.entries(contact).map(([k, v]) => [k, v.trim()]));
    if (!contactId && !Object.values(row).some(Boolean)) return "";
    const { error } = contactId
      ? await supabase.from("vendor_contacts").update(row).eq("id", contactId)
      : await supabase.from("vendor_contacts").insert([{ vendor_id: partnerId, ...row, is_primary: true }]);
    return error ? error.message : "";
  };

  const save = async () => {
    const msg = partnerProblem(form, contact, vendors, vendor);
    setProblem(msg || "");
    if (msg || saving) return;
    setSaving(true);
    const payload = partnerPayload(form, vendor);
    const { data, error } = vendorId
      ? await supabase.from("vendors").update(payload).eq("id", vendorId).select().single()
      : await supabase.from("vendors").insert([{ ...payload, current_credit_used: 0, is_active: true }]).select().single();
    if (error) {
      setSaving(false);
      setProblem(error.code === "23505" ? "Another vendor already uses this vendor code." : `Not saved: ${error.message}`);
      return;
    }
    const contactProblem = await saveContact(data.id);
    onSaved(data);
    onClose();
    const name = data.store_brand_name || data.legal_name;
    const done = vendorId ? `${name} has been updated.` : `${name} has been added${data.vendor_code ? ` with code ${data.vendor_code}` : ""}.`;
    showPopup(contactProblem
      ? { type: "warning", title: "Contact Not Saved", message: `${name} is saved, but the contact is not: ${contactProblem}. Open Edit and save the contact again.` }
      : { type: "success", title: vendorId ? "Vendor Updated" : "Vendor Added", message: done });
  };

  const set = (key) => (e) => { const { value } = e.target; setForm((p) => ({ ...p, [key]: value })); };
  const field = (key, label, props = {}) => (
    <div className="merch-modal-field">
      <label htmlFor={`pf-${key}`}>{label}</label>
      <input id={`pf-${key}`} type="text" value={form[key]} onChange={set(key)} {...props} />
    </div>
  );
  const choice = (key, label, options) => (
    <div className="merch-modal-field">
      <label htmlFor={`pf-${key}`}>{label}</label>
      <select id={`pf-${key}`} value={form[key]} onChange={set(key)}>
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </div>
  );
  const area = (key, label) => (
    <div className="merch-modal-field" style={{ marginTop: 12 }}>
      <label htmlFor={`pf-${key}`}>{label}</label>
      <textarea id={`pf-${key}`} rows={2} value={form[key]} onChange={set(key)} />
    </div>
  );
  const person = (key, label, type) => (
    <div className="merch-modal-field">
      <label htmlFor={`pf-${key}`}>{label}</label>
      <input id={`pf-${key}`} type={type} value={contact[key]} disabled={contactState !== "ready"} onChange={(e) => { const { value } = e.target; setContact((p) => ({ ...p, [key]: value })); }} />
    </div>
  );
  const plain = (list) => list.map((v) => [v, v]);

  return (
    <div className="merch-modal-overlay">
      <div className="merch-modal" role="dialog" aria-modal="true" aria-label={vendor ? "Edit vendor" : "Add vendor"} style={{ maxWidth: 560 }}>
        <div className="merch-modal-top">
          <h3>{vendor ? `Edit Vendor: ${vendor.store_brand_name || vendor.legal_name}` : "Add New Vendor"}</h3>
          <button type="button" className="merch-modal-close" aria-label="Close" onClick={onClose} disabled={saving}>{"×"}</button>
        </div>
        <div className="merch-modal-body" style={{ maxHeight: "60vh", overflowY: "auto" }}>
          <div style={grid}>
            {field("legal_name", "Legal Name *")}
            {field("store_brand_name", "Store / Brand Name", { placeholder: "Same as legal name if blank" })}
            {field("vendor_code", "Vendor Code", { placeholder: vendor ? "" : "Auto-generated if blank" })}
            {field("location", "Location")}
            {field("gst_number", "GST Number")}
            {field("contract_date", "Contract Date", { type: "date" })}
            {choice("payment_terms", "Payment Terms", plain(["Credit", "Advance", "Partial", "Full"]))}
            {choice("payment_type", "Payment Type", [["", "Select"], ...plain(["Bank Transfer", "Cheque", "Cash"])])}
            {field("credit_limit", "Credit Limit (₹)", { type: "number", min: 0 })}
            {field("credit_timeline_days", "Credit Timeline (days)", { type: "number", min: 0 })}
            {field("advance_percent", "Advance %", { type: "number", min: 0, max: 100 })}
            {field("default_markdown_percent", "Default Markdown %", { type: "number", min: 0, max: 100 })}
            {choice("default_order_type", "Default Order Type", plain(["Buyout", "Consignment", "Client Order"]))}
            {choice("size_chart_id", "Size Chart", [["", "Default (house chart)"], ...sizeCharts.map((c) => [c.id, c.name])])}
          </div>
          {area("billing_address", "Billing Address")}
          {area("shipping_address", "Shipping Address")}
          {area("remarks", "Remarks")}
          <h4 style={{ margin: "16px 0 8px", fontSize: 14, color: "#555" }}>Primary Contact</h4>
          {contactState === "failed" && <p style={{ fontSize: 13, color: "#c62828", margin: "0 0 8px" }}>The contact could not be loaded, so it stays as it is. Close this window and open it again to change it.</p>}
          <div style={grid}>
            {person("contact_name", "Name", "text")}
            {person("contact_email", "Email", "email")}
            {person("contact_phone", "Phone", "tel")}
          </div>
        </div>
        {problem && <p role="alert" style={{ margin: 0, padding: "10px 20px 0", color: "#c62828", fontSize: 13 }}>{problem}</p>}
        <div className="merch-modal-footer">
          <button type="button" className="merch-modal-cancel" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="merch-modal-confirm approve" onClick={save} disabled={saving || contactState === "loading"}>{saving ? "Saving..." : vendor ? "Update Vendor" : "Add Vendor"}</button>
        </div>
      </div>
    </div>
  );
}
