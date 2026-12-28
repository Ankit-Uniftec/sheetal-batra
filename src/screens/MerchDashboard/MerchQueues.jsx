import React, { useEffect, useMemo, useState } from "react";
import { cleanMerchandiserName, isSameMerchandiser, uniqueMerchandiserNames } from "../../utils/merchandiserName";
import { Chips, FilterGroup, Icon, PageHead, Pager, Seg, Select, Table, Thumb } from "../CeoDashboard/CeoUi";
import { FilterDrawer, ListTools } from "../CeoDashboard/dashKit";
import { publicImageUrl } from "../OrderView/OrderBits";
import { inr } from "../SaDashboard/SaCommon";
import { firstItem, fmtDate, isCancelled, orderAmount, plural } from "../SaDashboard/saModel";
import { Colour } from "../B2b/B2bOrderBody";
import { b2bColumns, exportB2bOrders, forWhom } from "../B2b/B2bBits";
import { awaitsApproval, hasPrice, matchesSearch, sumOf, typeOf } from "../B2b/b2bModel";
import { creditCounted } from "../../utils/partnerCredit";
import { CANCEL_HOURS, creditOf, stopChoice } from "./merchModel";

// ============================================================
// The two work queues: orders to approve or reject, and orders that can still
// be cancelled or revoked.
// ============================================================

const Fact = ({ label, children }) => (children ? <div><small>{label}</small><b>{children}</b></div> : null);
const garments = (it) => [["Top", it.top, it.top_color], ["Bottom", it.bottom, it.bottom_color], ["Dupatta", it.includes_dupatta && "Dupatta", it.dupatta_color]]
  .filter(([, v]) => v && !/^n\/?a$/i.test(v)).concat((it.extras || []).filter((x) => x.name).map((x) => ["Extra", x.name, x.color]));

/** One order to decide: who and how much, what, when and for whom, anything to read first, then the buttons. */
function ApprovalCard({ order: o, ctx }) {
  const items = (o.items || []).filter((i) => !i.is_charge);
  const it = firstItem(o);
  const vendor = ctx.vendorsById[o.vendor_id];
  const again = ctx.rejectedBefore[o.id];
  const c = creditOf(vendor);
  const over = o.b2b_order_type === "Buyout" && c.limit > 0 ? c.used + creditCounted({ ...o, approval_status: "approved" }) - c.limit : 0;
  const notes = [...new Set([o.order_notes, o.delivery_notes].filter(Boolean))].join(" · ");
  const more = items.length - 1;
  return (
    <article className="mer-card">
      <button type="button" className="mer-card-main" onClick={() => ctx.openOrder(o)}>
        <header>
          <span className="mer-card-who"><b>{forWhom(o, ctx.partners)}</b><small className="b2b-no">{o.order_no}</small></span>
          <span className="mer-card-amount"><b>{hasPrice(o) ? inr(orderAmount(o)) : "No charge"}</b><small>{typeOf(o) || "Type not set"}</small></span>
        </header>
        <span className="mer-card-item">
          <Thumb src={publicImageUrl(it.image_url)} alt={it.product_name} large />
          <span>
            <b>{it.product_name || "—"}</b>
            {more > 0 ? <small>and {plural(more, "more product")}</small> : (
              <span className="sa-garments">
                {garments(it).map(([part, name, c], i) => <span key={i}>{name} <Colour c={c} like={part === "Dupatta" || part === "Extra" ? [it.top_color, it.bottom_color] : []} /></span>)}
                {it.size && <span>Size {it.size}</span>}
              </span>
            )}
          </span>
        </span>
      </button>
      <div className="mer-card-facts">
        <Fact label="Delivery">{fmtDate(o.delivery_date) || "—"}</Fact>
        <Fact label="Pieces">{Number(o.total_quantity) || 1}</Fact>
        <Fact label="Markdown">{Number(o.markdown_percent) ? `${o.markdown_percent}%` : "None"}</Fact>
        <Fact label="Merchandiser">{cleanMerchandiserName(o.merchandiser_name) || "—"}</Fact>
      </div>
      {(o.order_flag === "Urgent" || over > 0 || again || notes) && (
        <div className="mer-card-read">
          {o.order_flag === "Urgent" && <p><i className="pm-tag is-urgent">Urgent</i></p>}
          {over > 0 && <p><i className="pm-tag is-urgent">Over credit</i> by {inr(over)} if approved</p>}
          {again && <p><i className="pm-tag">Sent again</i> {again.reason ? `Rejected before: ${again.reason}` : "Rejected before, no reason given"}</p>}
          {notes && <p><i className="pm-tag">Note</i> {notes}</p>}
        </div>
      )}
      <footer>
        <small>Placed {fmtDate(o.created_at)}{o.salesperson ? ` by ${o.salesperson}` : ""}</small>
        <span className="mer-btns">
          <button type="button" className="ceo-btn" onClick={() => ctx.openOrder(o)}>View Details</button>
          <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "decide", order: o, approve: false })}>Reject</button>
          <button type="button" className="ceo-btn is-primary" onClick={() => ctx.openPanel({ type: "decide", order: o, approve: true })}>Approve</button>
        </span>
      </footer>
    </article>
  );
}

const SORTS = [{ value: "old", label: "Waiting longest" }, { value: "due", label: "Delivery date" }, { value: "big", label: "Highest value" }];
const TYPES = ["Buyout", "Consignment", "Client Order", "Partner Gifting", "Stock"].map((v) => ({ value: v, label: v }));
const time = (d) => (d ? new Date(d).getTime() : Infinity);

export function ApprovalsPage({ ctx }) {
  const { orders, partners } = ctx;
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [merch, setMerch] = useState("all");
  const [only, setOnly] = useState([]);
  const [sort, setSort] = useState("old");
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const waiting = useMemo(() => orders.filter(awaitsApproval), [orders]);
  const merchandisers = useMemo(() => uniqueMerchandiserNames(waiting), [waiting]);
  const list = useMemo(() => waiting.filter((o) => (!type || typeOf(o) === type) && (merch === "all" || isSameMerchandiser(o.merchandiser_name, merch))
    && (!only.includes("urgent") || o.order_flag === "Urgent") && (!only.includes("credit") || o.credit_exceeded) && matchesSearch(o, q, partners[o.vendor_id]))
    .sort((a, b) => (sort === "big" ? orderAmount(b) - orderAmount(a) : sort === "due" ? time(a.delivery_date) - time(b.delivery_date) : time(a.created_at) - time(b.created_at))), [waiting, type, merch, only, q, sort, partners]);
  useEffect(() => { setPage(1); }, [type, merch, only, q, sort]);
  const clear = () => { setType(""); setMerch("all"); setOnly([]); setSort("old"); };
  return (
    <div className="ceo-page">
      <PageHead title="Approvals" desc="Orders waiting for a decision. Tap one to read it in full." />
      <ListTools
        search={q} onSearch={setQ} placeholder="Search order no, PO, partner or product" filters={(type ? 1 : 0) + (merch !== "all" ? 1 : 0) + only.length + (sort !== "old" ? 1 : 0)} onFilters={() => setOpen(true)}
        onExport={() => exportB2bOrders("approvals", list, { partners })} exportDisabled={!list.length}
      />
      <p className="sa-listnote">{plural(list.length, "order")}{list.length > 0 && <> · <b>{inr(sumOf(list))}</b></>}</p>
      {!list.length ? <div className="ceo-empty">{waiting.length ? "No orders match. Clear the search or the filters." : "Nothing is waiting for approval."}</div> : (
        <div className="mer-cards">{list.slice((page - 1) * 12, page * 12).map((o) => <ApprovalCard key={o.id} order={o} ctx={ctx} />)}</div>
      )}
      <Pager page={page} pages={Math.ceil(list.length / 12)} onChange={setPage} />
      <FilterDrawer open={open} onClose={() => setOpen(false)} onClear={clear} count={list.length} noun="orders">
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={(v) => setSort(v || "old")} /></FilterGroup>
        <FilterGroup label="Order type"><Chips options={TYPES} value={type} onChange={setType} /></FilterGroup>
        {merchandisers.length > 1 && <FilterGroup label="Merchandiser"><Select value={merch} onChange={(v) => setMerch(v || "all")} label="Merchandiser" options={[{ value: "all", label: "All merchandisers" }, ...merchandisers.map((m) => ({ value: m, label: m }))]} /></FilterGroup>}
        <FilterGroup label="Only show"><Chips options={[{ value: "urgent", label: "Urgent" }, { value: "credit", label: "Over the credit limit" }]} value={only} onChange={setOnly} /></FilterGroup>
      </FilterDrawer>
    </div>
  );
}

export function CancelPage({ ctx }) {
  const { orders, partners, pieces, anytime } = ctx;
  const [tab, setTab] = useState("cancel");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const groups = useMemo(() => {
    const g = { cancel: [], revoke: [], stopped: [] };
    orders.forEach((o) => {
      if (isCancelled(o)) { g.stopped.push(o); return; }
      const { can, note } = stopChoice(o, pieces[o.id], anytime);
      if (g[can]) g[can].push({ ...o, stopNote: note });
    });
    g.stopped.sort((a, b) => new Date(b.cancelled_at || b.created_at) - new Date(a.cancelled_at || a.created_at));
    return g;
  }, [orders, pieces, anytime]);
  const list = groups[tab].filter((o) => matchesSearch(o, q, partners[o.vendor_id]));
  useEffect(() => { setPage(1); }, [tab, q]);
  const base = b2bColumns({ partners }).filter((c) => ["order", "partner", "placed", "money"].includes(c.key));
  const last = tab === "stopped"
    ? [{ key: "why", label: "Reason", hide: true, render: (o) => <span className="sa-cell2"><b>{o.cancellation_reason || "No reason saved"}</b><small>{o.cancelled_at ? fmtDate(o.cancelled_at) : ""}</small></span> }]
    : [
      { key: "left", label: "Until", hide: true, render: (o) => o.stopNote },
      { key: "do", label: "", right: true, render: (o) => <button type="button" className="ceo-btn mer-stop" onClick={(e) => { e.stopPropagation(); ctx.openPanel({ type: "stop", order: o, revoke: tab === "revoke" }); }}>{tab === "revoke" ? "Revoke" : "Cancel"}</button> },
    ];
  const tabs = [{ value: "cancel", label: "Can Be Cancelled", count: groups.cancel.length }, ...(groups.revoke.length ? [{ value: "revoke", label: "Can Be Revoked", count: groups.revoke.length }] : []), { value: "stopped", label: "Cancelled & Revoked", count: groups.stopped.length }];
  return (
    <div className="ceo-page">
      <PageHead title="Cancel" desc={anytime ? "You can cancel an order at any time until it is dispatched." : `An order can be cancelled for ${CANCEL_HOURS} hours after it is placed. After that it can be revoked until it is dispatched.`} />
      <ListTools search={q} onSearch={setQ} placeholder="Search order no, PO, partner, client or product" onExport={() => exportB2bOrders(`cancel_${tab}`, list, { partners })} exportDisabled={!list.length} />
      <div className="sa-tabs"><Seg options={tabs} value={tab} onChange={setTab} label="Which orders" /></div>
      {tab !== "stopped" && <div className="sa-note"><Icon name="alert" /><span>A reason is always needed, and cancelling can't be undone.</span></div>}
      <Table columns={[...base, ...last]} rows={list.slice((page - 1) * 20, page * 20)} onRow={ctx.openOrder} empty={q ? "No orders match. The order may already be dispatched: search it under Orders." : "No orders here."} />
      <Pager page={page} pages={Math.ceil(list.length / 20)} onChange={setPage} />
    </div>
  );
}
