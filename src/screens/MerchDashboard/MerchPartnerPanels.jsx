import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { B2B_MEASUREMENT_KEYS, B2B_SIZE_OPTIONS, SIZE_CHART_US, normalizeSizeChart } from "../../utils/b2bSizeChart";
import { PROOF_ACCEPT, isCashMode, validateProofFile } from "../../utils/paymentProofs";
import { b2bPaymentState, recordPayment } from "../../utils/recordPayment";
import { partnerPayload, partnerProblem } from "../B2bMerchandiserDashboard/partnerRules";
import { Drawer, Icon, Select } from "../CeoDashboard/CeoUi";
import { CsvButton, Stat } from "../CeoDashboard/dashKit";
import { Loading, Table } from "../ProductionManager/PmCommon";
import { inr } from "../SaDashboard/SaCommon";
import { dayKey, fmtDate, plural } from "../SaDashboard/saModel";
import { owedBy, paymentProblem } from "./merchModel";
import { CreditBar, Field, Pick, Problem, ask, saveCsv } from "./MerchBits";

// ============================================================
// A partner in the side panel: their details, add or edit, a payment for one
// or more of their orders, and the size charts partners can use.
// ============================================================

const nameOf = (v) => v?.store_brand_name || v?.legal_name || "Partner";
const Item = ({ label, wide, children }) => (children ? <div className={`pm-od-item${wide ? " is-wide" : ""}`}><span>{label}</span><b>{children}</b></div> : null);

/** One partner: credit, what is owed, contacts, terms and what can be done. */
export function PartnerPanel({ vendorId, ctx, close, back }) {
  const v = ctx.vendorsById[vendorId];
  const mine = useMemo(() => ctx.orders.filter((o) => o.vendor_id === vendorId), [ctx.orders, vendorId]);
  const owed = useMemo(() => owedBy(mine), [mine]);
  const [contacts, setContacts] = useState(null);
  const { version } = ctx;
  useEffect(() => {
    let off = false;
    supabase.from("vendor_contacts").select("*").eq("vendor_id", vendorId).order("is_primary", { ascending: false })
      .then(({ data }) => { if (!off) setContacts(data || []); });
    return () => { off = true; };
  }, [vendorId, version]);
  if (!v) return <Drawer title="Partner" onClose={close} onBack={back}><div className="ceo-empty">This partner is not in the active list.</div></Drawer>;
  const chart = ctx.charts.find((c) => c.id === v.size_chart_id);
  const starred = ctx.isStarred(v);
  return (
    <Drawer wide title={nameOf(v)} sub={[v.vendor_code, v.location].filter(Boolean).join(" · ")} onClose={close} onBack={back}>
      <div className="ceo-dstats">
        <Stat label="Orders" info="Every order for this partner."><b>{mine.length}</b></Stat>
        <Stat label="Outstanding" info="What approved orders still owe after payments and returns. Consignment is counted apart."><b className={owed.outstanding > 0 ? "is-warn" : undefined}>{inr(owed.outstanding)}</b><small>{plural(owed.due.length, "order")}</small></Stat>
        <Stat label="Consignment Due" info="Paid when the goods sell, so it is not part of Outstanding."><b>{inr(owed.consignmentDue)}</b><small>{plural(owed.consignment.length, "order")}</small></Stat>
        <Stat label="Last Order"><b>{fmtDate(mine[0]?.created_at) || "None"}</b></Stat>
      </div>
      <div className="gm-actions">
        <button type="button" className="ceo-btn is-primary" onClick={() => ctx.openPanel({ type: "pay", vendorId })}><Icon name="inr" />Record Payment</button>
        <button type="button" className="ceo-btn" onClick={() => ctx.openOrders({ title: `Orders, ${nameOf(v)}`, orders: mine })}><Icon name="orders" />Orders</button>
        <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "partnerForm", vendorId })}><Icon name="edit" />Edit Partner</button>
        <button type="button" className={`ceo-btn${starred ? " is-on" : ""}`} aria-pressed={starred} onClick={() => ctx.toggleStar(v)}><span aria-hidden="true">{starred ? "★" : "☆"}</span>{starred ? "Starred" : "Star"}</button>
      </div>
      <section>
        <p className="pm-dsection">Credit</p>
        <div className="mer-creditbox"><CreditBar vendor={v} /></div>
      </section>
      <section>
        <p className="pm-dsection">Contacts</p>
        {contacts === null ? <Loading text="Loading the contacts" /> : !contacts.length ? <p className="mer-hint">No contact saved. Add one with Edit Partner.</p> : (
          <div className="pm-od-details">
            {contacts.map((c, i) => <Item key={c.id || i} wide label={c.is_primary ? "Main contact" : "Contact"}>{[c.contact_name, c.contact_phone, c.contact_email].filter(Boolean).join(" · ")}</Item>)}
          </div>
        )}
      </section>
      <section>
        <p className="pm-dsection">Terms & Details</p>
        <div className="pm-od-details">
          <Item label="Legal name">{v.legal_name}</Item>
          <Item label="GST number">{v.gst_number}</Item>
          <Item label="Usual order type">{v.default_order_type}</Item>
          <Item label="Payment terms">{[v.payment_terms, v.payment_type].filter(Boolean).join(", ")}</Item>
          <Item label="Credit period">{v.credit_timeline_days ? plural(v.credit_timeline_days, "day") : null}</Item>
          <Item label="Usual markdown">{Number(v.default_markdown_percent) ? `${v.default_markdown_percent}%` : null}</Item>
          <Item label="Advance">{Number(v.advance_percent) ? `${v.advance_percent}%` : null}</Item>
          <Item label="Size chart">{chart ? chart.name : "House chart"}</Item>
          <Item label="Contract date">{fmtDate(v.contract_date)}</Item>
          <Item label="Billing address" wide>{v.billing_address}</Item>
          <Item label="Shipping address" wide>{v.shipping_address}</Item>
          <Item label="Remarks" wide>{v.remarks}</Item>
        </div>
      </section>
    </Drawer>
  );
}

const EMPTY = {
  legal_name: "", store_brand_name: "", vendor_code: "", location: "", gst_number: "", contract_date: "", payment_terms: "Credit", payment_type: "",
  credit_limit: 1000000, credit_timeline_days: 30, advance_percent: 0, default_markdown_percent: 0, default_order_type: "Buyout",
  billing_address: "", shipping_address: "", remarks: "", size_chart_id: "",
};
const NO_CONTACT = { contact_name: "", contact_email: "", contact_phone: "" };
// What is blank on the partner gets the usual value, except the credit limit: none means none.
const valuesOf = (v) => Object.fromEntries(Object.entries(EMPTY).map(([k, d]) => [k, v[k] ?? (k === "credit_limit" ? 0 : d)]));
const plain = (list) => list.map((v) => ({ value: v, label: v }));

/** Add a partner, or edit one. One form for both, so a field can never be in only one of them. */
export function PartnerFormPanel({ vendorId, ctx, close, back, done }) {
  const vendor = vendorId ? ctx.vendorsById[vendorId] : null;
  const [form, setForm] = useState(() => (vendor ? valuesOf(vendor) : EMPTY));
  const [contact, setContact] = useState(NO_CONTACT);
  const [contactId, setContactId] = useState(null);
  const [contactState, setContactState] = useState(vendorId ? "loading" : "ready"); // loading | ready | failed
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (!vendorId) return undefined;
    let off = false;
    supabase.from("vendor_contacts").select("*").eq("vendor_id", vendorId).eq("is_primary", true).limit(1).then(({ data, error }) => {
      if (off) return;
      const c = data?.[0];
      if (c) { setContactId(c.id); setContact(Object.fromEntries(Object.keys(NO_CONTACT).map((k) => [k, c[k] || ""]))); }
      setContactState(error ? "failed" : "ready");
    });
    return () => { off = true; };
  }, [vendorId]);

  /** "" or what went wrong. */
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
    if (saving) return;
    const msg = partnerProblem(form, contact, ctx.vendors, vendor);
    setProblem(msg || "");
    if (msg) return;
    setSaving(true);
    const payload = partnerPayload(form, vendor);
    const { data, error } = vendorId
      ? await supabase.from("vendors").update(payload).eq("id", vendorId).select().single()
      : await supabase.from("vendors").insert([{ ...payload, current_credit_used: 0, is_active: true }]).select().single();
    if (error) {
      setSaving(false);
      setProblem(error.code === "23505" ? "Another partner already uses this code." : `Not saved: ${error.message}`);
      return;
    }
    const contactProblem = await saveContact(data.id);
    ctx.partnerSaved(data);
    done();
    ctx.showPopup(contactProblem
      ? { type: "warning", title: "Contact Not Saved", message: `${nameOf(data)} is saved, but the contact is not: ${contactProblem}. Open Edit Partner and save the contact again.`, confirmText: "Ok" }
      : { type: "success", title: vendorId ? "Partner Updated" : "Partner Added", message: vendorId ? `${nameOf(data)} has been updated.` : `${nameOf(data)} has been added${data.vendor_code ? ` with code ${data.vendor_code}` : ""}.`, confirmText: "Ok" });
  };

  const put = (key, value) => setForm((p) => ({ ...p, [key]: value }));
  const text = (key, label, props = {}) => <Field label={label} need={props.required}><input type="text" value={form[key]} onChange={(e) => put(key, e.target.value)} {...props} /></Field>;
  const choice = (key, label, options) => <Pick label={label}><Select value={form[key]} onChange={(v) => put(key, v)} label={label} options={options} /></Pick>;
  const person = (key, label, type) => <Field label={label}><input type={type} value={contact[key]} disabled={contactState !== "ready"} onChange={(e) => { const { value } = e.target; setContact((p) => ({ ...p, [key]: value })); }} /></Field>;
  return (
    <Drawer
      wide sticky title={vendor ? "Edit Partner" : "Add Partner"} sub={vendor ? nameOf(vendor) : "A new B2B partner"} onClose={saving ? () => {} : close} onBack={saving ? undefined : back}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={done} disabled={saving}>Cancel</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving || contactState === "loading"}>{saving ? "Saving" : vendor ? "Save Changes" : "Add Partner"}</button>
        </>
      )}
    >
      <section>
        <p className="pm-dsection">Partner</p>
        <div className="pmx-grid pmo-form">
          {text("legal_name", "Legal name", { required: true })}
          {text("store_brand_name", "Store / brand name", { placeholder: "Same as legal name if blank" })}
          {text("vendor_code", "Partner code", { placeholder: vendor ? "" : "Made for you if blank" })}
          {text("location", "Location")}
          {text("gst_number", "GST number")}
          {text("contract_date", "Contract date", { type: "date" })}
        </div>
      </section>
      <section>
        <p className="pm-dsection">Main Contact</p>
        {contactState === "failed" && <Problem>The contact could not be loaded, so it stays as it is. Close this panel and open it again to change it.</Problem>}
        <div className="pmx-grid pmo-form">
          {person("contact_name", "Name", "text")}
          {person("contact_phone", "Phone", "tel")}
          {person("contact_email", "Email", "email")}
        </div>
      </section>
      <section>
        <p className="pm-dsection">Terms</p>
        <div className="pmx-grid pmo-form">
          {text("credit_limit", "Credit limit (₹)", { type: "number", min: 0 })}
          {text("credit_timeline_days", "Credit period (days)", { type: "number", min: 0 })}
          {choice("payment_terms", "Payment terms", plain(["Credit", "Advance", "Partial", "Full"]))}
          {choice("payment_type", "Payment type", [{ value: "", label: "Not set" }, ...plain(["Bank Transfer", "Cheque", "Cash"])])}
          {text("advance_percent", "Advance %", { type: "number", min: 0, max: 100 })}
          {text("default_markdown_percent", "Usual markdown %", { type: "number", min: 0, max: 100 })}
          {choice("default_order_type", "Usual order type", plain(["Buyout", "Consignment", "Client Order"]))}
          {choice("size_chart_id", "Size chart", [{ value: "", label: "House chart" }, ...ctx.charts.map((c) => ({ value: c.id, label: c.name }))])}
        </div>
      </section>
      <section>
        <p className="pm-dsection">Addresses & Remarks</p>
        <div className="pmx-grid pmo-form">
          {[["billing_address", "Billing address"], ["shipping_address", "Shipping address"], ["remarks", "Remarks"]].map(([k, l]) => (
            <Field key={k} label={l} full><textarea rows={2} value={form[k]} onChange={(e) => put(k, e.target.value)} /></Field>
          ))}
        </div>
      </section>
      <Problem>{problem}</Problem>
    </Drawer>
  );
}

const MODES = ["Bank Transfer", "UPI", "Cash", "Credit Card", "Debit Card"];
const HISTORY = [
  { key: "date", label: "Date", flow: "one", render: (h) => fmtDate(h.paid_at) },
  { key: "order", label: "Order", flow: "one", render: (h) => h.order_no },
  { key: "mode", label: "Mode", hide: true, render: (h) => h.payment_mode || "–" },
  { key: "amount", label: "Amount", right: true, render: (h) => <b>{inr(h.amount)}</b> },
];

/** Money received from a partner, shared over the orders it is for. Each part is saved on its own order. */
export function PartnerPayPanel({ vendorId, ctx, close, back, done }) {
  const v = ctx.vendorsById[vendorId];
  const mine = useMemo(() => ctx.orders.filter((o) => o.vendor_id === vendorId), [ctx.orders, vendorId]);
  const owed = useMemo(() => owedBy(mine), [mine]);
  const today = dayKey(new Date());
  const [picked, setPicked] = useState({}); // order id → amount typed
  const [mode, setMode] = useState(MODES[0]);
  const [paidOn, setPaidOn] = useState(today);
  const [proof, setProof] = useState(null);
  const [fileProblem, setFileProblem] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    let off = false;
    (async () => {
      const numbers = Object.fromEntries(mine.map((o) => [o.id, o.order_no]));
      const ids = Object.keys(numbers).slice(0, 300);
      const { data } = ids.length ? await supabase.from("order_payments").select("id, order_id, amount, payment_mode, paid_at, recorded_by")
        .in("order_id", ids).eq("kind", "balance").order("paid_at", { ascending: false }).limit(15) : {};
      if (!off) setHistory((data || []).map((h) => ({ ...h, order_no: numbers[h.order_id] || "" })));
    })();
    return () => { off = true; };
  }, [vendorId]); // eslint-disable-line react-hooks/exhaustive-deps

  const total = Object.values(picked).reduce((s, a) => s + (Number(a) || 0), 0);
  const n = Object.keys(picked).length;
  const toggle = (o) => setPicked((p) => {
    const next = { ...p };
    if (o.id in next) delete next[o.id]; else next[o.id] = String(Math.round(b2bPaymentState(o).balance));
    return next;
  });
  const save = async () => {
    if (saving) return;
    const msg = paymentProblem(owed.due, picked, paidOn, today);
    setProblem(msg || "");
    if (msg) return;
    setSaving(true);
    const saved = []; const failed = []; const warnings = [];
    let lowered = 0;
    for (const o of owed.due) {
      if (!(o.id in picked)) continue;
      const amount = Number(picked[o.id]);
      try {
        const row = { mode, amount, proofFile: (!isCashMode(mode) && proof) || undefined };
        // eslint-disable-next-line no-await-in-loop
        const r = await recordPayment(o, { paidAt: new Date(`${paidOn}T12:00:00`).toISOString(), rows: [row] }, ctx.email);
        saved.push(o);
        if (r.creditWarning) warnings.push(r.creditWarning); else if (o.b2b_order_type === "Buyout") lowered += amount;
        if (r.proofFailures?.length) warnings.push(`The proof was not attached to ${o.order_no}.`);
      } catch (e) { failed.push(`${o.order_no}: ${e?.message || e}`); }
    }
    await Promise.all(saved.map((o) => ctx.changed(o.id)));
    done();
    ctx.showPopup({
      type: failed.length || warnings.length ? (saved.length ? "warning" : "error") : "success", confirmText: "Ok",
      title: !saved.length ? "Payment Not Recorded" : failed.length ? "Payment Partly Recorded" : "Payment Recorded",
      message: [
        saved.length && `${inr(saved.reduce((s, o) => s + Number(picked[o.id]), 0))} recorded for ${nameOf(v)} on ${saved.map((o) => o.order_no).join(", ")}.`,
        lowered > 0 && `Credit used is lower by ${inr(lowered)}.`, ...warnings,
        failed.length && `Not recorded: ${failed.join("; ")}`,
      ].filter(Boolean).join(" "),
    });
  };
  return (
    <Drawer
      wide sticky title="Record Payment" sub={nameOf(v)} onClose={saving ? () => {} : close} onBack={saving ? undefined : back}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={done} disabled={saving}>Cancel</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving || !n}>{saving ? "Saving" : n ? `Record ${inr(total)} on ${plural(n, "order")}` : "Tick the orders first"}</button>
        </>
      )}
    >
      <div className="ceo-dstats">
        <Stat label="Outstanding" info="What approved orders still owe after payments and returns."><b className={owed.outstanding > 0 ? "is-warn" : undefined}>{inr(owed.outstanding)}</b><small>{plural(owed.due.length, "order")}</small></Stat>
        <Stat label="This Payment"><b>{inr(total)}</b><small>{plural(n, "order")}</small></Stat>
        <Stat label="Left After" info="Outstanding once this payment is recorded."><b>{inr(Math.max(0, owed.outstanding - total))}</b></Stat>
        {owed.consignment.length > 0 && <Stat label="Consignment" info="Paid when the goods sell. Record it on the consignment order itself."><b>{inr(owed.consignmentDue)}</b><small>Paid when sold</small></Stat>}
      </div>
      <section>
        <p className="pm-dsection">Orders this money is for</p>
        {!owed.due.length ? <div className="ceo-empty">Nothing is outstanding for this partner.</div> : (
          <div className="mer-pay">
            {owed.due.map((o) => {
              const s = b2bPaymentState(o);
              const on = o.id in picked;
              return (
                <div key={o.id} className={on ? "is-on" : undefined}>
                  <label>
                    <input type="checkbox" checked={on} onChange={() => toggle(o)} />
                    <span><b>{o.order_no}</b><small>{o.b2b_order_type || "B2B"} · {fmtDate(o.created_at)}</small></span>
                  </label>
                  <span className="mer-pay-owes"><b>{inr(s.balance)}</b><small>due of {inr(s.total)}</small></span>
                  <input
                    className="mer-amount" type="text" inputMode="decimal" placeholder="Amount" aria-label={`Amount for ${o.order_no}`} disabled={!on} value={on ? picked[o.id] : ""}
                    onChange={(e) => { const { value } = e.target; setPicked((p) => ({ ...p, [o.id]: value.replace(/[^\d.]/g, "") })); }}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>
      <section>
        <p className="pm-dsection">How it was received</p>
        <div className="pmx-grid pmo-form">
          <Pick label="Mode"><Select value={mode} onChange={setMode} label="Payment mode" options={plain(MODES)} /></Pick>
          <Field label="Received on"><input type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} /></Field>
          {!isCashMode(mode) && (
            <Field label="Proof (optional: photo or PDF, up to 5 MB)" full>
              <input
                type="file" accept={PROOF_ACCEPT}
                onChange={(e) => { const f = e.target.files?.[0] || null; const bad = f ? validateProofFile(f) : ""; setFileProblem(bad || ""); setProof(bad ? null : f); if (bad) e.target.value = ""; }}
              />
            </Field>
          )}
        </div>
        <Problem>{fileProblem}</Problem>
      </section>
      <Problem>{problem}</Problem>
      <section>
        <p className="pm-dsection">Recent Payments</p>
        {history === null ? <Loading text="Loading the payments" /> : (
          <>
            {history.length > 0 && <div className="mer-end"><CsvButton onClick={() => saveCsv(`payments_${nameOf(v)}`, [["Date", (h) => fmtDate(h.paid_at)], ["Order No", (h) => h.order_no], ["Mode", (h) => h.payment_mode], ["Amount", (h) => h.amount], ["Recorded By", (h) => h.recorded_by]], history)} /></div>}
            <Table columns={HISTORY} rows={history} empty="No payments recorded yet." />
          </>
        )}
      </section>
    </Drawer>
  );
}

// ------------------------------------------------------------ SIZE CHARTS
const usedBy = (ctx, id) => ctx.vendors.filter((v) => v.size_chart_id === id).length;

export function ChartsPanel({ ctx, close, back }) {
  const remove = async (c) => {
    const n = usedBy(ctx, c.id);
    const yes = await ask(ctx.showPopup, "Delete Size Chart?", n ? `${c.name} is used by ${plural(n, "partner")}. They go back to the house chart.` : `${c.name} is not used by any partner.`, "Delete");
    if (!yes) return;
    // Kept in the database but switched off, so a partner still pointing at it falls back to the house chart.
    const { error } = await supabase.from("size_charts").update({ is_active: false }).eq("id", c.id);
    if (error) ctx.showPopup({ type: "error", title: "Not Deleted", message: error.message, confirmText: "Ok" });
    ctx.loadPartners();
  };
  return (
    <Drawer
      title="Size Charts" sub="Charts a partner can use in place of the house chart" onClose={close} onBack={back}
      footer={<button type="button" className="ceo-btn is-primary" onClick={() => ctx.openPanel({ type: "chart" })}><Icon name="plus" />New Size Chart</button>}
    >
      {!ctx.charts.length ? <div className="ceo-empty">No size charts yet. Every partner uses the house chart.</div> : (
        <div className="mer-pieces">
          {ctx.charts.map((c) => (
            <div key={c.id}>
              <span><b>{c.name}</b><small>{plural(Object.keys(c.chart || {}).length, "size")} · {usedBy(ctx, c.id) ? `used by ${plural(usedBy(ctx, c.id), "partner")}` : "not used"}</small></span>
              <span className="mer-btns">
                <button type="button" className="ceo-btn is-small" onClick={() => ctx.openPanel({ type: "chart", chart: c })}>Edit</button>
                <button type="button" className="ceo-btn is-small mer-stop" onClick={() => remove(c)}>Delete</button>
              </span>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}

export function ChartPanel({ chart: before, ctx, close, back, done }) {
  const [name, setName] = useState(before?.name || "");
  const [chart, setChart] = useState(before?.chart || {});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const put = (size, key, raw) => setChart((c) => {
    const row = { ...(c[size] || {}) };
    if (raw === "") delete row[key]; else row[key] = Number(raw);
    const next = { ...c, [size]: row };
    if (!Object.keys(row).length) delete next[size];
    return next;
  });
  const save = async () => {
    if (saving) return;
    const clean = normalizeSizeChart(chart);
    const msg = !name.trim() ? "Give the chart a name." : !clean ? "Enter the measurements of at least one size." : "";
    setProblem(msg);
    if (msg) return;
    setSaving(true);
    const row = { name: name.trim(), chart: clean };
    const { error } = before ? await supabase.from("size_charts").update(row).eq("id", before.id) : await supabase.from("size_charts").insert([row]);
    if (error) { setSaving(false); setProblem(`Not saved: ${error.message}`); return; }
    await ctx.loadPartners();
    done();
  };
  return (
    <Drawer
      sticky title={before ? "Edit Size Chart" : "New Size Chart"} sub="In inches. A blank uses the house chart." onClose={saving ? () => {} : close} onBack={saving ? undefined : back}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={done} disabled={saving}>Cancel</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving}>{saving ? "Saving" : "Save Chart"}</button>
        </>
      )}
    >
      <Field label="Chart name" need><input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Example: US chart" /></Field>
      <div className="mer-end"><button type="button" className="ceo-btn" onClick={() => setChart(Object.fromEntries(Object.entries(SIZE_CHART_US).map(([s, r]) => [s, { ...r }])))}>Start from the house chart</button></div>
      <div className="mer-chart" role="table" aria-label="Measurements">
        <div role="row"><b role="columnheader">Size</b>{B2B_MEASUREMENT_KEYS.map((k) => <b key={k} role="columnheader">{k}</b>)}</div>
        {B2B_SIZE_OPTIONS.map((s) => (
          <div role="row" key={s}>
            <b role="rowheader">{s}</b>
            {B2B_MEASUREMENT_KEYS.map((k) => <input key={k} type="number" inputMode="decimal" min="0" aria-label={`${s} ${k}`} placeholder={String(SIZE_CHART_US[s]?.[k] ?? "")} value={chart[s]?.[k] ?? ""} onChange={(e) => put(s, k, e.target.value)} />)}
          </div>
        ))}
      </div>
      <Problem>{problem}</Problem>
    </Drawer>
  );
}
