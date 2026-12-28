import { renderHook } from "@testing-library/react";
import useStockRoomView from "../StockRoom/useStockRoomView";
import { NOT_PLACED, TRANSIT, heldAt, levelOf, sizeList, stockDesigns, stockPlaces } from "./ceoStockModel";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));

const combo = (id, design, name, price) => ({ id: `${design}~${id}`, design_combo: true, design_product_id: design, design_name: design, name: `${design} - ${name}`, base_price: price, combo: {}, design_colour: name });
const data = {
  products: [combo("1", "Raha", "Deep Red", 1000), combo("2", "Raha", "Emerald Green", 1000), combo("1", "Zoya", "Ivory", 500), combo("1", "Mira", "Black", 700)],
  variants: [
    { product_id: "Raha~1", size: "S", inventory: 3 }, { product_id: "Raha~1", size: "M", inventory: 2 },
    { product_id: "Raha~2", size: "M", inventory: 1 }, { product_id: "Zoya~1", size: "S", inventory: 0 }, { product_id: "Mira~1", size: "S", inventory: 0 },
  ],
  stockOrders: [], recentOrders: [], archived: [],
};
const ledger = {
  installed: true, groupsReady: true, groups: [{ id: "g", name: "Stores" }], collections: [], productCollections: [],
  locations: [{ id: "gk", name: "GK Delhi Store", kind: "store", is_active: true, group_id: "g" }, { id: "ldh", name: "Ludhiana Store", kind: "store", is_active: true, group_id: "g" }, { id: "t", name: "In transit", kind: "transit", is_active: true }],
  placed: [{ product_id: "Raha~1", size: "S", location_id: "gk", qty: 3 }, { product_id: "Raha~1", size: "M", location_id: "ldh", qty: 1 }, { product_id: "Raha~2", size: "M", location_id: "t", qty: 1 }],
  movements: [{ id: 1, product_id: "Raha~1", size: "S", location_id: "gk", delta: 3, reason: "receipt" }, { id: 2, product_id: "Zoya~1", size: "S", location_id: "gk", delta: 1, reason: "receipt" }, { id: 3, product_id: "Zoya~1", size: "S", location_id: "gk", delta: -1, reason: "sale" }],
  customPieces: [{ id: "p1", product_id: "Raha", location_id: "gk", price: 900, size: "M" }],
};
const make = (l = ledger) => renderHook(() => useStockRoomView(data, 90, l)).result.current;

test("one row per design, with the Stock Room's own totals", () => {
  const view = make();
  const list = stockDesigns(view);
  const raha = list.find((d) => d.id === "Raha");
  expect(raha).toMatchObject({ units: 6, value: 6000, oneOffs: 1, level: "ok" });
  expect(raha.combos).toHaveLength(2);
  expect(list.reduce((a, d) => a + d.units, 0)).toBe(view.totals.trackedUnits);
  expect(list.reduce((a, d) => a + d.value, 0)).toBe(view.totals.value);
});

test("out of stock only when it was kept ready before", () => {
  const level = Object.fromEntries(stockDesigns(make()).map((d) => [d.id, d.level]));
  expect(level.Zoya).toBe("out");
  expect(level.Mira).toBe("mto");
  expect(levelOf({ units: 4, oneOffs: 0, kept: true })).toBe("low");
  expect(levelOf({ units: 0, oneOffs: 1, kept: true })).toBe("ok");
});

test("every piece has a place, and the places add up to the pieces in stock", () => {
  const view = make();
  const places = stockPlaces(view);
  expect(Object.fromEntries(places.map((p) => [p.id, p.units]))).toEqual({ gk: 3, ldh: 1, [TRANSIT]: 1, [NOT_PLACED]: 1 });
  expect(places.reduce((a, p) => a + p.units, 0)).toBe(view.totals.trackedUnits);
  expect(places.reduce((a, p) => a + p.value, 0)).toBe(view.totals.value);
  const raha = stockDesigns(view).find((d) => d.id === "Raha");
  expect(heldAt(raha, "gk")).toEqual({ units: 3, value: 3000, oneOffs: 1 });
  expect(heldAt(raha, TRANSIT)).toEqual({ units: 1, value: 1000, oneOffs: 0 });
});

test("still counts when locations are not set up", () => {
  const view = make({ installed: false });
  expect(stockPlaces(view)).toEqual([]);
  expect(stockDesigns(view).find((d) => d.id === "Raha").units).toBe(6);
});

test("sizes in order, XXL and 2XL together", () => {
  expect(sizeList({ XXL: 1, S: 2, "2XL": 1, M: 0 })).toEqual([["S", 2], ["2XL", 2]]);
});
