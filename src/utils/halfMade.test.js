jest.mock("../lib/supabaseClient", () => ({ supabase: {} }));
jest.mock("./fetchAllRows", () => ({ fetchAllRows: jest.fn() }));
import { rankHalfMadeFor, isProductionRole, validatePhoto } from "./halfMade";

const hm = (id, extra) => ({ id, status: "available", component_type: "top", moved_at: `2026-10-1${id}`, ...extra });

test("only available pieces of the same type, best match first", () => {
  const target = { component_type: "top" };
  const item = { product_name: "Mohsina - Orange Short Kalidaar Choga", size: "L", top_color: { name: "Orange" } };
  const pieces = [
    hm(1, { product_name: "Aabish Kurta", colors: "Pink", size: "M" }),
    hm(2, { product_name: "Mohsina - Orange Short Kalidaar Choga", colors: "Orange", size: "XL" }),
    hm(3, { product_name: "Mohsina Choga (Lxrts)", colors: "Pink / Orange", size: "L" }),
    hm(4, { product_name: "Mohsina - Orange Short Kalidaar Choga", status: "used" }),
    hm(5, { product_name: "Mohsina - Orange Short Kalidaar Choga", component_type: "bottom" }),
  ];
  const ranked = rankHalfMadeFor(target, item, pieces);
  expect(ranked.map((r) => r.piece.id)).toEqual([2, 3, 1]);
  expect(ranked[0].why).toEqual(["same product", "same colour"]);
  expect(ranked[1].why).toContain("same size");
});

test("roles and photo rules", () => {
  expect(isProductionRole("warehouse")).toBe(true);
  expect(isProductionRole("scan_station")).toBe(true);
  expect(isProductionRole("salesperson")).toBe(false);
  expect(validatePhoto({ type: "application/pdf", size: 10 })).toMatch(/JPEG or PNG/);
  expect(validatePhoto({ type: "image/png", size: 6 * 1048576 })).toMatch(/5 MB/);
  expect(validatePhoto({ type: "image/jpeg", size: 1000 })).toBeNull();
});

// ---- Release 16: exact matches (same rule as hm_item_key / hm_row_key) ----
import { itemMatchKey, halfMadeMatchKey, exactHalfMadeMatches } from "./halfMade";

test("exact match = same type, product, size and colour (case, punctuation and brackets ignored)", () => {
  const item = { product_name: "Mohsina - Orange Choga (LXRTS)", size: "L", top_color: { name: "Orange" } };
  // The same example the SQL check in r16_01 uses.
  expect(itemMatchKey("top", item)).toBe(halfMadeMatchKey({ component_type: "top", product_name: "mohsina orange choga", size: " l ", colors: "Orange" }));
  const pieces = [
    { id: 1, status: "available", component_type: "top", product_name: "Mohsina Orange Choga", size: "L", colors: "orange" },
    { id: 2, status: "available", component_type: "top", product_name: "Mohsina Orange Choga", size: "XL", colors: "Orange" },
    { id: 3, status: "available", component_type: "bottom", product_name: "Mohsina Orange Choga", size: "L", colors: "Orange" },
    { id: 4, status: "used", component_type: "top", product_name: "Mohsina Orange Choga", size: "L", colors: "Orange" },
    { id: 5, status: "available", component_type: "top", product_name: "Mohsina Orange Choga", size: "L", colors: "Pink" },
  ];
  expect(exactHalfMadeMatches("top", item, pieces).map((p) => p.id)).toEqual([1]);
});

test("two colours must both match, in order", () => {
  const item = { product_name: "Aabish Set", size: "M", top_color: "Pink", bottom_color: { name: "Gold" } };
  expect(itemMatchKey("top", item)).toBe(halfMadeMatchKey({ component_type: "top", product_name: "Aabish Set", size: "M", colors: "Pink / Gold" }));
  expect(itemMatchKey("top", item)).not.toBe(halfMadeMatchKey({ component_type: "top", product_name: "Aabish Set", size: "M", colors: "Pink" }));
});

// ---- Catalogue designs (r40_08): match on design + colour + fabric + garment + size ----
test("design lines match on the piece's own garment, not the full name", () => {
  const snap = { is_design: true, design_id: "D1", size: "M", design_colour: "Emerald Green", fabric: "Velvet", top: "Kurta", bottom: "Sharara" };
  const piece = { id: 9, status: "available", component_type: "top", product_name: "Raha - Emerald Green, Velvet, Kurta, Sharara", size: "M", colors: "", item_snapshot: snap };
  const line = { is_design: true, design_id: "d1", design_name: "Raha", product_name: "Raha - Emerald Green, Velvet, Kurta, Salwar", size: "M", design_colour: "emerald green", fabric: "Velvet", top: "Kurta", bottom: "Salwar" };
  // Same top, other bottom: the top matches, the bottom does not.
  expect(exactHalfMadeMatches("top", line, [piece]).map((p) => p.id)).toEqual([9]);
  expect(exactHalfMadeMatches("bottom", line, [{ ...piece, component_type: "bottom" }])).toEqual([]);
  // Other fabric or size: no match.
  expect(exactHalfMadeMatches("top", { ...line, fabric: "Silk" }, [piece])).toEqual([]);
  expect(exactHalfMadeMatches("top", { ...line, size: "L" }, [piece])).toEqual([]);
  // The SQL check in r40_08 uses this same pair.
  expect(itemMatchKey("top", { is_design: true, design_id: "D1", size: "M", design_colour: "Emerald Green", fabric: "Velvet", top: "Kurta", bottom: "Salwar" }))
    .toBe(halfMadeMatchKey({ component_type: "top", item_snapshot: { ...snap, design_id: "d1", design_colour: "emerald green" } }));
});

test("old products keep the name rule; a design line never matches an old-product piece by name", () => {
  const old = { id: 1, status: "available", component_type: "top", product_name: "Raha Kurta", size: "M", colors: "" };
  expect(exactHalfMadeMatches("top", { product_name: "Raha Kurta", size: "M" }, [old]).map((p) => p.id)).toEqual([1]);
  expect(exactHalfMadeMatches("top", { is_design: true, design_id: "D1", product_name: "Raha Kurta", size: "M" }, [old])).toEqual([]);
});

test("the picker ranks same-design pieces first, same garment above other garments", () => {
  const line = { is_design: true, design_id: "D1", size: "M", design_colour: "Emerald Green", fabric: "Velvet", top: "Kurta" };
  const pieces = [
    hm(1, { product_name: "Raha Kurta", size: "M" }),
    hm(2, { product_name: "x", size: "M", item_snapshot: { is_design: true, design_id: "D1", top: "Angrakha", fabric: "Velvet", design_colour: "Emerald Green" } }),
    hm(3, { product_name: "y", size: "M", item_snapshot: { is_design: true, design_id: "D1", top: "Kurta", fabric: "Velvet", design_colour: "Emerald Green" } }),
  ];
  const ranked = rankHalfMadeFor({ component_type: "top" }, line, pieces);
  expect(ranked.map((r) => r.piece.id)).toEqual([3, 2, 1]);
  expect(ranked[0].why).toEqual(["same design", "same top", "same fabric", "same colour", "same size"]);
});
