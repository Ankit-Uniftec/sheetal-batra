import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import ComponentStageBadge from "../../components/ComponentStageBadge";
import { creditCounted } from "../../utils/partnerCredit";
import { whichQcLabel } from "../../utils/qcHistory";
import { canUpdateB2bPayment } from "../../utils/recordPayment";
import {
  POST_DISPATCH_ACCEPT, POST_DISPATCH_MAX_FILES, POST_DISPATCH_TYPES, canPostDispatch, creditDropOf, postDispatchFileUrl, postDispatchLabel,
  returnValue, returnableLines, savePostDispatchAction, validatePostDispatch,
} from "../../utils/postDispatch";
import { Chips, Drawer, Icon } from "../CeoDashboard/CeoUi";
import { CsvButton } from "../CeoDashboard/dashKit";
import { Loading, Table } from "../ProductionManager/PmCommon";
import { pieceName } from "../ProductionManager/pmModel";
import { inr } from "../SaDashboard/SaCommon";
import { fmtDate, orderAmount, plural } from "../SaDashboard/saModel";
import { forWhom } from "../B2b/B2bBits";
import { decideOrder, loadPieces, stopOrder } from "./merchActions";
import { creditOf, stopChoice } from "./merchModel";
import { Field, Problem, saveCsv } from "./MerchBits";

// ============================================================
// What a merchandiser can do on one order, added to the shared order panel:
// decide it, cancel or revoke it, record a payment, follow its pieces and keep
// what the partner reported after dispatch. The rules are in merchModel.js and
// utils/postDispatch.js, the saving in merchActions.js.
// ============================================================

/** The partner's credit if this order is approved. Only Buyout orders use credit. */
export function CreditCheck({ order, vendor }) {
  if (!vendor || order.b2b_order_type !== "Buyout") return null;
  const adds = creditCounted({ ...order, approval_status: "approved" });
  const c = creditOf(vendor);
  const over = c.limit > 0 && c.used + adds > c.limit;
  return (
    <div className={`sa-note${over ? " is-problem" : ""}`}>
      <Icon name={over ? "alert" : "inr"} />
      <span>
        {c.limit <= 0 ? <>No credit limit is set for this partner. </> : over ? <><b>Over the credit limit by {inr(c.used + adds - c.limit)}</b> if you approve this order. </> : <><b>Within the credit limit.</b> </>}
        Credit used is {inr(c.used)}{c.limit > 0 && <> of {inr(c.limit)}</>}, and this order adds {inr(adds)}.
      </span>
    </div>
  );
}

/** The order was rejected before, corrected and sent again: what had to be corrected. */
export function SentAgain({ order, ctx }) {
  const last = ctx.rejectedBefore[order.id];
  if (!last) return null;
  return (
    <div className="sa-note">
      <Icon name="refresh" />
      <span><b>Sent again after a rejection{last.created_at ? ` on ${fmtDate(last.created_at)}` : ""}.</b> {last.reason ? `Reason given: ${last.reason}` : "No reason was given."}</span>
    </div>
  );
}

/** What to know before deciding, on top of an order that waits for a decision. */
export function DecisionNotes({ order, ctx }) {
  return (
    <>
      <SentAgain order={order} ctx={ctx} />
      <CreditCheck order={order} vendor={ctx.vendorsById[order.vendor_id]} />
    </>
  );
}

/** Reject and Approve, at the foot of the panel so they stay in view while the order is read. */
export function DecisionButtons({ order, ctx }) {
  return (
    <>
      <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "decide", order, approve: false })}>Reject</button>
      <button type="button" className="ceo-btn is-primary" onClick={() => ctx.openPanel({ type: "decide", order, approve: true })}><Icon name="sale" />Approve Order</button>
    </>
  );
}

export function OrderButtons({ order: o, ctx }) {
  const pieces = ctx.pieces[o.id];
  const stop = stopChoice(o, pieces, ctx.anytime);
  const actions = ctx.actionsByOrder[o.id] || [];
  return (
    <>
      {canUpdateB2bPayment(o) && <button type="button" className="ceo-btn" onClick={() => ctx.payOrder(o)}><Icon name="inr" />Update Payment</button>}
      <button type="button" className="ceo-btn" disabled={ctx.journeyBusy} onClick={() => ctx.openJourney(o)}><Icon name="trend" />{ctx.journeyBusy ? "Opening" : "View Journey"}</button>
      <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "qc", order: o })}><Icon name="integrity" />QC Report</button>
      {canPostDispatch(o) && <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "after", order: o })}><Icon name="receive" />Post Dispatch{actions.length > 0 && <b>{actions.length}</b>}</button>}
      {["cancel", "revoke"].includes(stop.can) && (
        <button type="button" className="ceo-btn mer-stop" title={stop.note} onClick={() => ctx.openPanel({ type: "stop", order: o, revoke: stop.can === "revoke" })}>
          <Icon name="close" />{stop.can === "revoke" ? "Revoke Order" : "Cancel Order"}
        </button>
      )}
    </>
  );
}

function openStoredFile(file, onProblem) {
  // The tab is opened by the click itself: a browser blocks one opened later.
  const tab = window.open("", "_blank");
  postDispatchFileUrl(file.path).then((url) => { if (tab) tab.location = url; else window.location.assign(url); })
    .catch((e) => { if (tab) tab.close(); onProblem(`${file.name} could not be opened: ${e.message}`); });
}

function Recorded({ actions, onProblem }) {
  return (
    <div className="mer-records">
      {actions.map((a) => (
        <div key={a.id}>
          <b>{postDispatchLabel(a.action_type)}</b> <small>{fmtDate(a.created_at)}{a.created_by ? ` · ${a.created_by}` : ""}</small>
          <p>{a.note}</p>
          {a.returned_items?.length > 0 && <small>{a.returned_items.map((r) => `${r.quantity} × ${r.name}${r.size ? ` (${r.size})` : ""}`).join(", ")} · {inr(a.returned_amount)}</small>}
          {a.files?.length > 0 && <div className="gm-actions">{a.files.map((f) => <button key={f.path} type="button" className="ceo-btn is-small" onClick={() => openStoredFile(f, onProblem)}><Icon name="doc" />{f.name}</button>)}</div>}
        </div>
      ))}
    </div>
  );
}

/** Each piece's barcode and where it is, then what was recorded after dispatch. */
export function OrderPieces({ order: o, ctx }) {
  const [state, setState] = useState({ loading: true, pieces: [] });
  const [problem, setProblem] = useState("");
  const { version } = ctx;
  useEffect(() => {
    let off = false;
    setState({ loading: true, pieces: [] });
    loadPieces(o.id).then((pieces) => { if (!off) setState({ loading: false, pieces }); })
      .catch(() => { if (!off) setState({ loading: false, pieces: [], failed: true }); });
    return () => { off = true; };
  }, [o.id, version]);
  const actions = ctx.actionsByOrder[o.id] || [];
  return (
    <>
      <p className="pm-dsection">Pieces {state.pieces.length > 0 && <span className="pm-dsection-note">{plural(state.pieces.length, "barcode")}</span>}</p>
      {state.loading ? <Loading text="Loading the pieces" /> : state.failed ? <p className="mer-hint">The pieces could not be loaded. Close this order and open it again.</p>
        : !state.pieces.length ? <p className="mer-hint">No barcodes for this order yet.</p> : (
          <div className="mer-pieces">
            {state.pieces.map((c) => (
              <div key={c.id}><span><b>{pieceName(c)}</b><small>{c.barcode}</small></span><span className="ceo-keep"><ComponentStageBadge comp={c} look="brand" /></span></div>
            ))}
          </div>
        )}
      {actions.length > 0 && (
        <>
          <p className="pm-dsection">After Dispatch</p>
          <Recorded actions={actions} onProblem={setProblem} />
          <Problem>{problem}</Problem>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------ PANELS
const OrderLine = ({ order: o, ctx }) => (
  <p className="mer-line"><b>{forWhom(o, ctx.partners)}</b> · {o.is_stock_order ? "Stock" : o.b2b_order_type || "B2B"} · {inr(orderAmount(o))} · {plural(Number(o.total_quantity) || 1, "piece")}</p>
);

/** Approve (note optional) or reject (reason needed). */
export function DecidePanel({ order: o, approve, ctx, close, back, done }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const save = async () => {
    if (saving) return;
    if (!approve && !reason.trim()) { setProblem("Write why it is rejected. The person who placed the order reads this."); return; }
    setSaving(true);
    setProblem("");
    try {
      const r = await decideOrder(o.id, approve, reason, ctx.email);
      await ctx.changed(o.id);
      done();
      if (r.already) ctx.showPopup({ type: "warning", title: "Already Decided", message: `${o.order_no} is already ${r.already}. Nothing was changed.`, confirmText: "Ok" });
      else if (r.warning) ctx.showPopup({ type: "warning", title: "Order Saved, Credit Not Updated", message: r.warning, confirmText: "Ok" });
      else ctx.showPopup({ type: "success", title: approve ? "Order Approved" : "Order Rejected", message: approve ? `${o.order_no} now goes to production.` : `${o.order_no} was sent back with your reason.`, confirmText: "Ok" });
    } catch (e) {
      console.error("Decision not saved:", e);
      setSaving(false);
      setProblem(e?.message || "The order could not be updated. Please try again.");
    }
  };
  return (
    <Drawer
      sticky title={approve ? "Approve Order" : "Reject Order"} sub={o.order_no} onClose={saving ? () => {} : close} onBack={saving ? undefined : back}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={done} disabled={saving}>Go back</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving}>{saving ? "Saving" : approve ? "Approve" : "Reject"}</button>
        </>
      )}
    >
      <OrderLine order={o} ctx={ctx} />
      {approve && <DecisionNotes order={o} ctx={ctx} />}
      <p className="mer-hint">{approve ? "The order goes to production as soon as you approve it." : "The order goes back to the person who placed it. They can change it and send it again."}</p>
      <Field label={approve ? "Note (optional)" : "Reason"} need={!approve}>
        <textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={approve ? "Anything to keep with this approval" : "What has to be corrected?"} />
      </Field>
      <Problem>{problem}</Problem>
    </Drawer>
  );
}

/** Cancel or revoke, with the reason. The rule is checked again on the order as it is now. */
export function StopPanel({ order: o, revoke, ctx, close, back, done }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const word = revoke ? "Revoke" : "Cancel";
  const save = async () => {
    if (saving) return;
    if (!reason.trim()) { setProblem("Write a reason."); return; }
    setSaving(true);
    setProblem("");
    try {
      await stopOrder(o.id, { revoke, reason, anytime: ctx.anytime, by: ctx.name || ctx.email, email: ctx.email });
      await ctx.changed(o.id);
      done();
      ctx.showPopup({ type: "success", title: revoke ? "Order Revoked" : "Order Cancelled", message: `${o.order_no} has been ${revoke ? "revoked" : "cancelled"} and its pieces are out of production.`, confirmText: "Ok" });
    } catch (e) {
      console.error("Order not stopped:", e);
      setSaving(false);
      setProblem(e?.message || "The order was not changed. Please try again.");
    }
  };
  return (
    <Drawer
      sticky title={`${word} Order`} sub={o.order_no} onClose={saving ? () => {} : close} onBack={saving ? undefined : back}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={done} disabled={saving}>Go back</button>
          <button type="button" className="ceo-btn is-primary mer-danger" onClick={save} disabled={saving}>{saving ? "Saving" : `${word} this order`}</button>
        </>
      )}
    >
      <OrderLine order={o} ctx={ctx} />
      <div className="sa-note is-problem"><Icon name="alert" /><span><b>This can't be undone.</b> Production stops on every piece{o.b2b_order_type === "Buyout" && !o.is_stock_order ? ", and an approved order no longer counts in the partner's credit" : ""}.</span></div>
      <Field label="Reason" need><textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Why is this order ${revoke ? "revoked" : "cancelled"}?`} /></Field>
      <Problem>{problem}</Problem>
    </Drawer>
  );
}

/** What the partner reported after dispatch. A return also says which pieces came back. */
export function AfterPanel({ order: o, ctx, close, back, done }) {
  const [type, setType] = useState("");
  const [note, setNote] = useState("");
  const [files, setFiles] = useState([]);
  const [counts, setCounts] = useState({});
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const actions = ctx.actionsByOrder[o.id] || [];
  const isReturn = type === "return";
  const lines = returnableLines(o, actions);
  const returned = lines.map((l) => ({ ...l, quantity: counts[l.index] || 0 }));
  const value = isReturn && returned.some((r) => r.quantity) ? returnValue(o, returned, actions) : 0;
  const drop = creditDropOf(o, value, actions);
  const step = (l, n) => setCounts((c) => ({ ...c, [l.index]: Math.min(l.left, Math.max(0, (c[l.index] || 0) + n)) }));
  const save = async () => {
    if (saving) return;
    const msg = validatePostDispatch({ actionType: type, note, files, returned });
    setProblem(msg || "");
    if (msg) return;
    setSaving(true);
    try {
      const row = await savePostDispatchAction({ order: o, actionType: type, note, files, by: ctx.email, returned });
      await ctx.changed(o.id, { actions: true });
      done();
      ctx.showPopup({
        type: row.creditWarning ? "warning" : "success", title: row.creditWarning ? "Recorded, Credit Not Updated" : "Recorded", confirmText: "Ok",
        message: [`${postDispatchLabel(type)} recorded on ${o.order_no}.`, row.creditWarning, row.creditDrop > 0 && `The partner's credit used is now ${inr(row.creditDrop)} lower.`].filter(Boolean).join(" "),
      });
    } catch (e) {
      console.error("Post dispatch not saved:", e);
      setSaving(false);
      setProblem(`Not saved: ${e.message}`);
    }
  };
  return (
    <Drawer
      sticky title="Post Dispatch" sub={o.order_no} onClose={saving ? () => {} : close} onBack={saving ? undefined : back}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={done} disabled={saving}>Go back</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={saving}>{saving ? "Saving" : "Save Record"}</button>
        </>
      )}
    >
      <OrderLine order={o} ctx={ctx} />
      <div className="ceo-fgroup"><span className="ceo-label">What does the partner want? *</span><Chips options={POST_DISPATCH_TYPES} value={type} onChange={setType} /></div>
      {isReturn && (
        <div className="ceo-fgroup">
          <span className="ceo-label">Pieces that came back *</span>
          <div className="mer-counts">
            {lines.map((l) => (
              <div key={l.index}>
                <span><b>{l.name}</b><small>{[l.size && `Size ${l.size}`, l.left === l.ordered ? `${l.ordered} ordered` : `${l.left} of ${l.ordered} not returned yet`].filter(Boolean).join(" · ")}</small></span>
                <span className="mer-stepper">
                  <button type="button" aria-label={`One less of ${l.name}`} disabled={!counts[l.index]} onClick={() => step(l, -1)}>−</button>
                  <b>{counts[l.index] || 0}</b>
                  <button type="button" aria-label={`One more of ${l.name}`} disabled={(counts[l.index] || 0) >= l.left} onClick={() => step(l, 1)}>+</button>
                </span>
              </div>
            ))}
          </div>
          {value > 0 && <div className="sa-note"><Icon name="inr" /><span>Value returned: <b>{inr(value)}</b>. {drop > 0 ? <>The partner's credit used goes down by <b>{inr(drop)}</b>.</> : "The partner's credit used stays the same, because this order no longer counts in it."}</span></div>}
        </div>
      )}
      <Field label="QC failure by vendor" need><textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What did the partner report?" /></Field>
      <Field label={`Files (JPEG or PDF, up to ${POST_DISPATCH_MAX_FILES}, 5 MB each)`}><input type="file" multiple accept={POST_DISPATCH_ACCEPT} onChange={(e) => setFiles([...e.target.files])} /></Field>
      <Problem>{problem}</Problem>
      {actions.length > 0 && <><p className="pm-dsection">Recorded so far <span className="pm-dsection-note">{actions.length}</span></p><Recorded actions={actions} onProblem={setProblem} /></>}
    </Drawer>
  );
}

const OUTCOME = { rework: "Sent for rework", rejourney: "Sent for rework", dispose: "Disposed", scrap: "Scrapped" };
const qcResult = (q) => (q.is_override ? "Marked complete without Final QC" : q.result === "fail" ? "Failed" : "Passed");
const qcDetail = (q) => [q.fail_reason, !q.is_override && q.result === "fail" && OUTCOME[q.outcome]].filter(Boolean).join(" · ");

/** Every QC check on this order's pieces, oldest first. */
export function QcPanel({ order: o, close, back }) {
  const [state, setState] = useState({ loading: true, rows: [] });
  useEffect(() => {
    let off = false;
    supabase.from("qc_records").select("id, barcode, result, which_qc, fail_reason, outcome, is_override, inspected_by, created_at").eq("order_id", o.id).order("created_at", { ascending: true })
      .then(({ data, error }) => { if (!off) setState({ loading: false, rows: data || [], failed: !!error }); });
    return () => { off = true; };
  }, [o.id]);
  const csv = () => saveCsv(`qc_${o.order_no}`, [["Barcode", (q) => q.barcode], ["Check", (q) => whichQcLabel(q.which_qc)], ["Result", qcResult], ["Details", qcDetail], ["Checked By", (q) => q.inspected_by], ["Date", (q) => fmtDate(q.created_at)]], state.rows);
  return (
    <Drawer wide title="QC Report" sub={o.order_no} onClose={close} onBack={back}>
      {state.loading ? <Loading text="Loading the QC checks" /> : state.failed ? <div className="ceo-empty">The QC checks could not be loaded. Please try again.</div> : (
        <>
          <div className="mer-end"><CsvButton onClick={csv} disabled={!state.rows.length} /></div>
          <Table
            rows={state.rows} empty="No QC checks on this order yet."
            columns={[
              { key: "barcode", label: "Barcode", flow: "one", render: (q) => <b>{q.barcode}</b> },
              { key: "check", label: "Check", flow: "one", render: (q) => whichQcLabel(q.which_qc) },
              { key: "result", label: "Result", render: (q) => <i className={`sa-pill is-${q.is_override ? "vendor" : q.result === "fail" ? "problem" : "done"}`}>{qcResult(q)}</i> },
              { key: "detail", label: "Details", hide: true, render: (q) => qcDetail(q) || "–" },
              { key: "date", label: "Date", flow: "one", hide: true, render: (q) => fmtDate(q.created_at) },
            ]}
          />
        </>
      )}
    </Drawer>
  );
}
