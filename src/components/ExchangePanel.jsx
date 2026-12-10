import React, { useCallback, useEffect, useState } from "react";
import formatIndianNumber from "../utils/formatIndianNumber";
import formatDate from "../utils/formatDate";
import {
  loadExchanges, markPieceReceived, inspectPiece, RETURN_STATUS_LABELS, DISPOSITIONS, RECEIVED_LOCATIONS,
  dispositionLabel, EXCHANGE_TYPES,
} from "../utils/exchange";
import "./ExchangeModal.css";

const typeLabel = (v) => EXCHANGE_TYPES.find((t) => t.value === v)?.label || v;

/**
 * The exchange journey of one order (db r42_01): exchanges made FROM it (it is
 * the original) and the exchange it IS (it is an exchange order). Staff record
 * the returned piece here: received, then accepted or rejected.
 *
 * @param order     the order shown on the page
 * @param onOpen    (orderId) => void  open a linked order
 * @param readOnly  hide the actions
 * @param showPopup the page's popup (usePopup)
 * @param refreshKey change it to reload (e.g. after a new exchange)
 */
export default function ExchangePanel({ order, onOpen, readOnly = false, showPopup, refreshKey }) {
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(null);
  const [form, setForm] = useState({}); // per exchange: { location, note, disposition, mode }

  const reload = useCallback(async () => {
    if (!order?.id) return;
    setRows(await loadExchanges([order.id]));
  }, [order?.id]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  if (!rows.length) return null;

  const setF = (id, patch) => setForm((f) => ({ ...f, [id]: { ...(f[id] || {}), ...patch } }));
  const tell = (type, title, message) => (showPopup ? showPopup({ type, title, message, confirmText: "OK" }) : window.alert(message));

  const received = async (ex) => {
    const f = form[ex.id] || {};
    setBusy(ex.id);
    try {
      await markPieceReceived(ex.id, f.location || RECEIVED_LOCATIONS[0], f.note);
      setForm((x) => ({ ...x, [ex.id]: {} }));
      await reload();
    } catch (e) { tell("error", "Not saved", e.message); } finally { setBusy(null); }
  };

  const inspect = async (ex, accept) => {
    const f = form[ex.id] || {};
    if (accept && !f.disposition) { tell("warning", "Choose where it goes", "Where does the returned piece go?"); return; }
    if (!accept && !String(f.note || "").trim()) { tell("warning", "Reason needed", "Write why the returned piece is rejected."); return; }
    setBusy(ex.id);
    try {
      const res = await inspectPiece(ex.id, accept, f.disposition, f.note);
      setForm((x) => ({ ...x, [ex.id]: {} }));
      await reload();
      if (accept) {
        tell("success", "Piece accepted", `${dispositionLabel(f.disposition)}.${res?.start_production ? (res.minted ? ` Production of ${ex.exchange_order_no} starts now.` : ` ${ex.exchange_order_no} can go to production, but its barcodes could not be made: open the order and try again.`) : ""}${f.disposition === "ready_stock" ? " Hand the piece to the Stock Room to count it in." : ""}`);
      } else {
        const parts = [res?.order_cancelled ? `${ex.exchange_order_no} is cancelled.` : `${ex.exchange_order_no} was already on its way, so it is not cancelled: please handle it.`];
        if (res?.credit_taken_back > 0) parts.push(`₹${formatIndianNumber(res.credit_taken_back)} store credit taken back.`);
        if (res?.credit_not_taken_back > 0) parts.push(`₹${formatIndianNumber(res.credit_not_taken_back)} store credit was already used and could not be taken back.`);
        parts.push("Return the piece to the client.");
        tell("warning", "Piece rejected", parts.join(" "));
      }
    } catch (e) { tell("error", "Not saved", e.message); } finally { setBusy(null); }
  };

  return (
    <div className="xp">
      <h3>Exchanges</h3>
      {rows.map((ex) => {
        const isThisTheExchange = ex.exchange_order_id === order.id;
        const f = form[ex.id] || {};
        const open = ex.return_status === "awaiting_return" || ex.return_status === "received";
        return (
          <div className="xp-card" key={ex.id}>
            <div className="xp-top">
              <span>
                {isThisTheExchange ? "Exchange of " : "Exchange order "}
                <button className="xp-no" onClick={() => onOpen?.(isThisTheExchange ? ex.original_order_id : ex.exchange_order_id)}>
                  {isThisTheExchange ? ex.original_order_no : ex.exchange_order_no}
                </button>
              </span>
              <span className={`xp-pill is-${ex.return_status}`}>{RETURN_STATUS_LABELS[ex.return_status] || ex.return_status}</span>
            </div>
            <p className="xp-meta">
              {typeLabel(ex.exchange_type)} · {ex.reason_label}{ex.note ? ` · “${ex.note}”` : ""}<br />
              Items: {(ex.items || []).map((it) => `${it.product_name || "Item"}${it.size ? ` (${it.size})` : ""}`).join(", ")}<br />
              Value given back ₹{formatIndianNumber(ex.returned_value)}
              {ex.exchange_type === "different_product" && <> · new order ₹{formatIndianNumber(ex.new_value)}{Number(ex.credit_issued) > 0 ? ` · ₹${formatIndianNumber(ex.credit_issued)} to store credit` : ""}</>}
              {ex.window_override_note ? <><br />Outside the rules: {ex.window_override_note}</> : null}
              {ex.production_waits && open ? <><br /><b>Production of {ex.exchange_order_no} waits for this piece.</b></> : null}
            </p>
            {ex.photos?.length > 0 && (
              <div className="xp-photos">{ex.photos.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="Returned piece" /></a>)}</div>
            )}
            <div className="xp-steps">
              <span className="xp-step is-done">Requested {formatDate(ex.created_at)}</span>
              <span className={`xp-step${ex.received_at ? " is-done" : ""}`}>{ex.received_at ? `Received at ${ex.received_location || "—"} ${formatDate(ex.received_at)}` : "Piece received"}</span>
              <span className={`xp-step${ex.inspected_at ? " is-done" : ""}`}>
                {ex.return_status === "accepted" ? `Accepted: ${dispositionLabel(ex.disposition)}` : ex.return_status === "rejected" ? `Rejected: ${ex.inspection_note || ""}` : "Inspected"}
              </span>
            </div>
            {!readOnly && open && (
              <div className="xp-actions">
                {ex.return_status === "awaiting_return" && (
                  <>
                    <select aria-label="Where the piece arrived" value={f.location || RECEIVED_LOCATIONS[0]} onChange={(e) => setF(ex.id, { location: e.target.value })}>
                      {RECEIVED_LOCATIONS.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                    <button className="xm-btn" disabled={busy === ex.id} onClick={() => received(ex)}>Piece received</button>
                  </>
                )}
                <select aria-label="Where the returned piece goes" value={f.disposition || ""} onChange={(e) => setF(ex.id, { disposition: e.target.value })}>
                  <option value="">Accept: where does it go?</option>
                  {DISPOSITIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
                </select>
                <button className="xm-btn is-primary" disabled={busy === ex.id} onClick={() => inspect(ex, true)}>Accept piece</button>
                <input aria-label="Note" placeholder="Note (needed to reject)" value={f.note || ""} onChange={(e) => setF(ex.id, { note: e.target.value })} />
                <button className="xm-btn" disabled={busy === ex.id} onClick={() => inspect(ex, false)}>Reject piece</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
