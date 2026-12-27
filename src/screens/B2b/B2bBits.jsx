import React from "react";
import downloadCsv from "../../utils/downloadCsv";
import { isB2bStockOrderRow } from "../../utils/b2bStockOrder";
import { cleanMerchandiserName } from "../../utils/merchandiserName";
import { getWarehouseDateObj } from "../../utils/warehouseDate";
import { Thumb } from "../CeoDashboard/CeoUi";
import { slug } from "../CeoDashboard/dashKit";
import { publicImageUrl } from "../OrderView/OrderBits";
import { inr } from "../SaDashboard/SaCommon";
import { dueNote, firstItem, fmtDate, orderAmount, plural, productsOf } from "../SaDashboard/saModel";
import { b2bState, b2bTone, editHoursLeft, hasPrice, typeOf } from "./b2bModel";

// ============================================================
// Small parts every B2B screen uses: the state, the order columns, the export.
// ============================================================

export const StatePill = ({ o }) => <i className={`sa-pill is-${b2bTone(o)}`}>{b2bState(o)}</i>;

/** Who the order is for: the partner, the gift's recipient, or our own stock. */
export const forWhom = (o, partners = {}) => (isB2bStockOrderRow(o) ? "Internal stock" : partners[o.vendor_id]?.store_brand_name || o.gift_recipient_name || "—");

/** Production works to the date the warehouse must finish by, never the client's date. */
export const dateFor = (o, forProduction) => fmtDate(forProduction ? getWarehouseDateObj(o.delivery_date, o.created_at) : o.delivery_date);

function OrderCell({ o, partners, forProduction }) {
  const it = firstItem(o);
  const more = (o.items || []).filter((i) => !i.is_charge).length - 1;
  return (
    <span className="sa-ordercell">
      <Thumb src={publicImageUrl(it.image_url)} alt={it.product_name} />
      <span>
        <b>{it.product_name || "—"}</b>
        <small>
          <span className="b2b-no">{o.order_no}</span>{more > 0 ? ` · +${more} more` : ""}
          {o.order_flag === "Urgent" && <i className="pm-tag is-urgent">Urgent</i>}
          {!forProduction && o.credit_exceeded && <i className="pm-tag is-urgent">Over credit</i>}
        </small>
        <small className="sa-sm-only">{forWhom(o, partners)} <StatePill o={o} /></small>
        {o.delivery_date && <small className="sa-sm-only">{forProduction ? "Dispatch by" : "Delivery"} {dateFor(o, forProduction)}</small>}
      </span>
    </span>
  );
}

function DueCell({ o, forProduction }) {
  const note = forProduction || ["Rejected", "Awaiting Approval"].includes(b2bState(o)) ? "" : dueNote(o);
  return <span className="sa-due"><b>{dateFor(o, forProduction) || "—"}</b>{note && <small className={/late/.test(note) ? "is-late" : ""}>{note}</small>}</span>;
}

export const b2bColumns = ({ partners, forProduction, hidePartner } = {}) => [
  { key: "order", label: "Order", render: (o) => <OrderCell o={o} partners={partners} forProduction={forProduction} /> },
  hidePartner
    ? { key: "po", label: "PO Number", hide: true, render: (o) => o.po_number || "—" }
    : { key: "partner", label: "Partner", hide: true, render: (o) => <span className="sa-cell2 b2b-partner"><b>{forWhom(o, partners)}</b>{o.po_number && <small>PO {o.po_number}</small>}</span> },
  { key: "type", label: "Type", hide: true, tab: true, render: (o) => <span className="sa-cell2"><b>{typeOf(o) || "—"}</b>{cleanMerchandiserName(o.merchandiser_name) && <small>{cleanMerchandiserName(o.merchandiser_name)}</small>}</span> },
  { key: "placed", label: "Order Date", hide: true, tab: true, render: (o) => <span className="b2b-date">{fmtDate(o.created_at)}</span> },
  { key: "due", label: forProduction ? "Dispatch By" : "Delivery", hide: true, render: (o) => <DueCell o={o} forProduction={forProduction} /> },
  { key: "state", label: "Status", hide: true, render: (o) => <span className="sa-cell2"><StatePill o={o} />{editHoursLeft(o) != null && <small>Editable {editHoursLeft(o)}h</small>}</span> },
  forProduction
    ? { key: "qty", label: "Pieces", right: true, render: (o) => Number(o.total_quantity) || 1 }
    : { key: "money", label: "Amount", right: true, render: (o) => <span className="sa-money"><b>{hasPrice(o) ? inr(orderAmount(o)) : "—"}</b><small>{plural(Number(o.total_quantity) || 1, "piece")}</small></span> },
];

export function exportB2bOrders(title, orders, { partners = {}, forProduction } = {}) {
  if (!orders.length) return;
  const cols = [
    ["Order No", (o) => o.order_no], ["Order Date", (o) => fmtDate(o.created_at)], ["Partner", (o) => forWhom(o, partners)], ["PO Number", (o) => o.po_number || ""],
    ["Type", typeOf], ["Merchandiser", (o) => cleanMerchandiserName(o.merchandiser_name)], ["Products", productsOf], ["Pieces", (o) => Number(o.total_quantity) || 1],
    [forProduction ? "Dispatch By" : "Delivery Date", (o) => dateFor(o, forProduction)], ["Status", b2bState],
    ["Rejection Reason", (o) => (b2bState(o) === "Rejected" ? o.rejection_reason || "" : "")],
    !forProduction && ["Amount", (o) => (hasPrice(o) ? Math.round(orderAmount(o)) : "")], ["Placed By", (o) => o.salesperson || ""],
  ].filter(Boolean);
  downloadCsv({ filename: `b2b_${slug(title)}`, headers: cols.map((c) => c[0]), rows: orders.map((o) => cols.map((c) => c[1](o))) });
}
