import React, { useMemo } from "react";
import { Card, Columns, Icon, RankBars, Table, Tile, num } from "../CeoDashboard/CeoUi";
import { inr } from "../SaDashboard/SaCommon";
import { daysToDelivery, isClosed, orderAmount, plural } from "../SaDashboard/saModel";
import { b2bColumns, forWhom } from "../B2b/B2bBits";
import { approvalOf, awaitsApproval, buildPartners, editHoursLeft, isB2bConsignment, isB2bSale, isRejected, sumOf } from "../B2b/b2bModel";

// ============================================================
// Today: the figures for the chosen dates, what needs the executive now, sales
// over time, the best partners, the latest orders and the deliveries coming up.
// ============================================================

const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const AllClear = ({ children }) => <div className="sa-allclear"><Icon name="sale" /><span>{children}</span></div>;

export default function ExecToday({ ctx, openPeriod }) {
  const { orders, partners, period, name, openOrder, openOrders, edit, editing } = ctx;
  const placed = useMemo(() => orders.filter((o) => period.inP(o.created_at)), [orders, period]);
  const sales = useMemo(() => placed.filter(isB2bSale), [placed]);
  const consigned = useMemo(() => placed.filter(isB2bConsignment), [placed]);
  const top = useMemo(() => buildPartners(placed, partners).filter((p) => p.sales > 0), [placed, partners]);
  // What needs doing does not depend on the dates chosen above.
  const waiting = useMemo(() => orders.filter(awaitsApproval), [orders]);
  const rejected = useMemo(() => orders.filter(isRejected), [orders]);
  const open = useMemo(() => orders.filter((o) => approvalOf(o) === "approved" && !isClosed(o)), [orders]);
  const late = open.filter((o) => (daysToDelivery(o) ?? 1) < 0);
  const week = open.filter((o) => { const d = daysToDelivery(o); return d != null && d >= 0 && d <= 7; })
    .sort((a, b) => new Date(a.delivery_date) - new Date(b.delivery_date));
  const closing = waiting.filter((o) => { const h = editHoursLeft(o); return h != null && h <= 6; });

  const chart = useMemo(() => {
    const byMonth = period.days > 62;
    const label = (d) => d.toLocaleDateString("en-IN", byMonth ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" });
    const bars = new Map();
    const step = new Date(period.start);
    while (step < period.end) {
      bars.set(label(step), { name: label(step), value: 0, list: [] });
      if (byMonth) step.setMonth(step.getMonth() + 1, 1); else step.setDate(step.getDate() + 1);
    }
    sales.forEach((o) => { const b = bars.get(label(new Date(o.created_at))); if (b) { b.value += orderAmount(o); b.list.push(o); } });
    return [...bars.values()];
  }, [sales, period]);
  const best = Math.max(...chart.map((d) => d.value));

  const attention = [
    { label: "Deliveries past their date", hint: "Check with production and tell the partner.", list: late, tone: "problem", icon: "alert" },
    { label: "Waiting for a merchandiser to approve", list: waiting, tone: "waiting", icon: "orders" },
    { label: "Can be edited for 6 more hours or less", list: closing, tone: "waiting", icon: "edit" },
    { label: "Deliveries in the next 7 days", list: week, tone: "progress", icon: "calendar" },
  ].filter((a) => a.list.length);
  const columns = (keys) => b2bColumns({ partners }).filter((c) => keys.includes(c.key));

  return (
    <div className="ceo-page sa-today">
      <div className="sa-hello">
        <div>
          <h1>{hello()}{name ? `, ${name.split(" ")[0]}` : ""}</h1>
          <p>{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</p>
        </div>
        <div className="b2b-hello-btns">
          <button type="button" className="ceo-btn sa-hello-new" onClick={ctx.newGift}><Icon name="gift" />Partner Gift</button>
          <button type="button" className="ceo-btn is-primary sa-hello-new" onClick={ctx.newOrder}><Icon name="plus" />New Order</button>
        </div>
      </div>

      <div className="ceo-tiles sa-tiles">
        <Tile
          label="Sales" icon="inr" value={inr(sumOf(sales))} note={period.label} onClick={() => openOrders({ title: "Sales", sub: period.label, orders: sales })}
          info="The value of the orders you placed in these dates. Cancelled and returned orders, gifts, stock and consignment are left out."
        />
        <Tile label="Sales Orders" icon="orders" value={num(sales.length)} note={period.label} onClick={() => openOrders({ title: "Sales Orders", sub: period.label, orders: sales })} info="How many orders make up Sales." />
        <Tile
          label="Consignment" icon="transfer" value={inr(sumOf(consigned))} note={plural(consigned.length, "order")}
          onClick={() => openOrders({ title: "Consignment Orders", sub: period.label, orders: consigned })} info="Goods sent to partners to sell. Counted apart from Sales."
        />
        <Tile
          label="Awaiting Approval" icon="alert" tone={waiting.length ? "warn" : undefined} value={num(waiting.length)} note="Now" onClick={() => ctx.go("orders", "pending")}
          info="Your orders a merchandiser still has to approve, whatever dates are chosen."
        />
        <Tile
          label="Rejected" icon="integrity" tone={rejected.length ? "warn" : undefined} value={num(rejected.length)} note="Now" onClick={() => ctx.go("orders", "rejected")}
          info="Your orders a merchandiser sent back, whatever dates are chosen. Edit them and send them again."
        />
      </div>

      <div className="ceo-grid">
        <Card span={6} md={12} title="Rejected Orders" sub={rejected.length ? "Fix and send them again" : undefined} action={rejected.length > 4 ? "See all" : undefined} onAction={() => ctx.go("orders", "rejected")}>
          {!rejected.length ? <AllClear>Nothing was sent back to you.</AllClear> : (
            <div className="b2b-fixes">
              {rejected.slice(0, 4).map((o) => (
                <div key={o.id} className="b2b-fix">
                  <div><b>{o.order_no}</b> · {forWhom(o, partners)}<small>{o.rejection_reason || "No reason was given."}</small></div>
                  <button type="button" className="ceo-btn" onClick={() => openOrder(o)}>View</button>
                  {!o.is_stock_order && <button type="button" className="ceo-btn is-primary" disabled={!!editing} onClick={() => edit(o)}>{editing === o.id ? "Opening" : "Edit"}</button>}
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card span={6} md={12} title="Needs Attention" sub={attention.length ? "Tap a line to see the orders" : undefined}>
          {!attention.length ? <AllClear>All clear. No late deliveries and nothing waiting.</AllClear> : (
            <div className="sa-attn">
              {attention.map((a) => (
                <button key={a.label} type="button" className={`sa-attn-row is-${a.tone}`} onClick={() => openOrders({ title: a.label, sub: a.hint, orders: a.list })}>
                  <span className="sa-attn-ico"><Icon name={a.icon} /></span>
                  <span className="sa-attn-text"><b>{a.label}</b>{a.hint && <small>{a.hint}</small>}</span>
                  <span className="sa-attn-n">{num(a.list.length)}<small>{a.list.length === 1 ? "order" : "orders"}</small></span>
                  <Icon name="chevron" />
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card
          span={8} md={12} title="Sales" sub={`${period.label}, ${period.days > 62 ? "by month" : "by day"}`} action="Change dates" onAction={openPeriod}
          info="The value of your sales on each day or month. Tap a bar to see its orders."
        >
          <Columns data={chart} name="Sales" height={240} highlight={(d) => best > 0 && d.value === best} onPick={(d) => d?.list?.length && openOrders({ title: `Sales, ${d.name}`, orders: d.list })} />
        </Card>
        <Card span={4} md={12} title="Top Partners" sub={period.label} info="Partners with the most sales in these dates." action="All partners" onAction={() => ctx.go("partners")}>
          <RankBars rows={top} valueKey="sales" format={inr} limit={5} sub={(r) => plural(r.orders, "order")} onRow={(r) => ctx.openPartner(r.id)} />
        </Card>

        <Card span={6} md={12} title="Latest Orders" action="All orders" onAction={() => ctx.go("orders")}>
          <Table columns={columns(["order", "partner", "state"])} rows={orders.slice(0, 6)} onRow={openOrder} empty="No orders yet." />
        </Card>
        <Card span={6} md={12} title="Deliveries This Week" sub="Approved orders due in the next 7 days">
          <Table columns={columns(["order", "partner", "due"])} rows={week.slice(0, 6)} onRow={openOrder} empty="No deliveries in the next 7 days." />
        </Card>
      </div>
    </div>
  );
}
