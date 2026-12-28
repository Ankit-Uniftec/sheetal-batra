import React, { useEffect, useMemo, useRef, useState } from "react";
import { goesWithText, sizeText } from "../../utils/catalogue/accessories";
import downloadCsv from "../../utils/downloadCsv";
import formatDate from "../../utils/formatDate";
import Paginator from "../../components/Paginator";
import { usePeriodFilterParam } from "../../components/PeriodFilter";
import { getItemCategory } from "../../utils/itemCategory";
import { OrderButtons } from "../OrderView/useOrderActions";
import { Colour, inr, orderAmount, Photo, StatusPill, Tag } from "../OrderView/OrderBits";
import { balanceOf, dueNote, isCancelled, paidOf, productsOf, statusLabel } from "../SaDashboard/saModel";
import { cardStatus, DELIVERY_FILTERS, filterOrders, orderChoices, ORDER_SORTS, orderType, PAY_FILTERS, pieces } from "./clientModel";
import { Choice, FilterPanel, Toolbar, useUrlFilters } from "./ClientParts";
import { storeNameOf } from "../../utils/stores";

const PAGE = 10;
export const ORDER_KEYS = { q: "q", status: "status", type: "type", delivery: "delivery", pay: "pay", category: "cat", size: "size", mode: "mode", store: "store", sa: "sa", sort: "sort" };
const PERIOD_KEYS = ["period", "from", "to"];
const ONE = [["delivery", DELIVERY_FILTERS], ["pay", PAY_FILTERS], ["sort", ORDER_SORTS]];

/** One order on a few lines: what it is, when it is due, the money, what can be done. */
export function OrderCard({ order: o, set, onOpen, focus }) {
  const items = pieces(o);
  const gone = isCancelled(o);
  const balance = gone ? 0 : balanceOf(o);
  const note = dueNote(o);
  const type = orderType(o);
  return (
    <article data-order-id={o.id} className={`of-card cp-order${focus ? " is-focus" : ""}`}>
      <header>
        <h3>{o.order_no || "Order"}</h3>
        <StatusPill status={cardStatus(o)} label={statusLabel(o)} />
        {type !== "Order" && <Tag>{type}</Tag>}
      </header>
      <ul className="cp-lines">
        {items.slice(0, 2).map((i, n) => {
          const more = [...(i.extras || []), ...(i.additionals || [])].map((x) => x?.name?.trim()).filter(Boolean);
          return (
            <li key={n}>
              <Photo src={i.image_url} alt={i.product_name} />
              <div>
                <b>{i.product_name || "Product"}</b>
                <span className="cp-facts">
                  <span>{[i.size && sizeText(i.size), `Qty ${i.quantity || 1}`, getItemCategory(i), goesWithText(i)].filter(Boolean).join(", ")}</span>
                  {(i.top || i.top_color?.name) && <span>{i.top}<Colour color={i.top_color} /></span>}
                  {(i.bottom || i.bottom_color?.name) && <span>{i.bottom}<Colour color={i.bottom_color} /></span>}
                </span>
                {more.length > 0 && <small>With {more.join(", ")}</small>}
              </div>
            </li>
          );
        })}
        {items.length > 2 && <li className="cp-more"><button type="button" className="cp-link" onClick={onOpen}>and {items.length - 2} more</button></li>}
      </ul>
      <dl className="cp-when">
        <div><dt>Ordered</dt><dd>{formatDate(o.created_at) || "Not set"}</dd></div>
        <div>
          <dt>{o.delivered_at ? "Delivered" : "Delivery"}</dt>
          <dd>{formatDate(o.delivered_at || o.delivery_date) || "Not set"}{note && <small className={/late/.test(note) ? "is-late" : ""}>{note}</small>}</dd>
        </div>
      </dl>
      <dl className="cp-money">
        <div><dt>Amount</dt><dd>{inr(orderAmount(o))}</dd></div>
        {!gone && !o.is_alteration && <div className={balance > 0 ? "is-due" : ""}><dt>{balance > 0 ? "Balance" : "Payment"}</dt><dd>{balance > 0 ? inr(balance) : "Paid"}</dd></div>}
      </dl>
      <footer>
        <p>{[o.salesperson && `Sold by ${o.salesperson}`, storeNameOf(o.mode_of_delivery)].filter(Boolean).join(", ")}</p>
        <OrderButtons set={set} primary={<button type="button" className="of-btn is-primary" onClick={onOpen}>Open order</button>} />
      </footer>
    </article>
  );
}

export default function ClientOrders({ orders, buttons, openOrder, highlightId, staff, name }) {
  const f = useUrlFilters(ORDER_KEYS, PERIOD_KEYS);
  const { control: periodControl, timeline, inPeriod, range } = usePeriodFilterParam("all", { variant: "select", label: "Order date" });
  const [panel, setPanel] = useState(false);
  const [page, setPage] = useState(1);
  const choices = useMemo(() => orderChoices(orders), [orders]);
  const list = useMemo(() => filterOrders(orders, f.values, (d) => !range || inPeriod(d)), [orders, f.values, range, inPeriod]);
  const key = JSON.stringify([f.values, timeline]);
  useEffect(() => { setPage(1); }, [key]);

  // Opened from an Outstanding line: go to the page holding that order, then bring it into view.
  const done = useRef(false);
  useEffect(() => {
    if (!highlightId || done.current) return undefined;
    const at = list.findIndex((o) => o.id === highlightId);
    if (at < 0) return undefined;
    done.current = true;
    setPage(Math.floor(at / PAGE) + 1);
    const t = setTimeout(() => document.querySelector(`[data-order-id="${highlightId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 300);
    return () => clearTimeout(t);
  }, [highlightId, list]);

  const label = (k, v) => ONE.find(([x]) => x === k)?.[1].find((o) => o.value === v)?.label || (k === "size" ? `Size ${v}` : v);
  const active = Object.entries(f.values).filter(([k, v]) => v && k !== "q").map(([k, v]) => ({ key: k, label: label(k, v), remove: () => f.set(k, "") }));
  const dated = timeline !== "all" ? [{ key: "period", label: "Order date", remove: () => setPanel(true) }] : [];
  const exportCsv = () => downloadCsv({
    filename: `orders_${String(name || "client").replace(/\W+/g, "_")}`,
    headers: ["Order No", "Type", "Status", "Ordered", "Delivery Date", "Delivered", "Products", "Amount", "Paid", "Balance", "Delivery", "Store", "Sales Associate"],
    rows: list.map((o) => [o.order_no, orderType(o), statusLabel(o), formatDate(o.created_at), formatDate(o.delivery_date), formatDate(o.delivered_at), productsOf(o),
      Math.round(orderAmount(o)), Math.round(paidOf(o)), isCancelled(o) ? 0 : balanceOf(o), storeNameOf(o.mode_of_delivery), storeNameOf(o.salesperson_store), o.salesperson || ""]),
  });
  const pages = Math.ceil(list.length / PAGE);

  return (
    <>
      <Toolbar q={f.values.q} onSearch={(v) => f.set("q", v)} placeholder="Search order no., product or SKU" active={[...active, ...dated]}
        onFilters={() => setPanel(true)} onClear={f.clear} onExport={staff ? exportCsv : null} exportDisabled={!list.length} />
      {orders.length > 0 && list.length !== orders.length && <p className="of-muted">Showing {list.length} of {orders.length} orders</p>}
      {!list.length && <section className="of-card ov-empty"><p>{orders.length ? "No orders match this search or these filters." : "No orders yet."}</p></section>}
      {list.slice((page - 1) * PAGE, page * PAGE).map((o) => <OrderCard key={o.id} order={o} set={buttons(o)} onOpen={() => openOrder(o)} focus={o.id === highlightId} />)}
      <Paginator page={page} totalPages={pages} onChange={setPage} />
      {panel && (
        <FilterPanel title="Filter orders" onClose={() => setPanel(false)} onClear={f.clear} footer={`Show ${list.length} ${list.length === 1 ? "order" : "orders"}`}>
          <Choice label="Sort by" always options={ORDER_SORTS} value={f.values.sort || "new"} onChange={(v) => f.set("sort", v === "new" ? "" : v)} />
          <div className="cp-choice"><h3>Order date</h3>{periodControl}</div>
          <Choice label="Status" options={choices.status} value={f.values.status} onChange={(v) => f.set("status", v)} />
          <Choice label="Delivery" always options={DELIVERY_FILTERS} value={f.values.delivery} onChange={(v) => f.set("delivery", v)} />
          <Choice label="Payment" always options={PAY_FILTERS} value={f.values.pay} onChange={(v) => f.set("pay", v)} />
          <Choice label="Kind of order" options={choices.type} value={f.values.type} onChange={(v) => f.set("type", v)} />
          <Choice label="Category" options={choices.category} value={f.values.category} onChange={(v) => f.set("category", v)} />
          <Choice label="Size" options={choices.size} value={f.values.size} onChange={(v) => f.set("size", v)} />
          <Choice label="How it is delivered" options={choices.mode} value={f.values.mode} onChange={(v) => f.set("mode", v)} />
          <Choice label="Store" options={choices.store} value={f.values.store} onChange={(v) => f.set("store", v)} />
          <Choice label="Sales associate" options={choices.sa} value={f.values.sa} onChange={(v) => f.set("sa", v)} />
        </FilterPanel>
      )}
    </>
  );
}
