import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { summarisePostDispatch, postDispatchLabel } from "../../utils/postDispatch";
import { Card, Donut, Icon, PageHead, Pager, RankBars, Tile, num } from "../CeoDashboard/CeoUi";
import { CsvButton } from "../CeoDashboard/dashKit";
import { Loading, Table } from "../ProductionManager/PmCommon";
import { inr } from "../SaDashboard/SaCommon";
import { fmtDate, orderAmount, plural } from "../SaDashboard/saModel";
import { byCollection, byColour, byOrderType, daysLate, isBusiness, isLive, lateDeliveries, partnerGrowth } from "./merchModel";
import { saveCsv } from "./MerchBits";

// ============================================================
// Analytics: how partners order, which types, colours and collections sell,
// how deliveries keep their date, and what comes back after dispatch. All of
// it uses the dates chosen at the top, except what is late right now.
// ============================================================

function Paged({ rows, size = 8, ...rest }) {
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [rows]);
  return <><Table rows={rows.slice((page - 1) * size, page * size)} {...rest} /><Pager page={page} pages={Math.ceil(rows.length / size)} onChange={setPage} /></>;
}
const Save = ({ onClick, disabled }) => <div className="mer-end"><CsvButton onClick={onClick} disabled={disabled} /></div>;
// Shades of the brand gold, dark to light, so each type reads apart.
const GOLDS = ["#7d5d10", "#b8922e", "#54442c", "#d8bc72", "#94783a"];
const growthText = (g) => (g == null ? "New" : `${g > 0 ? "+" : ""}${Math.round(g)}%`);

export default function MerchInsights({ ctx }) {
  const { orders, partners, pieces, period, openOrders, openPartner } = ctx;
  const nameOf = (id) => { const p = partners[id]; return p ? `${p.store_brand_name || "Partner"}${p.vendor_code ? ` (${p.vendor_code})` : ""}` : "No partner"; };

  const [collectionsOf, setCollectionsOf] = useState(null);
  useEffect(() => {
    let off = false;
    Promise.all([
      supabase.from("stock_room_collection").select("id, name"),
      fetchAllRows("stock_room_product_collection", (q) => q.select("product_id, collection_id").order("product_id").order("collection_id")),
    ]).then(([names, links]) => {
      const name = Object.fromEntries((names.data || []).map((c) => [c.id, c.name]));
      const m = {};
      (links.data || []).forEach((l) => { if (name[l.collection_id]) (m[l.product_id] = m[l.product_id] || []).push(name[l.collection_id]); });
      if (!off) setCollectionsOf(m);
    }).catch(() => { if (!off) setCollectionsOf({}); });
    return () => { off = true; };
  }, []);

  const placed = useMemo(() => orders.filter((o) => period.inP(o.created_at) && isLive(o)), [orders, period]);
  const made = useMemo(() => placed.filter((o) => !o.is_stock_order), [placed]);
  const types = useMemo(() => byOrderType(placed), [placed]);
  const value = types.reduce((s, t) => s + t.value, 0);
  const colours = useMemo(() => byColour(made), [made]);
  const collections = useMemo(() => (collectionsOf ? byCollection(made, collectionsOf) : []), [made, collectionsOf]);
  const growth = useMemo(() => partnerGrowth(orders, period), [orders, period]);
  const running = useMemo(() => {
    const m = new Map();
    orders.forEach((o) => {
      const days = daysLate(o, pieces[o.id]);
      if (!days) return;
      const r = m.get(o.vendor_id) || { id: o.vendor_id || "none", value: 0, most: 0, list: [] };
      r.value += orderAmount(o); r.most = Math.max(r.most, days); r.list.push(o);
      m.set(o.vendor_id, r);
    });
    return [...m.values()].sort((a, b) => b.list.length - a.list.length || b.most - a.most);
  }, [orders, pieces]);
  const late = useMemo(() => lateDeliveries(orders, period.inP), [orders, period]);
  const finished = late.rows.reduce((s, r) => s + r.done, 0);
  const lateCount = late.rows.reduce((s, r) => s + r.late, 0);
  const after = useMemo(() => summarisePostDispatch(ctx.actions.filter((a) => period.inP(a.created_at)), ctx.byId, partners), [ctx.actions, ctx.byId, partners, period]);
  const afterOrders = (key, v) => openOrders({ title: `Post Dispatch, ${v}`, sub: period.label, orders: [...new Set(after.rows.filter((r) => r[key] === v).map((r) => r.order_id))].map((id) => ctx.byId[id]).filter(Boolean) });

  return (
    <div className="ceo-page">
      <PageHead title="Analytics" desc={`Orders placed, delivered or returned in: ${period.label}. Change the dates at the top.`} />
      <div className="ceo-tiles sa-tiles">
        <Tile label="Order Value" icon="inr" value={inr(value)} note={plural(placed.length, "order")} onClick={() => openOrders({ title: "Orders", sub: period.label, orders: placed })} info="Every B2B order placed in these dates, consignment included, without cancelled or rejected orders. Stock orders and gifts count as orders but have no value." />
        <Tile label="Partners Ordering" icon="products" value={num(growth.filter((r) => r.orders).length)} note={period.label} onClick={() => openOrders({ title: "Orders of These Partners", sub: period.label, orders: placed.filter((o) => o.vendor_id && isBusiness(o)) })} info="Partners with at least one order in these dates." />
        <Tile label="Late Now" icon="alert" tone={running.length ? "warn" : undefined} value={num(running.reduce((s, r) => s + r.list.length, 0))} note={plural(running.length, "partner")} onClick={() => openOrders({ title: "Late Now", sub: "Approved and still in production", orders: running.flatMap((r) => r.list) })} info="Approved orders past their delivery date and still in production, whatever dates are chosen." />
        <Tile label="Delivered on Time" icon="calendar" value={finished ? `${Math.round(((finished - lateCount) / finished) * 100)}%` : "–"} note={finished ? `${finished - lateCount} of ${finished}` : "None finished"} onClick={lateCount ? () => openOrders({ title: "Delivered Late", sub: period.label, orders: late.rows.flatMap((r) => r.list) }) : undefined} info="Orders finished in these dates on or before their delivery date." />
        <Tile label="Post Dispatch" icon="receive" value={num(after.count)} note={plural(after.orders, "order")} onClick={after.count ? () => openOrders({ title: "Post Dispatch", sub: period.label, orders: [...new Set(after.rows.map((r) => r.order_id))].map((id) => ctx.byId[id]).filter(Boolean) }) : undefined} info="Exchanges, returns and alterations recorded in these dates after dispatch." />
      </div>

      <div className="ceo-grid">
        <Card span={5} md={12} title="Orders by Type" sub={period.label} info="Value of each order type. Tap a type to see its orders.">
          <Donut data={types} colorOf={(d) => GOLDS[types.indexOf(d) % GOLDS.length]} center={inr(value)} sub={plural(placed.length, "order")} onPick={(d) => openOrders({ title: d.name, sub: period.label, orders: d.list })} />
          <div className="mer-legend">{types.map((t, i) => <button key={t.name} type="button" onClick={() => openOrders({ title: t.name, sub: period.label, orders: t.list })}><span><i style={{ background: GOLDS[i % GOLDS.length] }} />{t.name}</span><small>{plural(t.orders, "order")}</small><b>{inr(t.value)}</b></button>)}</div>
        </Card>
        <Card span={7} md={12} title="Partner Growth" sub={`${period.label} against the ${plural(period.days, "day")} before`} info="Order value of each partner, consignment included, compared with the same number of days before.">
          <Save onClick={() => saveCsv("partner_growth", [["Partner", (r) => nameOf(r.id)], ["Orders", (r) => r.orders], ["Value", (r) => Math.round(r.value)], ["Orders Before", (r) => r.ordersBefore], ["Value Before", (r) => Math.round(r.before)], ["Growth", (r) => growthText(r.growth)]], growth)} disabled={!growth.length} />
          <Paged
            rows={growth} onRow={(r) => openPartner(r.id)} empty="No orders in these dates or the ones before."
            columns={[
              { key: "name", label: "Partner", render: (r) => <span className="sa-cell2"><b>{partners[r.id]?.store_brand_name || "Partner"}</b><small>{[partners[r.id]?.vendor_code, plural(r.orders, "order")].filter(Boolean).join(" · ")}</small></span> },
              { key: "before", label: "Before", right: true, hide: true, render: (r) => inr(r.before) },
              { key: "now", label: "Now", right: true, render: (r) => <b>{inr(r.value)}</b> },
              { key: "growth", label: "Growth", right: true, flow: "one", render: (r) => <i className={`sa-pill is-${r.growth == null ? "waiting" : r.growth < 0 ? "problem" : "progress"}`}>{growthText(r.growth)}</i> },
            ]}
          />
        </Card>

        <Card span={6} md={12} title="Best Colours" sub="By pieces" info="Colours on tops, bottoms, dupattas and extras of the orders placed in these dates. A colour counts once for each product.">
          <Save onClick={() => saveCsv("colours", [["Colour", (r) => r.name], ["Pieces", (r) => r.pieces], ["Value", (r) => Math.round(r.value)]], colours)} disabled={!colours.length} />
          <RankBars rows={colours} valueKey="pieces" format={(v) => plural(v, "piece")} limit={8} sub={(r) => inr(r.value)} swatchOf={(r) => r.hex} />
        </Card>
        <Card span={6} md={12} title="Collections" sub="By value" info="An order's value is shared over its products by price. A product in two collections counts in both.">
          {!collectionsOf ? <Loading text="Loading the collections" /> : (
            <>
              <Save onClick={() => saveCsv("collections", [["Collection", (r) => r.name], ["Orders", (r) => r.orders], ["Pieces", (r) => r.pieces], ["Value", (r) => Math.round(r.value)]], collections)} disabled={!collections.length} />
              <RankBars rows={collections} valueKey="value" format={inr} limit={8} sub={(r) => `${plural(r.pieces, "piece")} · ${plural(r.orders, "order")}`} onRow={(r) => openOrders({ title: r.name, sub: period.label, orders: r.list })} />
            </>
          )}
        </Card>

        <Card span={6} md={12} title="Late Now, by Partner" sub="Whatever dates are chosen" info="Approved orders past their delivery date and still in production. Tap a partner to see them.">
          <Save onClick={() => saveCsv("late_now", [["Partner", (r) => nameOf(r.o.vendor_id)], ["Order No", (r) => r.o.order_no], ["Delivery Date", (r) => fmtDate(r.o.delivery_date)], ["Days Late", (r) => r.days], ["Value", (r) => Math.round(orderAmount(r.o))]], running.flatMap((r) => r.list.map((o) => ({ o, days: daysLate(o, pieces[o.id]) }))))} disabled={!running.length} />
          <Paged
            rows={running} onRow={(r) => openOrders({ title: `Late, ${nameOf(r.id)}`, orders: r.list })} empty="No order is late."
            columns={[
              { key: "name", label: "Partner", render: (r) => <b>{nameOf(r.id)}</b> },
              { key: "n", label: "Orders", right: true, render: (r) => num(r.list.length) },
              { key: "most", label: "Longest", right: true, flow: "one", render: (r) => plural(r.most, "day") },
              { key: "value", label: "Value", right: true, hide: true, render: (r) => inr(r.value) },
            ]}
          />
        </Card>
        <Card span={6} md={12} title="Delivered Late" sub={period.label} info="Orders finished in these dates after their delivery date. Tap a partner to see the late ones.">
          <Save onClick={() => saveCsv("delivered_late", [["Partner", (r) => nameOf(r.id)], ["Finished", (r) => r.done], ["Late", (r) => r.late], ["Average Days Late", (r) => (r.late ? (r.days / r.late).toFixed(1) : 0)]], late.rows)} disabled={!late.rows.length} />
          <Paged
            rows={late.rows} rowKey={(r) => r.id || "none"} onRow={(r) => r.list.length && openOrders({ title: `Delivered Late, ${nameOf(r.id)}`, sub: period.label, orders: r.list })} empty="No orders were finished in these dates."
            columns={[
              { key: "name", label: "Partner", render: (r) => <b>{nameOf(r.id)}</b> },
              { key: "late", label: "Late", right: true, flow: "one", render: (r) => `${r.late} of ${r.done}` },
              { key: "days", label: "Average", right: true, flow: "one", render: (r) => (r.late ? `${(r.days / r.late).toFixed(1)} days` : "On time") },
            ]}
          />
          {late.noDate > 0 && <p className="mer-hint">{plural(late.noDate, "finished order")} {late.noDate === 1 ? "has" : "have"} no finish date saved, so {late.noDate === 1 ? "it is" : "they are"} not counted here.</p>}
        </Card>

        <Card span={12} md={12} title="After Dispatch" sub={`${period.label} · ${plural(after.count, "record")}`} info="Exchanges, returns and alterations partners asked for after dispatch.">
          {!after.count ? <div className="sa-allclear"><Icon name="sale" /><span>Nothing was recorded after dispatch in these dates.</span></div> : (
            <>
              <Save onClick={() => saveCsv("post_dispatch", [["Date", (r) => fmtDate(r.created_at)], ["Order No", (r) => r.order_no], ["PO Number", (r) => r.po], ["Partner", (r) => r.partner], ["Merchandiser", (r) => r.merchandiser], ["Action", (r) => postDispatchLabel(r.action_type)], ["QC Failure", (r) => r.note], ["Returned Value", (r) => r.returned_amount], ["Order Value", (r) => Math.round(r.value)], ["Files", (r) => (r.files || []).length], ["Recorded By", (r) => r.created_by]], after.rows)} />
              <div className="mer-three">
                <div><p className="pm-dsection">By action</p><RankBars rows={after.byType.filter((g) => g.count).map((g) => ({ ...g, name: g.key }))} valueKey="count" format={num} sub={(r) => `${inr(r.value)} of orders`} onRow={(r) => afterOrders("action_type", r.key.toLowerCase())} /></div>
                <div><p className="pm-dsection">By partner</p><RankBars rows={after.byPartner.map((g) => ({ ...g, name: g.key }))} valueKey="count" format={num} limit={6} sub={(r) => `${inr(r.value)} of orders`} onRow={(r) => afterOrders("partner", r.key)} /></div>
                <div><p className="pm-dsection">By merchandiser</p><RankBars rows={after.byMerchandiser.map((g) => ({ ...g, name: g.key }))} valueKey="count" format={num} limit={6} sub={(r) => `${inr(r.value)} of orders`} onRow={(r) => afterOrders("merchandiser", r.key)} /></div>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
