import { isPausedChoice, rowsToSwitch, withoutPaused } from "./salePause";
import { buildCombos, colourRowsToAdd, comboKey, draftFromRows, optionsOf, rowsForSave } from "./designModel";
import { productExtraNames } from "./productExtras";
import { channelOptions, channelTree } from "../../screens/StockRoom/locationGroups";
import { linkSales } from "../../screens/StockRoom/salesLinks";
import { groupTransfers, salesKeyOf } from "../../screens/StockRoom/stockRoomModel";
import { expandDesignCatalogue, unitPrice, valueOf } from "../../screens/StockRoom/designStockRows";

const v = (id, colour_id, top, bottom = "", extra = "", more = {}) => ({ id, colour_id, fabric: "", top, bottom, dupatta: "", extra, active: true, sale_paused: false, ...more });
const rows = () => [
  v("k0", null, "Kurta", "Salwar"), v("kr", "red", "Kurta", "Salwar"), v("kb", "blue", "Kurta", "Salwar"),
  v("d0", null, "Dress"), v("dr", "red", "Dress"), v("db", "blue", "Dress"),
];
const apply = (list, { on, off }) => list.map((x) => ({ ...x, sale_paused: off.includes(x.id) ? true : on.includes(x.id) ? false : x.sale_paused }));

test("switching one colour of a combination leaves the others on", () => {
  const r = rowsToSwitch(rows(), { combo: rows()[0], colourId: "red" }, true);
  expect(r).toEqual({ on: [], off: ["kr"] });
});

test("the combination is off once its last colour is, and one colour back on brings only that one back", () => {
  let list = apply(rows(), rowsToSwitch(rows(), { combo: rows()[0], colourId: "red" }, true));
  list = apply(list, rowsToSwitch(list, { combo: rows()[0], colourId: "blue" }, true));
  expect(list.filter((x) => x.sale_paused).map((x) => x.id)).toEqual(["k0", "kr", "kb"]);
  list = apply(list, rowsToSwitch(list, { combo: rows()[0], colourId: "blue" }, false));
  expect(list.filter((x) => x.sale_paused).map((x) => x.id)).toEqual(["kr"]);
});

test("switching a whole combination or a whole colour", () => {
  expect(rowsToSwitch(rows(), { combo: rows()[3] }, true).off).toEqual(["d0", "dr", "db"]);
  expect(rowsToSwitch(rows(), { colourId: "red" }, true).off).toEqual(["kr", "dr"]);
});

test("the order form drops what is off, and refuses it when typed in", () => {
  const colours = [{ id: "red", colour: "Red" }, { id: "blue", colour: "Blue" }];
  const off = apply(rows(), rowsToSwitch(rows(), { colourId: "red" }, true));
  const d = withoutPaused({ a: { product: {}, colours, variations: off } }).a;
  expect(d.colours.map((c) => c.colour)).toEqual(["Blue"]);
  expect(isPausedChoice(d, { colour: "red", top: "Kurta", bottom: "Salwar" })).toBe(true);
  expect(isPausedChoice(d, { colour: "Blue", top: "Kurta", bottom: "Salwar" })).toBe(false);
  const whole = withoutPaused({ a: { product: {}, colours, variations: apply(rows(), rowsToSwitch(rows(), { combo: rows()[3] }, true)) } }).a;
  expect(isPausedChoice(whole, { colour: "Green", top: "Dress" })).toBe(true);
  expect(whole.variations.some((x) => x.top === "Dress")).toBe(false);
});

test("a combination without a bottom survives opening and saving", () => {
  const variations = [v("1", null, "Kurta", "Salwar"), v("2", null, "Dress", "", "Slip")];
  expect(optionsOf(variations).bottom).toEqual(["Salwar", "No bottom"]);
  const draft = draftFromRows({ id: "p", name: "Minara", base_price: 100, available_size: ["S"] }, [{ id: "c", colour: "Red" }], variations, []);
  const saved = rowsForSave(draft);
  const on = saved.variations.filter((x) => x.active !== false).map(comboKey).sort();
  // 15 Dec: every mix of the options is sold, the "no bottom" one included
  expect(on).toEqual(expect.arrayContaining(variations.map(comboKey)));
  expect(saved.product.bottom_options).toEqual(["Salwar"]);
  expect(buildCombos(draft.options, draft.off).filter((c) => c.active)).toHaveLength(on.length);
});

test("new combinations and new colours get a row per colour; old gaps stay", () => {
  const key = (top, bottom = "") => ({ fabric: "", top, bottom, dupatta: "", extra: "" });
  const combos = ["Kurta", "Dress", "Choga"].map((t) => { const c = key(t, t === "Kurta" ? "Salwar" : ""); return { ...c, key: comboKey(c), active: true }; });
  const saved = rows().filter((x) => x.id !== "db"); // Dress was never made in blue
  const add = colourRowsToAdd(combos, ["red", "blue", "green"], saved).map((x) => `${x.top}-${x.colour_id}`);
  expect(add.sort()).toEqual(["Choga-blue", "Choga-green", "Choga-red", "Dress-green", "Kurta-green"]);
});

test("a design's add-on extras are offered without changing its combinations", () => {
  const design = { product: { extra_options: ["Potli"] }, colours: [], variations: rows(), rules: [], stock: {} };
  expect(productExtraNames(design.product, design)).toEqual(["Potli"]);
});

test("stock is valued with the design's price rules, size included", () => {
  const { products } = expandDesignCatalogue({
    products: [{ id: "p", name: "Raha", base_price: 1000, available_size: ["S", "M"], price_rules: [{ id: 1, kind: "add", match: { top: "Dress" }, amount: 500 }, { id: 2, kind: "add", match: { size: "M" }, amount: 100 }] }],
    variants: [], designIds: ["p"], designVariations: rows().map((x) => ({ ...x, product_id: "p" })), designColours: [{ id: "red", product_id: "p", colour: "Red" }],
  });
  const dress = products.find((p) => p.id === "p~dr");
  expect(unitPrice(dress, "S")).toBe(1500);
  expect(valueOf(dress, { S: 1, M: 2 })).toBe(1500 + 2 * 1600);
});

test("channels: inner totals add up, locations without a channel come last", () => {
  const groups = [{ id: "b", name: "B2B", sort_order: 2 }, { id: "o", name: "Ogaan", parent_id: "b" }, { id: "s", name: "Stores", sort_order: 1 }];
  const locations = [{ id: "1", name: "Delhi", group_id: "s" }, { id: "2", name: "Kolkata", group_id: "o" }, { id: "3", name: "Almari", group_id: "b" }, { id: "4", name: "New" }];
  const stats = { 2: { units: 4, value: 40 }, 3: { units: 1, value: 10 } };
  const tree = channelTree({ groups, locations, stats });
  expect(tree.map((n) => n.name)).toEqual(["Stores", "B2B", "No channel yet"]);
  expect(tree[1].totals).toMatchObject({ locations: 2, units: 5, value: 50 });
  expect(channelOptions(groups).map((o) => o.label)).toEqual(["Stores", "B2B", "B2B › Ogaan"]);
  expect(channelOptions(groups, "b").map((o) => o.label)).toEqual(["Stores"]);
});

test("sales of a replaced product count on its design, and website sales on the linked size", () => {
  const orders = [{ id: "o", items: [{ product_id: "old", quantity: 2 }, { shopify_variant_id: "g1" }, { product_id: "other" }, { product_id: "D", design_id: "D", is_design: true, variation_id: "v9" }] }];
  const [o] = linkSales(orders, { byOld: { old: { product_id: "D", variation_id: "v1" } }, byShop: { g1: { product_id: "D", variation_id: "v2" } } });
  expect(o.items.map(salesKeyOf)).toEqual(["D~v1", "D~v2", "other", "D~v9"]);
  expect(orders[0].items[0].is_design).toBeUndefined();
});

test("one size stored as XXL and 2XL is one row", () => {
  const base = { products: [{ id: "p", name: "Raha", base_price: 1, available_size: ["XL", "2XL", "7XL", "8XL"] }], designIds: ["p"], designColours: [], designVariations: [{ id: "v", product_id: "p", colour_id: null, top: "Kurta", active: true }] };
  const size = (s, n) => ({ id: s, product_id: "p", variation_id: "v", size: s, inventory: n });
  expect(expandDesignCatalogue({ ...base, variants: [size("2XL", 0), size("XXL", 3)] }).variants.map((x) => [x.size, x.inventory])).toEqual([["XXL", 3], ["XL", 0], ["7XL", 0]]);
});

test("a transfer whose piece already left is not waiting to be received", () => {
  const leg = (product_id, location_id, delta, extra = {}) => ({ transfer_id: product_id, product_id, size: "M", location_id, delta, occurred_at: "2026-12-08T10:00:00Z", reason: delta < 0 ? "transfer_out" : "transfer_in", ...extra });
  const moves = [leg("a", "delhi", -1), leg("a", "T", 1, { destination_id: "kol" }), leg("b", "delhi", -1), leg("b", "T", 1, { destination_id: "kol" }), leg("b", "T", -1, { transfer_id: null, reason: "adjustment" })];
  expect(Object.fromEntries(groupTransfers(moves, "T").map((t) => [t.id, t.status]))).toEqual({ a: "transit", b: "closed" });
});
