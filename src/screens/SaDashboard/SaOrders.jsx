import React, { useEffect, useMemo, useState } from "react";
import { Chips, FilterGroup, PageHead, Pager, Seg, Table } from "../CeoDashboard/CeoUi";
import { FilterDrawer, ListTools, PeriodFacet, usePagePeriod } from "../CeoDashboard/dashKit";
import { exportOrders, inr, orderColumns } from "./SaCommon";
import { balanceOf, daysToDelivery, isCancelled, isClosed, isOwn, normStatus, plural, productsOf, statusLabel } from "./saModel";

// ============================================================
// Orders: every order the SA can see, with status tabs, search, filters in a
// side panel, export, and every action in the order's side panel.
// ============================================================

const TABS = [
  { value: "open", label: "Open" },
  { value: "week", label: "Due in 7 Days" },
  { value: "late", label: "Late" },
  { value: "ready", label: "Ready / Dispatched" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];
const SORTS = [
  { value: "new", label: "Newest order first" },
  { value: "due", label: "Delivery date, soonest first" },
  { value: "late", label: "Most late first" },
  { value: "balance", label: "Biggest balance first" },
];
const MONEY = [{ value: "due", label: "Balance due" }, { value: "paid", label: "Paid in full" }];
const KINDS = [{ value: "client", label: "Client orders" }, { value: "stock", label: "Stock orders" }, { value: "alteration", label: "Alterations (in-store)" }];
const WHOSE = [{ value: "mine", label: "My orders" }, { value: "others", label: "Other SAs' orders" }];
const PAGE = 20;

const inTab = (o, tab) => {
  const d = daysToDelivery(o);
  if (tab === "open") return !isClosed(o);
  if (tab === "week") return !isClosed(o) && d != null && d >= 0 && d <= 7;
  if (tab === "late") return !isClosed(o) && d != null && d < 0;
  if (tab === "ready") return ["Ready", "Dispatched"].includes(statusLabel(o));
  if (tab === "delivered") return statusLabel(o) === "Delivered";
  if (tab === "cancelled") return isCancelled(o);
  return true;
};

export default function OrdersPage({ ctx }) {
  const { shown, email, services } = ctx;
  const [tab, setTab] = useState("open");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("new");
  const [money, setMoney] = useState("");
  const [kinds, setKinds] = useState([]);
  const [whose, setWhose] = useState("");
  const [statuses, setStatuses] = useState([]);
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);
  const p = usePagePeriod();

  const statusList = useMemo(() => [...new Set(shown.map(statusLabel))].sort().map((s) => ({ value: s, label: s })), [shown]);

  const scoped = useMemo(() => {
    const t = q.trim().toLowerCase();
    return shown.filter((o) => {
      if (p.range && !p.inPeriod(o.created_at)) return false;
      if (money === "due" && !(balanceOf(o) > 0 && !isCancelled(o))) return false;
      if (money === "paid" && balanceOf(o) > 0) return false;
      if (kinds.length) {
        const k = o.is_stock_order ? "stock" : o.is_alteration ? "alteration" : "client";
        if (!kinds.includes(k)) return false;
      }
      if (whose === "mine" && !isOwn(o, email)) return false;
      if (whose === "others" && isOwn(o, email)) return false;
      if (statuses.length && !statuses.includes(statusLabel(o))) return false;
      if (!t) return true;
      return [o.order_no, o.delivery_name, o.delivery_phone, productsOf(o), o.salesperson].some((v) => String(v || "").toLowerCase().includes(t));
    });
  }, [shown, q, money, kinds, whose, statuses, p.range]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useMemo(() => Object.fromEntries(TABS.map((x) => [x.value, scoped.filter((o) => inTab(o, x.value)).length])), [scoped]);
  const list = useMemo(() => {
    const l = scoped.filter((o) => inTab(o, tab));
    const due = (o) => (o.delivery_date ? new Date(o.delivery_date).getTime() : 8.64e15);
    if (sort === "new") l.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    else if (sort === "due") l.sort((a, b) => due(a) - due(b));
    else if (sort === "late") l.sort((a, b) => (daysToDelivery(a) ?? 1e9) - (daysToDelivery(b) ?? 1e9));
    else l.sort((a, b) => balanceOf(b) - balanceOf(a));
    return l;
  }, [scoped, tab, sort]);
  useEffect(() => { setPage(1); }, [tab, q, sort, money, kinds, whose, statuses, p.range]);

  const filterCount = (money ? 1 : 0) + (kinds.length ? 1 : 0) + (whose ? 1 : 0) + (statuses.length ? 1 : 0) + (p.active ? 1 : 0) + (sort !== "new" ? 1 : 0);
  const clear = () => { setMoney(""); setKinds([]); setWhose(""); setStatuses([]); setSort("new"); p.reset(); };
  const owed = list.filter((o) => !isCancelled(o)).reduce((s, o) => s + balanceOf(o), 0);
  const tabLabel = TABS.find((x) => x.value === tab)?.label;

  return (
    <div className="ceo-page">
      <PageHead title="Orders" desc={services ? "Every store order. Yours can be changed; other SAs' open read-only." : "Every order you have placed. Tap one for its details and actions."} />
      <ListTools search={q} onSearch={setQ} placeholder="Search order no, client, phone or product" filters={filterCount} onFilters={() => setDrawer(true)}
        onExport={() => exportOrders(`orders_${tab}`, list)} exportDisabled={!list.length} />
      <div className="sa-tabs"><Seg options={TABS.map((x) => ({ ...x, count: counts[x.value] }))} value={tab} onChange={setTab} label="Order status" /></div>
      <p className="sa-listnote">
        {plural(list.length, "order")} {tabLabel === "All" ? "in all" : `· ${tabLabel}`}
        {owed > 0 && <> · <b>{inr(owed)}</b> balance due</>}
      </p>
      <Table columns={orderColumns(ctx)} rows={list.slice((page - 1) * PAGE, page * PAGE)} onRow={ctx.openOrder} empty="No orders match. Try another tab or clear the filters." />
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />

      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} onClear={clear} count={list.length} noun="orders">
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={(v) => setSort(v || "new")} /></FilterGroup>
        <PeriodFacet p={p} />
        <FilterGroup label="Payment"><Chips options={MONEY} value={money} onChange={setMoney} /></FilterGroup>
        <FilterGroup label="Type"><Chips options={KINDS} value={kinds} onChange={setKinds} /></FilterGroup>
        {statusList.length > 1 && <FilterGroup label="Status"><Chips options={statusList} value={statuses} onChange={setStatuses} /></FilterGroup>}
        {services && <FilterGroup label="Sold by"><Chips options={WHOSE} value={whose} onChange={setWhose} /></FilterGroup>}
      </FilterDrawer>
    </div>
  );
}

export { normStatus };
