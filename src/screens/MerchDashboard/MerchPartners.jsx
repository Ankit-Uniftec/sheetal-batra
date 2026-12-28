import React, { useEffect, useMemo, useState } from "react";
import useFilterParam from "../../hooks/useFilterParam";
import { Icon, PageHead, Pager, Seg, Tile, num } from "../CeoDashboard/CeoUi";
import { ListTools } from "../CeoDashboard/dashKit";
import { Table } from "../ProductionManager/PmCommon";
import { inr } from "../SaDashboard/SaCommon";
import { fmtDate, plural } from "../SaDashboard/saModel";
import { buildPartners, isConsignment } from "../B2b/b2bModel";
import B2bOrders from "../B2b/B2bOrders";
import { creditOf, owedBy } from "./merchModel";
import { CreditBar, saveCsv } from "./MerchBits";

// ============================================================
// Partners (credit, outstanding, size charts) and Consignment.
// ============================================================

const PAGE = 20;

export function PartnersPage({ ctx }) {
  const { vendors, orders, partners, isStarred } = ctx;
  const [q, setQ] = useFilterParam("q", "");
  const [show, setShow] = useFilterParam("show", "all");
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [q, show]);
  const rows = useMemo(() => {
    const stats = Object.fromEntries(buildPartners(orders, partners).map((p) => [p.id, p]));
    const by = {};
    orders.forEach((o) => { if (o.vendor_id) (by[o.vendor_id] = by[o.vendor_id] || []).push(o); });
    return vendors.map((v) => {
      const s = stats[v.id] || {};
      return { id: v.id, v, name: v.store_brand_name || v.legal_name || "Partner", orders: s.orders || 0, sales: s.sales || 0, last: s.last, owed: owedBy(by[v.id] || []), credit: creditOf(v), star: isStarred(v) };
    }).sort((a, b) => Number(b.star) - Number(a.star) || a.name.localeCompare(b.name));
  }, [vendors, orders, partners, isStarred]);
  const TABS = [
    { value: "all", label: "All", test: () => true }, { value: "star", label: "Starred", test: (r) => r.star },
    { value: "owing", label: "With a Balance", test: (r) => r.owed.outstanding > 0 }, { value: "over", label: "Over Credit", test: (r) => r.credit.limit > 0 && r.credit.left < 0 },
  ];
  const t = q.trim().toLowerCase();
  const found = t ? rows.filter((r) => [r.name, r.v.vendor_code, r.v.location, r.v.gst_number].some((x) => String(x || "").toLowerCase().includes(t))) : rows;
  const current = TABS.find((x) => x.value === show) || TABS[0];
  const list = found.filter(current.test);
  const owing = rows.filter((r) => r.owed.outstanding > 0);
  // Orders of a partner that was switched off, or without a partner, are still owed.
  const others = useMemo(() => owedBy(orders.filter((o) => !ctx.vendorsById[o.vendor_id])), [orders, ctx.vendorsById]);
  const used = rows.reduce((s, r) => s + r.credit.used, 0);
  const limit = rows.reduce((s, r) => s + r.credit.limit, 0);
  const chartName = (v) => ctx.charts.find((c) => c.id === v.size_chart_id)?.name || "House chart";
  const save = () => saveCsv("partners", [
    ["Partner", (r) => r.name], ["Code", (r) => r.v.vendor_code], ["Location", (r) => r.v.location], ["GST Number", (r) => r.v.gst_number], ["Orders", (r) => r.orders], ["Last Order", (r) => fmtDate(r.last)], ["Sales", (r) => Math.round(r.sales)],
    ["Outstanding", (r) => Math.round(r.owed.outstanding)], ["Consignment Due", (r) => Math.round(r.owed.consignmentDue)], ["Credit Limit", (r) => r.credit.limit], ["Credit Used", (r) => Math.round(r.credit.used)], ["Credit Left", (r) => Math.round(r.credit.left)], ["Size Chart", (r) => chartName(r.v)],
  ], list);
  const columns = [
    {
      key: "name", label: "Partner",
      render: (r) => (
        <span className="mer-name">
          <button type="button" className={r.star ? "is-on" : undefined} aria-pressed={r.star} aria-label={`${r.star ? "Unstar" : "Star"} ${r.name}`} title={r.star ? "Starred: shown first" : "Star to show first"} onClick={(e) => { e.stopPropagation(); ctx.toggleStar(r.v); }}>{r.star ? "★" : "☆"}</button>
          <span className="sa-cell2"><b>{r.name}</b><small>{[r.v.vendor_code, r.v.location].filter(Boolean).join(" · ")}</small></span>
        </span>
      ),
    },
    { key: "orders", label: "Orders", hide: true, render: (r) => <span className="sa-cell2"><b>{num(r.orders)}</b><small>{r.last ? `Last ${fmtDate(r.last)}` : "None yet"}</small></span> },
    { key: "credit", label: "Credit", hide: true, info: "How much of the partner's credit limit approved Buyout orders are using.", render: (r) => <CreditBar vendor={r.v} /> },
    { key: "sales", label: "Sales", right: true, hide: true, info: "All sales to this partner, without cancelled orders, gifts and consignment.", render: (r) => inr(r.sales) },
    { key: "owed", label: "Outstanding", right: true, info: "What approved orders still owe after payments and returns. Consignment is left out.", render: (r) => <span className="sa-money"><b>{inr(r.owed.outstanding)}</b><small>{r.owed.due.length ? plural(r.owed.due.length, "order") : "Nothing due"}</small></span> },
  ];
  return (
    <div className="ceo-page">
      <PageHead title="Partners" desc="Every active B2B partner. Tap one for contacts, terms, payments and orders.">
        <button type="button" className="ceo-btn" onClick={() => ctx.openPanel({ type: "charts" })}><Icon name="doc" />Size Charts</button>
        <button type="button" className="ceo-btn is-primary" onClick={() => ctx.openPanel({ type: "partnerForm" })}><Icon name="plus" />Add Partner</button>
      </PageHead>
      <div className="ceo-tiles sa-tiles">
        <Tile label="Partners" icon="products" value={num(rows.length)} note="Active" onClick={() => setShow("all")} info="All active B2B partners." />
        <Tile label="Outstanding" icon="inr" value={inr(owing.reduce((s, r) => s + r.owed.outstanding, 0))} note={plural(owing.length, "partner")} onClick={() => setShow("owing")} info="What approved orders of these partners still owe. Consignment is left out." />
        <Tile label="Credit Used" icon="trend" value={inr(used)} note={limit ? `of ${inr(limit)}` : ""} info="Approved Buyout orders not paid yet, for all partners together, against all their limits." />
        <Tile label="Over Credit" icon="alert" tone={rows.some(TABS[3].test) ? "warn" : undefined} value={num(rows.filter(TABS[3].test).length)} note="Above their limit" onClick={() => setShow("over")} info="Partners using more credit than their limit." />
      </div>
      {others.outstanding > 0 && (
        <button type="button" className="mer-also" onClick={() => ctx.openOrders({ title: "Owed by Partners Not in This List", sub: "The partner is no longer active, or the order has none", orders: others.due })}>
          <Icon name="inr" /><span>Another <b>{inr(others.outstanding)}</b> is owed on {plural(others.due.length, "order")} whose partner is not in this list.</span><Icon name="chevron" />
        </button>
      )}
      <ListTools search={q} onSearch={setQ} placeholder="Search partner, code, location or GST" onExport={save} exportDisabled={!list.length} />
      <div className="sa-tabs"><Seg options={TABS.map((x) => ({ value: x.value, label: x.label, count: found.filter(x.test).length }))} value={current.value} onChange={setShow} label="Which partners" /></div>
      <Table columns={columns} rows={list.slice((page - 1) * PAGE, page * PAGE)} onRow={(r) => ctx.openPartner(r.id)} empty={show === "star" ? "No starred partners. Tap the star beside a partner to show it first." : "No partners match."} />
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
    </div>
  );
}

export function ConsignmentPage({ ctx }) {
  const list = useMemo(() => ctx.orders.filter(isConsignment), [ctx.orders]);
  const owed = useMemo(() => owedBy(list), [list]);
  const [stock, setStock] = useState(null);
  const { loadConsignment } = ctx;
  useEffect(() => { let off = false; loadConsignment().then((s) => { if (!off) setStock(s); }).catch(() => {}); return () => { off = true; }; }, [loadConsignment]);
  const units = (n) => (stock ? num(n) : "–");
  return (
    <div className="ceo-page">
      <PageHead title="Consignment" desc="Goods sent to partners to sell. The partner pays when a piece sells." />
      <div className="ceo-tiles sa-tiles">
        <Tile label="To Collect" icon="inr" value={inr(owed.consignmentDue)} note={plural(owed.consignment.length, "order")} onClick={() => ctx.openOrders({ title: "Consignment Orders to Collect", orders: owed.consignment })} info="What approved consignment orders still owe after payments and returns." />
        <Tile label="Units Sent" icon="transfer" value={units(stock?.sent)} info="Pieces sent to partners, from the consignment stock records." />
        <Tile label="Units Sold" icon="sale" value={units(stock?.sold)} note={stock?.sent ? `${Math.round((stock.sold / stock.sent) * 100)}% of sent` : ""} info="Pieces the partners have sold." />
        <Tile label="Units With Partners" icon="stock" value={units(stock?.remaining)} note={stock?.lost ? `${num(stock.lost)} lost` : ""} info="Pieces not sold yet." />
      </div>
      <B2bOrders orders={list} partners={ctx.partners} title="consignment" onOpen={ctx.openOrder} oneType empty="No consignment orders yet." />
    </div>
  );
}
