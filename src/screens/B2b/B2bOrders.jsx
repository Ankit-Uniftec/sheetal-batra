import React, { useEffect, useMemo, useState } from "react";
import useFilterParam, { useClearFilterParams } from "../../hooks/useFilterParam";
import { uniqueMerchandiserNames, isSameMerchandiser } from "../../utils/merchandiserName";
import { Chips, FilterGroup, Pager, Seg, Select, Table } from "../CeoDashboard/CeoUi";
import { FilterDrawer, ListTools, PeriodFacet, usePagePeriod } from "../CeoDashboard/dashKit";
import { inr } from "../SaDashboard/SaCommon";
import { isClosed, plural } from "../SaDashboard/saModel";
import { b2bColumns, exportB2bOrders } from "./B2bBits";
import { approvalOf, awaitsApproval, b2bState, isB2bConsignment, isB2bSale, isRejected, matchesSearch, sumOf, typeOf } from "./b2bModel";

// ============================================================
// The B2B order list: status tabs, search, filters in a side panel, export and
// pages. The executive's own orders, every B2B order and one partner's orders
// are all this list. The tab, search, type and merchandiser stay in the
// address, so Back and Refresh keep them.
// ============================================================

const TABS = [
  { value: "all", label: "All", test: () => true },
  { value: "pending", label: "Awaiting Approval", test: awaitsApproval },
  { value: "rejected", label: "Rejected", test: isRejected },
  { value: "approved", label: "In Progress", test: (o) => approvalOf(o) === "approved" && !isClosed(o) },
  { value: "delivered", label: "Delivered", test: (o) => b2bState(o) === "Delivered" },
  { value: "cancelled", label: "Cancelled", test: (o) => b2bState(o) === "Cancelled" },
];
const TYPES = ["Buyout", "Consignment", "Client Order", "Partner Gifting", "Stock"].map((v) => ({ value: v.toLowerCase(), label: v }));
const FLAGS = [{ value: "urgent", label: "Urgent" }, { value: "credit", label: "Over the credit limit" }];
const PAGE = 20;

export default function B2bOrders({ orders, partners, title, onOpen, forProduction, hidePartner, empty }) {
  const [tab, setTab] = useFilterParam("status", "all");
  const [type, setType] = useFilterParam("type", "all");
  const [merch, setMerch] = useFilterParam("merch", "all");
  const [q, setQ] = useFilterParam("q", "");
  const clearParams = useClearFilterParams(["type", "merch"]);
  const [flags, setFlags] = useState([]);
  const [drawer, setDrawer] = useState(false);
  const [page, setPage] = useState(1);
  const p = usePagePeriod();
  const merchandisers = useMemo(() => uniqueMerchandiserNames(orders), [orders]);

  const scoped = useMemo(() => orders.filter((o) => {
    if (type !== "all" && typeOf(o).toLowerCase() !== type.toLowerCase()) return false;
    if (merch !== "all" && !isSameMerchandiser(o.merchandiser_name, merch)) return false;
    if (flags.includes("urgent") && o.order_flag !== "Urgent") return false;
    if (flags.includes("credit") && !o.credit_exceeded) return false;
    if (p.range && !p.inPeriod(o.created_at)) return false;
    return matchesSearch(o, q, partners[o.vendor_id]);
  }), [orders, partners, type, merch, flags, q, p.range]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => TABS.map((t) => ({ value: t.value, label: t.label, count: scoped.filter(t.test).length })), [scoped]);
  const current = TABS.find((t) => t.value === tab) || TABS[0];
  const list = useMemo(() => scoped.filter(current.test), [scoped, current]);
  useEffect(() => { setPage(1); }, [tab, type, merch, flags, q, p.range]);

  const on = (type !== "all" ? 1 : 0) + (merch !== "all" ? 1 : 0) + flags.length + (p.active ? 1 : 0);
  const clear = () => { clearParams(); setFlags([]); p.reset(); };
  const sales = sumOf(list.filter(isB2bSale));
  const consigned = sumOf(list.filter(isB2bConsignment));
  const look = { partners, forProduction, hidePartner };

  return (
    <>
      <ListTools
        search={q} onSearch={setQ} placeholder={hidePartner ? "Search order no, PO or product" : "Search order no, PO, partner or product"}
        filters={on} onFilters={() => setDrawer(true)} onExport={() => exportB2bOrders(`${title}_${current.label}`, list, look)} exportDisabled={!list.length}
      />
      <div className="sa-tabs"><Seg options={counts} value={current.value} onChange={setTab} label="Order status" /></div>
      <p className="sa-listnote">
        {plural(list.length, "order")}
        {!forProduction && sales > 0 && <> · Sales <b>{inr(sales)}</b></>}
        {!forProduction && consigned > 0 && <> · Consignment <b>{inr(consigned)}</b></>}
      </p>
      <Table columns={b2bColumns(look)} rows={list.slice((page - 1) * PAGE, page * PAGE)} onRow={onOpen} empty={orders.length ? "No orders match. Try another tab or clear the filters." : empty || "No orders yet."} />
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />

      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} onClear={clear} count={list.length} noun="orders">
        <PeriodFacet p={p} />
        <FilterGroup label="Order type"><Chips options={TYPES} value={type.toLowerCase()} onChange={(v) => setType(v || "all")} /></FilterGroup>
        {merchandisers.length > 1 && (
          <FilterGroup label="Merchandiser">
            <Select
              value={merch} onChange={(v) => setMerch(v || "all")} label="Merchandiser"
              options={[{ value: "all", label: "All merchandisers" }, ...merchandisers.map((m) => ({ value: m, label: m }))]}
            />
          </FilterGroup>
        )}
        <FilterGroup label="Only show"><Chips options={forProduction ? FLAGS.slice(0, 1) : FLAGS} value={flags} onChange={setFlags} /></FilterGroup>
      </FilterDrawer>
    </>
  );
}

/** A short list of orders inside a side panel: search, export, table, pages. */
export function B2bShortList({ orders, partners, title, onOpen }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const list = orders.filter((o) => matchesSearch(o, q, partners[o.vendor_id]));
  return (
    <>
      <ListTools
        search={q} onSearch={(v) => { setQ(v); setPage(1); }} placeholder="Search order no, PO, partner or product"
        onExport={() => exportB2bOrders(title, list, { partners })} exportDisabled={!list.length}
      />
      <Table columns={b2bColumns({ partners })} rows={list.slice((page - 1) * 12, page * 12)} onRow={onOpen} empty="No orders here." />
      <Pager page={page} pages={Math.ceil(list.length / 12)} onChange={setPage} />
    </>
  );
}
