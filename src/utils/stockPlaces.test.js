import { placeField, placeLabel, placesFor, returnToPlaces, takeFromPlaces } from "./stockPlaces";
import { supabase } from "../lib/supabaseClient";

jest.mock("../lib/supabaseClient", () => ({ supabase: { rpc: jest.fn() } }));

const locations = [
  { id: "d", name: "GK Delhi Store", kind: "store", order_prefixes: ["DLC", "GK2"], for_orders: true },
  { id: "l", name: "Ludhiana", kind: "store", order_prefixes: ["LDHC"], for_orders: true },
  { id: "w", name: "Main Warehouse", kind: "warehouse", order_prefixes: [], for_orders: true },
  { id: "o", name: "Ogaan", kind: "warehouse", order_prefixes: [], for_orders: false },
];
const row = (location_id, qty, size = "M") => ({ variation_id: "v", size, location_id, qty });
const at = (o) => placesFor({ locations, variationId: "v", size: "M", productId: "p", storeName: "Ludhiana Store", ...o }).map((p) => [p.name, p.qty, p.own]);

test("the SA's own store first, partner locations never", () => {
  expect(at({ rows: [row("d", 1), row("l", 1), row("w", 2), row("o", 5)], free: 4 })).toEqual([["Ludhiana", 1, true], ["GK Delhi", 1, false], ["Main Warehouse", 2, false]]);
});
test("never more than the total in stock; the rest is to confirm", () => {
  expect(at({ rows: [row("d", 5), row("l", 1)], free: 3 })).toEqual([["Ludhiana", 1, true], ["GK Delhi", 2, false]]);
  expect(at({ rows: [row("d", 1)], free: 3 })).toEqual([["GK Delhi", 1, false], ["", 2, false]]);
  expect(at({ rows: [row("d", 1)], free: 0 })).toEqual([]);
});
test("pieces already in this order are spoken for", () => {
  const lines = [{ product_id: "p", variation_id: "v", size: "M", quantity: 1, stock_place: { id: "l" } }];
  expect(at({ rows: [row("d", 1), row("l", 1)], free: 1, lines })).toEqual([["GK Delhi", 1, false]]);
});
test("locations not set up on this database: nothing is shown", () => {
  expect(at({ rows: null, free: 3 })).toEqual([]);
  expect(at({ rows: [], locations: null, free: 3 })).toEqual([]);
});
test("the words on an order line", () => {
  expect(placeLabel({})).toBeNull();
  expect(placeLabel({ stock_place: placeField({ id: null }) }).text).toBe("Location to confirm");
  expect(placeLabel({ stock_place: placeField({ id: "l", name: "Ludhiana", own: false }) })).toEqual({ text: "Transfer from Ludhiana", kind: "move" });
  expect(placeLabel({ stock_place: placeField({ id: "l", name: "Ludhiana", own: true }) })).toEqual({ text: "Ludhiana", kind: "own" });
});
test("placing and cancelling call the database only for lines with a location, and never throw", async () => {
  supabase.rpc.mockReset();
  expect(await takeFromPlaces("o1", [{ stock_place: { id: null } }, { stock_place: { id: "d" }, custom_piece_id: "c" }])).toBeNull();
  await returnToPlaces({ id: "o1", items: [{}] });
  expect(supabase.rpc).not.toHaveBeenCalled();
  const saved = [{ stock_place: { id: null } }];
  supabase.rpc.mockResolvedValueOnce({ data: saved, error: null });
  expect(await takeFromPlaces("o1", [{ stock_place: { id: "d" } }])).toBe(saved);
  jest.spyOn(console, "error").mockImplementation(() => {});
  supabase.rpc.mockResolvedValue({ data: null, error: new Error("down") });
  expect(await takeFromPlaces("o1", [{ stock_place: { id: "d" } }])).toBeNull();
  await returnToPlaces({ id: "o1", items: [{ stock_place: { id: "d" } }] });
});
