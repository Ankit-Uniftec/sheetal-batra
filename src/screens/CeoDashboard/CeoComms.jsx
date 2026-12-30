import React, { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { shortInr } from "./ceoInsights";
import formatDate from "../../utils/formatDate";
import { count } from "./ceoLists";
import { commsBoard, commsGroups, commsList, ENGAGEMENTS, NO_ENGAGEMENT, notionalOf, returnNote } from "./ceoCommsBoard";
import { barAxis, barValueLabel, Card, Donut, Empty, fullInr, Icon, Insight, num, PageHead, RankBars, Table, Tile } from "./CeoUi";

// ============================================================
// Comms for the CEO: what went out as barter, gifting, sourcing and personal
// orders, to whom, and what came of it. Comms orders are never sales, so this
// page is the only one that counts them.
// ============================================================

const COLOURS = { Barter: "#6a4f0c", Gifting: "#a9821f", Sourcing: "#cfae4e", "Personal order": "#7b3a5e", [NO_ENGAGEMENT]: "#b9b3a4" };
const ordersN = (n) => `${num(n)} ${n === 1 ? "order" : "orders"}`;

export function CommsPage({ ctx }) {
  const { comms, commsPr, inPeriod, periodName, open, navigate } = ctx;
  const b = useMemo(() => commsBoard(comms, commsPr, inPeriod), [comms, commsPr, inPeriod]);
  const period = periodName.toLowerCase();
  const show = (title, orders, sub = periodName) => open({ type: "list", title, sub, ...commsList(orders, b.pr, { name: `comms_${title}` }) });
  const groups = (title, label, rows, sub, color) => (
    <Card span={4} md={6} title={title} sub={sub} details={() => commsGroups(title, label, rows, b.pr)}>
      <RankBars rows={rows} format={ordersN} sub={(r) => `${shortInr(r.notional)} notional value`} limit={6} colorOf={color ? () => color : undefined} onRow={(r) => show(r.name, r.orders, `${label}, ${sub.toLowerCase()}`)} />
    </Card>
  );
  const late = [...b.out].sort((x, y) => String(x.comms_outfit_return_date || "9").localeCompare(String(y.comms_outfit_return_date || "9")));
  const prRows = [
    { name: "PR Record Filled In", value: b.captured.length, orders: b.captured }, { name: "PR Record Missing", value: b.missing.length, orders: b.missing },
    { name: "Outfit Used", value: b.used.length, orders: b.used }, { name: "High Impact", value: b.highImpact.length, orders: b.highImpact },
  ].map((r) => ({ ...r, notional: r.orders.reduce((s, o) => s + notionalOf(o), 0) }));
  const used = [...ENGAGEMENTS, NO_ENGAGEMENT].filter((e) => b.months.some((m) => m[e] > 0));
  const top = b.recipients[0];
  return (
    <div className="ceo-page">
      <PageHead title="Comms" desc="Outfits sent for barter, gifting, sourcing and personal orders. These are not sales, so no sales figure includes them.">
        <button type="button" className="ceo-btn" onClick={() => navigate("/comms-dashboard")}><Icon name="transfer" />Comms Dashboard</button>
      </PageHead>
      <Insight tone={b.overdue.length ? "warn" : "gold"}>
        {b.placed.length ? `${ordersN(b.placed.length)} worth ${shortInr(b.notional)} at full price, ${period}.` : `No Comms orders, ${period}.`}
        {top ? ` ${top.name} received the most, ${ordersN(top.value)}.` : ""}
        {b.overdue.length ? ` ${num(b.overdue.length)} sourcing ${b.overdue.length === 1 ? "outfit is" : "outfits are"} past the return date.` : ""}
      </Insight>
      <div className="ceo-tiles">
        <Tile icon="orders" label="Comms Orders" value={num(b.placed.length)} note={`${num(b.pieces)} pieces, ${period}`} onClick={() => show("Comms Orders", b.placed)} />
        <Tile icon="inr" label="Notional Value" value={shortInr(b.notional)} title={fullInr(b.notional)} note="Full price of the outfits" onClick={() => show("Notional Value", [...b.placed].sort((x, y) => notionalOf(y) - notionalOf(x)))} />
        <Tile icon="transfer" tone={b.overdue.length ? "warn" : undefined} label="Outfits Out on Sourcing" value={num(b.out.length)} note={`${num(b.overdue.length)} past the return date`} onClick={() => show("Outfits Out on Sourcing", late, "Not marked returned, all time")} />
        <Tile icon="trend" label="PR Captured" value={`${b.capturedRate.toFixed(0)}%`} note={`${num(b.captured.length)} of ${num(b.eligible.length)} orders, all time`} onClick={() => show("PR Record Missing", b.missing, "Orders with no PR record, all time")} />
        {b.waiting.length > 0 && <Tile icon="alert" tone="warn" label="Waiting for Approval" info="Comms orders above the approval limit that an admin has not approved or rejected yet." value={num(b.waiting.length)} note="All time" onClick={() => show("Waiting for Approval", b.waiting, "All time")} />}
      </div>
      <div className="ceo-grid">
        <Card span={4} md={6} title="Comms Orders by Engagement" sub={periodName} details={() => commsGroups("comms_by_engagement", "Engagement", b.engagements, b.pr)}>
          <Donut data={b.engagements} center={num(b.placed.length)} sub="Orders" height={180} money={false} colorOf={(r) => COLOURS[r.name]} onPick={(r) => show(r.name, r.orders)} />
          <div className="ceo-legend">
            {b.engagements.map((e) => <div key={e.name}><i style={{ background: COLOURS[e.name] }} /><span>{e.name} ({num(e.value)})</span><b title={fullInr(e.notional)}>{shortInr(e.notional)}</b></div>)}
          </div>
        </Card>
        <Card span={8} title="Comms Orders, Last 12 Months" sub="Click a month to see its orders"
          details={() => ({ ...commsGroups("comms_by_month", "Month", [...b.months].reverse().map((m) => ({ ...m, value: m.total })), b.pr, used.map((e) => count(e, e, { sum: true }))) })}>
          {!b.months.some((m) => m.total) ? <Empty /> : (
            <div style={{ height: 250 }}>
              <ResponsiveContainer initialDimension={{ width: 1, height: 1 }}>
                <BarChart data={b.months} margin={{ top: 22, right: 4, left: 0, bottom: 0 }} onClick={(s) => { const m = s?.activePayload?.[0]?.payload; if (m) show(m.name, m.orders, "Comms orders placed in this month"); }} style={{ cursor: "pointer" }}>
                  <CartesianGrid stroke="#f1ede2" vertical={false} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} {...barAxis(b.months.length)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#8a8478" }} axisLine={false} tickLine={false} width={30} />
                  <Tooltip cursor={{ fill: "rgba(184,146,46,.07)" }} />
                  {used.map((e, i) => (
                    <Bar key={e} dataKey={e} stackId="a" fill={COLOURS[e]} maxBarSize={40} isAnimationActive={false}>
                      {i === used.length - 1 && <LabelList dataKey="total" content={barValueLabel(num)} />}
                    </Bar>
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card span={6} md={6} title="Top Designs Sent" sub={periodName} details={() => commsGroups("comms_designs", "Design", b.designs.map((d) => ({ ...d, pieces: d.value, value: d.orders.length })), b.pr, [count("pieces", "Pieces", { sum: true })])}>
          <RankBars rows={b.designs} format={(n) => `${num(n)} ${n === 1 ? "piece" : "pieces"}`} sub={(r) => `${ordersN(r.orders.length)}, ${shortInr(r.notional)} notional value`} limit={6} onRow={(r) => show(r.name, r.orders)} />
        </Card>
        <Card span={6} md={6} title="Top Recipients" sub={periodName} details={() => commsGroups("comms_recipients", "Recipient", b.recipients, b.pr)}>
          <RankBars rows={b.recipients} format={ordersN} sub={(r) => `${shortInr(r.notional)} notional value`} limit={6} onRow={(r) => show(r.name, r.orders)} />
        </Card>
        {groups("Comms Orders by Occasion", "Occasion", b.occasions, periodName)}
        {groups("Comms Orders by Agency", "Agency", b.agencies, periodName, "#2f6f73")}
        {groups("Comms Orders by Request Source", "Request Source", b.sources, periodName, "#6d6a9c")}
        <Card span={6} md={6} title="PR Results" sub="All time" details={() => commsGroups("comms_pr_results", "Result", prRows, b.pr)}>
          <RankBars rows={prRows} format={ordersN} limit={4} onRow={(r) => show(r.name, r.orders, "All time")} />
        </Card>
        <Card span={6} md={6} title="Condition of Returned Outfits" sub="All time" details={() => commsGroups("comms_return_condition", "Condition", b.conditions, b.pr)}>
          {b.conditions.length ? <RankBars rows={b.conditions} format={ordersN} limit={6} onRow={(r) => show(r.name, r.orders, "Returned in this condition, all time")} /> : <Empty text="No sourcing outfit has been marked returned with a condition." />}
        </Card>
        <Card span={12} title="Sourcing Outfits Not Returned" sub="All time. The most overdue first." details={() => commsList(late, b.pr, { name: "sourcing_not_returned" })}>
          <Table
            rows={late.slice(0, 10)}
            empty="Every sourcing outfit is back."
            onRow={(o) => open({ type: "order", order: o })}
            columns={[
              { key: "no", label: "Order", render: (o) => <b>{o.order_no}</b> },
              { key: "who", label: "Recipient", render: (o) => o.delivery_name || "–" },
              { key: "value", label: "Notional Value", right: true, hide: true, render: (o) => shortInr(notionalOf(o)) },
              { key: "back", label: "Return Date", right: true, hide: true, render: (o) => (o.comms_outfit_return_date ? formatDate(o.comms_outfit_return_date) : "–") },
              { key: "late", label: "Status", right: true, info: "Days past the return date, or when the outfit is due back.", render: (o) => <span className={b.overdue.includes(o) ? "ceo-text-warn" : undefined}>{returnNote(o)}</span> },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
