import React, { useMemo, useState } from "react";
import { buildOutstanding } from "../../utils/outstandingAnalytics";
import { Card, Columns, Icon, Insight, Table, Tile } from "../CeoDashboard/CeoUi";
import { BirthdaysCard } from "./SaBirthdays";
import { inr, orderColumns } from "./SaCommon";
import {
  DAY, balanceOf, daysToDelivery, editHoursLeft, isCancelled, isClosed, isOwn, isRevenue, orderAmount, plural, startOfDay,
} from "./saModel";

// ============================================================
// Today: how the SA is doing (the header's date range), the month target,
// what needs attention now, today's orders and the deliveries coming up.
// ============================================================

const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const inRange = (ts, p) => { const t = new Date(ts).getTime(); return t >= p.start.getTime() && t < p.end.getTime(); };

export default function TodayPage({ ctx, openPeriod }) {
  const { mine, shown, period, salesTarget, sp, email, services } = ctx;
  const [reveal, setReveal] = useState(false);
  const today = startOfDay();

  const inPeriod = useMemo(() => mine.filter((o) => o.created_at && inRange(o.created_at, period)), [mine, period]);
  const sales = useMemo(() => inPeriod.filter(isRevenue), [inPeriod]);
  const revenue = sales.reduce((s, o) => s + orderAmount(o), 0);
  const stock = inPeriod.filter((o) => o.is_stock_order).length;
  const clientIds = new Set(inPeriod.map((o) => o.user_id).filter(Boolean));
  const avg = sales.length ? revenue / sales.length : 0;

  // The month target always compares the month's sales with the month's target.
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  const monthSales = mine.filter((o) => isRevenue(o) && new Date(o.created_at) >= monthStart).reduce((s, o) => s + orderAmount(o), 0);
  const pct = salesTarget > 0 ? Math.min(100, (monthSales / salesTarget) * 100) : 0;
  const left = Math.max(0, salesTarget - monthSales);
  const daysLeftInMonth = Math.max(1, Math.round((monthEnd - today) / DAY));
  const perDay = left / daysLeftInMonth;

  // Open orders in the SA's own book (sa_services: their own too).
  const mineOpen = useMemo(() => shown.filter((o) => (!services || isOwn(o, email)) && !isClosed(o)), [shown, services, email]);
  const late = mineOpen.filter((o) => (daysToDelivery(o) ?? 1) < 0);
  const dueToday = mineOpen.filter((o) => daysToDelivery(o) === 0);
  const dueTomorrow = mineOpen.filter((o) => daysToDelivery(o) === 1);
  const week = mineOpen.filter((o) => { const d = daysToDelivery(o); return d != null && d >= 0 && d <= 7; })
    .sort((a, b) => new Date(a.delivery_date) - new Date(b.delivery_date));
  const collectWeek = week.filter((o) => balanceOf(o) > 0);
  const editing = mineOpen.filter((o) => { const h = editHoursLeft(o); return h != null && h <= 12; });
  // Same rule as the Outstanding page, so the two numbers always agree.
  const outstanding = useMemo(() => buildOutstanding(shown.filter((o) => !services || isOwn(o, email))), [shown, services, email]);
  const owed = outstanding.total;
  const placedToday = mine.filter((o) => o.created_at && new Date(o.created_at) >= today && !isCancelled(o));

  // Sales by day (up to 62 days) or by month.
  const chart = useMemo(() => {
    const byMonth = period.days > 62;
    const buckets = new Map();
    const label = (d) => (byMonth ? d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }) : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }));
    const step = new Date(period.start);
    while (step < period.end) {
      buckets.set(label(step), { name: label(step), value: 0, list: [] });
      if (byMonth) step.setMonth(step.getMonth() + 1, 1); else step.setDate(step.getDate() + 1);
    }
    sales.forEach((o) => { const b = buckets.get(label(new Date(o.created_at))); if (b) { b.value += orderAmount(o); b.list.push(o); } });
    return [...buckets.values()];
  }, [sales, period]);
  const best = chart.reduce((m, d) => (d.value > (m?.value || 0) ? d : m), null);

  const attention = [
    { key: "late", label: "Deliveries past their date", list: late, tone: "problem", icon: "alert", hint: "Promised dates already gone. Call the client and the warehouse." },
    { key: "today", label: "Deliveries due today", list: dueToday, tone: "progress", icon: "transfer" },
    { key: "tomorrow", label: "Deliveries due tomorrow", list: dueTomorrow, tone: "waiting", icon: "calendar" },
    { key: "collect", label: "Balance to collect on this week's deliveries", list: collectWeek, tone: "progress", icon: "inr", money: collectWeek.reduce((s, o) => s + balanceOf(o), 0) },
    { key: "edit", label: "Edit window closing within 12 hours", list: editing, tone: "waiting", icon: "edit" },
  ];
  const urgent = attention.filter((a) => a.list.length);
  const drafts = ctx.drafts.length;

  return (
    <div className="ceo-page sa-today">
      <div className="sa-hello">
        <div>
          <h1>{hello()}{sp?.saleperson ? `, ${sp.saleperson.split(" ")[0]}` : ""}</h1>
          <p>{new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}{ctx.storeName ? ` · ${ctx.storeName}` : ""}</p>
        </div>
        <button type="button" className="ceo-btn is-primary sa-hello-new" onClick={ctx.startOrder}><Icon name="plus" />New Order</button>
      </div>

      <div className="ceo-tiles sa-tiles">
        <Tile
          label="My Sales" icon="inr"
          value={reveal ? inr(revenue) : <span className="sa-hidden">₹ ••••••</span>}
          note={(
            <span
              role="button" tabIndex={0} className="sa-reveal"
              onClick={(e) => { e.stopPropagation(); setReveal((v) => !v); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); setReveal((v) => !v); } }}
            >{reveal ? "Hide" : "Show"}</span>
          )}
          info="The value of your orders placed in this range, leaving out cancelled, returned and refunded ones. Hidden until you tap Show, so clients can't see it."
          onClick={() => ctx.openOrders({ title: "My sales", sub: period.label, orders: sales })}
        />
        <Tile label="Orders" icon="orders" value={inPeriod.length.toLocaleString("en-IN")} note={stock ? `${inPeriod.length - stock} client · ${stock} stock` : period.label}
          info="Orders you placed in this range, including stock orders." onClick={() => ctx.openOrders({ title: "Orders placed", sub: period.label, orders: inPeriod })} />
        <Tile label="Clients" icon="products" value={clientIds.size.toLocaleString("en-IN")} note={period.label}
          info="Different clients you placed orders for in this range." onClick={() => ctx.go("clients")} />
        <Tile label="Average Order" icon="trend" value={inr(avg)} note={plural(sales.length, "sale")}
          info="Your sales in this range divided by the number of those sales." />
        <Tile label="To Collect" icon="alert" tone={owed ? "warn" : undefined} value={inr(owed)} note={plural(outstanding.count, "order")}
          info="Balance your clients still owe (any date). Same figure as the Outstanding page." onClick={() => ctx.go("outstanding")} />
      </div>

      <div className="ceo-grid">
        <Card span={5} md={12} title="This Month's Target" sub={new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
          info="Your sales this month against your monthly target (set by the Retail Manager; last month's carries over until a new one is set).">
          <div className="sa-target">
            <div className="sa-target-top"><b>{reveal ? inr(monthSales) : <span className="sa-hidden">₹ ••••••</span>}</b><span>of {inr(salesTarget)}</span></div>
            <span className="sa-target-bar"><i style={{ width: `${pct}%` }} /></span>
            <div className="sa-target-facts">
              <div><small>Achieved</small><b>{pct.toFixed(1)}%</b></div>
              <div><small>Still to sell</small><b>{!left ? "Target met" : reveal ? inr(left) : "••••"}</b></div>
              <div><small>Days left</small><b>{daysLeftInMonth}</b></div>
              <div><small>Needed a day</small><b>{!left ? "—" : reveal ? inr(perDay) : "••••"}</b></div>
            </div>
          </div>
          {left === 0
            ? <Insight>Target met for {new Date().toLocaleDateString("en-IN", { month: "long" })}. Everything from here is above target.</Insight>
            : <Insight>{reveal ? <>About <b>{inr(perDay)}</b> a day for the next {plural(daysLeftInMonth, "day")} reaches the target.</> : <>Tap <b>Show</b> on My Sales to see the amounts. They stay hidden so clients can't read them.</>}</Insight>}
        </Card>

        <Card span={7} md={12} title="Needs Attention" sub={urgent.length || drafts ? "Tap a line to see the orders" : "Nothing waiting on you"}
          info="Your open orders that need action now: late or due deliveries, balances to collect before delivery, and orders whose edit window is closing.">
          {urgent.length === 0 && !drafts
            ? <div className="sa-allclear"><Icon name="sale" /><span>All clear. No late deliveries, nothing due today or tomorrow.</span></div>
            : (
              <div className="sa-attn">
                {urgent.map((a) => (
                  <button key={a.key} type="button" className={`sa-attn-row is-${a.tone}`} onClick={() => ctx.openOrders({ title: a.label, sub: a.hint || plural(a.list.length, "order"), orders: a.list })}>
                    <span className="sa-attn-ico"><Icon name={a.icon} /></span>
                    <span className="sa-attn-text"><b>{a.label}</b>{a.hint && <small>{a.hint}</small>}</span>
                    <span className="sa-attn-n">{a.money ? inr(a.money) : a.list.length}<small>{a.money ? plural(a.list.length, "order") : a.list.length === 1 ? "order" : "orders"}</small></span>
                    <Icon name="chevron" />
                  </button>
                ))}
                {drafts > 0 && (
                  <button type="button" className="sa-attn-row is-waiting" onClick={() => ctx.go("drafts")}>
                    <span className="sa-attn-ico"><Icon name="edit" /></span>
                    <span className="sa-attn-text"><b>Orders started and not placed</b></span>
                    <span className="sa-attn-n">{drafts}<small>{drafts === 1 ? "draft" : "drafts"}</small></span>
                    <Icon name="chevron" />
                  </button>
                )}
              </div>
            )}
        </Card>

        <BirthdaysCard ctx={ctx} />

        <Card span={12} title="Sales" sub={`${period.label} · ${period.days > 62 ? "by month" : "by day"}`} action="Change range" onAction={openPeriod}
          info="The value of your sales on each day (or month) of the range. Tap a bar to see its orders.">
          <Columns data={chart} height={230} highlight={(d) => best && d.name === best.name} onPick={(d) => d?.list?.length && ctx.openOrders({ title: `Sales · ${d.name}`, orders: d.list })} />
        </Card>

        <Card span={6} md={12} title="Placed Today" sub={plural(placedToday.length, "order")} action={placedToday.length ? "All orders" : undefined} onAction={() => ctx.go("orders")}>
          <Table columns={orderColumns(ctx).filter((c) => ["order", "client", "money"].includes(c.key))} rows={placedToday.slice(0, 6)} onRow={ctx.openOrder} empty="No orders placed yet today." />
        </Card>
        <Card span={6} md={12} title="Deliveries This Week" sub={`${plural(week.length, "order")} in the next 7 days`} action={week.length > 6 ? "See all" : undefined}
          onAction={() => ctx.openOrders({ title: "Deliveries this week", sub: "Next 7 days", orders: week })}>
          <Table columns={orderColumns(ctx).filter((c) => ["order", "due", "money"].includes(c.key))} rows={week.slice(0, 6)} onRow={ctx.openOrder} empty="No deliveries in the next 7 days." />
        </Card>
      </div>
    </div>
  );
}
