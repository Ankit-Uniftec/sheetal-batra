import React, { useState } from "react";
import { shortInr } from "../CeoDashboard/ceoInsights";
import { Card, Columns, CsvButton, Delta, Donut, Empty, Insight, PageHead, Pager, RankBars, SearchBox, Table, Thumb, Tile, TrendChart, fullInr, num } from "../CeoDashboard/CeoUi";
import { WEBSITE, channelRows, cityRows, codeRows, orderRows, productRows, salesOnKey, trendRows } from "./marketingModel";

const PAGE = 20;
const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;

function ChannelTiles({ m, ctx }) {
  return (
    <div className="ceo-tiles">
      {m.channels.filter((c) => c.name !== WEBSITE && !c.name.startsWith("Private")).map((c) => (
        <Tile key={c.name} icon={c.name === "B2B" ? "transfer" : "warehouse"} label={c.name === "B2B" ? "Total B2B Sales" : c.name} value={shortInr(c.revenue)} title={fullInr(c.revenue)} delta={c.growth}
          note={`${plural(c.orders, "order")} · ${c.share.toFixed(0)}% of sales`} onClick={() => ctx.open(orderRows(c.sales, { title: c.name === "B2B" ? "Total B2B Sales" : c.name, sub: ctx.periodName, name: c.name }))} />
      ))}
    </div>
  );
}

const ProductTable = ({ rows, sales, ctx, short = false }) => (
  <Table
    rowKey={(r) => r.key} rows={rows} empty="No products sold in this period." onRow={(r) => ctx.open(productRows(rows, sales).layerOf(r))}
    columns={[
      { key: "name", label: "Design", render: (r) => <span className="mk-design"><Thumb src={r.image} alt="" /><b>{r.name}</b></span> },
      { key: "qty", label: "Pieces", right: true, render: (r) => num(r.qty) },
      { key: "revenue", label: "Sales", right: true, render: (r) => <span title={fullInr(r.revenue)}>{shortInr(r.revenue)}</span> },
      { key: "orders", label: "Orders", right: true, hide: true, render: (r) => num(r.orders) },
      { key: "share", label: "Share of Sales", right: true, hide: true, tab: true, render: (r) => `${r.share.toFixed(1)}%` },
      { key: "channel", label: "Sells Most In", hide: true, tab: true },
      { key: "growth", label: "Change vs Previous", right: true, hide: true, render: (r) => (r.growth == null ? "–" : <Delta value={r.growth} />) },
    ].filter((c) => !short || !["share", "channel"].includes(c.key))}
  />
);

/** Top 10 with pictures, pieces or value first. */
function ProductRank({ rows, by, sales, ctx }) {
  if (!rows.length) return <Empty text="No products sold in this period." />;
  return (
    <div className="mk-top">
      {rows.slice(0, 6).map((r, i) => (
        <button key={r.key} type="button" onClick={() => ctx.open(productRows(rows, sales).layerOf(r))}>
          <i>{i + 1}</i><Thumb src={r.image} alt="" />
          <span><b title={r.name}>{r.name}</b><small>{by === "qty" ? shortInr(r.revenue) : plural(r.qty, "piece")} · {plural(r.orders, "order")}</small></span>
          <em>{by === "qty" ? plural(r.qty, "piece") : shortInr(r.revenue)}</em>
        </button>
      ))}
    </div>
  );
}

const SalesTrend = ({ title, data, sales, ctx, span = 12 }) => (
  <Card span={span} title={title} sub="The dashed line is the period before. Click a point to see its orders." details={() => trendRows(data, sales, { title, sub: ctx.periodName, name: title })}>
    <TrendChart data={data} height={270} onPick={(d) => d?.key && ctx.open(orderRows(salesOnKey(sales, d.key), { title: d.label, sub: title }))} />
  </Card>
);

export function OverviewPage({ m, ctx }) {
  const web = m.website;
  return (
    <div className="ceo-page">
      <PageHead title="Sales and Marketing Overview" desc="Everything sold, what sells best, and how the website is doing." />
      <Insight>{m.findings.join(" ")}</Insight>
      <div className="ceo-tiles">
        <Tile icon="inr" label="Total Sales" value={shortInr(m.head.revenue)} title={fullInr(m.head.revenue)} delta={m.head.growth} note={ctx.periodName} onClick={() => ctx.go("sales")} />
        <Tile icon="orders" label="Number of Orders" value={num(m.head.orders)} delta={m.head.ordersGrowth} note={`${plural(m.head.pieces, "piece")} sold`} onClick={() => ctx.open(orderRows(m.sales, { title: "All Orders", sub: ctx.periodName }))} />
        <Tile icon="sale" label="Average Order Value" value={shortInr(m.head.aov)} title={fullInr(m.head.aov)} delta={m.head.aovGrowth} note={ctx.periodName} />
        <Tile icon="trend" label="Website Sales" value={shortInr(web.head.revenue)} title={fullInr(web.head.revenue)} delta={web.head.growth} note={plural(web.head.orders, "order")} onClick={() => ctx.go("website")} />
      </div>
      <ChannelTiles m={m} ctx={ctx} />
      <div className="ceo-grid">
        <SalesTrend title="Sales Over Time" data={m.trend} sales={m.sales} ctx={ctx} />
        <Card span={6} md={12} title="Top-Selling Products" sub="Most pieces sold" action="All Products" onAction={() => ctx.go("products")} details={() => productRows(m.products.byPieces, m.sales, { title: "Top-Selling Products", sub: ctx.periodName, name: "top_selling_products" })}>
          <ProductRank rows={m.products.byPieces} by="qty" sales={m.sales} ctx={ctx} />
        </Card>
        <Card span={6} md={12} title="Best-Performing Products" sub="Highest sales value" action="All Products" onAction={() => ctx.go("products")} details={() => productRows(m.products.bySales, m.sales, { title: "Best-Performing Products", sub: ctx.periodName, name: "best_performing_products" })}>
          <ProductRank rows={m.products.bySales} by="revenue" sales={m.sales} ctx={ctx} />
        </Card>
      </div>
    </div>
  );
}

export function SalesPage({ m, ctx }) {
  const details = () => channelRows(m.channels, { sub: ctx.periodName });
  return (
    <div className="ceo-page">
      <PageHead title="Sales" desc="Total B2B, each store and the website." />
      <ChannelTiles m={m} ctx={ctx} />
      <div className="ceo-grid">
        <Card span={8} md={12} title="Sales by Channel" sub="Click a channel to see its orders" details={details}>
          <Table
            rowKey={(r) => r.name} rows={m.channels} onRow={(r) => ctx.open(orderRows(r.sales, { title: r.name, sub: ctx.periodName, name: r.name }))}
            columns={[
              { key: "name", label: "Sales Channel", render: (r) => <b>{r.name}</b> },
              { key: "revenue", label: "Sales", right: true, render: (r) => <span title={fullInr(r.revenue)}>{shortInr(r.revenue)}</span> },
              { key: "orders", label: "Orders", right: true, render: (r) => num(r.orders) },
              { key: "aov", label: "Average Order Value", right: true, hide: true, render: (r) => (r.orders ? shortInr(r.aov) : "–") },
              { key: "share", label: "Share of Sales", right: true, hide: true, render: (r) => `${r.share.toFixed(0)}%` },
              { key: "growth", label: "Change vs Previous", right: true, hide: true, render: (r) => (r.growth == null ? "–" : <Delta value={r.growth} />) },
            ]}
          />
        </Card>
        <Card span={4} md={12} title="Share of Sales by Channel" details={details}>
          <Donut data={m.channels} center={shortInr(m.head.revenue)} sub="Sales" height={230} onPick={(d) => ctx.open(orderRows(d.sales, { title: d.name, sub: ctx.periodName, name: d.name }))} />
          <ul className="mk-legend">{m.channels.filter((c) => c.revenue > 0).map((c, i) => <li key={c.name}><i style={{ background: ctx.palette[i % ctx.palette.length] }} />{c.name}<b>{c.share.toFixed(0)}%</b></li>)}</ul>
        </Card>
        <SalesTrend title="Sales Over Time" data={m.trend} sales={m.sales} ctx={ctx} />
      </div>
    </div>
  );
}

export function ProductsPage({ m, ctx }) {
  const [words, setWords] = useState("");
  const [page, setPage] = useState(1);
  const q = words.trim().toLowerCase();
  const rows = m.products.bySales.filter((r) => !q || r.name.toLowerCase().includes(q));
  const at = Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE)));
  return (
    <div className="ceo-page">
      <PageHead title="Products" desc="What sells most, and what brings in the most." />
      <div className="ceo-grid">
        <Card span={6} md={12} title="Top-Selling Products" sub="Most pieces sold" details={() => productRows(m.products.byPieces, m.sales, { title: "Top-Selling Products", sub: ctx.periodName, name: "top_selling_products" })}>
          <RankBars rows={m.products.byPieces} valueKey="qty" format={(v) => plural(v, "piece")} sub={(r) => `${shortInr(r.revenue)} · ${plural(r.orders, "order")}`} limit={10} onRow={(r) => ctx.open(productRows([], m.sales).layerOf(r))} />
        </Card>
        <Card span={6} md={12} title="Best-Performing Products" sub="Highest sales value" details={() => productRows(m.products.bySales, m.sales, { title: "Best-Performing Products", sub: ctx.periodName, name: "best_performing_products" })}>
          <RankBars rows={m.products.bySales} valueKey="revenue" sub={(r) => `${plural(r.qty, "piece")} · ${plural(r.orders, "order")}`} limit={10} onRow={(r) => ctx.open(productRows([], m.sales).layerOf(r))} />
        </Card>
        {m.products.rising.length > 0 && (
          <Card span={12} title="Rising Products" sub="Grew the most since the period before" details={() => productRows(m.products.rising, m.sales, { title: "Rising Products", sub: ctx.periodName, name: "rising_products" })}>
            <ProductTable rows={m.products.rising} sales={m.sales} ctx={ctx} />
          </Card>
        )}
        <Card span={12} title="All Products Sold" sub={plural(rows.length, "design")}>
          <div className="ceo-tools">
            <SearchBox value={words} onChange={(v) => { setWords(v); setPage(1); }} placeholder="Search a design" />
            <CsvButton list={() => productRows(rows, m.sales, { name: "all_products_sold" })} />
          </div>
          <ProductTable rows={rows.slice((at - 1) * PAGE, at * PAGE)} sales={m.sales} ctx={ctx} />
          <Pager page={at} pages={Math.ceil(rows.length / PAGE)} onChange={setPage} />
        </Card>
      </div>
    </div>
  );
}

export function WebsitePage({ m, ctx }) {
  const w = m.website;
  const show = (title, orders) => () => ctx.open(orderRows(orders, { title, sub: ctx.periodName, name: title }));
  const kinds = [{ name: "New", value: w.newOrders, back: false }, { name: "Returning", value: w.returningOrders, back: true }];
  return (
    <div className="ceo-page">
      <PageHead title="Marketing Performance" desc="Key figures of the website (Shopify) and the discount codes." />
      <div className="ceo-tiles">
        <Tile icon="inr" label="Website Sales" value={shortInr(w.head.revenue)} title={fullInr(w.head.revenue)} delta={w.head.growth} note={ctx.periodName} onClick={show("Website Sales", w.sales)} />
        <Tile icon="orders" label="Website Orders" value={num(w.head.orders)} delta={w.head.ordersGrowth} note={`${plural(w.head.pieces, "piece")} sold`} onClick={show("Website Orders", w.sales)} />
        <Tile icon="sale" label="Average Order Value" value={shortInr(w.head.aov)} title={fullInr(w.head.aov)} delta={w.head.aovGrowth} note="Website" />
        <Tile icon="movements" label="Returning Clients" value={`${w.returningShare.toFixed(0)}%`} note={`${num(w.returningOrders)} of ${plural(w.newOrders + w.returningOrders, "order")}`} onClick={show("Returning Clients", w.sales.filter((o) => o.returning))} />
        <Tile icon="trend" label="Discount Given" value={shortInr(w.discount)} title={fullInr(w.discount)} note={`${w.discountShare.toFixed(1)}% of the price, on ${plural(w.discounted, "order")}`} onClick={show("Discount Given", w.sales.filter((o) => Number(o.discount_amount) > 0))} />
        <Tile icon="alert" tone="warn" label="Cancelled Orders" value={`${w.cancelledShare.toFixed(0)}%`} note={`${num(w.cancelled.length)} of ${num(w.placed)} placed`} onClick={show("Cancelled Orders", w.cancelled)} />
        <Tile icon="receive" label="Returned or Refunded" value={num(w.returned.length)} note={`of ${num(w.placed)} placed`} onClick={show("Returned or Refunded", w.returned)} />
      </div>
      <div className="ceo-grid">
        <SalesTrend title="Website Sales Over Time" data={m.webTrend} sales={w.sales} ctx={ctx} />
        <Card span={8} md={12} title="Website's Top Products" sub="Most pieces sold" details={() => productRows(m.webProducts.byPieces, w.sales, { title: "Website's Top Products", sub: ctx.periodName, name: "website_top_products" })}>
          <ProductTable short rows={m.webProducts.byPieces.slice(0, 5)} sales={w.sales} ctx={ctx} />
        </Card>
        <Card span={4} md={12} title="New and Returning Clients" sub="Website orders" details={() => ({ name: "new_and_returning", rows: kinds, columns: [{ key: "name", label: "Clients", type: "text" }, { key: "value", label: "Orders", type: "count", right: true, sum: true }], layerOf: (r) => orderRows(w.sales.filter((o) => o.returning === r.back), { title: `${r.name} Clients` }) })}>
          <Donut data={kinds} money={false} center={num(w.newOrders + w.returningOrders)} sub="Orders" height={200} />
          <ul className="mk-legend">{kinds.filter((k) => k.value > 0).map((k, i) => <li key={k.name}><i style={{ background: ctx.palette[i] }} />{k.name}<b>{num(k.value)}</b></li>)}</ul>
        </Card>
        <Card span={6} md={12} title="Website Sales by City" details={() => cityRows(w.cities, w.sales, { sub: ctx.periodName })}>
          <RankBars rows={w.cities} sub={(r) => plural(r.orders, "order")} onRow={(r) => ctx.open(cityRows([], w.sales).layerOf(r))} />
        </Card>
        <Card span={6} md={12} title="Best Days on the Website" sub="Orders by day of the week" details={() => ({ name: "website_days", rows: w.week, columns: [{ key: "name", label: "Day", type: "text" }, { key: "orders", label: "Orders", type: "count", right: true, sum: true }, { key: "value", label: "Sales", type: "money", right: true, sum: true }] })}>
          {w.head.orders ? <Columns data={w.week} valueKey="orders" name="Orders" money={false} height={260} highlight={(d) => d.orders === Math.max(...w.week.map((x) => x.orders))} /> : <Empty />}
        </Card>
        <Card span={12} title="Discount Codes" sub="Store and website orders" details={() => codeRows(m.codes.rows, { sub: ctx.periodName })}>
          <Table
            rowKey={(r) => r.name} rows={m.codes.rows.slice(0, 10)} empty="No discount given in this period." onRow={(r) => ctx.open(codeRows([]).layerOf(r))}
            columns={[
              { key: "name", label: "Code", render: (r) => <b>{r.name}</b> },
              { key: "count", label: "Orders", right: true, render: (r) => num(r.count) },
              { key: "revenue", label: "Sales With It", right: true, hide: true, render: (r) => shortInr(r.revenue) },
              { key: "discount", label: "Discount Given", right: true, info: "What these orders took off the price with this code.", render: (r) => shortInr(r.discount) },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
