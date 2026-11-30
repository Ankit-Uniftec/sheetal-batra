import React, { useEffect, useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import { loadPointsHistory, POINT_STATUS, pts, ptsValue, dmy } from "../../utils/loyalty";
import { Dots, Def, Pill, ListTools, FiltersDrawer, FilterGroup, Chips, Pager, DateRange, isoDay, inr } from "./circleUi";

// ============================================================
// Points history (policy section 7 "History and filtering"): one line per
// order placed in the date range, across all clients the user may see, with
// store / channel, delivery, return-window end, activation date, invoice
// (order number) and sales associate.
// ============================================================

const PAGE = 50;
const STATUS_OPTIONS = Object.entries(POINT_STATUS).map(([value, s]) => ({ value, label: s.label }));

export default function CircleHistory({ cfg, onOpenClient }) {
  const today = new Date();
  const [from, setFrom] = useState(isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30)));
  const [to, setTo] = useState(isoDay(today));
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [channel, setChannel] = useState("");
  const [tier, setTier] = useState("");
  const [sa, setSa] = useState("");
  const [delivery, setDelivery] = useState("");
  const [sort, setSort] = useState("newest");
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!from || !to) return;
    let off = false;
    setRows(null); setError("");
    loadPointsHistory(from, to).then((r) => { if (off) return; setError(r.error || ""); setRows(r.rows); });
    return () => { off = true; };
  }, [from, to]);

  const opts = (key) => [...new Set((rows || []).map((r) => r[key]).filter(Boolean))].sort().map((v) => ({ value: v, label: v }));
  const now = Date.now();
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = t.replace(/\D/g, "");
    const l = (rows || []).filter((r) => (!status || r.points_status === status) && (!channel || r.channel === channel)
      && (!tier || r.tier_name === tier) && (!sa || r.salesperson === sa)
      && (!delivery || (delivery === "not" ? !r.delivered_at
        : delivery === "window" ? r.delivered_at && new Date(r.return_window_end).getTime() > now
        : r.delivered_at && new Date(r.return_window_end).getTime() <= now))
      && (!t || r.client_name.toLowerCase().includes(t) || String(r.order_no).toLowerCase().includes(t)
        || (digits.length >= 3 && String(r.phone || "").replace(/\D/g, "").includes(digits))));
    const by = {
      newest: (a, b) => String(b.order_date).localeCompare(String(a.order_date)),
      oldest: (a, b) => String(a.order_date).localeCompare(String(b.order_date)),
      points: (a, b) => b.points_net - a.points_net,
      soon: (a, b) => String(a.activation_date || "9").localeCompare(String(b.activation_date || "9")),
    };
    return l.sort(by[sort]);
  }, [rows, q, status, channel, tier, sa, delivery, sort, now]);
  useEffect(() => { setPage(1); }, [q, status, channel, tier, sa, delivery, sort, from, to]);

  const totals = useMemo(() => {
    const s = { earned: 0, pending: 0, available: 0, reversed: 0, expired: 0, mrp: 0 };
    list.forEach((r) => {
      s.earned += r.points_earned; s.reversed += r.points_reversed; s.mrp += Number(r.eligible_mrp) || 0;
      if (r.points_status === "pending") s.pending += r.points_net;
      if (r.points_status === "available") s.available += r.points_net;
      if (r.points_status === "expired") s.expired += r.points_net;
    });
    return s;
  }, [list]);

  const filterCount = [status, channel, tier, sa, delivery, sort !== "newest" ? sort : ""].filter(Boolean).length;
  const exportCsv = () => downloadCsv({
    filename: `collectors_circle_points_${from}_to_${to}`,
    headers: ["Order", "Date", "Client", "Phone", "Tier", "Store / channel", "Sales associate", "Order status", "MRP", "Returned MRP", "Eligible MRP",
      "Points earned", "Points reversed", "Net points", "Points value (₹)", "Points status", "Note", "Delivered", "Return window ends", "Available from", "Expires"],
    rows: list.map((r) => [r.order_no, dmy(r.order_date), r.client_name, r.phone || "", r.tier_name, r.channel, r.salesperson || "", r.order_status || "",
      r.mrp, r.returned_mrp, r.eligible_mrp, r.points_earned, r.points_reversed, r.points_net, ptsValue(r.points_net, cfg),
      POINT_STATUS[r.points_status]?.label || r.points_status, r.status_note || "", dmy(r.delivered_at), dmy(r.return_window_end), dmy(r.activation_date), dmy(r.expiry_date)]),
  });
  const pages = Math.max(1, Math.ceil(list.length / PAGE));

  return (
    <div className="cc-history">
      <div className="cc-row-between">
        <p className="cc-muted">Orders placed in the date range, with the points each one earned and where they stand.</p>
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
      </div>

      <div className="cc-wallet">
        {[
          ["Eligible MRP", inr(totals.mrp), null, "MRP of the eligible merchandise on these orders, after returns."],
          ["Earned", pts(totals.earned), totals.earned, "Points earned on these orders (before returns)."],
          ["Pending", pts(totals.pending), totals.pending, "Not spendable yet: awaiting payment, delivery, the return window or the 14-day hold."],
          ["Available", pts(totals.available), totals.available, "Became available and not expired."],
          ["Reversed", pts(totals.reversed), totals.reversed, "Taken back for returns and refunds."],
          ["Expired", pts(totals.expired), totals.expired, "Not used in time."],
        ].map(([label, v, p, def]) => (
          <div key={label} className="cc-wtile"><span><Def text={def}>{label}</Def></span><b>{v}</b>{p != null && <small>{inr(ptsValue(p, cfg))}</small>}</div>
        ))}
      </div>

      {error && <p className="cc-error">{error}</p>}
      <ListTools q={q} setQ={setQ} placeholder="Search client, phone or order number" filterCount={filterCount}
        onFilters={() => setShowFilters(true)} onExport={exportCsv} canExport={list.length > 0} />
      <FiltersDrawer open={showFilters} onClose={() => setShowFilters(false)} count={filterCount} shown={list.length} total={(rows || []).length}
        onClear={() => { setStatus(""); setChannel(""); setTier(""); setSa(""); setDelivery(""); setSort("newest"); }}>
        <FilterGroup label="Sort by"><Chips value={sort} onChange={(v) => setSort(v || "newest")} options={[
          { value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" },
          { value: "points", label: "Most points" }, { value: "soon", label: "Available soonest" }]} /></FilterGroup>
        <FilterGroup label="Points status"><Chips value={status} onChange={setStatus} options={STATUS_OPTIONS} /></FilterGroup>
        <FilterGroup label="Delivery"><Chips value={delivery} onChange={setDelivery} options={[
          { value: "not", label: "Not delivered" }, { value: "window", label: "In return window" }, { value: "ended", label: "Return window ended" }]} /></FilterGroup>
        <FilterGroup label="Store / channel"><Chips value={channel} onChange={setChannel} options={opts("channel")} /></FilterGroup>
        <FilterGroup label="Tier"><Chips value={tier} onChange={setTier} options={opts("tier_name")} /></FilterGroup>
        <FilterGroup label="Sales associate">
          <select className="cc-select" value={sa} onChange={(e) => setSa(e.target.value)} aria-label="Sales associate">
            <option value="">Anyone</option>
            {opts("salesperson").map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </FilterGroup>
      </FiltersDrawer>

      {!rows ? <div className="cc-center"><Dots label="Loading points history" /></div> : (
        <>
          <p className="cc-note">{list.length.toLocaleString("en-IN")} orders</p>
          <div className="cc-table-wrap">
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Order</th><th>Date</th><th>Client</th><th>Tier</th><th>Store / channel</th><th>Sales associate</th>
                  <th className="r">Eligible MRP</th><th className="r">Points</th><th>Points status</th><th>Delivered</th>
                  <th>Return window ends</th><th>Available from</th>
                </tr>
              </thead>
              <tbody>
                {list.slice((page - 1) * PAGE, page * PAGE).map((r) => {
                  const st = POINT_STATUS[r.points_status] || { label: r.points_status, tone: "muted" };
                  return (
                    <tr key={r.order_id} className="cc-click" onClick={() => onOpenClient(r.profile_id)} tabIndex={0}
                      onKeyDown={(e) => { if (e.key === "Enter") onOpenClient(r.profile_id); }}>
                      <td className="nw cc-mono">{r.order_no}</td>
                      <td className="nw">{dmy(r.order_date)}</td>
                      <td><b>{r.client_name}</b><small>{r.phone || ""}</small></td>
                      <td className="nw">{r.tier_name}</td>
                      <td>{r.channel}</td>
                      <td>{r.salesperson || "—"}</td>
                      <td className="r nw">{inr(r.eligible_mrp)}</td>
                      <td className="r nw"><b>{pts(r.points_net)}</b>{r.points_net > 0 && <small>{inr(ptsValue(r.points_net, cfg))}</small>}</td>
                      <td className="wrap"><Pill tone={st.tone}>{st.label}</Pill>{r.status_note && <small>{r.status_note}</small>}</td>
                      <td className="nw">{dmy(r.delivered_at)}</td>
                      <td className="nw">{dmy(r.return_window_end)}</td>
                      <td className="nw">{r.points_earned > 0 ? dmy(r.activation_date) : "—"}</td>
                    </tr>
                  );
                })}
                {!list.length && <tr><td colSpan={12} className="cc-empty">No orders match.</td></tr>}
              </tbody>
            </table>
          </div>
          <Pager page={page} pages={pages} setPage={setPage} />
        </>
      )}
    </div>
  );
}
