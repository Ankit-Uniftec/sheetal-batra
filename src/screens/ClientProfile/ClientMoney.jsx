import React, { useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import formatDate from "../../utils/formatDate";
import { usePeriodFilterParam } from "../../components/PeriodFilter";
import { inr, orderAmount, StatusPill } from "../OrderView/OrderBits";
import { Section } from "../OrderForm/OrderFormUi";
import { productsOf, statusLabel } from "../SaDashboard/saModel";
import { cardStatus, CREDIT_KIND, creditNow, creditRows, paymentRows } from "./clientModel";
import { Choice, FilterPanel, Rows, Toolbar, Two, useUrlFilters, Waiting } from "./ClientParts";

const file = (what, name) => `${what}_${String(name || "client").replace(/\W+/g, "_")}`;
const Figures = ({ list }) => <dl className="ov-tiles cp-figures">{list.map(([k, v, n]) => <div key={k}><dt>{k}</dt><dd>{v}</dd>{n && <small>{n}</small>}</div>)}</dl>;

export function ClientPayments({ orders, payments, openOrder, name }) {
  const f = useUrlFilters({ q: "pq", mode: "pmode", what: "pwhat" }, ["pperiod", "pfrom", "pto"]);
  const { control, timeline, inPeriod, range } = usePeriodFilterParam("all", { param: "pperiod", fromParam: "pfrom", toParam: "pto", variant: "select", label: "Payment date" });
  const [panel, setPanel] = useState(false);
  const rows = useMemo(() => paymentRows(orders, payments || null), [orders, payments]);
  if (!payments) return <Waiting value={payments} what="payments" />;
  const t = f.values.q.trim().toLowerCase();
  const list = rows.filter((r) => (!f.values.mode || r.mode === f.values.mode) && (!f.values.what || r.what === f.values.what) && (!range || (r.at && inPeriod(r.at)))
    && (!t || `${r.order.order_no} ${r.mode} ${productsOf(r.order)}`.toLowerCase().includes(t)));
  const total = list.reduce((s, r) => s + r.amount, 0);
  const active = [["mode", f.values.mode], ["what", f.values.what]].filter(([, v]) => v).map(([k, v]) => ({ key: k, label: v, remove: () => f.set(k, "") }))
    .concat(timeline !== "all" ? [{ key: "period", label: "Payment date", remove: () => setPanel(true) }] : []);
  const byMode = Object.entries(list.reduce((m, r) => ({ ...m, [r.mode]: (m[r.mode] || 0) + r.amount }), {})).sort((a, b) => b[1] - a[1]);
  return (
    <Section title="Payments" hint="Money received on this client's orders, cancelled ones included. Store credit used is not a payment; it is under Store Credit.">
      <Figures list={[["Received", inr(total), `${list.length} ${list.length === 1 ? "payment" : "payments"}`], ...byMode.slice(0, 3).map(([m, v]) => [m, inr(v)])]} />
      <Toolbar q={f.values.q} onSearch={(v) => f.set("q", v)} placeholder="Search order no., product or way of paying" active={active} onFilters={() => setPanel(true)} onClear={f.clear} exportDisabled={!list.length}
        onExport={() => downloadCsv({ filename: file("payments", name), headers: ["Date", "Order No", "Payment", "Paid By", "Amount", "Order Status"], rows: list.map((r) => [formatDate(r.at), r.order.order_no, r.what, r.mode, r.amount, statusLabel(r.order)]) })} />
      <Rows rows={list} onRow={(r) => openOrder(r.order)} empty={rows.length ? "No payments match." : "No payments recorded yet."} columns={[
        { key: "at", label: "Date", hide: true, render: (r) => (r.at ? formatDate(r.at) : "Not recorded") },
        { key: "order", label: "Order", render: (r) => <Two a={r.order.order_no} b={<>{r.at && <span className="cp-phone">{formatDate(r.at)}, </span>}{productsOf(r.order)}</>} /> },
        { key: "what", label: "Payment", hide: true, render: (r) => r.what },
        { key: "mode", label: "Paid by", render: (r) => r.mode },
        { key: "status", label: "Order status", hide: true, render: (r) => <StatusPill status={cardStatus(r.order)} label={statusLabel(r.order)} /> },
        { key: "amount", label: "Amount", right: true, render: (r) => <b>{inr(r.amount)}</b> },
      ]} />
      {panel && (
        <FilterPanel title="Filter payments" onClose={() => setPanel(false)} onClear={f.clear} footer={`Show ${list.length} ${list.length === 1 ? "payment" : "payments"}`}>
          <div className="cp-choice"><h3>Payment date</h3>{control}</div>
          <Choice label="Paid by" options={[...new Set(rows.map((r) => r.mode))]} value={f.values.mode} onChange={(v) => f.set("mode", v)} />
          <Choice label="Payment" options={[...new Set(rows.map((r) => r.what))]} value={f.values.what} onChange={(v) => f.set("what", v)} />
        </FilterPanel>
      )}
    </Section>
  );
}

export function ClientCredit({ orders, ledger, profile, openOrder, name }) {
  const f = useUrlFilters({ q: "cq", way: "cway" }, ["cperiod", "cfrom", "cto"]);
  const { control, timeline, inPeriod, range } = usePeriodFilterParam("all", { param: "cperiod", fromParam: "cfrom", toParam: "cto", variant: "select", label: "Credit date" });
  const [panel, setPanel] = useState(false);
  const rows = useMemo(() => creditRows(ledger, orders), [ledger, orders]);
  if (!ledger) return <Waiting value={ledger} what="store credit" />;
  const now = creditNow(profile);
  const added = rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0);
  const used = rows.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0);
  const t = f.values.q.trim().toLowerCase();
  const list = rows.filter((r) => (!f.values.way || (f.values.way === "used") === (r.amount < 0)) && (!range || inPeriod(r.at))
    && (!t || `${r.orderNo} ${CREDIT_KIND[r.kind] || r.kind} ${r.order ? productsOf(r.order) : ""}`.toLowerCase().includes(t)));
  // Every order the credit touched, once.
  const linked = [...new Map(rows.filter((r) => r.order).map((r) => [r.order.id, r.order])).values()];
  const onOrder = (o) => rows.filter((r) => r.order?.id === o.id).reduce((s, r) => s + r.amount, 0);
  const active = (f.values.way ? [{ key: "way", label: f.values.way === "used" ? "Used" : "Added", remove: () => f.set("way", "") }] : [])
    .concat(timeline !== "all" ? [{ key: "period", label: "Credit date", remove: () => setPanel(true) }] : []);
  const valid = now.expired ? `${inr(now.balance)} expired on ${formatDate(now.until)}` : now.balance > 0 && now.until ? `Valid till ${formatDate(now.until)}${now.daysLeft <= 60 ? `, ${now.daysLeft} days left` : ""}` : "Nothing to use";
  return (
    <>
      <Section title="Store credit" hint="Credit given for returns and exchanges, and where it was used.">
        <Figures list={[["Can be used today", inr(now.usable), valid], ["Added so far", inr(added)], ["Used so far", inr(used)]]} />
        <Toolbar q={f.values.q} onSearch={(v) => f.set("q", v)} placeholder="Search order no. or product" active={active} onFilters={() => setPanel(true)} onClear={f.clear} exportDisabled={!list.length}
          onExport={() => downloadCsv({ filename: file("store_credit", name), headers: ["Date", "What Happened", "Order No", "Added", "Used", "Balance After"], rows: list.map((r) => [formatDate(r.at), CREDIT_KIND[r.kind] || r.kind, r.orderNo, r.amount > 0 ? r.amount : "", r.amount < 0 ? -r.amount : "", r.after ?? ""]) })} />
        <Rows rows={list} onRow={(r) => openOrder(r.order)} canOpen={(r) => !!r.order} empty={rows.length ? "Nothing matches." : "No store credit has been given or used."} columns={[
          { key: "at", label: "Date", render: (r) => formatDate(r.at) },
          { key: "kind", label: "What happened", render: (r) => <Two a={CREDIT_KIND[r.kind] || r.kind} b={r.orderNo} /> },
          { key: "product", label: "Products", hide: true, render: (r) => (r.order ? productsOf(r.order) : r.orderNo ? "Order placed with another associate" : "") },
          { key: "amount", label: "Amount", right: true, render: (r) => <Two a={inr(Math.abs(r.amount))} b={r.amount < 0 ? "Used" : "Added"} /> },
          { key: "after", label: "Balance after", right: true, hide: true, render: (r) => (r.after === null ? "Not recorded" : inr(r.after)) },
        ]} />
      </Section>
      {linked.length > 0 && (
        <Section title="Related orders" hint="Orders that gave this credit or were paid with it">
          <Rows rows={linked} onRow={openOrder} empty="" columns={[
            { key: "no", label: "Order", render: (o) => <Two a={o.order_no} b={productsOf(o)} /> },
            { key: "date", label: "Ordered", hide: true, render: (o) => formatDate(o.created_at) },
            { key: "status", label: "Status", render: (o) => <StatusPill status={cardStatus(o)} label={statusLabel(o)} /> },
            { key: "credit", label: "Credit", right: true, render: (o) => { const c = onOrder(o); return <Two a={inr(Math.abs(c))} b={c < 0 ? "Used" : "Added"} />; } },
            { key: "amount", label: "Order amount", right: true, hide: true, render: (o) => <b>{inr(orderAmount(o))}</b> },
          ]} />
        </Section>
      )}
      {panel && (
        <FilterPanel title="Filter store credit" onClose={() => setPanel(false)} onClear={f.clear} footer={`Show ${list.length} ${list.length === 1 ? "entry" : "entries"}`}>
          <div className="cp-choice"><h3>Date</h3>{control}</div>
          <Choice label="Added or used" always options={[{ value: "added", label: "Added" }, { value: "used", label: "Used" }]} value={f.values.way} onChange={(v) => f.set("way", v)} />
        </FilterPanel>
      )}
    </>
  );
}
