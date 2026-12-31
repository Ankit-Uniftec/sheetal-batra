import React, { useEffect, useMemo, useState } from "react";
import { goesWithText, sizeText } from "../../utils/catalogue/accessories";
import { LinePlace } from "../../components/StockPlace/StockPlace";
import formatDate from "../../utils/formatDate";
import { getOrderStatusLabel, getStageLabel, normalizeOrderStatus } from "../../utils/barcodeService";
import { isSaleOrder } from "../../utils/revenue";
import { orderRevenue, shortInr, sumRevenue } from "./ceoInsights";
import { channelProfile, clientProfile, designProfile, personProfile } from "./ceoOwner";
import { CsvButton, Drawer, Empty, fullInr, Icon, num, Pager, RankBars, SearchBox, Spark, Table, Term, Thumb } from "./CeoUi";
import { notionalOf, returnNote } from "./ceoCommsBoard";
import { findRows, isDesign, orderList, orderLook, rawOf, shownOf } from "./ceoLists";
import { OrderButtons } from "../OrderView/useOrderActions";
import { StockOrderBody } from "./CeoStockOrders";
import { AgeBars } from "./CeoAgeCards";
import { GenderBars } from "./CeoGenderCards";
import { isStockOrder } from "./ceoStock";
import ProfileWindow from "../ClientName/ProfileWindow";
import NameHistory, { useNameChanges } from "../ClientName/NameHistory";
import { fetchProfileNames, withNewDetails } from "../../utils/clientName";

// ============================================================
// The panel behind every click. Any number, name or row on the dashboard opens a
// layer here; each layer links on to the next (design → client → order), and the
// back arrow walks the way home.
// ============================================================

const Stat = ({ label, value, title, tone }) => (
  <div className="ceo-dstat">
    <small><Term>{label}</Term></small>
    <b className={tone ? `is-${tone}` : undefined} title={title}>{value}</b>
  </div>
);

const Pills = ({ title, rows, format = (v) => num(v) }) => (rows?.length ? (
  <div className="ceo-dblock">
    <span className="ceo-label"><Term>{title}</Term></span>
    <div className="ceo-dpills">
      {rows.map((r) => <span key={r.name}>{r.name}<em>{format(r.value)}</em></span>)}
    </div>
  </div>
) : null);

const Section = ({ title, children }) => (
  <div className="ceo-dblock">
    <span className="ceo-label"><Term>{title}</Term></span>
    {children}
  </div>
);

const statusTone = (o) => {
  const s = normalizeOrderStatus(o.status);
  if (s === "cancelled") return "crit";
  if (s === "delivered" || s === "completed") return "ok";
  return "gold";
};

/**
 * Orders as cards. `focus` picks the lines the list was opened for (a design, a
 * size, a colour), so each card names that one, not whatever is first in the
 * order. `note(order)` adds a line, such as the discount given.
 */
export function OrderList({ orders, open, limit = 40, focus, note, name = "orders" }) {
  const [shown, setShown] = useState(limit);
  useEffect(() => { setShown(limit); }, [orders, limit]);
  if (!orders?.length) return <Empty text="No orders here." />;
  return (
    <>
      <div className="ceo-olist-tools"><CsvButton small list={() => orderList(orders, { focus, name })} /></div>
      <div className="ceo-olist">
      {orders.slice(0, shown).map((o) => {
        const look = orderLook(o, focus);
        return (
          <button key={o.id} type="button" onClick={() => open({ type: "order", order: o, focus })}>
            <Thumb src={look.image} alt="" />
            <span className="ceo-olist-main">
              <b title={o.delivery_name}>{o.delivery_name || o.order_no}</b>
              <small title={look.title}>{look.name}{!look.focused && look.more ? ` +${look.more} more` : ""}</small>
              <small>{o.order_no} · {formatDate(o.created_at)}{look.focused ? ` · ${num(look.pieces)} ${look.pieces === 1 ? "piece" : "pieces"}` : ""}</small>
              {look.focused && look.more > 0 && <small>{look.more} other {look.more === 1 ? "product" : "products"} in this order, {shortInr(orderRevenue(o))} in all</small>}
              {note && <small className="ceo-olist-note">{note(o)}</small>}
            </span>
            <span className="ceo-olist-val">
              <b title={fullInr(look.value)}>{shortInr(look.value)}</b>
              <i className={`ceo-pill is-${statusTone(o)}`}>{getOrderStatusLabel(o.status)}</i>
            </span>
          </button>
        );
      })}
      </div>
      {orders.length > shown && <button type="button" className="ceo-more" onClick={() => setShown(shown + 60)}>Show More ({num(shown)} of {num(orders.length)})</button>}
    </>
  );
}

const LIST_PAGE = 25;
/** The full list behind a card: search it, open a row, save it. */
export function ListDetail({ list, open }) {
  const [words, setWords] = useState("");
  const [page, setPage] = useState(1);
  const rows = useMemo(() => findRows(list, words), [list, words]);
  useEffect(() => { setPage(1); }, [words]);
  const columns = list.columns.filter((c) => !c.fileOnly);
  const sums = columns.filter((c) => c.sum);
  return (
    <>
      <div className="ceo-dstats">
        <Stat label={words.trim() ? "Rows Found" : "Rows"} value={num(rows.length)} />
        {sums.map((c) => { const t = rows.reduce((s, r) => s + (Number(rawOf(c, r)) || 0), 0); return <Stat key={c.key} label={/^total\b/i.test(c.label) ? c.label : `Total ${c.label}`} value={c.type === "money" ? shortInr(t) : num(t)} title={c.type === "money" ? fullInr(t) : undefined} />; })}
      </div>
      {list.note && <p className="ceo-dnote">{list.note}</p>}
      <div className="ceo-tools">
        <SearchBox value={words} onChange={setWords} placeholder="Search this list" />
        <CsvButton list={() => list} rows={rows} />
      </div>
      <Table
        rowKey={(r, i) => `${page}-${i}`}
        rows={rows.slice((page - 1) * LIST_PAGE, page * LIST_PAGE)}
        empty={words.trim() ? "Nothing matches." : "Nothing to show for this period."}
        onRow={list.layerOf ? (r) => { const next = list.layerOf(r); if (next) open(next); } : undefined}
        columns={columns.map((c, i) => ({
          key: c.key, label: c.label, right: c.right, hide: c.hide,
          render: (r) => (i === 0 ? <b>{shownOf(c, r)}</b> : c.type === "text" ? <span className="ceo-clip" title={shownOf(c, r)}>{shownOf(c, r)}</span> : shownOf(c, r)),
        }))}
      />
      <Pager page={page} pages={Math.ceil(rows.length / LIST_PAGE)} onChange={setPage} />
    </>
  );
}

/** A Comms order: what went to whom and why. It is not a sale, so no payment or sales action shows. */
function CommsOrderBody({ order: o, ctx }) {
  const value = notionalOf(o);
  const pr = ctx.commsPr.find((r) => r.order_id === o.id);
  const facts = [
    ["Status", o.approval_status === "pending_approval" ? "Waiting for Approval" : getOrderStatusLabel(o.status)], ["Recipient", o.delivery_name], ["Engagement", o.comms_engagement_type], ["Occasion", o.comms_purpose],
    ["Agency", o.comms_agency_name], ["Request Source", o.comms_request_source], ["Order Date", formatDate(o.created_at)], ["Delivery Date", o.delivery_date && formatDate(o.delivery_date)],
    ["Return", o.comms_engagement_type === "Sourcing" && (o.comms_return_status === "Returned" ? ["Returned", o.comms_return_condition].filter(Boolean).join(", ") : returnNote(o))],
    ["Outfit Used", pr && (pr.outfit_used === true ? "Yes" : pr.outfit_used === false ? "No" : "")], ["Coverage", pr && [].concat(pr.coverage_type || []).join(", ")], ["Estimated Reach", pr?.estimated_reach], ["Impact", pr?.outcome_impact], ["PR Remarks", pr?.remarks],
  ].filter(([, v]) => v);
  return (
    <>
      <div className="ceo-dstats"><Stat label="Notional Value" value={shortInr(value)} title={fullInr(value)} /><Stat label="Pieces" value={num((o.items || []).reduce((s, it) => s + (it?.is_charge ? 0 : Number(it?.quantity) || 1), 0))} /></div>
      <Section title="Outfits">
        <div className="ceo-ditems">
          {(o.items || []).filter((it) => it && !it.is_charge).map((it, i) => (
            <div key={`${it.product_name}-${i}`} className="ceo-ditem"><Thumb src={it.image_url} alt={it.product_name} /><span><b>{it.product_name || "–"}</b><small>{[it.size && sizeText(it.size), it.top_color?.name || it.color?.name, Number(it.quantity) > 1 && `Qty ${it.quantity}`].filter(Boolean).join(" · ")}</small></span></div>
          ))}
        </div>
      </Section>
      <Section title="Order Details"><dl className="ceo-dl">{facts.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl></Section>
      <button type="button" className="ceo-btn is-primary is-block" onClick={() => ctx.navigate("/comms-dashboard")}>Open Comms Dashboard</button>
    </>
  );
}

function OrderDetail({ order, focus, ctx, open, close }) {
  // The row as it is now: an action taken from this panel updates the list, and
  // the panel follows it rather than the copy it was opened with.
  const o = ctx.allOrders.find((x) => x.id === order.id) || order;
  const actions = ctx.orderButtons ? ctx.orderButtons(o) : null;
  const total = orderRevenue(o);
  const paid = Number(o.total_paid ?? o.advance_payment) || 0;
  const balance = Math.max(0, Number(o.remaining_payment) || 0);
  const person = ctx.personOf(o);
  const lateBy = o.delivery_date && ["order_received"].includes(normalizeOrderStatus(o.status))
    ? Math.floor((Date.now() - new Date(o.delivery_date).getTime()) / 864e5) : 0;
  const stock = isStockOrder(o);
  return (
    <>
      {stock ? <StockOrderBody order={o} ctx={ctx} open={open} /> : <>
      <div className="ceo-dstats">
        <Stat label="Order Value" value={shortInr(total)} title={fullInr(total)} />
        <Stat label="Amount Received" value={shortInr(paid)} title={fullInr(paid)} />
        <Stat label="Balance Due" value={shortInr(balance)} title={fullInr(balance)} tone={balance > 0 ? "warn" : undefined} />
      </div>
      <Section title="Items Ordered">
        <div className="ceo-ditems">
          {(o.items || []).map((it, i) => (
            <button key={`${it.product_name}-${i}`} type="button" className={focus && o.items.length > 1 && focus(it) ? "is-chosen" : undefined} onClick={() => open({ type: "design", name: it.product_name })}>
              <Thumb src={it.image_url} alt={it.product_name} />
              <span>
                <b>{it.product_name || "–"}</b>
                <small>
                  {[it.size && sizeText(it.size), it.top_color?.name || it.color?.name, Number(it.quantity) > 1 && `Qty ${it.quantity}`, goesWithText(it)].filter(Boolean).join(" · ")}
                </small>
                <LinePlace item={it} />
              </span>
              <Icon name="chevron" width={1.6} />
            </button>
          ))}
        </div>
      </Section>
      <Section title="Order Details">
        <dl className="ceo-dl">
          <dt>Status</dt><dd><i className={`ceo-pill is-${statusTone(o)}`}>{getOrderStatusLabel(o.status)}</i></dd>
          {o.warehouse_stage && <><dt>Production Stage</dt><dd>{getStageLabel(o.warehouse_stage)}</dd></>}
          <dt>Order Date</dt><dd>{formatDate(o.created_at)}</dd>
          {o.delivery_date && <><dt>Promised Delivery Date</dt><dd>{formatDate(o.delivery_date)}{lateBy > 0 ? <em className="ceo-text-crit"> · {lateBy} days late</em> : null}</dd></>}
          {o.delivered_at && <><dt>Delivered On</dt><dd>{formatDate(o.delivered_at)}</dd></>}
          <dt>Sales Channel</dt><dd><button type="button" className="ceo-inline" onClick={() => open({ type: "channel", name: ctx.channelOf(o) })}>{ctx.channelOf(o)}</button></dd>
          {person && <><dt>Sold By</dt><dd><button type="button" className="ceo-inline" onClick={() => open({ type: "person", name: person })}>{person}</button></dd></>}
          {Number(o.discount_amount) > 0 && <><dt>Discount</dt><dd>{fullInr(o.discount_amount)}{o.discount_code ? ` (${o.discount_code})` : ""}</dd></>}
          {o.delivery_phone && <><dt>Client</dt><dd><button type="button" className="ceo-inline" onClick={() => open({ type: "client", phone: o.delivery_phone })}>{o.delivery_name || o.delivery_phone}</button></dd></>}
          {o.delivery_city && <><dt>City</dt><dd>{o.delivery_city}</dd></>}
          {o.cancellation_reason && <><dt>Cancellation Reason</dt><dd>{o.cancellation_reason}</dd></>}
        </dl>
      </Section>
      </>}
      {actions && (actions.main.length > 0 || actions.more.length > 0) && (
        <Section title="Actions">
          {/* The SA's own buttons and time windows (OrderView/useOrderActions). */}
          <div className="of ceo-oacts"><OrderButtons set={actions} openAll /></div>
        </Section>
      )}
      <button type="button" className="ceo-btn is-primary is-block" onClick={() => { close(); ctx.navigate(`/order/${o.id}`, { state: { fromCeo: true, actions: true } }); }}>Open Full Order</button>
    </>
  );
}

const accountOf = (orders) => orders.find((o) => o.user_id && !o.is_b2b && !o.is_stock_order)?.user_id || null;
/** The client's name: their profile's where a change is recorded, else the latest order's. */
const clientTitle = (ctx, phone, names) => {
  const p = clientProfile(ctx.allOrders, phone);
  return names[accountOf(p.orders)] || p.name;
};

function ClientDetail({ phone, ctx, open, onRenamed }) {
  const p = useMemo(() => clientProfile(ctx.allOrders, phone), [ctx.allOrders, phone]);
  const profileId = useMemo(() => accountOf(p.orders), [p]);
  const [updating, setUpdating] = useState(false);
  const [saved, setSaved] = useState(0);
  const nameChanges = useNameChanges({ profileId, refresh: saved });
  return (
    <>
      {updating && (
        <ProfileWindow profileId={profileId} onClose={() => setUpdating(false)}
          onDone={(r) => { setUpdating(false); setSaved((n) => n + 1); onRenamed(); ctx.syncOrders((prev) => withNewDetails(prev, r)); }} />
      )}
      <div className="ceo-dstats">
        <Stat label="Lifetime Spend" value={shortInr(p.spend)} title={fullInr(p.spend)} />
        <Stat label="Orders" value={num(p.count)} />
        <Stat label="Average Order Value" value={shortInr(p.aov)} />
        <Stat label="Balance Due" value={shortInr(p.balance)} tone={p.balance > 0 ? "warn" : undefined} />
      </div>
      <dl className="ceo-dl">
        {p.phone && <><dt>Phone</dt><dd><a className="ceo-inline" href={`tel:${p.phone}`}>{p.phone}</a></dd></>}
        {p.email && <><dt>Email</dt><dd>{p.email}</dd></>}
        {p.city && <><dt>City</dt><dd>{p.city}</dd></>}
        {p.first && <><dt>First Order</dt><dd>{formatDate(p.first)}</dd></>}
        {p.last && <><dt>Latest Order</dt><dd>{formatDate(p.last)}</dd></>}
      </dl>
      {p.designs.length > 0 && (
        <Section title="Top Designs Bought">
          <RankBars rows={p.designs} limit={5} onRow={(r) => open({ type: "design", name: r.name })} />
        </Section>
      )}
      <Pills title="Sizes Ordered" rows={p.sizes} />
      <Pills title="Colours Ordered" rows={p.colours} />
      <Pills title="Sales Associates" rows={p.people} />
      {profileId && (
        <Section title="Profile History">
          <NameHistory rows={nameChanges} card />
          <button type="button" className="ceo-btn is-block cn-under" onClick={() => setUpdating(true)}>Update Profile</button>
        </Section>
      )}
      <Section title={`All Orders (${num(p.orders.length)})`}><OrderList orders={p.orders} open={open} name={`${p.name} orders`} /></Section>
    </>
  );
}

function DesignDetail({ name, ctx, open }) {
  const focus = useMemo(() => isDesign(name), [name]);
  const p = useMemo(() => designProfile(ctx.allSales, name, ctx.inPeriod, ctx.products), [ctx.allSales, name, ctx.inPeriod, ctx.products]);
  return (
    <>
      <div className="ceo-dhero">
        <Thumb src={p.image} alt={p.name} large />
        <div className="ceo-dstats is-stack">
          <Stat label={`Sales, ${ctx.periodName}`} value={shortInr(p.periodRevenue)} title={`${num(p.periodPieces)} pieces`} />
          <Stat label="Lifetime Sales" value={shortInr(p.lifetime)} title={fullInr(p.lifetime)} />
          <Stat label="Pieces Sold" value={num(p.pieces)} />
          {p.product?.base_price > 0 && <Stat label="Price" value={fullInr(p.product.base_price)} />}
        </div>
      </div>
      {p.product?.sku_id && <p className="ceo-foot">SKU {p.product.sku_id}</p>}
      <Section title="Sales, Last 6 Months"><div className="ceo-dspark"><Spark data={p.trend} /></div></Section>
      <Pills title="Sizes" rows={p.sizes} />
      <Pills title="Colours" rows={p.colours} />
      {p.orders.length > 0 && <Section title="Pieces Bought by Gender"><GenderBars orders={p.orders} ctx={ctx} design={p.name} /></Section>}
      {p.orders.length > 0 && <Section title="Pieces Bought by Age Group"><AgeBars orders={p.orders} ctx={ctx} design={p.name} /></Section>}
      {p.people.length > 0 && <Section title="Top Sales Associates"><RankBars rows={p.people} limit={5} onRow={(r) => open({ type: "person", name: r.name })} /></Section>}
      <Section title={`Recent Orders (${num(p.orders.length)})`}><OrderList orders={p.orders} open={open} limit={15} focus={focus} name={`${p.name} orders`} /></Section>
    </>
  );
}

function PersonDetail({ name, ctx, open }) {
  const target = ctx.saProgress.find((s) => s.name === name)?.target || 0;
  const p = useMemo(() => personProfile(ctx.allSales, ctx.personOf, name, ctx.inPeriod, target), [ctx.allSales, ctx.personOf, name, ctx.inPeriod, target]);
  const pct = p.target > 0 ? (p.month / p.target) * 100 : null;
  return (
    <>
      <div className="ceo-dstats">
        <Stat label={`Sales, ${ctx.periodName}`} value={shortInr(p.revenue)} title={fullInr(p.revenue)} />
        <Stat label="Orders" value={num(p.count)} />
        <Stat label="Average Order Value" value={shortInr(p.aov)} />
        <Stat label="Discount Rate" value={`${p.discountRate.toFixed(0)}%`} tone={p.discountRate > 25 ? "warn" : undefined} />
      </div>
      {pct != null && (
        <Section title="Monthly Target Achieved">
          <div className="ceo-meter is-wide">
            <span><i style={{ width: `${Math.min(100, pct)}%`, background: "#b8922e" }} /></span>
            <b>{pct.toFixed(0)}%</b>
          </div>
          <p className="ceo-foot">{shortInr(p.month)} of {shortInr(p.target)}</p>
        </Section>
      )}
      <Section title="Sales, Last 6 Months"><div className="ceo-dspark"><Spark data={p.trend} /></div></Section>
      {p.designs.length > 0 && <Section title="Top Designs Sold"><RankBars rows={p.designs} limit={5} onRow={(r) => open({ type: "design", name: r.name })} /></Section>}
      <Section title={`Orders This Period (${num(p.orders.length)})`}><OrderList orders={p.orders} open={open} limit={25} name={`${name} orders`} /></Section>
    </>
  );
}

function ChannelDetail({ name, ctx, open }) {
  const p = useMemo(() => channelProfile(ctx.allSales, ctx.channelOf, ctx.personOf, name, ctx.inPeriod), [ctx.allSales, ctx.channelOf, ctx.personOf, name, ctx.inPeriod]);
  return (
    <>
      <div className="ceo-dstats">
        <Stat label={`Sales, ${ctx.periodName}`} value={shortInr(p.revenue)} title={fullInr(p.revenue)} />
        <Stat label="Orders" value={num(p.count)} />
        <Stat label="Average Order Value" value={shortInr(p.aov)} />
      </div>
      <Section title="Sales, Last 6 Months"><div className="ceo-dspark"><Spark data={p.trend} /></div></Section>
      {p.designs.length > 0 && <Section title="Top Designs"><RankBars rows={p.designs} limit={5} onRow={(r) => open({ type: "design", name: r.name })} /></Section>}
      {p.people.length > 0 && <Section title="Top Sales Associates"><RankBars rows={p.people} limit={5} onRow={(r) => open({ type: "person", name: r.name })} /></Section>}
      {p.orders.length > 0 && <Section title="Sales by Gender"><GenderBars orders={p.orders} ctx={ctx} /></Section>}
      {name !== "B2B" && p.orders.length > 0 && <Section title="Sales by Age Group"><AgeBars orders={p.orders} ctx={ctx} /></Section>}
      <Section title={`Orders This Period (${num(p.orders.length)})`}><OrderList orders={p.orders} open={open} limit={25} name={`${name} orders`} /></Section>
    </>
  );
}

function ExhibitionDetail({ exhibition: e, open }) {
  return (
    <>
      <div className="ceo-dstats">
        <Stat label="Total Sales" value={shortInr(e.gross)} title={fullInr(e.gross)} />
        <Stat label="Net Revenue After Partner Share" value={shortInr(e.net)} title={fullInr(e.net)} />
        <Stat label="Orders" value={num(e.count)} />
      </div>
      <dl className="ceo-dl">
        <dt>Location</dt><dd>{[e.location, e.country].filter(Boolean).join(", ") || "–"}</dd>
        <dt>Dates</dt><dd>{e.start_date ? formatDate(e.start_date) : "–"} to {e.end_date ? formatDate(e.end_date) : "–"}</dd>
        <dt>Partner</dt><dd>{e.company_name || "–"} ({e.commission_split}% partner share)</dd>
        <dt>Sheetal Batra Representative</dt><dd>{e.sb_representative || "–"}</dd>
      </dl>
      <Section title="Exhibition Orders"><OrderList orders={e.orders} open={open} limit={30} name={`${e.name} orders`} /></Section>
    </>
  );
}

function VendorDetail({ vendor: v, ctx, open }) {
  const byId = useMemo(() => Object.fromEntries(ctx.allOrders.map((o) => [o.id, o])), [ctx.allOrders]);
  const overdueOrders = useMemo(() => {
    const seen = new Set();
    return v.overdue.map((m) => byId[m.order_id]).filter((o) => o && !seen.has(o.id) && seen.add(o.id));
  }, [v, byId]);
  return (
    <>
      <div className="ceo-dstats">
        <Stat label="Pieces Out Now" value={num(v.outNow)} />
        <Stat label="Past Return Date" value={num(v.pastDate)} tone={v.pastDate ? "warn" : undefined} />
        <Stat label="Pieces Returned" value={num(v.returned)} />
        <Stat label="On-Time Return Rate" value={v.onTimeRate == null ? "–" : `${v.onTimeRate.toFixed(0)}%`} />
      </div>
      <dl className="ceo-dl">
        {v.location && <><dt>Location</dt><dd>{v.location}</dd></>}
        <dt>Returned Late</dt><dd>{num(v.late)} of {num(v.returned)} pieces, {ctx.periodName.toLowerCase()}</dd>
        {v.averageDaysLate != null && <><dt>Average Days Late</dt><dd>{v.averageDaysLate.toFixed(1)} days</dd></>}
        {v.averageDaysOut != null && <><dt>Average Days Out</dt><dd>{v.averageDaysOut.toFixed(1)} days</dd></>}
      </dl>
      <Pills title="Work Given (Pieces)" rows={v.work} />
      <Section title={`Orders With Pieces Past Return Date (${num(overdueOrders.length)})`}>
        <OrderList orders={overdueOrders} open={open} limit={40} name={`${v.name} past return date`} />
      </Section>
    </>
  );
}

const titleOf = (layer, ctx, names) => {
  switch (layer.type) {
    case "order": return { title: layer.order.order_no || "Order", sub: layer.order.delivery_name };
    case "client": return { title: clientTitle(ctx, layer.phone, names), sub: "Client" };
    case "design": return { title: layer.name, sub: "Design" };
    case "person": return { title: layer.name, sub: "Team Member" };
    case "channel": return { title: layer.name, sub: "Sales Channel" };
    case "exhibition": return { title: layer.exhibition.name, sub: "Exhibition" };
    case "vendor": return { title: layer.vendor.name, sub: "Vendor" };
    default: return { title: layer.title, sub: layer.sub };
  }
};

/** Draws the top layer of the stack. */
export default function CeoDetail({ stack, setStack, ctx }) {
  const [names, setNames] = useState({});
  const [renames, setRenames] = useState(0);
  const onClient = stack[stack.length - 1]?.type === "client";
  useEffect(() => { if (onClient) fetchProfileNames().then(setNames).catch(() => { /* the order's name shows */ }); }, [onClient, renames]);
  if (!stack.length) return null;
  const layer = stack[stack.length - 1];
  const open = (next) => setStack((s) => [...s, next]);
  const close = () => setStack([]);
  const back = stack.length > 1 ? () => setStack((s) => s.slice(0, -1)) : undefined;
  const { title, sub } = titleOf(layer, ctx, names);

  let body;
  if (layer.type === "order" && layer.order.is_comms) body = <CommsOrderBody order={layer.order} ctx={ctx} />;
  else if (layer.type === "order") body = <OrderDetail order={layer.order} focus={layer.focus} ctx={ctx} open={open} close={close} />;
  else if (layer.type === "client") body = <ClientDetail key={layer.phone} phone={layer.phone} ctx={ctx} open={open} onRenamed={() => setRenames((n) => n + 1)} />;
  else if (layer.type === "design") body = <DesignDetail name={layer.name} ctx={ctx} open={open} />;
  else if (layer.type === "person") body = <PersonDetail name={layer.name} ctx={ctx} open={open} />;
  else if (layer.type === "channel") body = <ChannelDetail name={layer.name} ctx={ctx} open={open} />;
  else if (layer.type === "exhibition") body = <ExhibitionDetail exhibition={layer.exhibition} open={open} />;
  else if (layer.type === "vendor") body = <VendorDetail vendor={layer.vendor} ctx={ctx} open={open} />;
  else if (layer.type === "list") body = <ListDetail list={layer} open={open} />;
  else {
    const sales = (layer.orders || []).filter(isSaleOrder);
    body = (
      <>
        <div className="ceo-dstats">
          <Stat label="Orders" value={num(layer.orders?.length)} />
          <Stat label="Total Order Value" value={shortInr(sumRevenue(sales))} title={fullInr(sumRevenue(sales))} />
          {layer.focus && <Stat label={`Value of ${layer.focusName || "This Design"}`} value={shortInr(sales.reduce((s, o) => s + orderLook(o, layer.focus).value, 0))} />}
        </div>
        {layer.note && <p className="ceo-dnote">{layer.note}</p>}
        <OrderList orders={layer.orders} open={open} limit={60} focus={layer.focus} note={layer.noteOf} name={`${layer.title} orders`} />
        {layer.tab && (
          <button type="button" className="ceo-btn is-block" onClick={() => { close(); ctx.go(layer.tab); }}>{layer.tabLabel || "Open Full Page"}</button>
        )}
      </>
    );
  }
  return <Drawer title={title} sub={sub} onClose={close} onBack={back} wide={layer.type === "list"}>{body}</Drawer>;
}
