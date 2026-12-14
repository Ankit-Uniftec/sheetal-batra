import React, { useEffect, useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import ClientCircleButton from "../../components/CollectorsCircle/ClientCircleButton";
import { fetchClientTiers } from "../../utils/clientTier";
import { Chips, FilterGroup, PageHead, Pager, Table } from "../CeoDashboard/CeoUi";
import { FilterDrawer, ListTools } from "../CeoDashboard/dashKit";
import { inr } from "./SaCommon";
import { fmtDate, plural } from "./saModel";

// ============================================================
// Clients: the SA's client book, with spend, balance and last visit.
// ============================================================

const SORTS = [
  { value: "recent", label: "Most recent order first" },
  { value: "spend", label: "Highest spend first" },
  { value: "balance", label: "Biggest balance first" },
  { value: "orders", label: "Most orders first" },
  { value: "name", label: "Name, A to Z" },
];
const SHOW = [
  { value: "due", label: "Has a balance due" },
  { value: "repeat", label: "Repeat clients (2+ orders)" },
  { value: "quiet", label: "No order in 6 months" },
  { value: "draft", label: "Draft only (no order yet)" },
];
const PAGE = 20;
const SIX_MONTHS = 182 * 86400000;

export default function ClientsPage({ ctx }) {
  const { clients } = ctx;
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("recent");
  const [show, setShow] = useState([]);
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);
  const [tiers, setTiers] = useState({}); // Collectors Circle tier per client account

  useEffect(() => {
    let alive = true;
    fetchClientTiers(clients.map((c) => c.user_id))
      .then((t) => { if (alive) setTiers(t); })
      .catch(() => { /* no tier shown */ });
    return () => { alive = false; };
  }, [clients]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const l = clients.filter((c) => {
      if (show.includes("due") && !(c.balance > 0)) return false;
      if (show.includes("repeat") && c.orders.length < 2) return false;
      if (show.includes("quiet") && !(c.last && Date.now() - new Date(c.last).getTime() > SIX_MONTHS)) return false;
      if (show.includes("draft") && !c.draftOnly) return false;
      return !t || [c.name, c.phone, c.email].some((v) => String(v || "").toLowerCase().includes(t));
    });
    const by = {
      recent: (a, b) => new Date(b.last || 0) - new Date(a.last || 0),
      spend: (a, b) => b.spend - a.spend,
      balance: (a, b) => b.balance - a.balance,
      orders: (a, b) => b.orders.length - a.orders.length,
      name: (a, b) => String(a.name).localeCompare(String(b.name)),
    };
    return l.sort(by[sort]);
  }, [clients, q, sort, show]);
  useEffect(() => { setPage(1); }, [q, sort, show]);

  const columns = [
    { key: "name", label: "Client", render: (c) => <span className="sa-cell2"><b>{c.name || "—"}</b><small>{c.phone}</small><small className="sa-sm-only">{c.draftOnly ? "Draft only" : plural(c.orders.length, "order")}</small></span> },
    {
      key: "tier", label: "Tier", hide: true,
      // The badge opens its own window, so its clicks must not open the row too.
      render: (c) => (tiers[c.user_id]
        ? <span role="presentation" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><ClientCircleButton profileId={c.user_id} tier={tiers[c.user_id]} /></span>
        : <span className="pm-muted">—</span>),
    },
    { key: "orders", label: "Orders", render: (c) => (c.draftOnly ? <i className="sa-pill is-waiting">Draft only</i> : c.orders.length), hide: true },
    { key: "spend", label: "Spend", right: true, render: (c) => inr(c.spend) },
    { key: "balance", label: "Balance Due", right: true, render: (c) => (c.balance > 0 ? <b className="sa-due-amt">{inr(c.balance)}</b> : <span className="pm-muted">—</span>) },
    { key: "last", label: "Last Order", render: (c) => (c.last ? fmtDate(c.last) : "—"), hide: true },
  ];
  const exportCsv = () => downloadCsv({
    filename: "sa_clients",
    headers: ["Client", "Phone", "Email", "Tier", "Orders", "Spend", "Balance Due", "Last Order"],
    rows: list.map((c) => [c.name, c.phone, c.email, tiers[c.user_id]?.tierName || "", c.orders.length, Math.round(c.spend), Math.round(c.balance), fmtDate(c.last)]),
  });
  const filterCount = show.length + (sort !== "recent" ? 1 : 0);

  return (
    <div className="ceo-page">
      <PageHead title="Clients" desc={`${plural(clients.length, "client")} in your client book. Tap one for their orders, spend and balance.`} />
      <ListTools search={q} onSearch={setQ} placeholder="Search name, phone or email" filters={filterCount} onFilters={() => setDrawer(true)} onExport={exportCsv} exportDisabled={!list.length} />
      <Table columns={columns} rows={list.slice((page - 1) * PAGE, page * PAGE)} rowKey={(c) => c.user_id} onRow={ctx.openClient} empty="No clients match." />
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} onClear={() => { setShow([]); setSort("recent"); }} count={list.length} noun="clients">
        <FilterGroup label="Sort by"><Chips options={SORTS} value={sort} onChange={(v) => setSort(v || "recent")} /></FilterGroup>
        <FilterGroup label="Show only"><Chips options={SHOW} value={show} onChange={setShow} /></FilterGroup>
      </FilterDrawer>
    </div>
  );
}
