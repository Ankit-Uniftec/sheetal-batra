import React, { useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import { PageHead, Pager, Table, num } from "../CeoDashboard/CeoUi";
import { ListTools } from "../CeoDashboard/dashKit";
import { inr } from "../SaDashboard/SaCommon";
import { fmtDate } from "../SaDashboard/saModel";
import { buildPartners } from "../B2b/b2bModel";

const PAGE = 20;
const COLUMNS = [
  { key: "name", label: "Partner", render: (p) => <span className="sa-cell2"><b>{p.name}</b><small>{[p.code, p.location].filter(Boolean).join(" · ")}</small></span> },
  { key: "orders", label: "My Orders", info: "Orders you placed for this partner.", render: (p) => <span className="sa-cell2"><b>{num(p.orders)}</b>{p.waiting > 0 && <small>{p.waiting} awaiting approval</small>}</span> },
  { key: "last", label: "Last Order", hide: true, render: (p) => fmtDate(p.last) },
  { key: "consignment", label: "Consignment", right: true, hide: true, render: (p) => (p.consignment ? inr(p.consignment) : "—") },
  { key: "sales", label: "Sales", right: true, info: "The value of your orders for this partner, without cancelled orders, gifts and consignment.", render: (p) => <b>{inr(p.sales)}</b> },
];

// The partners the executive has placed orders for. Tap one for all its orders.
export default function ExecPartners({ ctx }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const all = useMemo(() => buildPartners(ctx.orders, ctx.partners), [ctx.orders, ctx.partners]);
  const t = q.trim().toLowerCase();
  const list = t ? all.filter((p) => [p.name, p.code, p.location].some((v) => v.toLowerCase().includes(t))) : all;
  const save = () => downloadCsv({
    filename: "b2b_partners",
    headers: ["Partner", "Code", "Location", "Orders", "Awaiting Approval", "Last Order", "Consignment", "Sales"],
    rows: list.map((p) => [p.name, p.code, p.location, p.orders, p.waiting, fmtDate(p.last), Math.round(p.consignment), Math.round(p.sales)]),
  });
  return (
    <div className="ceo-page">
      <PageHead title="Partners" desc="The partners you have placed orders for. Tap one to see all its orders or start a new one." />
      <ListTools search={q} onSearch={(v) => { setQ(v); setPage(1); }} placeholder="Search partner, code or location" onExport={save} exportDisabled={!list.length} />
      <Table columns={COLUMNS} rows={list.slice((page - 1) * PAGE, page * PAGE)} onRow={(p) => ctx.openPartner(p.id)} empty={all.length ? "No partners match." : "No partners yet."} />
      <Pager page={page} pages={Math.ceil(list.length / PAGE)} onChange={setPage} />
    </div>
  );
}
