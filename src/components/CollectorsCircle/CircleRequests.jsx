import React, { useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import { REQUEST_STATUS, reviewAdjustment, pts, ptsValue, dmy } from "../../utils/loyalty";
import { Dots, Pill, ListTools, FiltersDrawer, FilterGroup, Chips, inr } from "./circleUi";

// ============================================================
// Points adjustment requests: GM approves first, then Jahnavi (Admin).
// The database checks the role at each step; buttons only show to the
// person whose turn it is.
// ============================================================

const STATUS_OPTIONS = Object.entries(REQUEST_STATUS).map(([value, s]) => ({ value, label: s.label }));

export default function CircleRequests({ rows, error, me, cfg, onChanged, onOpenClient }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [mine, setMine] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [act, setAct] = useState(null); // { row, action, note }
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState("");

  const myTurn = (r) => (r.status === "pending_gm" && me.role === "gm") || (r.status === "pending_admin" && me.role === "admin");

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows || []).filter((r) => (!status || r.status === status)
      && (!kind || (kind === "add" ? r.points > 0 : r.points < 0))
      && (!mine || (mine === "turn" ? myTurn(r) : r.requested_by === me.email))
      && (!t || `${r.client_name} ${r.phone || ""} ${r.reason} ${r.requested_by_name || ""} ${r.id}`.toLowerCase().includes(t)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, status, kind, mine, me]);
  const filterCount = [status, kind, mine].filter(Boolean).length;
  const waiting = (rows || []).filter(myTurn).length;

  const doAct = async () => {
    if (act.action !== "approve" && !act.note.trim()) { setActError("Write a note for the requester."); return; }
    setBusy(true); setActError("");
    const err = await reviewAdjustment(act.row.id, act.action, act.note.trim());
    setBusy(false);
    if (err) { setActError(err); return; }
    setAct(null);
    onChanged();
  };

  const exportCsv = () => downloadCsv({
    filename: "collectors_circle_adjustment_requests",
    headers: ["Request", "Filed", "Client", "Phone", "Points", "Value (₹)", "Reason", "Evidence", "Status", "Requested by", "Store", "GM", "GM at", "Jahnavi", "Jahnavi at", "Balance before", "Balance after"],
    rows: list.map((r) => [r.id, dmy(r.requested_at), r.client_name, r.phone || "", r.points, ptsValue(r.points, cfg), r.reason, r.evidence || "",
      REQUEST_STATUS[r.status]?.label || r.status, r.requested_by_name || r.requested_by, r.requested_store || "", r.gm_by || "", dmy(r.gm_at),
      r.admin_by || "", dmy(r.admin_at), r.balance_before ?? "", r.balance_after ?? ""]),
  });

  if (!rows) return <div className="cc-center"><Dots label="Loading requests" /></div>;

  return (
    <div className="cc-requests">
      <p className="cc-muted">
        Any staff member files a request from the client's details. <b>Step 1:</b> the GM approves. <b>Step 2:</b> Jahnavi approves, and only then the points change.
        {waiting > 0 && <> <b>{waiting} waiting for you.</b></>}
      </p>
      {error && <p className="cc-error">{error}</p>}
      <ListTools q={q} setQ={setQ} placeholder="Search client, phone, reason or request number" filterCount={filterCount}
        onFilters={() => setShowFilters(true)} onExport={exportCsv} canExport={list.length > 0} />
      <FiltersDrawer open={showFilters} onClose={() => setShowFilters(false)} onClear={() => { setStatus(""); setKind(""); setMine(""); }}
        count={filterCount} shown={list.length} total={rows.length}>
        <FilterGroup label="Status"><Chips value={status} onChange={setStatus} options={STATUS_OPTIONS} /></FilterGroup>
        <FilterGroup label="Type"><Chips value={kind} onChange={setKind} options={[{ value: "add", label: "Add points" }, { value: "deduct", label: "Deduct points" }]} /></FilterGroup>
        <FilterGroup label="Show"><Chips value={mine} onChange={setMine} options={[{ value: "turn", label: "Waiting for me" }, { value: "mine", label: "Filed by me" }]} /></FilterGroup>
      </FiltersDrawer>

      {act && (
        <div className="cc-form">
          <h4>{act.action === "approve" ? "Approve" : act.action === "reject" ? "Reject" : "Send back"} request #{act.row.id}: {act.row.points > 0 ? "+" : ""}{pts(act.row.points)} points for {act.row.client_name}</h4>
          {act.action === "approve" && act.row.status === "pending_admin" && <p className="cc-muted">This is the final approval: the points are applied to the client's available balance now.</p>}
          {act.action === "approve" && act.row.status === "pending_gm" && <p className="cc-muted">The request then goes to Jahnavi for the final approval.</p>}
          <label className="cc-field"><span>Note{act.action === "approve" ? " (optional)" : ""}</span>
            <textarea rows={2} value={act.note} onChange={(e) => setAct({ ...act, note: e.target.value })} />
          </label>
          {actError && <p className="cc-error">{actError}</p>}
          <div className="cc-form-actions">
            <button type="button" className="cc-btn" onClick={() => { setAct(null); setActError(""); }} disabled={busy}>Cancel</button>
            <button type="button" className="cc-btn is-dark" onClick={doAct} disabled={busy}>{busy ? "Saving…" : "Confirm"}</button>
          </div>
        </div>
      )}

      <p className="cc-note">{list.length.toLocaleString("en-IN")} requests</p>
      <div className="cc-table-wrap">
        <table className="cc-table">
          <thead>
            <tr><th>#</th><th>Filed</th><th>Client</th><th className="r">Points</th><th>Reason</th><th>Evidence</th><th>Requested by</th><th>Status</th><th>Approvals</th><th className="r">Balance before → after</th><th /></tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const st = REQUEST_STATUS[r.status] || { label: r.status, tone: "wait" };
              const last = (r.history || [])[(r.history || []).length - 1];
              return (
                <tr key={r.id}>
                  <td className="nw">{r.id}</td>
                  <td className="nw">{dmy(r.requested_at)}</td>
                  <td><button type="button" className="cc-link" onClick={() => onOpenClient(r.profile_id)}>{r.client_name}</button><small>{r.phone || ""}</small></td>
                  <td className={`r nw${r.points < 0 ? " cc-neg" : ""}`}><b>{r.points > 0 ? "+" : ""}{pts(r.points)}</b><small>{inr(ptsValue(r.points, cfg))}</small></td>
                  <td className="wrap">{r.reason}</td>
                  <td className="wrap">{r.evidence || "—"}</td>
                  <td>{r.requested_by_name || r.requested_by}<small>{r.requested_store || ""}</small></td>
                  <td className="wrap"><Pill tone={st.tone}>{st.label}</Pill>{last && last.action !== "requested" && last.note && <small>{last.by}: {last.note}</small>}</td>
                  <td className="wrap">
                    <small>GM: {r.gm_at ? `${r.gm_by} · ${dmy(r.gm_at)}` : "—"}</small>
                    <small>Jahnavi: {r.admin_at ? `${r.admin_by} · ${dmy(r.admin_at)}` : "—"}</small>
                  </td>
                  <td className="r nw">{r.balance_before != null ? `${pts(r.balance_before)} → ${pts(r.balance_after)}` : "—"}</td>
                  <td className="nw">
                    {myTurn(r) && r.requested_by !== me.email && (
                      <div className="cc-actions">
                        <button type="button" className="cc-btn is-sm is-dark" onClick={() => setAct({ row: r, action: "approve", note: "" })}>Approve</button>
                        <button type="button" className="cc-btn is-sm" onClick={() => setAct({ row: r, action: "return", note: "" })}>Send back</button>
                        <button type="button" className="cc-btn is-sm" onClick={() => setAct({ row: r, action: "reject", note: "" })}>Reject</button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={11} className="cc-empty">No requests match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
