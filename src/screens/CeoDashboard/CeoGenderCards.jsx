import React, { useEffect, useMemo, useState } from "react";
import { designKey, shortInr } from "./ceoInsights";
import { favourites, gridRows, lineIs } from "./ceoAges";
import { GENDER_GROUPS, genderBoard, genderKeyOf, lineOfGender, ordersOfGender, shownGroups } from "./ceoGenders";
import { AgeGrid } from "./CeoAgeCards";
import { count, money, rate, text } from "./ceoLists";
import { Card, Columns, Empty, fullInr, num, Pager, RankBars, SearchBox, Seg, Table, Thumb } from "./CeoUi";

// ============================================================
// Women, men, boys and girls, on the screens they belong to (Home, Sales,
// Designs, Clients, Stores & Team, Discounts) and in the side panels.
// `ctx.genders` is built once in CeoDashboard.jsx for the chosen period.
// ============================================================

const PAGE = 10;
const LOOK = { designs: { label: "Designs", one: "Design" }, sizes: { label: "Sizes", one: "Size" }, colours: { label: "Colours", one: "Colour" } };
const INFO = "Counted per piece, by whom it was ordered for: Women, Men or Kids on the order form. Boys and Girls is asked for kids pieces since January 2027; kids pieces ordered before that are shown as Kids, Not Recorded. Website orders without a choice count as Women. B2B orders are included.";
const pieces = (n) => `${num(n)} ${Number(n) === 1 ? "piece" : "pieces"}`;
// 99.8% must not read as "100%", nor 0.2% as "0%".
const percent = (v) => `${v > 0 && v < 100 && (v < 1 || v > 99) ? v.toFixed(1) : Math.round(v)}%`;
const best = (list, key) => list.reduce((a, b) => (!a || b[key] > a[key] ? b : a), null);
const NoSales = () => <Empty text="No sales in this period. Try a longer one." />;
const kidsNote = ({ kids }) => (kids.qty > 0 && kids.known < kids.qty ? `Kids in all: ${pieces(kids.qty)}, ${shortInr(kids.revenue)}. Boy or girl is recorded for ${num(kids.known)} of them.` : "");

const groupLayer = (ctx, g) => ({ type: "orders", title: `Pieces for ${g.label}`, sub: `Orders with one, ${ctx.periodName.toLowerCase()}`, orders: g.orders, focus: lineOfGender(g.key), focusName: g.label });
const withLayer = (ctx, look, name, g) => {
  const isIt = lineIs(look, name);
  return {
    type: "orders", title: name, sub: g ? `Bought for ${g.label.toLowerCase()}` : "Bought for anyone", orders: ordersOfGender(ctx.genders, look, name, g?.key),
    focus: (it) => isIt(it) && (!g || genderKeyOf(it) === g.key), focusName: name,
  };
};
const genderList = (ctx, more = []) => ({
  name: "sales_by_gender", rows: shownGroups(ctx.genders), layerOf: (g) => groupLayer(ctx, g),
  columns: [text("label", "Made For"), count("qty", "Pieces", { sum: true }), count("count", "Orders"), count("clients", "Clients", { hide: true }), money("revenue", "Sales", { sum: true }), rate("share", "Share of Sales", { hide: true }), money("perPiece", "Average Price per Piece", { hide: true }), ...more],
});

/** Sales, or average price per piece, of each group. A bar opens its orders. */
export function GenderSalesCard({ ctx, measure = "revenue", ...card }) {
  const { genders } = ctx;
  const groups = shownGroups(genders, true);
  const top = best(shownGroups(genders), measure);
  const each = measure === "perPiece";
  return (
    <Card {...card} title={each ? "Average Price per Piece by Gender" : "Sales by Gender"} info={INFO} sub="Women, men, boys and girls. Click a bar to see the orders." details={() => genderList(ctx)}>
      {!top ? <NoSales /> : (
        <>
          <Columns data={groups.map((g) => ({ name: g.label, key: g.key, value: Math.round(g[measure]) }))} name={each ? "Average Price per Piece" : "Sales"} height={230} highlight={(d) => d.key === top.key}
            onPick={(d) => { const g = groups.find((x) => x.key === d.key); if (g?.count) ctx.open(groupLayer(ctx, g)); }} />
          <p className="ceo-foot">{each ? `Pieces for ${top.label.toLowerCase()} cost the most, ${shortInr(top.perPiece)} on average.` : `Pieces for ${top.label.toLowerCase()} bring in the most, ${percent(top.share)} of these sales.`} {kidsNote(genders)}</p>
        </>
      )}
    </Card>
  );
}

/** One row per group: how many, how much, and their favourites. */
export function GenderTableCard({ ctx, ...card }) {
  const { genders } = ctx;
  const rows = shownGroups(genders);
  const first = (look, g) => favourites(genders, look, g.key)[0]?.name || "–";
  return (
    <Card {...card} title="Women, Men and Kids" info={INFO} sub="Who the pieces are bought for. Click a row to see the orders."
      details={() => genderList(ctx, [text("design", "Top Design", { fileOnly: true, value: (g) => first("designs", g) }), text("size", "Top Size", { fileOnly: true, value: (g) => first("sizes", g) }), text("colour", "Top Colour", { fileOnly: true, value: (g) => first("colours", g) })])}>
      {!rows.length ? <NoSales /> : (
        <>
          <Table
            rowKey={(g) => g.key}
            rows={rows}
            onRow={(g) => ctx.open(groupLayer(ctx, g))}
            columns={[
              { key: "label", label: "Made For", render: (g) => <b>{g.label}</b> },
              { key: "clients", label: "Clients", info: "Clients who bought a piece for this group. B2B partners are not counted.", right: true, hide: true, render: (g) => num(g.clients) },
              { key: "qty", label: "Pieces", right: true, render: (g) => num(g.qty) },
              { key: "revenue", label: "Sales", right: true, render: (g) => <span title={fullInr(g.revenue)}>{shortInr(g.revenue)}</span> },
              { key: "share", label: "Share of Sales", right: true, hide: true, render: (g) => percent(g.share) },
              { key: "each", label: "Average Price per Piece", info: "Sales of this group divided by its pieces, after discounts.", right: true, hide: true, render: (g) => shortInr(g.perPiece) },
              { key: "design", label: "Top Design", hide: true, tab: true, render: (g) => <span className="ceo-clip" title={first("designs", g)}>{first("designs", g)}</span> },
              { key: "size", label: "Top Size", hide: true, tab: true, render: (g) => first("sizes", g) },
              { key: "colour", label: "Top Colour", hide: true, tab: true, render: (g) => first("colours", g) },
            ]}
          />
          {kidsNote(genders) && <p className="ceo-foot">{kidsNote(genders)}</p>}
        </>
      )}
    </Card>
  );
}

/** The designs, sizes and colours bought for one group. */
export function GenderFavouritesCard({ ctx, ...card }) {
  const { genders, colourHex, open } = ctx;
  const [chosen, setChosen] = useState("");
  const groups = shownGroups(genders);
  const group = groups.find((g) => g.key === chosen) || best(groups, "revenue");
  if (!group) return <Card {...card} title="Favourites by Gender" info={INFO}><NoSales /></Card>;
  const liked = Object.fromEntries(Object.keys(LOOK).map((l) => [l, favourites(genders, l, group.key)]));
  const bars = (l, extra) => <RankBars rows={liked[l].map((r) => ({ ...r, value: r.qty }))} format={pieces} limit={6} sub={(r) => `${percent(r.share)} of these pieces`} onRow={(r) => open(withLayer(ctx, l, r.name, group))} {...extra} />;
  return (
    <Card {...card} title="Favourites by Gender" info={INFO} sub="Choose women, men, boys or girls, then click a design, size or colour to see the orders."
      details={() => ({
        title: `Favourites for ${group.label}`, name: `favourites_${group.label}`, rows: Object.keys(LOOK).flatMap((l) => liked[l].map((r) => ({ ...r, look: l }))), layerOf: (r) => withLayer(ctx, r.look, r.name, group),
        columns: [text("name", "Name"), text("look", "Kind", { value: (r) => LOOK[r.look].one }), count("qty", "Pieces"), money("revenue", "Sales"), rate("share", "Share", { hide: true })],
      })}>
      <div className="ceo-tools">
        <Seg label="Made for" value={group.key} onChange={setChosen} options={groups.map((g) => ({ value: g.key, label: g.label, count: g.qty }))} />
        <button type="button" className="ceo-btn" onClick={() => open(groupLayer(ctx, group))}>View Orders</button>
      </div>
      <div className="ceo-ages-three">
        <div><h4>Designs</h4>{bars("designs")}</div>
        <div><h4>Sizes</h4>{bars("sizes")}</div>
        <div><h4>Colours</h4>{bars("colours", { sub: (r) => shortInr(r.revenue), swatchOf: (r) => colourHex[r.name], colorOf: (r) => colourHex[r.name] || "#c9a23e" })}</div>
      </div>
    </Card>
  );
}

const columnsFor = (board) => GENDER_GROUPS.filter((g) => g.key !== "kids" || board.groups.find((x) => x.key === "kids").qty > 0);

export function GenderCompareCard({ ctx, ...card }) {
  const { genders, colourHex, open } = ctx;
  const [look, setLook] = useState("designs");
  const [measure, setMeasure] = useState("qty");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [look, measure, search, genders]);
  const groups = columnsFor(genders);
  const rows = useMemo(() => gridRows(genders, look, measure, columnsFor(genders)).filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase())), [genders, look, measure, search]);
  return (
    <Card {...card} title="What Is Bought for Whom" info={INFO} sub="The darker the square, the more of it is bought for that group. Click a number to see the orders."
      details={() => ({
        name: `${look}_by_gender`, rows, layerOf: (r) => withLayer(ctx, look, r.name),
        columns: [text("name", LOOK[look].one), ...groups.map((g) => (measure === "qty" ? count : money)(g.key, g.label, { value: (r) => r.groups[g.key]?.[measure] || 0, sum: true })), (measure === "qty" ? count : money)("value", "Total", { sum: true })],
      })}>
      {!shownGroups(genders).length ? <NoSales /> : (
        <>
          <div className="ceo-tools">
            <Seg label="Compare" value={look} onChange={(v) => { setLook(v); setSearch(""); }} options={Object.entries(LOOK).map(([value, l]) => ({ value, label: l.label }))} />
            <Seg label="Measure" value={measure} onChange={setMeasure} options={[{ value: "qty", label: "Pieces" }, { value: "revenue", label: "Sales" }]} />
            <SearchBox value={search} onChange={setSearch} placeholder={`Search ${LOOK[look].label.toLowerCase()}`} />
          </div>
          {!rows.length ? <Empty text="Nothing matches." /> : (
            <AgeGrid first={LOOK[look].one} groups={groups} rows={rows.slice((page - 1) * PAGE, page * PAGE)} show={(v) => (measure === "qty" ? num(v) : shortInr(v))}
              lead={(r) => (look === "designs" ? <Thumb src={r.image} alt="" /> : look === "colours" ? <i className="ceo-swatch" style={{ background: colourHex[r.name] || "#ddd" }} /> : null)}
              onName={(r) => open(look === "designs" ? { type: "design", name: r.name } : withLayer(ctx, look, r.name))}
              onCell={(r, key) => open(withLayer(ctx, look, r.name, groups.find((g) => g.key === key)))} />
          )}
          <Pager page={page} pages={Math.ceil(rows.length / PAGE)} onChange={setPage} />
        </>
      )}
    </Card>
  );
}

/** Whom each store sells for. */
export function GenderStoresCard({ ctx, ...card }) {
  const { genders, store, storeOrders, open } = ctx;
  const groups = columnsFor(genders);
  const rows = useMemo(() => store.storeBreakdown.map((s) => {
    const orders = storeOrders(s.name);
    const cells = columnsFor(genders).map((g) => ({ key: g.key, value: orders.reduce((t, o) => t + (genders.amountOf[o.id]?.[g.key] || 0), 0) }));
    const top = best(cells, "value");
    return { name: s.name, orders, cells, max: top.value, value: cells.reduce((t, c) => t + c.value, 0), topGroup: top.value > 0 ? groups.find((g) => g.key === top.key).label : "" };
  }).filter((r) => r.value > 0), [store.storeBreakdown, storeOrders, genders]); // eslint-disable-line react-hooks/exhaustive-deps
  const layer = (r, key) => {
    const g = groups.find((x) => x.key === key);
    return { type: "orders", title: r.name, sub: g ? `Orders with a piece for ${g.label.toLowerCase()}` : "All its orders", orders: g ? r.orders.filter((o) => (o.items || []).some(lineOfGender(key))) : r.orders, focus: g ? lineOfGender(key) : undefined, focusName: g?.label };
  };
  return (
    <Card {...card} title="Store Sales by Gender" info={INFO} sub="The darker the square, the more the store sells for that group. Click a number to see the orders."
      details={() => ({ name: "store_sales_by_gender", rows, layerOf: (r) => layer(r), columns: [text("name", "Store"), ...groups.map((g, i) => money(g.key, g.label, { value: (r) => r.cells[i].value, sum: true })), money("value", "Total", { sum: true })] })}>
      {!rows.length ? <NoSales /> : <AgeGrid first="Store" groups={groups} rows={rows} show={shortInr} onName={(r) => open(layer(r))} onCell={(r, key) => open(layer(r, key))} />}
    </Card>
  );
}

/** How much of each group's sales value went on discounts. */
export function GenderDiscountCard({ ctx, ...card }) {
  const rows = shownGroups(ctx.genders).map((g) => ({ ...g, name: g.label, value: g.discountRate }));
  const discounted = (r) => ({ ...groupLayer(ctx, r), sub: "Discounted orders with one", noteOf: (o) => `Discount ${fullInr(o.discount_amount)}`, orders: r.orders.filter((o) => Number(o.discount_amount) > 0) });
  return (
    <Card {...card} title="Discount Rate by Gender" info={`${INFO} An order's discount is shared over its pieces by their value.`} sub="Click one to see its discounted orders."
      details={() => ({ name: "discount_by_gender", rows, layerOf: discounted, columns: [text("name", "Made For"), money("discount", "Discount Given", { sum: true }), rate("value", "Discount Rate"), money("revenue", "Sales After Discount", { sum: true })] })}>
      {!rows.length ? <NoSales /> : <RankBars rows={rows} format={(v) => `${Number(v).toFixed(1)}%`} sub={(r) => `${shortInr(r.discount)} given on ${shortInr(r.revenue)}`} onRow={(r) => ctx.open(discounted(r))} />}
    </Card>
  );
}

/** For a side panel: whom this is bought for. With `design`, counts only that design's pieces. */
export function GenderBars({ orders, ctx, design }) {
  const board = useMemo(() => genderBoard(orders), [orders]);
  const row = design ? board.rows.designs.find((r) => designKey(r.name) === designKey(design)) : null;
  const rows = shownGroups(board).map((g) => ({ name: g.label, key: g.key, orders: g.orders, value: design ? row?.groups[g.key]?.qty || 0 : g.revenue })).filter((r) => r.value > 0);
  if (!rows.length) return <p className="ceo-foot">No sales here yet.</p>;
  const isIt = design ? lineIs("designs", design) : () => true;
  const layer = (r) => {
    const focus = (it) => lineOfGender(r.key)(it) && isIt(it);
    return { type: "orders", title: `Pieces for ${r.name}`, sub: "Orders behind this figure", orders: r.orders.filter((o) => (o.items || []).some(focus)), focus, focusName: r.name };
  };
  return <RankBars rows={rows} format={design ? pieces : shortInr} onRow={(r) => ctx.open(layer(r))} />;
}
