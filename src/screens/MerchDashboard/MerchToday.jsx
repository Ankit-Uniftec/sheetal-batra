import React, { useMemo } from "react";
import { Card, Columns, Icon, RankBars, Table, Tile, num } from "../CeoDashboard/CeoUi";
import { inr } from "../SaDashboard/SaCommon";
import { daysToDelivery, fmtDate, isClosed, orderAmount, plural } from "../SaDashboard/saModel";
import { periodSteps, stepOf } from "../ProductionManager/pmPeriod";
import { b2bColumns, forWhom } from "../B2b/B2bBits";
import { approvalOf, awaitsApproval, buildPartners, hasPrice, isB2bConsignment, isB2bSale, isRejected, sumOf } from "../B2b/b2bModel";
import { countsForTarget, creditOf, daysLate, owedBy } from "./merchModel";

// ============================================================
// Today: the figures for the chosen dates, the orders waiting for a decision,
// what needs attention, the month's target, sales over time, the best partners
// and the latest orders.
// ============================================================

const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const AllClear = ({ children }) => <div className="sa-allclear"><Icon name="sale" /><span>{children}</span></div>;

export default function MerchToday({ ctx, openPeriod }) {
  const { orders, partners, pieces, period, name, openOrder, openOrders } = ctx;
  const placed = useMemo(() => orders.filter((o) => period.inP(o.created_at)), [orders, period]);
  const sales = useMemo(() => placed.filter(isB2bSale), [placed]);
  const before = useMemo(() => sumOf(orders.filter((o) => isB2bSale(o) && period.prev.inP(o.created_at))), [orders, period]);
  const buyout = useMemo(() => sales.filter((o) => o.b2b_order_type === "Buyout"), [sales]);
  const client = useMemo(() => sales.filter((o) => o.b2b_order_type === "Client Order"), [sales]);
  const consigned = useMemo(() => placed.filter(isB2bConsignment), [placed]);
  // Older orders were saved without a type, or as "Online": part of Sales, but of no other card.
  const untyped = useMemo(() => sales.filter((o) => !["Buyout", "Client Order"].includes(o.b2b_order_type)), [sales]);
  // Built from the sales alone, so the number of orders goes with the amount beside it.
  const top = useMemo(() => buildPartners(sales, partners).filter((p) => p.sales > 0), [sales, partners]);

  // What needs doing does not depend on the dates chosen above.
  const waiting = useMemo(() => orders.filter(awaitsApproval).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)), [orders]);
  const openWaiting = () => (ctx.approves ? ctx.go("approvals") : openOrders({ title: "Awaiting Approval", sub: "Oldest first", orders: waiting }));
  const late = useMemo(() => orders.filter((o) => daysLate(o, pieces[o.id]) > 0), [orders, pieces]);
  const week = useMemo(() => orders.filter((o) => {
    const d = daysToDelivery(o);
    return d != null && d >= 0 && d <= 7 && approvalOf(o) === "approved" && !isClosed(o);
  }).sort((a, b) => new Date(a.delivery_date) - new Date(b.delivery_date)), [orders]);
  const owed = useMemo(() => owedBy(orders), [orders]);
  const overLimit = ctx.vendors.filter((v) => { const c = creditOf(v); return c.limit > 0 && c.left < 0; });
  const rejected = useMemo(() => orders.filter(isRejected), [orders]);

  // The target is a monthly one, so it is always compared with this month.
  const month = useMemo(() => {
    const now = new Date();
    const list = orders.filter((o) => { const d = new Date(o.created_at); return countsForTarget(o) && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); });
    return { list, value: sumOf(list), name: now.toLocaleDateString("en-IN", { month: "long" }), left: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() };
  }, [orders]);
  const { target } = ctx;
  const share = target > 0 ? (month.value / target) * 100 : 0;

  const chart = useMemo(() => {
    const { step, steps } = periodSteps(period);
    const bars = steps.map((s) => ({ name: s.name, full: s.full, value: 0, list: [] }));
    sales.forEach((o) => { const b = bars[stepOf(steps, o.created_at)]; if (b) { b.value += orderAmount(o); b.list.push(o); } });
    return { step, bars, best: Math.max(0, ...bars.map((b) => b.value)) };
  }, [sales, period]);

  const attention = [
    { label: "Past their delivery date", hint: "Approved and still in production.", list: late, tone: "problem", icon: "alert" },
    { label: "Deliveries in the next 7 days", list: week, tone: "progress", icon: "calendar" },
    { label: "Rejected and not sent again", hint: "Waiting for the person who placed them.", list: rejected, tone: "waiting", icon: "edit" },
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
          label="Awaiting Approval" icon="alert" tone={waiting.length ? "warn" : undefined} value={num(waiting.length)} note={waiting.length ? inr(sumOf(waiting)) : "Now"} onClick={openWaiting}
          info="Orders waiting for a merchandiser to approve or reject, whatever dates are chosen."
        />
        <Tile
          label="Sales" icon="inr" value={inr(sumOf(sales))} delta={before > 0 ? ((sumOf(sales) - before) / before) * 100 : null} note={plural(sales.length, "order")}
          onClick={() => openOrders({ title: "Sales", sub: period.label, orders: sales })}
          info="The value of B2B orders placed in these dates, compared with the same number of days before. Cancelled, rejected and returned orders, gifts, stock and consignment are left out."
        />
        <Tile label="Buyout" icon="orders" value={inr(sumOf(buyout))} note={plural(buyout.length, "order")} onClick={() => openOrders({ title: "Buyout Orders", sub: period.label, orders: buyout })} info="The part of Sales that partners buy outright." />
        <Tile label="Client Orders" icon="products" value={inr(sumOf(client))} note={plural(client.length, "order")} onClick={() => openOrders({ title: "Client Orders", sub: period.label, orders: client })} info="The part of Sales made for a partner's own client." />
        <Tile label="Consignment" icon="transfer" value={inr(sumOf(consigned))} note={plural(consigned.length, "order")} onClick={() => openOrders({ title: "Consignment Orders", sub: period.label, orders: consigned })} info="Goods sent to partners to sell. Counted apart from Sales." />
        <Tile
          label="Outstanding" icon="receive" value={inr(owed.outstanding)} note={plural(owed.due.length, "order")} onClick={() => openOrders({ title: "Orders With a Balance", sub: "Oldest first, without consignment", orders: owed.due })}
          info="What approved orders still owe after payments and returns, whatever dates are chosen. Consignment is left out: it is paid when the goods sell."
        />
      </div>

      {untyped.length > 0 && (
        <button type="button" className="mer-also" onClick={() => openOrders({ title: "Sales Without Buyout or Client Order", sub: `${period.label}. Older orders saved as Online or without a type`, orders: untyped })}>
          <Icon name="orders" /><span>Sales also holds <b>{inr(sumOf(untyped))}</b> on {plural(untyped.length, "older order")} saved as Online or without a type.</span><Icon name="chevron" />
        </button>
      )}

      <div className="ceo-grid">
        <Card span={7} md={12} title={ctx.approves ? "Waiting for You" : "Waiting for Approval"} sub={waiting.length ? "Oldest first" : undefined} action={waiting.length > 4 ? `All ${waiting.length}` : undefined} onAction={openWaiting}>
          {!waiting.length ? <AllClear>Nothing is waiting for approval.</AllClear> : (
            <div className="b2b-fixes">
              {waiting.slice(0, 4).map((o) => (
                <div key={o.id} className="b2b-fix">
                  <button type="button" className="mer-open" onClick={() => openOrder(o)}>
                    <b>{forWhom(o, partners)}</b> · {hasPrice(o) ? inr(orderAmount(o)) : "No charge"}
                    <small>{o.order_no} · {o.is_stock_order ? "Stock" : o.b2b_order_type || "B2B"} · {fmtDate(o.created_at)}{o.credit_exceeded ? " · Over credit" : ""}</small>
                  </button>
                  {ctx.approves && <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "decide", order: o, approve: false })}>Reject</button>}
                  {ctx.approves && <button type="button" className="ceo-btn is-primary" onClick={() => ctx.openPanel({ type: "decide", order: o, approve: true })}>Approve</button>}
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card span={5} md={12} title={`B2B Target, ${month.name}`} info="Approved B2B orders placed this month against the monthly target on your profile. Consignment counts; stock orders do not." action="Orders" onAction={() => openOrders({ title: `Approved in ${month.name}`, orders: month.list })}>
          {target > 0 ? (
            <div className="sa-target">
              <div className="sa-target-top"><b>{share.toFixed(share < 10 ? 1 : 0)}%</b><span>of {inr(target)}</span></div>
              <span className="sa-target-bar"><i style={{ width: `${Math.min(100, share)}%` }} /></span>
              <div className="sa-target-facts mer-facts">
                <div><small>Achieved</small><b>{inr(month.value)}</b></div>
                <div><small>{month.value >= target ? "Ahead by" : "Remaining"}</small><b>{inr(Math.abs(target - month.value))}</b></div>
                <div><small>Approved orders</small><b>{num(month.list.length)}</b></div>
                <div><small>Days left</small><b>{month.left}</b></div>
              </div>
            </div>
          ) : <div className="ceo-empty">No monthly target is set on your profile. Approved this month: {inr(month.value)}.</div>}
        </Card>

        <Card span={12} md={12} title="Needs Attention" sub={attention.length || overLimit.length ? "Tap a line to see more" : undefined}>
          {!attention.length && !overLimit.length ? <AllClear>All clear. Nothing is late and every partner is within credit.</AllClear> : (
            <div className="sa-attn mer-attn">
              {attention.map((a) => (
                <button key={a.label} type="button" className={`sa-attn-row is-${a.tone}`} onClick={() => openOrders({ title: a.label, sub: a.hint, orders: a.list })}>
                  <span className="sa-attn-ico"><Icon name={a.icon} /></span>
                  <span className="sa-attn-text"><b>{a.label}</b>{a.hint && <small>{a.hint}</small>}</span>
                  <span className="sa-attn-n">{num(a.list.length)}<small>{a.list.length === 1 ? "order" : "orders"}</small></span>
                  <Icon name="chevron" />
                </button>
              ))}
              {overLimit.length > 0 && (
                <button type="button" className="sa-attn-row is-problem" onClick={() => ctx.go("partners", { show: "over" })}>
                  <span className="sa-attn-ico"><Icon name="inr" /></span>
                  <span className="sa-attn-text"><b>Over their credit limit</b><small>Collect a payment before approving more.</small></span>
                  <span className="sa-attn-n">{num(overLimit.length)}<small>{overLimit.length === 1 ? "partner" : "partners"}</small></span>
                  <Icon name="chevron" />
                </button>
              )}
            </div>
          )}
        </Card>

        <Card span={8} md={12} title="Sales" sub={`${period.label}, by ${chart.step}`} action="Change dates" onAction={openPeriod} info="The value of B2B sales over these dates. Tap a bar to see its orders.">
          <Columns data={chart.bars} name="Sales" height={240} highlight={(d) => chart.best > 0 && d.value === chart.best} onPick={(d) => d?.list?.length && openOrders({ title: `Sales, ${d.full}`, orders: d.list })} />
        </Card>
        <Card span={4} md={12} title="Top Partners" sub={period.label} info="Partners with the most sales in these dates." action="All partners" onAction={() => ctx.go("partners")}>
          <RankBars rows={top} valueKey="sales" format={inr} limit={5} sub={(r) => [r.code, plural(r.orders, "order")].filter(Boolean).join(" · ")} onRow={(r) => ctx.openPartner(r.id)} />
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
