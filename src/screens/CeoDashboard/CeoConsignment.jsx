import React, { useMemo } from "react";
import { orderRevenue, shortInr } from "./ceoInsights";
import { count, day, money, orderList, text } from "./ceoLists";
import { consignmentBoard, toCollectOf } from "./ceoConsignmentBoard";
import { Card, Columns, Empty, fullInr, Insight, num, RankBars, Table, Tile } from "./CeoUi";

// ============================================================
// Consignment: a view on the B2B Partners page. It follows the page's period
// and merchandiser.
// ============================================================

const ordersN = (n) => `${num(n)} ${n === 1 ? "order" : "orders"}`;
const due = money("collect", "Still to Collect", { value: toCollectOf, sum: true });
const orderLayer = (title, orders, sub = "Consignment orders") => ({ type: "list", title, sub, ...orderList(orders, { title, name: `consignment_${title}`, more: [due] }) });

export function ConsignmentView({ ctx }) {
  const { b2b, b2bUi, open, periodName, partnerOf, products, allSales, b2bReturns, personOf } = ctx;
  const mine = useMemo(() => (b2bUi.merchandiser ? allSales.filter((o) => personOf(o) === b2bUi.merchandiser) : allSales), [allSales, personOf, b2bUi.merchandiser]);
  const c = useMemo(() => consignmentBoard(b2b.currentOrders, { returns: b2bReturns, partnerOf, products, allSales: mine }), [b2b.currentOrders, b2bReturns, products, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  const show = (title, orders, sub) => open(orderLayer(title, orders, sub));
  const partnerRows = (rows, name) => ({
    name, rows, layerOf: (p) => orderLayer(p.name, p.list, "Consignment orders of this partner"),
    columns: [
      text("name", "Partner"), count("orders", "Orders", { sum: true }), count("pieces", "Pieces", { sum: true, hide: true }), count("sent", "Pieces Sent", { hide: true }), count("returned", "Pieces Returned by Partners", { fileOnly: true }),
      money("sales", "Order Value", { sum: true }), money("received", "Amount Received", { hide: true }), money("toCollect", "Still to Collect", { sum: true }), day("last", "Last Order", { fileOnly: true }),
    ],
  });
  const owing = [...c.partners].filter((p) => p.toCollect > 0).sort((a, b) => b.toCollect - a.toCollect);
  const old = c.ages.filter((a) => a.max > 90).reduce((s, a) => s + a.value, 0);
  return (
    <>
      <Insight tone={old > 0 ? "warn" : "gold"}>
        {c.list.length ? `${num(c.list.length)} consignment orders worth ${shortInr(c.value)}, ${periodName.toLowerCase()}, with ${num(c.partners.length)} ${c.partners.length === 1 ? "partner" : "partners"}.` : `No consignment orders, ${periodName.toLowerCase()}.`}
        {c.returnedPieces > 0 ? ` Partners returned ${num(c.returnedPieces)} ${c.returnedPieces === 1 ? "piece" : "pieces"}.` : ""}
        {old > 0 ? ` ${shortInr(old)} is still to collect on dispatched orders placed more than 90 days ago.` : ""}
      </Insight>
      <div className="ceo-tiles">
        <Tile icon="inr" label="Consignment Order Value" value={shortInr(c.value)} title={fullInr(c.value)} note={`${num(c.list.length)} orders, ${num(c.pieces)} pieces`} onClick={() => show("Consignment Orders", c.list, periodName)} />
        <Tile icon="transfer" label="Pieces Sent" value={num(c.sent)} note={`${ordersN(c.waitingOrders.length)} not dispatched yet`} onClick={() => show("Dispatched Consignment Orders", c.sentOrders, periodName)} />
        <Tile icon="receive" label="Amount Received" value={shortInr(c.received)} title={fullInr(c.received)} note="On these orders" onClick={() => show("Payments on Consignment Orders", c.list.filter((o) => orderRevenue(o) > 0 && toCollectOf(o) < orderRevenue(o)), "Orders with a payment")} />
        <Tile icon="alert" tone="warn" label="Still to Collect" value={shortInr(c.toCollect)} title={fullInr(c.toCollect)} note={ordersN(c.owing.length)} onClick={() => show("Still to Collect", [...c.owing].sort((a, b) => toCollectOf(b) - toCollectOf(a)), periodName)} />
      </div>
      <div className="ceo-grid">
        <Card span={8} title="Consignment Orders, Last 12 Months" sub="Click a month to see its orders"
          details={() => ({ name: "consignment_by_month", rows: [...c.months].reverse(), layerOf: (m) => orderLayer(m.name, inMonth(mine, m)), columns: [text("name", "Month"), money("revenue", "Order Value", { sum: true }), count("orders", "Orders", { sum: true })] })}>
          <Columns data={c.months} valueKey="revenue" name="Order Value" height={230} onPick={(m) => open(orderLayer(m.name, inMonth(mine, m)))} />
        </Card>
        <Card span={4} title="Still to Collect by Age" sub="Dispatched orders, by days since they were placed"
          details={() => ({ name: "consignment_to_collect_by_age", rows: c.ages, layerOf: (a) => orderLayer(a.name, a.orders), columns: [text("name", "Age"), count("n", "Orders", { sum: true, value: (a) => a.orders.length }), money("value", "Still to Collect", { sum: true })] })}>
          {c.ages.some((a) => a.value) ? <RankBars rows={c.ages} sub={(a) => ordersN(a.orders.length)} colorOf={(a) => (a.max > 90 ? "#c9785a" : "#cfae4e")} onRow={(a) => show(a.name, a.orders)} /> : <Empty text="Nothing left to collect on dispatched orders." />}
        </Card>
        <Card span={6} md={6} title="Partners With the Most to Collect" sub={periodName} details={() => partnerRows(owing, "consignment_to_collect_by_partner")}>
          <RankBars rows={owing.map((p) => ({ ...p, value: p.toCollect }))} sub={(p) => ordersN(p.orders)} limit={6} colorOf={() => "#c9785a"} onRow={(p) => show(p.name, p.list)} />
        </Card>
        <Card span={6} md={6} title="Top Designs on Consignment" sub={periodName}
          details={() => ({ name: "consignment_designs", rows: c.designs, layerOf: (d) => ({ type: "design", name: d.name }), columns: [text("name", "Design"), money("revenue", "Order Value", { sum: true }), count("qty", "Pieces", { sum: true }), count("orders", "Orders", { hide: true })] })}>
          <RankBars rows={c.designs.map((d) => ({ ...d, value: d.revenue }))} sub={(d) => `${num(d.qty)} ${d.qty === 1 ? "piece" : "pieces"}`} limit={6} onRow={(d) => open({ type: "design", name: d.name })} />
        </Card>
        <Card span={12} title="Consignment by Partner" sub={`${periodName}. Click a partner to see the orders. What a partner has sold is not recorded in the app.`} details={() => partnerRows(c.partners, "consignment_by_partner")}>
          <Table
            rowKey={(p) => p.key}
            rows={c.partners.slice(0, 15)}
            empty="No consignment orders in this period."
            onRow={(p) => show(p.name, p.list, "Consignment orders of this partner")}
            columns={[
              { key: "name", label: "Partner", render: (p) => <b>{p.name}</b> },
              { key: "orders", label: "Orders", right: true, hide: true, render: (p) => num(p.orders) },
              { key: "sent", label: "Pieces Sent", right: true, hide: true, render: (p) => `${num(p.sent)} of ${num(p.pieces)}` },
              { key: "sales", label: "Order Value", right: true, render: (p) => <span title={fullInr(p.sales)}>{shortInr(p.sales)}</span> },
              { key: "received", label: "Amount Received", right: true, hide: true, render: (p) => shortInr(p.received) },
              { key: "collect", label: "Still to Collect", right: true, render: (p) => <span className={p.toCollect > 0 ? "ceo-text-warn" : undefined} title={fullInr(p.toCollect)}>{shortInr(p.toCollect)}</span> },
            ]}
          />
          {c.partners.length > 15 && <p className="ceo-foot">Showing 15 of {num(c.partners.length)}. View Details has them all.</p>}
        </Card>
      </div>
    </>
  );
}

const inMonth = (orders, m) => orders.filter((o) => {
  const d = new Date(o.created_at);
  return o.b2b_order_type === "Consignment" && d.getFullYear() === m.start.getFullYear() && d.getMonth() === m.start.getMonth();
});
