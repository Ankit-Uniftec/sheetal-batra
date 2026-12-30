import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import formatDate from "../../utils/formatDate";
import { runLimited } from "../../utils/fetchAllRowsParallel";
import { summariseCancellations } from "../../utils/cancellationAnalytics";
import { shortInr } from "./ceoInsights";
import { count, day, money, text } from "./ceoLists";
import { isStockOrder } from "./ceoStock";
import { revokeBoard, revokedIn, revokeRows } from "./ceoRevokeBoard";
import { Card, Columns, CsvButton, Empty, fullInr, Insight, num, RankBars, Seg, Table, Tile } from "./CeoUi";

// ============================================================
// Revoked orders on their own: a view beside Discounts and Cancellations, and
// the store and Sales Associate cards on Stores & Team.
// ============================================================

const chunk = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** How far each piece had got, and who revoked. Read only. */
async function fetchTrail(ids) {
  const parts = chunk(ids, 100);
  const [pieces, log] = await Promise.all([
    runLimited(parts.map((p) => () => supabase.from("order_components").select("order_id, current_stage").in("order_id", p))),
    runLimited(parts.map((p) => () => supabase.from("audit_log").select("record_id, changed_by, changed_at, new_values")
      .eq("table_name", "orders").contains("changed_fields", ["status"]).in("record_id", p))),
  ]);
  const failed = pieces.find((r) => r.error);
  if (failed) throw failed.error;
  const stages = {};
  pieces.flatMap((r) => r.data || []).forEach((c) => { (stages[c.order_id] || (stages[c.order_id] = [])).push(c.current_stage); });
  const who = {};
  // The log may not be readable; then "who" stays blank.
  log.flatMap((r) => (r.error ? [] : r.data || [])).filter((a) => String(a.new_values?.status || "").toLowerCase() === "revoked")
    .sort((a, b) => String(a.changed_at).localeCompare(String(b.changed_at))).forEach((a) => { who[a.record_id] = a.changed_by || ""; });
  return { stages, who };
}

const toLayer = (r) => ({ type: "order", order: r.order });
const revokedList = (rows, title = "Revoked Orders", more = {}) => ({
  title, sub: "Revoked orders", name: "revoked_orders", rows, layerOf: toLayer, ...more,
  columns: [
    text("orderNo", "Order Number"), text("customer", "Client", { hide: true }), day("cancelledAt", "Revoked On"), money("value", "Order Value", { sum: true }), text("reason", "Reason", { hide: true }),
    text("stage", "Production Stage", { hide: true }), count("days", "Days Before Revoking", { hide: true }), text("cancelledBy", "Revoked By", { fileOnly: true }), text("channel", "Sales Channel", { fileOnly: true }),
    text("salesperson", "Sold By", { fileOnly: true }), day("orderedAt", "Order Date", { fileOnly: true }), count("pieces", "Pieces", { fileOnly: true }), text("products", "Designs", { fileOnly: true, value: (r) => r.products.join("; ") }),
  ],
});
const monthName = (k) => new Date(`${k}-01T00:00:00`).toLocaleString("en-IN", { month: "short", year: "2-digit" });
const NOT_STARTED = ["Before production", "No pieces"];

export function RevokedView({ ctx, range, periodName }) {
  const { orders, inPeriod, open, personOf, partnerOf, peopleByEmail } = ctx;
  const [kind, setKind] = useState("sales");
  const [trail, setTrail] = useState(null);
  const [failed, setFailed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const list = useMemo(() => revokedIn(orders, inPeriod), [orders, inPeriod]);
  const ids = list.map((o) => o.id).join(",");
  useEffect(() => {
    let dead = false;
    setFailed(false);
    if (!ids) { setTrail({}); return undefined; }
    setTrail(null);
    fetchTrail(ids.split(",")).then((t) => { if (!dead) setTrail(t); }).catch(() => { if (!dead) { setTrail({}); setFailed(true); } });
    return () => { dead = true; };
  }, [ids]);
  const all = useMemo(() => {
    const who = Object.fromEntries(Object.entries(trail?.who || {}).map(([id, by]) => [id, peopleByEmail[String(by).toLowerCase()]?.saleperson || by]));
    return revokeRows(list, { stages: trail?.stages, who }, { personOf, clientOf: (o) => (o.is_b2b ? partnerOf(o) : o.delivery_name) });
  }, [list, trail, personOf, partnerOf, peopleByEmail]);
  const sales = useMemo(() => all.filter((r) => !r.stock), [all]);
  const stock = useMemo(() => all.filter((r) => r.stock), [all]);
  const rows = kind === "stock" ? stock : sales;
  const spanDays = range?.start ? Math.round(((range.end || new Date()) - range.start) / 864e5) : Infinity;
  const monthly = spanDays > 92;
  const s = useMemo(() => summariseCancellations(rows, [], monthly ? "month" : "week"), [rows, monthly]);
  const started = rows.filter((r) => !NOT_STARTED.includes(r.stage));
  const total = (l, k) => l.reduce((t, r) => t + r[k], 0);
  const averageDays = rows.length ? total(rows, "days") / rows.length : null;
  const stockKind = kind === "stock";
  const show = (l, title) => open({ type: "list", ...revokedList(l, title) });
  const worth = (r) => (stockKind ? undefined : shortInr(r.money));
  const board = (title, label, key, groups, none, color) => {
    const rowsOf = (name) => rows.filter((r) => (r[key] || none) === name);
    return (
      <Card span={3} md={6} title={title}
        details={() => ({ name: title, rows: groups, layerOf: (g) => ({ type: "list", ...revokedList(rowsOf(g.key), g.key) }), columns: [text("key", label), count("count", "Orders", { sum: true }), money("value", "Order Value", { sum: true })] })}>
        <RankBars rows={groups.map((g) => ({ name: g.key, value: g.count, money: g.value }))} format={num} sub={worth} limit={6} colorOf={() => color} onRow={(r) => show(rowsOf(r.name), r.name)} />
      </Card>
    );
  };
  if (!trail) return <Card span={12}><Empty text="Loading revoked orders…" /></Card>;
  return (
    <>
      <div className="ceo-tiles">
        <Tile icon="alert" tone="warn" label="Revoked Order Value" value={shortInr(total(sales, "value"))} title={fullInr(total(sales, "value"))} note={`${num(sales.length)} client and B2B orders, ${periodName.toLowerCase()}`} onClick={() => show(sales, "Revoked Client and B2B Orders")} />
        <Tile icon="integrity" label="Revoked After Production Started" value={failed ? "–" : num(started.length)} note={failed ? "Could not load" : `of ${num(rows.length)} ${stockKind ? "stock" : "client and B2B"} orders`} onClick={() => show(started, "Revoked After Production Started")} />
        <Tile icon="receive" label="Revoked Stock Orders" value={num(stock.length)} note={`${num(total(stock, "pieces"))} pieces. Not sales.`} onClick={() => show(stock, "Revoked Stock Orders")} />
        <Tile icon="movements" label="Average Days Before Revoking" value={averageDays == null ? "–" : averageDays.toFixed(1)} note={stockKind ? "Stock orders" : "Client and B2B orders"} onClick={() => show([...rows].sort((a, b) => b.days - a.days), "Days Before Revoking")} />
      </div>
      <Insight tone={started.length ? "warn" : "gold"}>
        {rows.length ? `${num(rows.length)} ${stockKind ? "stock" : "client and B2B"} ${rows.length === 1 ? "order was" : "orders were"} revoked, ${periodName.toLowerCase()}.` : `No ${stockKind ? "stock" : "client or B2B"} order was revoked, ${periodName.toLowerCase()}.`}
        {started.length && !failed ? ` On ${num(started.length)} of them, production had already started.` : ""}
        {s.byReason[0] ? ` The most common reason: ${s.byReason[0].key}.` : ""}
      </Insight>
      <div className="ceo-page-actions">
        <Seg label="Type of order" value={kind} onChange={setKind} options={[{ value: "sales", label: "Client & B2B", count: sales.length }, { value: "stock", label: "Stock", count: stock.length }]} />
      </div>
      <div className="ceo-grid">
        <Card span={12} title="Revoked Orders Over Time" sub={monthly ? "Each month" : "Each week"} details={() => revokedList(rows, "Revoked Orders Over Time")}>
          <Columns data={s.trend.map((t) => ({ name: monthly ? monthName(t.key) : formatDate(t.key).slice(0, 5), value: t.count }))} name="Revoked orders" money={false} height={190} />
        </Card>
        {board("Revoked Orders by Sales Channel", "Sales Channel", "channel", s.byChannel, "Other")}
        {board("Revoked Orders by Reason", "Reason", "reasonKey", s.byReason, "", "#c9785a")}
        {board("Revoked Orders by Production Stage", "Production Stage", "stage", s.byStage, "", "#7b3a5e")}
        {board("Revoked Orders by Person Who Revoked", "Revoked By", "cancelledBy", s.byWho, "Not recorded", "#6d6a9c")}
        <Card span={12} title={`Revoked Orders (${num(rows.length)})`}>
          <div className="ceo-tools"><CsvButton list={() => revokedList(rows)} /></div>
          <Table
            rowKey={(r) => r.id}
            rows={showAll ? rows : rows.slice(0, 30)}
            empty="No revoked orders."
            onRow={(r) => open(toLayer(r))}
            columns={[
              { key: "orderNo", label: "Order", render: (r) => <b>{r.orderNo}</b> },
              { key: "customer", label: "Client", hide: true, render: (r) => r.customer || "–" },
              { key: "cancelledAt", label: "Revoked On", right: true, render: (r) => formatDate(r.cancelledAt) },
              stockKind ? { key: "pieces", label: "Pieces", right: true, render: (r) => num(r.pieces) } : { key: "value", label: "Order Value", right: true, render: (r) => <span title={fullInr(r.value)}>{shortInr(r.value)}</span> },
              { key: "days", label: "Days Before Revoking", right: true, hide: true, tab: true, render: (r) => num(r.days) },
              { key: "reason", label: "Reason", hide: true, render: (r) => <span className="ceo-clip" title={r.reason}>{r.reason || "–"}</span> },
              { key: "stage", label: "Production Stage", hide: true },
              { key: "by", label: "Revoked By", hide: true, tab: true, render: (r) => r.cancelledBy || "–" },
            ]}
          />
          {rows.length > 30 && !showAll && <button type="button" className="ceo-more" onClick={() => setShowAll(true)}>Show all {num(rows.length)}</button>}
        </Card>
      </div>
    </>
  );
}

/** For Stores & Team: which stores and which people the revoked client orders came from. */
export function RevokeTeamCards({ ctx, storeOf }) {
  const { orders, inPeriod, open, personOf, periodName } = ctx;
  const list = useMemo(() => revokedIn(orders, inPeriod).filter((o) => !isStockOrder(o) && !o.is_b2b), [orders, inPeriod]);
  const card = (title, label, keyOf) => {
    const rows = revokeBoard(list, keyOf);
    const layerOf = (r) => ({ type: "list", ...revokedList(revokeRows(r.orders, {}, { personOf }), r.name) });
    return (
      <Card span={6} md={6} title={title} sub={`${periodName}, by the day it was revoked. Click one to see the orders.`}
        details={() => ({ name: title, rows, layerOf, columns: [text("name", label), count("count", "Orders", { sum: true }), money("value", "Order Value", { sum: true })] })}>
        {rows.length ? <RankBars rows={rows.map((r) => ({ ...r, value: r.count, money: r.value }))} format={num} sub={(r) => shortInr(r.money)} limit={6} colorOf={() => "#c9785a"} onRow={(r) => open(layerOf(r))} /> : <Empty text="No client order was revoked in this period." />}
      </Card>
    );
  };
  return <>{card("Revoked Orders by Store", "Store", storeOf)}{card("Revoked Orders by Sales Associate", "Name", (o) => personOf(o) || "Not Recorded")}</>;
}
