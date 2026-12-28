import { rowPlaces, saleLocations } from "./saStockPlaces";

jest.mock("../../lib/supabaseClient", () => ({ supabase: {} }));
const locs = saleLocations([
  { id: "d", name: "GK Delhi Store", kind: "store", order_prefixes: ["GK2"], for_orders: true },
  { id: "l", name: "Ludhiana", kind: "store", order_prefixes: ["LDHC"], for_orders: true },
  { id: "o", name: "Ogaan", kind: "warehouse", for_orders: false },
], "Ludhiana Store");
const short = (list) => list.map((p) => [p.name || "?", p.qty, p.sizes.map((s) => `${s.size}${s.qty}`).join()]);

test("own store first, capped per size, the rest to confirm", () => {
  const byLocation = { d: { S: 1, M: 4 }, l: { M: 1 }, o: { L: 1 } };
  expect(short(rowPlaces({ tracked: true, total: 6, bySize: { S: 1, M: 3, L: 2 } }, { byLocation }, locs)))
    .toEqual([["Ludhiana", 1, "M1"], ["GK Delhi", 3, "S1,M2"], ["?", 2, "L2"]]);
});
test("a custom piece has one total", () => {
  expect(short(rowPlaces({ tracked: true, total: 2, bySize: null }, { byLocation: { d: { XXS: 1 } } }, locs))).toEqual([["GK Delhi", 1, "XXS1"], ["?", 1, ""]]);
});
test("nothing to say for made to order, unlimited or no records", () => {
  expect(rowPlaces({ tracked: true, unlimited: true, total: 9999 }, { byLocation: {} }, locs)).toEqual([]);
  expect(rowPlaces({ tracked: true, total: 1, bySize: { S: 1 } }, null, locs)).toEqual([]);
  expect(saleLocations(null, "x")).toBeNull();
});
