import React, { useEffect, useMemo, useState } from "react";
import { designKey, orderRevenue, shortInr } from "./ceoInsights";
import { AGE_GROUPS, ageBoard, favourites, gridRows, lineIs, ordersWith, standsOut } from "./ceoAges";
import { count, isDesign, money, rate, text } from "./ceoLists";
import { Card, Columns, Empty, fullInr, num, Pager, RankBars, SearchBox, Seg, Table, Term, Thumb } from "./CeoUi";

// ============================================================
// Age-wise cards, placed on the screens they belong to (Home, Sales, Designs,
// Clients, Stores & Team, Discounts) and in the side panels. `ctx.ages` is built
// once in CeoDashboard.jsx for the chosen period. Only client orders whose
// client has a date of birth on record are counted, and each card says so.
// ============================================================

const PAGE = 10;
const FEW = 5; // fewer orders than this says little about a whole age group
const LOOK = {
  designs: { label: "Designs", one: "Design" }, sizes: { label: "Sizes", one: "Size" }, colours: { label: "Colours", one: "Colour" },
};
const INFO = "Age on the day of the order, from the date of birth on the client's profile. Orders without one, B2B orders, and dates that cannot be real (under 10 or over 100 years old) are left out.";
const pieces = (n) => `${num(n)} ${Number(n) === 1 ? "piece" : "pieces"}`;
const covered = ({ coverage: c }) => `Age known for ${num(c.orders)} of ${num(c.allOrders)} client orders`;
const sold = (ages) => ages.groups.filter((g) => g.count > 0);
const best = (list, key) => list.reduce((a, b) => (!a || b[key] > a[key] ? b : a), null);
const NoAges = () => <Empty text="No order in this period has a client with a date of birth on record. Try a longer period." />;

const groupLayer = (ctx, g) => ({ type: "orders", title: `Clients Aged ${g.label}`, sub: `Their orders, ${ctx.periodName.toLowerCase()}`, orders: g.orders });
const openGroup = (ctx, g) => ctx.open(groupLayer(ctx, g));
/** The full list behind the age cards. */
const ageList = (ctx, more = []) => ({
  name: "sales_by_age_group", rows: sold(ctx.ages), layerOf: (g) => groupLayer(ctx, g),
  columns: [text("label", "Age Group"), count("clients", "Clients", { sum: true }), count("count", "Orders", { sum: true }), money("revenue", "Sales", { sum: true }), rate("share", "Share of Sales", { hide: true }), money("aov", "Average Order Value", { hide: true }), rate("repeatRate", "Repeat Clients", { hide: true }), ...more],
});
const openWith = (ctx, look, name, g) => ctx.open({ type: "orders", title: name, sub: g ? `Bought by clients aged ${g.label.toLowerCase()}` : "Bought by clients of all known ages", orders: ordersWith(ctx.ages, look, name, g?.key), focus: lineIs(look, name), focusName: name });

/** Sales, or average order value, of each age group. A bar opens its orders. */
export function AgeSalesCard({ ctx, measure = "revenue", ...card }) {
  const { ages } = ctx;
  const rows = ages.groups.map((g) => ({ name: g.label, key: g.key, value: Math.round(measure === "aov" ? g.aov : g.revenue) }));
  const usual = sold(ages).filter((g) => measure !== "aov" || g.count >= FEW);
  const top = best(usual, measure);
  return (
    <Card {...card} title={measure === "aov" ? "Average Order Value by Age Group" : "Sales by Age Group"} info={INFO} sub={`${covered(ages)}. Click a bar to see the orders.`} details={() => ageList(ctx)}>
      {!sold(ages).length ? <NoAges /> : (
        <>
          <Columns data={rows} name={measure === "aov" ? "Average Order Value" : "Sales"} height={230} highlight={(d) => d.key === top?.key} onPick={(d) => { const g = ages.groups.find((x) => x.key === d.key); if (g?.count) openGroup(ctx, g); }} />
          {top && <p className="ceo-foot">{measure === "aov" ? `Clients aged ${top.label.toLowerCase()} spend the most per order, ${shortInr(top.aov)}.` : `Clients aged ${top.label.toLowerCase()} buy the most, ${top.share.toFixed(0)}% of these sales.`}</p>}
        </>
      )}
    </Card>
  );
}

/** One row per age group: how many, how much, how loyal, and their favourites. */
export function AgeClientsCard({ ctx, ...card }) {
  const { ages } = ctx;
  const first = (look, g) => favourites(ages, look, g.key)[0]?.name || "–";
  return (
    <Card {...card} title="Clients by Age Group" info={INFO} sub={`${covered(ages)}${ages.averageAge == null ? "" : `. Average age ${Math.round(ages.averageAge)}`}. Click a row to see the orders.`}
      details={() => ageList(ctx, [text("design", "Top Design", { fileOnly: true, value: (g) => first("designs", g) }), text("size", "Top Size", { fileOnly: true, value: (g) => first("sizes", g) }), text("colour", "Top Colour", { fileOnly: true, value: (g) => first("colours", g) })])}>
      {!sold(ages).length ? <NoAges /> : (
        <Table
          rowKey={(g) => g.key}
          rows={sold(ages)}
          onRow={(g) => openGroup(ctx, g)}
          columns={[
            { key: "label", label: "Age Group", render: (g) => <span className="ceo-ages-name"><b>{g.label}</b>{g.count < FEW && <small>Few orders</small>}</span> },
            { key: "clients", label: "Clients", right: true, render: (g) => num(g.clients) },
            { key: "count", label: "Orders", right: true, hide: true, render: (g) => num(g.count) },
            { key: "revenue", label: "Sales", right: true, render: (g) => <span title={fullInr(g.revenue)}>{shortInr(g.revenue)}</span> },
            { key: "aov", label: "Average Order Value", right: true, hide: true, render: (g) => shortInr(g.aov) },
            { key: "repeat", label: "Repeat Clients", info: "Clients of this age group with more than one order, all time.", right: true, hide: true, render: (g) => `${g.repeatRate.toFixed(0)}%` },
            { key: "design", label: "Top Design", hide: true, tab: true, render: (g) => <span className="ceo-clip" title={first("designs", g)}>{first("designs", g)}</span> },
            { key: "size", label: "Top Size", hide: true, tab: true, render: (g) => first("sizes", g) },
            { key: "colour", label: "Top Colour", hide: true, tab: true, render: (g) => first("colours", g) },
          ]}
        />
      )}
    </Card>
  );
}

/** The designs, sizes and colours one age group picks. */
export function AgeFavouritesCard({ ctx, ...card }) {
  const { ages, colourHex, open } = ctx;
  const [chosen, setChosen] = useState("");
  const groups = sold(ages);
  const group = groups.find((g) => g.key === chosen) || best(groups, "revenue");
  if (!group) return <Card {...card} title="Favourites by Age Group" info={INFO}><NoAges /></Card>;
  const liked = Object.fromEntries(Object.keys(LOOK).map((l) => [l, favourites(ages, l, group.key)]));
  const special = Object.keys(LOOK).flatMap((l) => standsOut(liked[l]).slice(0, 2).map((r) => (l === "sizes" ? `size ${r.name}` : r.name)));
  const bars = (l, extra) => <RankBars rows={liked[l].map((r) => ({ ...r, value: r.qty }))} format={pieces} limit={6} sub={(r) => `${r.share.toFixed(0)}% of their pieces`} onRow={(r) => openWith(ctx, l, r.name, group)} {...extra} />;
  return (
    <Card {...card} title="Favourites by Age Group" info={INFO} sub={`${covered(ages)}. Choose an age group, then click a design, size or colour to see the orders.`}
      details={() => ({ title: `Favourites of Clients Aged ${group.label}`, name: `favourites_${group.label}`, rows: Object.keys(LOOK).flatMap((l) => liked[l].map((r) => ({ ...r, look: l }))), layerOf: (r) => ({ type: "orders", title: r.name, sub: `Bought by clients aged ${group.label.toLowerCase()}`, orders: ordersWith(ages, r.look, r.name, group.key), focus: lineIs(r.look, r.name), focusName: r.name }), columns: [text("name", "Name"), text("look", "Type", { value: (r) => LOOK[r.look].one }), count("qty", "Pieces"), money("revenue", "Sales"), rate("share", "Share of Their Pieces")] })}>
      <div className="ceo-tools">
        <Seg label="Age group" value={group.key} onChange={setChosen} options={groups.map((g) => ({ value: g.key, label: g.label, count: g.count }))} />
        <button type="button" className="ceo-btn" onClick={() => openGroup(ctx, group)}>View Orders</button>
      </div>
      {(special.length > 0 || group.count < FEW) && (
        <p className="ceo-foot">
          {group.count < FEW ? "Very few orders in this group, so read these with care. " : ""}
          {special.length ? `Chosen more often here than by other ages: ${special.join(", ")}.` : ""}
        </p>
      )}
      <div className="ceo-ages-three">
        <div><h4>Designs</h4>{bars("designs", { onRow: (r) => open({ type: "design", name: r.name }) })}</div>
        <div><h4>Sizes</h4>{bars("sizes")}</div>
        <div><h4>Colours</h4>{bars("colours", { sub: (r) => shortInr(r.revenue), swatchOf: (r) => colourHex[r.name], colorOf: (r) => colourHex[r.name] || "#c9a23e" })}</div>
      </div>
    </Card>
  );
}

/** Names down the side, groups across (ages unless given): the darker the square, the more that group buys it. */
export function AgeGrid({ first, groups = AGE_GROUPS, rows, show, onName, onCell, lead }) {
  return (
    <div className="ceo-table-wrap ceo-ages-wrap">
      <table className="ceo-table ceo-ages">
        <thead><tr><th><Term>{first}</Term></th>{groups.map((g) => <th key={g.key} className="is-mid"><Term>{g.label}</Term></th>)}<th className="is-right"><Term>Total</Term></th><th className="ceo-hide-tab"><Term>Bought Most By</Term></th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td><button type="button" className="ceo-ages-item" title={r.name} onClick={() => onName(r)}>{lead?.(r)}<span>{r.name}</span></button></td>
              {r.cells.map((c, i) => (
                <td key={c.key} className="is-mid">
                  {c.value > 0 ? (
                    <button type="button" className="ceo-ages-cell" style={{ background: `rgba(184, 146, 46, ${(0.1 + 0.5 * (c.value / r.max)).toFixed(2)})` }}
                      aria-label={`${r.name}, ${groups[i].label}: ${show(c.value)}`} onClick={() => onCell(r, c.key)}>{show(c.value)}</button>
                  ) : <span className="ceo-muted">–</span>}
                </td>
              ))}
              <td className="is-right"><b>{show(r.value)}</b></td>
              <td className="ceo-hide-tab">{r.topGroup || "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AgeCompareCard({ ctx, ...card }) {
  const { ages, colourHex, open } = ctx;
  const [look, setLook] = useState("designs");
  const [measure, setMeasure] = useState("qty");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [look, measure, search, ages]);
  const rows = useMemo(() => gridRows(ages, look, measure).filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase())), [ages, look, measure, search]);
  return (
    <Card {...card} title="Which Age Buys What" info={INFO} sub="The darker the square, the more that age group buys it. Click a number to see the orders."
      details={() => ({ name: `${look}_by_age_group`, rows, layerOf: (r) => (look === "designs" ? { type: "design", name: r.name } : { type: "orders", title: r.name, sub: "Bought by clients of all known ages", orders: ordersWith(ages, look, r.name), focus: lineIs(look, r.name), focusName: r.name }), columns: [text("name", LOOK[look].one), ...AGE_GROUPS.map((g, i) => (measure === "qty" ? count : money)(g.key, g.label, { value: (r) => r.cells[i].value })), (measure === "qty" ? count : money)("value", "Total", { sum: true }), text("topGroup", "Bought Most By", { fileOnly: true })] })}>
      {!sold(ages).length ? <NoAges /> : (
        <>
          <div className="ceo-tools">
            <Seg label="Compare" value={look} onChange={(v) => { setLook(v); setSearch(""); }} options={Object.entries(LOOK).map(([value, l]) => ({ value, label: l.label }))} />
            <Seg label="Measure" value={measure} onChange={setMeasure} options={[{ value: "qty", label: "Pieces" }, { value: "revenue", label: "Sales" }]} />
            <SearchBox value={search} onChange={setSearch} placeholder={`Search ${LOOK[look].label.toLowerCase()}`} />
          </div>
          {!rows.length ? <Empty text="Nothing matches." /> : (
            <AgeGrid first={LOOK[look].one} rows={rows.slice((page - 1) * PAGE, page * PAGE)} show={(v) => (measure === "qty" ? num(v) : shortInr(v))}
              lead={(r) => (look === "designs" ? <Thumb src={r.image} alt="" /> : look === "colours" ? <i className="ceo-swatch" style={{ background: colourHex[r.name] || "#ddd" }} /> : null)}
              onName={(r) => (look === "designs" ? open({ type: "design", name: r.name }) : openWith(ctx, look, r.name))}
              onCell={(r, key) => openWith(ctx, look, r.name, ages.groups.find((g) => g.key === key))} />
          )}
          <Pager page={page} pages={Math.ceil(rows.length / PAGE)} onChange={setPage} />
        </>
      )}
    </Card>
  );
}

/** Which ages each store sells to. */
export function AgeStoresCard({ ctx, ...card }) {
  const { ages, store, storeOrders, open } = ctx;
  const rows = useMemo(() => store.storeBreakdown.map((s) => {
    const byAge = Object.fromEntries(AGE_GROUPS.map((g) => [g.key, []]));
    storeOrders(s.name).forEach((o) => { if (ages.keyOf[o.id]) byAge[ages.keyOf[o.id]].push(o); });
    const cells = AGE_GROUPS.map((g) => ({ key: g.key, value: byAge[g.key].reduce((t, o) => t + orderRevenue(o), 0) }));
    const top = best(cells, "value");
    return { name: s.name, byAge, cells, max: top.value, value: cells.reduce((t, c) => t + c.value, 0), topGroup: top.value > 0 ? AGE_GROUPS.find((g) => g.key === top.key).label : "" };
  }).filter((r) => r.value > 0), [store.storeBreakdown, storeOrders, ages]);
  const show = (r, orders, sub) => open({ type: "orders", title: r.name, sub, orders });
  return (
    <Card {...card} title="Store Sales by Age Group" info={INFO} sub="The darker the square, the more that age group spends there. Click a number to see the orders."
      details={() => ({ name: "store_sales_by_age_group", rows, layerOf: (r) => ({ type: "orders", title: r.name, sub: "Orders by clients of all known ages", orders: Object.values(r.byAge).flat() }), columns: [text("name", "Store"), ...AGE_GROUPS.map((g, i) => money(g.key, g.label, { sum: true, value: (r) => r.cells[i].value })), money("value", "Total", { sum: true })] })}>
      {!rows.length ? <NoAges /> : (
        <AgeGrid first="Store" rows={rows} show={shortInr} onName={(r) => show(r, Object.values(r.byAge).flat(), "Orders by clients of all known ages")}
          onCell={(r, key) => show(r, r.byAge[key], `Orders by clients aged ${AGE_GROUPS.find((g) => g.key === key).label.toLowerCase()}`)} />
      )}
    </Card>
  );
}

/** How much of each age group's sales value went on discounts. */
export function AgeDiscountCard({ ctx, ...card }) {
  const rows = sold(ctx.ages).map((g) => {
    const discount = g.orders.reduce((s, o) => s + (Number(o.discount_amount) || 0), 0);
    return { ...g, name: g.label, discount, value: discount + g.revenue > 0 ? (discount / (discount + g.revenue)) * 100 : 0 };
  });
  const discounted = (r) => ({ type: "orders", title: `Clients Aged ${r.label}`, sub: "Their discounted orders", noteOf: (o) => `Discount ${fullInr(o.discount_amount)}`, orders: r.orders.filter((o) => Number(o.discount_amount) > 0) });
  return (
    <Card {...card} title="Discount Rate by Age Group" info={INFO} sub={`${covered(ctx.ages)}. Click one to see its discounted orders.`}
      details={() => ({ name: "discount_by_age_group", rows, layerOf: discounted, columns: [text("name", "Age Group"), money("discount", "Discount Given", { sum: true }), rate("value", "Discount Rate"), money("revenue", "Sales After Discount", { sum: true })] })}>
      {!rows.length ? <NoAges /> : (
        <RankBars rows={rows} format={(v) => `${Number(v).toFixed(1)}%`} sub={(r) => `${shortInr(r.discount)} given on ${shortInr(r.revenue)}`}
          onRow={(r) => ctx.open(discounted(r))} />
      )}
    </Card>
  );
}

/** For a side panel: who buys this. With `design`, counts only that design's pieces. */
export function AgeBars({ orders, ctx, design }) {
  const board = useMemo(() => ageBoard(orders, orders, ctx.profiles), [orders, ctx.profiles]);
  const row = design ? board.rows.designs.find((r) => designKey(r.name) === designKey(design)) : null;
  const rows = sold(board).map((g) => ({ name: g.label, key: g.key, orders: g.orders, value: design ? row?.groups[g.key]?.qty || 0 : g.revenue })).filter((r) => r.value > 0);
  if (!rows.length) return <p className="ceo-foot">No client here has a date of birth on record.</p>;
  return (
    <>
      <RankBars rows={rows} format={design ? pieces : shortInr} onRow={(r) => ctx.open({ type: "orders", title: `Clients Aged ${r.name}`, sub: "Orders behind this figure", orders: r.orders, focus: design ? isDesign(design) : undefined })} />
      <p className="ceo-foot">{covered(board)}.</p>
    </>
  );
}
