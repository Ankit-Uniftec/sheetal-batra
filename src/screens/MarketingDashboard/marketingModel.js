import { getOrderChannelLabel } from "../../utils/barcodeService";
import { isSaleOrder } from "../../utils/revenue";
import { STORES } from "../../utils/stores";
import { orderRevenue, pctChange, productBoard, revenueSeries, sumRevenue } from "../CeoDashboard/ceoInsights";
import { cityOf, codeBoard, count, day, money, orderLook, rate, text } from "../CeoDashboard/ceoLists";
import { getOrderStatusLabel } from "../../utils/barcodeService";

// ============================================================
// The Marketing Consultant's figures, as plain functions. The money rules are the
// CEO dashboard's own (isSaleOrder, orderRevenue, shares per design), so both
// always show the same numbers. No client details reach this page: the rows come
// from marketing_orders (r66_01), which leaves them out.
// ============================================================

export const WEBSITE = "Website";
/** Always listed, even with no sales in the period. */
export const MAIN_CHANNELS = ["B2B", ...STORES.map((s) => s.label), WEBSITE];

export const channelOf = (o) => {
  const label = getOrderChannelLabel(o);
  if (label === "Shopify") return WEBSITE;
  return MAIN_CHANNELS.includes(label) ? label : "Private and Exhibitions";
};
const piecesOf = (o) => (o.items || []).reduce((s, it) => s + (it?.is_charge ? 0 : Number(it?.quantity) || 1), 0);
const sum = (list, of) => list.reduce((s, x) => s + (of(x) || 0), 0);

/** Orders, sales value, average and pieces of a list of sales, with the change since `before`. */
export function headline(sales, before) {
  const revenue = sumRevenue(sales);
  const previous = sumRevenue(before);
  const aov = sales.length ? revenue / sales.length : 0;
  return {
    revenue, orders: sales.length, aov, pieces: sum(sales, piecesOf),
    growth: pctChange(revenue, previous), ordersGrowth: pctChange(sales.length, before.length),
    aovGrowth: before.length ? pctChange(aov, previous / before.length) : null,
  };
}

export function channelBoard(sales, before) {
  const total = sumRevenue(sales);
  const names = [...new Set([...MAIN_CHANNELS, ...sales.map(channelOf)])];
  return names.map((name) => {
    const mine = sales.filter((o) => channelOf(o) === name);
    const h = headline(mine, before.filter((o) => channelOf(o) === name));
    return { name, ...h, value: h.revenue, share: total ? (h.revenue / total) * 100 : 0, sales: mine };
  });
}

/** Designs by pieces ("top selling") and by sales value ("best performing"). */
export function productBoards(sales, before, products = []) {
  const { rows, rising } = productBoard(sales, before, products);
  const total = sum(rows, (r) => r.revenue);
  const list = rows.filter((r) => r.key !== "unknown").map((r) => ({
    ...r, value: r.revenue, share: total ? (r.revenue / total) * 100 : 0, growth: pctChange(r.revenue, r.previous),
    channel: topOf(sales.filter((o) => (o.items || []).some((it) => it && nameKey(it) === r.key)), channelOf),
  }));
  return {
    bySales: list,
    byPieces: [...list].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue),
    rising: rising.map((r) => list.find((x) => x.key === r.key)).filter(Boolean),
  };
}
const nameKey = (it) => String((it.is_design === true && String(it.design_name || "").trim()) || it.product_name || "Unknown").trim().replace(/\s+/g, " ").toLowerCase();
const topOf = (list, of) => {
  const n = {};
  list.forEach((x) => { n[of(x)] = (n[of(x)] || 0) + 1; });
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || "";
};

/** Website orders by city, days of the week, and how the orders ended. */
export function websiteBoard(all, sales, before) {
  const orders = all.filter((o) => channelOf(o) === WEBSITE);
  const mine = sales.filter((o) => channelOf(o) === WEBSITE);
  const known = mine.filter((o) => o.returning != null);
  const back = known.filter((o) => o.returning).length;
  const cities = {};
  mine.forEach((o) => {
    const name = cityOf(o) || "City Not Given";
    const row = cities[name] || (cities[name] = { name, orders: 0, value: 0 });
    row.orders += 1; row.value += orderRevenue(o);
  });
  const discount = sum(mine, (o) => Number(o.discount_amount));
  const revenue = sumRevenue(mine);
  const lost = orders.filter((o) => ["cancelled", "revoked"].includes(String(o.status || "").toLowerCase()));
  const returned = orders.filter((o) => !lost.includes(o) && !isSaleOrder(o) && !/-E\d*$/i.test(o.order_no || ""));
  return {
    sales: mine, head: headline(mine, before.filter((o) => channelOf(o) === WEBSITE)),
    newOrders: known.length - back, returningOrders: back, returningShare: known.length ? (back / known.length) * 100 : 0,
    discount, discountShare: revenue + discount > 0 ? (discount / (revenue + discount)) * 100 : 0, discounted: mine.filter((o) => Number(o.discount_amount) > 0).length,
    placed: orders.length, cancelled: lost, returned,
    cancelledShare: orders.length ? (lost.length / orders.length) * 100 : 0,
    cities: Object.values(cities).sort((a, b) => b.value - a.value),
    week: weekdays(mine),
  };
}

export function weekdays(sales) {
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const rows = names.map((name) => ({ name, orders: 0, value: 0 }));
  sales.forEach((o) => { const r = rows[(new Date(o.created_at).getDay() + 6) % 7]; r.orders += 1; r.value += orderRevenue(o); });
  return rows;
}

/** The change between the two periods in one sentence each, for the box at the top. */
export function findings({ head, channels, products, website }) {
  const lakh = (v) => Math.abs(v).toFixed(Math.abs(v) >= 100 ? 0 : 1);
  const out = [];
  if (!head.orders) return ["No sales in this period."];
  const top = [...channels].sort((a, b) => b.revenue - a.revenue)[0];
  out.push(`${top.name} brought in the most, ${top.share.toFixed(0)}% of sales.`);
  if (head.growth != null && Math.abs(head.growth) < 1000) out.push(`Sales are ${head.growth >= 0 ? "up" : "down"} ${lakh(head.growth)}% on the period before.`);
  if (products.byPieces[0]) out.push(`${products.byPieces[0].name} sold the most pieces (${products.byPieces[0].qty}).`);
  if (website.head.orders) out.push(`The website had ${website.head.orders} ${website.head.orders === 1 ? "order" : "orders"}, ${website.returningShare.toFixed(0)}% from clients who had bought before.`);
  return out;
}

/** Everything one period needs. `rows` covers the period and the one before it. */
export function buildMarketing(rows, period, products) {
  const all = rows.filter((o) => period.inP(o.created_at));
  const sales = all.filter(isSaleOrder);
  const before = rows.filter((o) => period.prev.inP(o.created_at) && isSaleOrder(o));
  const head = headline(sales, before);
  const channels = channelBoard(sales, before);
  const boards = productBoards(sales, before, products);
  const website = websiteBoard(all, sales, before);
  const range = { start: period.start, end: new Date(period.end.getTime() - 1) };
  const webBefore = before.filter((o) => channelOf(o) === WEBSITE);
  return {
    sales, before, head, channels, products: boards, website,
    webProducts: productBoards(website.sales, webBefore, products),
    trend: revenueSeries(sales, before, range),
    webTrend: revenueSeries(website.sales, webBefore, range),
    codes: codeBoard(sales.filter((o) => !o.is_b2b), {}),
    findings: findings({ head, channels, products: boards, website }),
  };
}

// ---- The lists behind the cards ------------------------------------------------

/** Orders without any client detail. */
export const orderRows = (orders, more = {}) => ({
  name: "orders", title: "Orders", ...more, rows: [...orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
  columns: [
    text("order_no", "Order Number"), day("created_at", "Order Date"), text("channel", "Sales Channel", { value: channelOf, hide: true }),
    text("designs", "Designs", { value: (o) => orderLook(o).title }), count("pieces", "Pieces", { value: piecesOf, sum: true, hide: true }),
    money("value", "Sales", { value: orderRevenue, sum: true }), money("discount", "Discount", { value: (o) => Number(o.discount_amount) || 0, hide: true }),
    text("status", "Status", { value: (o) => getOrderStatusLabel(o.status), hide: true }),
  ],
});
export const channelRows = (channels, more = {}) => ({
  name: "sales_by_channel", title: "Sales by Channel", ...more, rows: channels,
  layerOf: (r) => orderRows(r.sales, { title: r.name, name: r.name }),
  columns: [text("name", "Sales Channel"), money("revenue", "Sales", { sum: true }), count("orders", "Orders", { sum: true }), count("pieces", "Pieces", { sum: true, hide: true }), money("aov", "Average Order Value", { hide: true }), rate("share", "Share of Sales", { hide: true }), rate("growth", "Change vs Previous", { hide: true })],
});
export const productRows = (rows, sales, more = {}) => ({
  name: "products", title: "Products", ...more, rows,
  layerOf: (r) => orderRows(sales.filter((o) => (o.items || []).some((it) => it && nameKey(it) === r.key)), { title: r.name, name: r.name, sub: "Orders with this design" }),
  columns: [text("name", "Design"), count("qty", "Pieces", { sum: true }), money("revenue", "Sales", { sum: true }), count("orders", "Orders", { hide: true }), rate("share", "Share of Sales", { hide: true }), text("channel", "Sells Most In", { hide: true }), rate("growth", "Change vs Previous", { hide: true })],
});
export const cityRows = (rows, sales, more = {}) => ({
  name: "website_sales_by_city", title: "Website Sales by City", ...more, rows,
  layerOf: (r) => orderRows(sales.filter((o) => (cityOf(o) || "City Not Given") === r.name), { title: r.name, name: r.name }),
  columns: [text("name", "City"), count("orders", "Orders", { sum: true }), money("value", "Sales", { sum: true })],
});
export const codeRows = (rows, more = {}) => ({
  name: "discount_codes", title: "Discount Codes", ...more, rows,
  layerOf: (r) => orderRows(r.orders, { title: r.name, name: r.name }),
  columns: [text("name", "Code"), count("count", "Orders"), money("revenue", "Sales With It"), money("discount", "Discount Given", { sum: true })],
});
export const trendRows = (trend, sales, more = {}) => ({
  name: "sales_over_time", title: "Sales Over Time", ...more, rows: [...trend].reverse(),
  layerOf: (r) => orderRows(sales.filter((o) => keyOf(o.created_at).startsWith(r.key)), { title: r.label, name: r.label }),
  columns: [text("label", "Date"), money("revenue", "Sales", { sum: true }), count("orders", "Orders", { sum: true })],
});
const keyOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const salesOnKey = (sales, key) => sales.filter((o) => keyOf(o.created_at).startsWith(key));
