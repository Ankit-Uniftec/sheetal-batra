import React, { useCallback, useEffect, useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import TierBadge from "../TierBadge";
import {
  loadClientDetail, requestAdjustment, resubmitAdjustment, benefitsFor, BENEFITS,
  POINT_STATUS, REQUEST_STATUS, pts, ptsValue, dmy,
} from "../../utils/loyalty";
import { SidePanel, Dots, Def, Pill, inr } from "./circleUi";
import "./CollectorsCircle.css";

/** "order_received" -> "Order received" */
const words = (s) => { const t = String(s || "").replace(/_/g, " ").trim(); return t && t[0].toUpperCase() + t.slice(1); };

// ============================================================
// Everything about one Collectors Circle client (policy section 7):
// details, tier and progress to the next tier, points wallet, every order
// with the points it earned, the points ledger and adjustment requests.
// ============================================================

const SECTIONS = [
  { key: "orders", label: "Orders & points" },
  { key: "ledger", label: "Points ledger" },
  { key: "requests", label: "Adjustment requests" },
  { key: "benefits", label: "Tier & benefits" },
];

/** `inline`: drawn inside a page or a tab instead of its own window. `initial`: details the page already read.
    `onOrder(id)` opens an order, for the ones `canOpen(id)` allows. */
export default function ClientCircleDrawer({ profileId, onClose, cfg, tiers, me, onChanged, inline = false, initial = null, onOrder = null, canOpen = () => false }) {
  const [d, setD] = useState(initial);
  const [error, setError] = useState("");
  const [section, setSection] = useState("orders");
  const [form, setForm] = useState(null); // { id?, sign, points, reason, evidence }
  const [find, setFind] = useState({ q: "", status: "", tier: "", entry: "" }); // filters of the orders and ledger lists
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const r = await loadClientDetail(profileId);
    if (r.error) { setError(r.error); setD({}); return; }
    setD(r.data || {});
  }, [profileId]);
  useEffect(() => { if (initial) setD(initial); else load(); }, [load, initial]);

  const client = d?.client || {};
  const tier = d?.tier || null;
  const wallet = d?.wallet || {};
  const orders = useMemo(() => d?.orders || [], [d]);
  const adjustments = useMemo(() => d?.adjustments || [], [d]);
  const tierObj = tier ? { tierCode: tier.tier_code, tierName: tier.tier_name } : null;
  const value = (p) => inr(ptsValue(p, cfg));

  // Tier progress: from the current tier's start to the next tier's start.
  const progress = useMemo(() => {
    if (!tier || !tiers.length) return null;
    const spend = Number(tier.spend_12m) || 0;
    const cur = tiers.find((t) => t.code === tier.tier_code);
    const next = tiers.find((t) => t.name === tier.next_tier_name);
    if (!next) return { spend, pct: 100, cur, next: null };
    const lo = cur ? cur.min_spend : 0;
    return { spend, cur, next, pct: Math.max(2, Math.min(100, ((spend - lo) / (next.min_spend - lo)) * 100)) };
  }, [tier, tiers]);

  // When the rolling 12 months would drop the client below their tier, if
  // they buy nothing more: the oldest qualifying orders leave the window.
  const tierAtRisk = useMemo(() => {
    if (!tier || !progress?.cur || progress.cur.min_spend <= 0) return null;
    const q = orders.filter((o) => o.counts_for_tier).sort((a, b) => String(a.order_date).localeCompare(String(b.order_date)));
    let spend = progress.spend;
    for (const o of q) {
      spend -= Number(o.eligible_mrp) || 0;
      if (spend < progress.cur.min_spend) {
        const when = new Date(o.order_date); when.setFullYear(when.getFullYear() + 1);
        return { when, spendAfter: Math.max(0, spend) };
      }
    }
    return null;
  }, [orders, tier, progress]);

  // Points ledger: every movement, oldest first, with the available balance.
  const ledger = useMemo(() => {
    const ev = [];
    orders.forEach((o) => {
      if (!(o.points_earned > 0)) return;
      ev.push({ at: o.order_date, entry: "Earned (pending)", ref: o.order_no, points: o.points_earned, bucket: "Pending", avail: 0 });
      if (o.points_reversed > 0) ev.push({ at: o.delivered_at || o.order_date, entry: "Reversed: return / refund", ref: o.order_no, points: -o.points_reversed, bucket: "Reversed", avail: 0 });
      if ((o.points_status === "available" || o.points_status === "expired") && o.points_net > 0) {
        ev.push({ at: o.activation_date, entry: "Became available", ref: o.order_no, points: o.points_net, bucket: "Available", avail: o.points_net });
      }
      if (o.points_status === "expired" && o.points_net > 0) {
        ev.push({ at: o.expiry_date, entry: "Expired", ref: o.order_no, points: -o.points_net, bucket: "Expired", avail: -o.points_net });
      }
    });
    adjustments.filter((a) => a.status === "approved").forEach((a) => {
      ev.push({ at: a.applied_at, entry: a.points > 0 ? "Manual adjustment: added" : "Manual adjustment: deducted", ref: `Request #${a.id}`, points: a.points, bucket: "Adjusted", avail: a.points, note: a.reason });
      if (a.points > 0) {
        const exp = new Date(a.applied_at); exp.setMonth(exp.getMonth() + (cfg.expiry_months || 12));
        if (exp <= new Date()) ev.push({ at: exp.toISOString(), entry: "Expired", ref: `Request #${a.id}`, points: -a.points, bucket: "Expired", avail: -a.points });
      }
    });
    ev.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    let bal = 0;
    ev.forEach((e) => { bal += e.avail; e.balance = bal; });
    return ev.reverse();
  }, [orders, adjustments, cfg]);

  const text = find.q.trim().toLowerCase();
  const has = (...v) => !text || v.some((x) => String(x || "").toLowerCase().includes(text));
  const statuses = [...new Set(orders.map((o) => o.points_status))].filter(Boolean);
  const buckets = [...new Set(ledger.map((e) => e.bucket))];
  const ordersShown = orders.filter((o) => (!find.status || o.points_status === find.status) && (!find.tier || !!o.counts_for_tier === (find.tier === "yes")) && has(o.order_no, o.channel, o.salesperson, o.order_status));
  const ledgerShown = ledger.filter((e) => (!find.entry || e.bucket === find.entry) && has(e.ref, e.entry, e.note));
  const setF = (k) => (e) => setFind((f) => ({ ...f, [k]: e.target.value }));
  const orderNo = (id, no) => (onOrder && id && canOpen(id) ? <button type="button" className="cc-link" onClick={() => onOrder(id)}>{no}</button> : no);
  const idOf = Object.fromEntries(orders.map((o) => [o.order_no, o.order_id]));
  const lastActivity = wallet.last_activity;
  const openReq = adjustments.filter((a) => ["pending_gm", "pending_admin", "returned"].includes(a.status)).length;

  const exportOrders = () => downloadCsv({
    filename: `collectors_circle_${(client.name || "client").replace(/\W+/g, "_")}_orders`,
    headers: ["Order", "Date", "Store / channel", "Sales associate", "Order status", "MRP", "Returned MRP", "Eligible MRP",
      "Counts for tier", "Points earned", "Points reversed", "Net points", "Points status", "Note", "Delivered", "Return window ends", "Available from", "Expires"],
    rows: ordersShown.map((o) => [o.order_no, dmy(o.order_date), o.channel, o.salesperson || "", words(o.order_status), o.mrp, o.returned_mrp, o.eligible_mrp,
      o.counts_for_tier ? "Yes" : "No", o.points_earned, o.points_reversed, o.points_net, POINT_STATUS[o.points_status]?.label || o.points_status,
      o.status_note || "", dmy(o.delivered_at), dmy(o.return_window_end), dmy(o.activation_date), dmy(o.expiry_date)]),
  });
  const exportLedger = () => downloadCsv({
    filename: `collectors_circle_${(client.name || "client").replace(/\W+/g, "_")}_ledger`,
    headers: ["Date", "Entry", "Reference", "Points", "Bucket", "Available balance after"],
    rows: ledgerShown.map((e) => [dmy(e.at), e.entry, e.ref, e.points, e.bucket, e.balance]),
  });

  const openForm = (a) => {
    setFormError(""); setNotice("");
    setForm(a ? { id: a.id, sign: a.points < 0 ? "-" : "+", points: String(Math.abs(a.points)), reason: a.reason || "", evidence: a.evidence || "" }
      : { sign: "+", points: "", reason: "", evidence: "" });
    setSection("requests");
  };
  const submitForm = async () => {
    const n = Math.trunc(Number(form.points));
    if (!n || n <= 0) { setFormError("Enter the number of points."); return; }
    if (form.reason.trim().length < 10) { setFormError("Write the reason (at least 10 characters)."); return; }
    setSaving(true); setFormError("");
    const signed = form.sign === "-" ? -n : n;
    const err = form.id ? await resubmitAdjustment(form.id, signed, form.reason.trim(), form.evidence.trim())
      : await requestAdjustment(profileId, signed, form.reason.trim(), form.evidence.trim());
    setSaving(false);
    if (err) { setFormError(err); return; }
    setForm(null);
    setNotice(form.id ? "Request resubmitted. It goes to the GM again." : "Request sent to the GM. The balance changes only after the GM and Jahnavi both approve.");
    await load();
    onChanged && onChanged();
  };

  const title = d ? (client.name || "Client") : "Client";
  const sub = d && (
    <>
      {client.phone || "No phone"} · Customer ID <span className="cc-mono">{String(client.id || profileId).slice(0, 8).toUpperCase()}</span>
      {client.joined && <> · Member since {dmy(client.joined)}</>}
    </>
  );

  const askButton = d && !error ? <button type="button" className="cc-btn" onClick={() => openForm(null)}>Request points adjustment</button> : null;
  const body = (
    <>
      {!d && <div className="cc-center"><Dots label="Loading client" /></div>}
      {error && <p className="cc-error">{error}</p>}
      {d && !error && (
        <div className="cc-drawer">
          {/* Summary line (policy section 7 sample) */}
          <div className="cc-summary">
            <div><span>Tier</span>{tierObj ? <TierBadge tier={tierObj} /> : <b>—</b>}</div>
            <div><span><Def text="Points from delivered orders still inside the return window or the 14-day hold, or awaiting payment / delivery. Not spendable yet.">Pending</Def></span><b>{pts(wallet.points_pending)}</b><small>{value(wallet.points_pending)}</small></div>
            <div><span><Def text="Points the client can redeem on a future purchase (up to the redemption cap). Earned points that became available, plus approved manual adjustments, minus redeemed and expired points.">Available</Def></span><b>{pts(wallet.points_available)}</b><small>{value(wallet.points_available)}</small></div>
            <div><span><Def text="Eligible MRP of fully paid purchases in the last 12 months, pooled across the client's accounts with the same phone. Sets the tier.">Spend (12 months)</Def></span><b>{inr(tier?.spend_12m)}</b><small>{tier?.orders_12m || 0} orders</small></div>
            <div><span>Last activity</span><b>{dmy(lastActivity)}</b></div>
            <div><span>Adjustment requests</span><b>{openReq}</b><small>open</small></div>
          </div>

          {/* Tier progress */}
          {progress && (
            <div className="cc-progress">
              <div className="cc-progress-top">
                {progress.next ? (
                  <span><b>{inr(progress.next.min_spend - progress.spend)}</b> more eligible spend to reach <b>{progress.next.name}</b> (starts at {inr(progress.next.min_spend)})</span>
                ) : (
                  <span><b>{tier.tier_name}</b> is the highest tier. Stays while eligible spend in the last 12 months is {inr(progress.cur?.min_spend)} or more.</span>
                )}
                <small>{progress.next ? `${inr(progress.spend)} of ${inr(progress.next.min_spend)}` : `${inr(progress.spend)} eligible spend`}</small>
              </div>
              <div className="cc-bar"><i style={{ width: `${progress.pct}%` }} /></div>
              {tierAtRisk && (
                <small className="cc-muted">
                  If nothing more is bought, eligible spend falls to {inr(tierAtRisk.spendAfter)} on {dmy(tierAtRisk.when)} and the tier would drop below {tier.tier_name}.
                </small>
              )}
            </div>
          )}

          {/* Wallet */}
          <div className="cc-wallet">
            {[
              ["Earned", wallet.points_earned, "All points earned on orders since points started (before returns)."],
              ["Pending", wallet.points_pending, "Not spendable yet: awaiting payment, delivery, the end of the return window or the 14-day hold."],
              ["Available", wallet.points_available, "Spendable now."],
              ["Redeemed", wallet.points_redeemed, "Used against purchases. Redemption at billing arrives in the next release."],
              ["Reversed", wallet.points_reversed, "Taken back because the order was returned or refunded."],
              ["Adjusted", wallet.points_adjusted, "Net of approved manual add / deduct requests."],
              ["Expired", wallet.points_expired, `Available points not used within ${cfg.expiry_months} months.`],
            ].map(([label, v, def]) => (
              <div key={label} className="cc-wtile">
                <span><Def text={def}>{label}</Def></span>
                <b>{pts(v)}</b>
                <small>{value(v)}</small>
              </div>
            ))}
          </div>

          {notice && <p className="cc-ok">{notice}</p>}

          <div className="cc-subtabs" role="tablist">
            {SECTIONS.map((s) => (
              <button key={s.key} type="button" role="tab" aria-selected={section === s.key} className={section === s.key ? "is-on" : ""} onClick={() => setSection(s.key)}>
                {s.label}{s.key === "orders" ? ` · ${orders.length}` : s.key === "requests" && adjustments.length ? ` · ${adjustments.length}` : ""}
              </button>
            ))}
          </div>

          {section === "orders" && (
            <>
              <div className="cc-row-between">
                <p className="cc-muted">Every order on this client's accounts. Points: {cfg.earn_rate} per ₹1 of eligible MRP, rounded down.</p>
                <button type="button" className="cc-btn" onClick={exportOrders} disabled={!ordersShown.length}>Export CSV</button>
              </div>
              <div className="cc-tools cc-find">
                <input type="search" value={find.q} onChange={setF("q")} placeholder="Search order no., store or sales associate" aria-label="Search orders" />
                <select className="cc-select" value={find.status} onChange={setF("status")} aria-label="Points status"><option value="">All points</option>{statuses.map((x) => <option key={x} value={x}>{POINT_STATUS[x]?.label || x}</option>)}</select>
                <select className="cc-select" value={find.tier} onChange={setF("tier")} aria-label="Counts for tier"><option value="">Tier: all orders</option><option value="yes">Counts for tier</option><option value="no">Does not count</option></select>
              </div>
              <div className="cc-table-wrap">
                <table className="cc-table">
                  <thead>
                    <tr>
                      <th>Order</th><th>Date</th><th className="r">Points earned</th><th>Points status</th>
                      <th className="r"><Def text="MRP of the merchandise on the order (extras and add-ons included, charges like shipping left out).">MRP</Def></th>
                      <th className="r">Returned</th>
                      <th><Def text="Fully paid, eligible order in the last 12 months: its MRP counts toward the tier.">Counts for tier</Def></th>
                      <th>Order status</th><th>Store / channel</th><th>Sales associate</th><th>Delivered</th>
                      <th><Def text={`Delivery + ${cfg.return_window_days} days (${cfg.gifting_return_window_days} for gifting orders).`}>Return window ends</Def></th>
                      <th><Def text={`The later of the return window end and ${cfg.hold_days} days after delivery.`}>Available from</Def></th>
                      <th>Expires</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordersShown.map((o) => {
                      const st = POINT_STATUS[o.points_status] || { label: o.points_status, tone: "muted" };
                      return (
                        <tr key={o.order_id}>
                          <td className="nw cc-mono">{orderNo(o.order_id, o.order_no)}</td>
                          <td className="nw">{dmy(o.order_date)}</td>
                          <td className="r nw"><b>{pts(o.points_net)}</b>{o.points_reversed > 0 && <small>{pts(o.points_earned)} − {pts(o.points_reversed)} reversed</small>}{o.points_net > 0 && <small>{value(o.points_net)}</small>}</td>
                          <td className="wrap"><Pill tone={st.tone}>{st.label}</Pill>{o.status_note && <small>{o.status_note}</small>}</td>
                          <td className="r nw">{inr(o.mrp)}</td>
                          <td className="r nw">{o.returned_mrp > 0 ? inr(o.returned_mrp) : "—"}</td>
                          <td className="nw">{o.counts_for_tier ? "Yes" : "No"}</td>
                          <td className="nw">{words(o.order_status) || "—"}</td>
                          <td>{o.channel}</td>
                          <td>{o.salesperson || "—"}</td>
                          <td className="nw">{dmy(o.delivered_at)}</td>
                          <td className="nw">{dmy(o.return_window_end)}</td>
                          <td className="nw">{o.points_earned > 0 ? dmy(o.activation_date) : "—"}</td>
                          <td className="nw">{o.points_earned > 0 ? dmy(o.expiry_date) : "—"}</td>
                        </tr>
                      );
                    })}
                    {!ordersShown.length && <tr><td colSpan={14} className="cc-empty">{orders.length ? "No orders match." : "No orders."}</td></tr>}
                  </tbody>
                </table>
              </div>
              {(d.accounts || []).length > 1 && (
                <p className="cc-muted">Pooled accounts (same phone): {(d.accounts || []).map((a) => `${a.name || "—"}${a.email ? ` (${a.email})` : ""}`).join(" · ")}</p>
              )}
            </>
          )}

          {section === "ledger" && (
            <>
              <div className="cc-row-between">
                <p className="cc-muted">Every points movement, newest first. The balance column is the available balance after each entry.</p>
                <button type="button" className="cc-btn" onClick={exportLedger} disabled={!ledgerShown.length}>Export CSV</button>
              </div>
              <div className="cc-tools cc-find">
                <input type="search" value={find.q} onChange={setF("q")} placeholder="Search order no. or entry" aria-label="Search ledger" />
                <select className="cc-select" value={find.entry} onChange={setF("entry")} aria-label="Kind of entry"><option value="">All entries</option>{buckets.map((x) => <option key={x}>{x}</option>)}</select>
              </div>
              <div className="cc-table-wrap">
                <table className="cc-table">
                  <thead><tr><th>Date</th><th>Entry</th><th>Reference</th><th className="r">Points</th><th>Bucket</th><th className="r">Available balance</th></tr></thead>
                  <tbody>
                    {ledgerShown.map((e, i) => (
                      <tr key={i}>
                        <td className="nw">{dmy(e.at)}</td>
                        <td className="wrap">{e.entry}{e.note && <small>{e.note}</small>}</td>
                        <td className="nw cc-mono">{orderNo(idOf[e.ref], e.ref)}</td>
                        <td className={`r nw${e.points < 0 ? " cc-neg" : ""}`}>{e.points > 0 ? "+" : ""}{pts(e.points)}</td>
                        <td className="nw">{e.bucket}</td>
                        <td className="r nw"><b>{pts(e.balance)}</b></td>
                      </tr>
                    ))}
                    {ledger.length > 0 && !ledgerShown.length && <tr><td colSpan={6} className="cc-empty">No entries match.</td></tr>}
                    {!ledger.length && <tr><td colSpan={6} className="cc-empty">No points movements yet. Orders placed before {dmy(cfg.points_start_date)} earn no points.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {section === "requests" && (
            <>
              {form ? (
                <div className="cc-form">
                  <h4>{form.id ? `Resubmit request #${form.id}` : "Request a points adjustment"}</h4>
                  <p className="cc-muted">The balance does not change now. The GM approves first, then Jahnavi; the points are applied after the second approval.</p>
                  <div className="cc-form-row">
                    <div className="cc-seg" role="radiogroup" aria-label="Add or deduct">
                      <button type="button" className={form.sign === "+" ? "is-on" : ""} onClick={() => setForm({ ...form, sign: "+" })}>Add points</button>
                      <button type="button" className={form.sign === "-" ? "is-on" : ""} onClick={() => setForm({ ...form, sign: "-" })}>Deduct points</button>
                    </div>
                    <label className="cc-field"><span>Points</span>
                      <input type="number" min="1" step="1" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} />
                    </label>
                    {Number(form.points) > 0 && <span className="cc-muted">= {value(form.points)}</span>}
                  </div>
                  <label className="cc-field"><span>Reason</span>
                    <textarea rows={3} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Why the points should change, e.g. order not linked to the client's profile" />
                  </label>
                  <label className="cc-field"><span>Supporting evidence</span>
                    <input type="text" value={form.evidence} onChange={(e) => setForm({ ...form, evidence: e.target.value })} placeholder="Order / invoice number, link to a photo or document" />
                  </label>
                  {formError && <p className="cc-error">{formError}</p>}
                  <div className="cc-form-actions">
                    <button type="button" className="cc-btn" onClick={() => setForm(null)} disabled={saving}>Cancel</button>
                    <button type="button" className="cc-btn is-dark" onClick={submitForm} disabled={saving}>{saving ? "Sending…" : form.id ? "Resubmit" : "Send for approval"}</button>
                  </div>
                </div>
              ) : (
                <div className="cc-row-between">
                  <p className="cc-muted">Manual add / deduct requests for this client. Approval: GM, then Jahnavi.</p>
                  <button type="button" className="cc-btn" onClick={() => openForm(null)}>New request</button>
                </div>
              )}
              <div className="cc-table-wrap">
                <table className="cc-table">
                  <thead><tr><th>#</th><th>Filed</th><th>By</th><th className="r">Points</th><th>Reason</th><th>Evidence</th><th>Status</th><th className="r">Balance before → after</th><th /></tr></thead>
                  <tbody>
                    {adjustments.map((a) => {
                      const st = REQUEST_STATUS[a.status] || { label: a.status, tone: "wait" };
                      const last = (a.history || [])[a.history.length - 1];
                      return (
                        <tr key={a.id}>
                          <td className="nw">{a.id}</td>
                          <td className="nw">{dmy(a.requested_at)}</td>
                          <td>{a.requested_by_name || a.requested_by}<small>{a.requested_store || ""}</small></td>
                          <td className={`r nw${a.points < 0 ? " cc-neg" : ""}`}>{a.points > 0 ? "+" : ""}{pts(a.points)}</td>
                          <td className="wrap">{a.reason}</td>
                          <td className="wrap">{a.evidence || "—"}</td>
                          <td className="wrap"><Pill tone={st.tone}>{st.label}</Pill>{last && last.action !== "requested" && last.note && <small>{last.by}: {last.note}</small>}</td>
                          <td className="r nw">{a.balance_before != null ? `${pts(a.balance_before)} → ${pts(a.balance_after)}` : "—"}</td>
                          <td className="nw">{a.status === "returned" && a.requested_by === me.email && <button type="button" className="cc-btn is-sm" onClick={() => openForm(a)}>Edit & resubmit</button>}</td>
                        </tr>
                      );
                    })}
                    {!adjustments.length && <tr><td colSpan={9} className="cc-empty">No adjustment requests.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {section === "benefits" && (
            <div className="cc-benefits">
              <div>
                <h4>{tier?.tier_name || "—"}: privileges now</h4>
                {tier && benefitsFor(tier.tier_code).length ? (
                  <ul>{benefitsFor(tier.tier_code).map((b) => <li key={b}>{b}</li>)}</ul>
                ) : <p className="cc-muted">Registered members earn points; privileges start at The Insider ({inr(tiers.find((t) => t.code === "insider")?.min_spend)}).</p>}
              </div>
              {progress?.next && (
                <div>
                  <h4>Unlocked at {progress.next.name}</h4>
                  <ul>
                    {BENEFITS.filter((b) => b.tiers.includes(progress.next.code) && !b.tiers.includes(tier.tier_code)).map((b) => <li key={b.name}>{b.name}</li>)}
                  </ul>
                </div>
              )}
              <p className="cc-muted">Appointment-based services depend on store capacity, selected-city availability and confirmation.</p>
            </div>
          )}
        </div>
      )}
    </>
  );
  if (inline) return <div className="cc cc-inline">{askButton && <div className="cc-row-between"><p className="cc-muted">Tier, points and privileges of this client. All their orders count, whoever sold them.</p>{askButton}</div>}{body}</div>;
  return <SidePanel title={title} sub={sub} onClose={onClose} width={1080} actions={askButton}>{body}</SidePanel>;
}
