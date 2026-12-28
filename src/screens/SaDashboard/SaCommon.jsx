import React, { useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { Pager, Table, Thumb } from "../CeoDashboard/CeoUi";
import { ListTools, slug } from "../CeoDashboard/dashKit";
import {
  balanceOf, dueNote, editHoursLeft, firstItem, fmtDate, isOwn, orderAmount, paidOf, productsOf, statusLabel, statusTone,
} from "./saModel";

// ============================================================
// Pieces every SA page uses: money, the status pill, the order columns and
// the standard order list (search · Export · table · pages).
// ============================================================

export const inr = (v) => `₹${formatIndianNumber(Math.round(Number(v) || 0))}`;
export const Dots = () => <span className="pm-dots" role="status" aria-label="Loading"><i /><i /><i /></span>;

export const StatusPill = ({ o }) => <i className={`sa-pill is-${statusTone(o)}`}>{statusLabel(o)}</i>;

/** Product photo + names, with the order number under. */
export function OrderCell({ o }) {
  const it = firstItem(o);
  const more = (o.items || []).filter((i) => !i.is_charge).length - 1;
  return (
    <span className="sa-ordercell">
      <Thumb src={it.image_url} alt={it.product_name} />
      <span>
        <b>{it.product_name || productsOf(o) || "—"}</b>
        <small>{o.order_no}{more > 0 ? ` · +${more} more` : ""}</small>
        <small className="sa-sm-only">{o.delivery_name || (o.is_stock_order ? "Stock order" : "")} <StatusPill o={o} /></small>
        {o.delivery_date && <small className={`sa-sm-only${/late/.test(dueNote(o)) ? " is-late" : ""}`}>Delivery {fmtDate(o.delivery_date)}{dueNote(o) ? ` · ${dueNote(o)}` : ""}</small>}
      </span>
    </span>
  );
}

export function DueCell({ o }) {
  const note = dueNote(o);
  const late = /late/.test(note);
  return (
    <span className="sa-due">
      <b>{o.delivery_date ? fmtDate(o.delivery_date) : "—"}</b>
      {note && <small className={late ? "is-late" : ""}>{note}</small>}
    </span>
  );
}

export function MoneyCell({ o }) {
  const bal = balanceOf(o);
  return (
    <span className="sa-money">
      <b>{inr(orderAmount(o))}</b>
      <small className={bal > 0 ? "is-due" : ""}>{bal > 0 ? `${inr(bal)} due` : "Paid"}</small>
    </span>
  );
}

/** The client's name; opens their profile when they are in the SA's client book. */
export function ClientName({ ctx = {}, order: o, fallback = "—" }) {
  const c = ctx.openClient && !o.is_stock_order && ctx.clientsById?.[o.user_id];
  if (!c) return <b>{o.delivery_name || fallback}</b>;
  return (
    <button type="button" className="sa-client-link" title="Open client profile" onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); ctx.openClient(c); }}>{o.delivery_name || c.name || c.phone || "Client"}</button>
  );
}

export const orderColumns = ({ email, services, ...ctx } = {}) => [
  { key: "order", label: "Order", render: (o) => <OrderCell o={o} /> },
  { key: "client", label: "Client", render: (o) => <span className="sa-cell2"><ClientName ctx={ctx} order={o} fallback={o.is_stock_order ? "Stock order" : "—"} />{services && !isOwn(o, email) && <small>SA: {o.salesperson}</small>}</span>, hide: true },
  { key: "placed", label: "Order Date", render: (o) => fmtDate(o.created_at), hide: true },
  { key: "due", label: "Delivery", render: (o) => <DueCell o={o} />, hide: true },
  { key: "status", label: "Status", render: (o) => <span className="sa-cell2"><StatusPill o={o} />{editHoursLeft(o) != null && isOwn(o, email) && <small>Editable {editHoursLeft(o)}h</small>}</span>, hide: true },
  { key: "money", label: "Amount", right: true, render: (o) => <MoneyCell o={o} /> },
];

export function exportOrders(title, orders) {
  if (!orders.length) return;
  const headers = ["Order No", "Order Date", "Client", "Phone", "Products", "Delivery Date", "Status", "Amount", "Paid", "Balance", "Salesperson"];
  downloadCsv({
    filename: `sa_${slug(title)}`,
    headers,
    rows: orders.map((o) => [o.order_no, fmtDate(o.created_at), o.delivery_name || "", o.delivery_phone || "", productsOf(o), fmtDate(o.delivery_date),
      statusLabel(o), Math.round(orderAmount(o)), Math.round(paidOf(o)), balanceOf(o), o.salesperson || ""]),
  });
}

/** A list of orders inside a side panel or a card: search, export, table, pages. `noClient`: every order is this client's. */
export function OrdersList({ ctx, orders, title, empty = "No orders here.", pageSize = 12, noClient }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? orders.filter((o) => [o.order_no, o.delivery_name, o.delivery_phone, productsOf(o)].some((v) => String(v || "").toLowerCase().includes(t))) : orders;
  }, [orders, q]);
  const pages = Math.ceil(list.length / pageSize);
  return (
    <>
      <ListTools search={q} onSearch={(v) => { setQ(v); setPage(1); }} placeholder={noClient ? "Search order or product" : "Search order, client, phone or product"} onExport={() => exportOrders(title, list)} exportDisabled={!list.length} />
      <Table columns={orderColumns(ctx).filter((c) => !noClient || c.key !== "client")} rows={list.slice((page - 1) * pageSize, page * pageSize)} onRow={ctx.openOrder} empty={empty} />
      <Pager page={page} pages={pages} onChange={setPage} />
    </>
  );
}
