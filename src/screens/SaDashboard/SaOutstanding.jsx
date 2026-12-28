import React, { useEffect, useMemo, useState } from "react";
import { AGE_BUCKETS, buildOutstanding, matchesOutstandingSearch } from "../../utils/outstandingAnalytics";
import { Chips, FilterGroup, Insight, PageHead, Pager, Table, Tile } from "../CeoDashboard/CeoUi";
import { FilterDrawer, ListTools } from "../CeoDashboard/dashKit";
import { ClientName, exportOrders, inr, OrderCell } from "./SaCommon";
import { fmtDate, isOwn, plural } from "./saModel";

// ============================================================
// Outstanding: balances the SA's clients still owe, by age past the delivery
// date. Same rule as the Store Manager / COO / CEO screens.
// ============================================================

const SORTS = [
  { value: "old", label: "Oldest first" },
  { value: "big", label: "Biggest balance first" },
  { value: "new", label: "Newest order first" },
];
const TONE = { not_due: undefined, d0_30: undefined, d31_60: "warn", d60: "warn" };
const PAGE = 20;

export default function OutstandingPage({ ctx }) {
  const { orders, services, email } = ctx;
  const [q, setQ] = useState("");
  const [age, setAge] = useState("");
  const [sort, setSort] = useState("old");
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);

  const base = useMemo(() => buildOutstanding(orders.filter((o) => !services || isOwn(o, email))), [orders, services, email]);
  const searched = useMemo(() => base.rows.filter((r) => matchesOutstandingSearch(r, q)), [base, q]);
  const list = useMemo(() => {
    const l = searched.filter((r) => !age || r.bucket === age);
    if (sort === "big") l.sort((a, b) => b.balance - a.balance);
    else if (sort === "new") l.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return l;
  }, [searched, age, sort]);
  useEffect(() => { setPage(1); }, [q, age, sort]);

  const old60 = base.buckets.find((b) => b.key === "d60");
  const columns = [
    { key: "order", label: "Order", render: (r) => <OrderCell o={r.order} /> },
    { key: "client", label: "Client", render: (r) => <ClientName ctx={ctx} order={r.order} fallback={r.customer || "—"} />, hide: true },
    { key: "due", label: "Delivery Date", render: (r) => (r.deliveryDate ? fmtDate(r.deliveryDate) : "—"), hide: true },
    {
      key: "age", label: "Age",
      render: (r) => (r.days == null || r.days < 0
        ? <i className="sa-pill is-waiting">Not yet due</i>
        : <i className={`sa-pill ${r.days > 60 ? "is-problem" : r.days > 30 ? "is-vendor" : "is-progress"}`}>{plural(r.days, "day")} past</i>),
    },
    { key: "total", label: "Order Value", right: true, render: (r) => inr(r.total), hide: true },
    { key: "balance", label: "Balance Due", right: true, render: (r) => <b className="sa-due-amt">{inr(r.balance)}</b> },
  ];

  return (
    <div className="ceo-page">
      <PageHead title="Outstanding" desc="Balances your clients still owe, by how long it is since the delivery date. Collect before or at delivery." />
      <div className="ceo-tiles sa-tiles">
        <Tile label="Total Due" icon="inr" tone={base.total ? "warn" : undefined} value={inr(base.total)} note={plural(base.count, "order")}
          info="Balance still due on your client orders. B2B, website, Comms, stock, alterations and cancelled / returned / refunded orders are not counted."
          onClick={() => setAge("")} />
        {AGE_BUCKETS.map((b) => {
          const s = base.buckets.find((x) => x.key === b.key);
          return (
            <Tile key={b.key} label={b.label} icon={b.key === "not_due" ? "calendar" : "alert"} tone={s.value ? TONE[b.key] : undefined}
              value={inr(s.value)} note={plural(s.count, "order")}
              info={b.key === "not_due" ? "Orders whose delivery date has not come yet." : `Orders ${b.label} past their delivery date.`}
              onClick={() => setAge(age === b.key ? "" : b.key)} />
          );
        })}
      </div>
      {old60?.value > 0 && (
        <Insight>
          <b>{inr(old60.value)}</b> is more than 60 days past delivery. Some of it may have been collected but not recorded: check with the client, then record the payment from the order.
        </Insight>
      )}
      <ListTools search={q} onSearch={setQ} placeholder="Search order no, client or status" filters={(age ? 1 : 0) + (sort !== "old" ? 1 : 0)} onFilters={() => setDrawer(true)}
        onExport={() => exportOrders("outstanding", list.map((r) => r.order))} exportDisabled={!list.length} />
      <p className="sa-listnote">{plural(list.length, "order")} · <b>{inr(list.reduce((s, r) => s + r.balance, 0))}</b> due{age ? ` · ${AGE_BUCKETS.find((b) => b.key === age)?.label}` : ""}</p>
      <Table columns={columns} rows={list.slice((page - 1) * PAGE, page * PAGE)} onRow={(r) => ctx.openOrder(r.order)} empty="Nothing outstanding. Every client is paid up." />
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} onClear={() => { setAge(""); setSort("old"); }} count={list.length} noun="orders">
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={(v) => setSort(v || "old")} /></FilterGroup>
        <FilterGroup label="Age"><Chips options={AGE_BUCKETS.map((b) => ({ value: b.key, label: b.label }))} value={age} onChange={setAge} /></FilterGroup>
      </FilterDrawer>
    </div>
  );
}
