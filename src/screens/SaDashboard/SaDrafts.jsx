import React, { useMemo, useState } from "react";
import { PageHead, Pager, SearchBox, Table, Thumb } from "../CeoDashboard/CeoUi";
import { inr } from "./SaCommon";
import { fmtDate, plural } from "./saModel";

// ============================================================
// Drafts: orders that were started and never placed. They are saved by
// themselves while the SA fills the order form. A draft stays until the order
// is placed (then it goes by itself) or the SA removes it here.
// ============================================================
const PAGE = 20;

const draftProducts = (d) => {
  const f = d.form_data || {};
  return [...(f.orderItems || []), ...(f.selectedProduct ? [{ product_name: f.selectedProduct.name, image_url: f.selectedProduct.image_url }] : [])];
};
/** The form saves its own total; drafts from before that are added up from their products. */
const draftValue = (d) => {
  const f = d.form_data || {};
  if (Number.isFinite(f.total)) return f.total;
  return (f.orderItems || []).reduce((n, it) => n + (Number(it.price || 0) + (it.extras || []).reduce((s, x) => s + Number(x.price || 0), 0)) * (Number(it.quantity) || 1), 0);
};
/** How far it got: what is left to do when the SA continues. */
const draftStage = (d) => (d.form_data?.payment ? "Payment" : "Products");

const lastSaved = (ts) => {
  const d = new Date(ts);
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `Today, ${time}` : fmtDate(ts);
};

export function DraftTable({ drafts, ctx, showClient = true }) {
  const { draftBusy, continueDraft, removeDraft } = ctx.actions;
  const columns = [
    {
      key: "what", label: "Order", render: (d) => {
        const items = draftProducts(d);
        return (
          <span className="sa-ordercell">
            <Thumb src={items[0]?.image_url} alt="" />
            <span>
              <b>{showClient ? d.client?.full_name || d.client?.phone || "Client" : items[0]?.product_name || "Draft"}</b>
              <small>{showClient ? items[0]?.product_name || "No product yet" : ""}{items.length > 1 ? `${showClient ? " · " : ""}+${items.length - 1} more` : ""}</small>
              <small className="sa-sm-only">{inr(draftValue(d))} · {lastSaved(d.updated_at || d.created_at)}</small>
            </span>
          </span>
        );
      },
    },
    { key: "stage", label: "Reached", hide: true, tab: true, render: draftStage },
    { key: "saved", label: "Last Saved", hide: true, lap: true, render: (d) => lastSaved(d.updated_at || d.created_at) },
    { key: "value", label: "Value", right: true, hide: true, render: (d) => inr(draftValue(d)) },
    {
      key: "do", label: "", right: true, render: (d) => (
        <span className="sa-draft-do">
          <button type="button" className="ceo-btn is-primary" onClick={() => continueDraft(d)} disabled={!!draftBusy}>{draftBusy === `${d.id}-open` ? "Opening" : "Continue"}</button>
          <button type="button" className="ceo-btn" onClick={() => removeDraft(d)} disabled={!!draftBusy}>{draftBusy === `${d.id}-del` ? "Removing" : "Remove"}</button>
        </span>
      ),
    },
  ];
  return <div className="sa-drafts"><Table columns={columns} rows={drafts} empty="No drafts." /></div>;
}

export default function DraftsPage({ ctx }) {
  const { drafts } = ctx;
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return !t ? drafts : drafts.filter((d) => [d.client?.full_name, d.client?.phone, ...draftProducts(d).map((i) => i.product_name)].some((v) => String(v || "").toLowerCase().includes(t)));
  }, [drafts, q]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const at = Math.min(page, pages);
  return (
    <div className="ceo-page">
      <PageHead title="Drafts" desc="Orders you started and have not placed. They are saved while you fill the order form, and go away by themselves once the order is placed." />
      {drafts.length > 0 && <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Search client, phone or product" />}
      {drafts.length === 0
        ? <div className="sa-allclear"><span>No drafts. Every order you started has been placed or removed.</span></div>
        : <><p className="pm-muted sa-draft-count">{plural(list.length, "draft")}</p><DraftTable drafts={list.slice((at - 1) * PAGE, at * PAGE)} ctx={ctx} /></>}
      <Pager page={at} pages={pages} onChange={setPage} />
    </div>
  );
}
