import { loadDesignShopify } from "./designShopify";

// A tiny stand-in for the Supabase query builder: every call chains, awaiting gives the table's rows.
const TABLES = {
  design_colours: [{ id: "c1", colour: "Red", active: true }, { id: "c2", colour: "Blue", active: true }],
  design_variations: [
    { id: "any1", colour_id: null, top: "Kurta", bottom: "Palazzo", dupatta: "Dupatta", extra: "", fabric: "", active: true },
    { id: "any2", colour_id: null, top: "Kurta", bottom: "Salwar", dupatta: "", extra: "", fabric: "", active: true },
    { id: "red1", colour_id: "c1", top: "Kurta", bottom: "Palazzo", dupatta: "Dupatta", extra: "", fabric: "", active: true },
  ],
  colour_shopify_links: [],
  product_variants: [{ id: "pv1", variation_id: "red1", size: "M", inventory: 2, variant_shopify_links: [{ shopify_variant_id: "v9", role: "stock", store: "india" }] }],
};
jest.mock("../../lib/supabaseClient", () => {
  const builder = (table) => {
    const b = {};
    ["select", "eq", "order", "range", "in", "not"].forEach((m) => { b[m] = () => b; });
    b.then = (ok) => Promise.resolve({ data: TABLES[table], error: null }).then(ok);
    return b;
  };
  return { supabase: { from: (t) => builder(t) } };
});

test("a design's sizes load (paged read) and shared combinations are offered per colour", async () => {
  const colours = await loadDesignShopify("d1");
  const red = colours.find((c) => c.colour === "Red");
  const blue = colours.find((c) => c.colour === "Blue");
  // Red has its own Kurta/Palazzo row (with its size and link); Kurta/Salwar is shared and offered as a template
  expect(red.combos.map((c) => [c.id, !!c.template])).toEqual([["red1", false], ["any2", true]]);
  expect(red.combos[0].sizes[0]).toMatchObject({ size: "M", link: "v9" });
  // Blue has none of its own: both shared combinations are offered
  expect(blue.combos.map((c) => c.id)).toEqual(["any1", "any2"]);
  expect(blue.productId).toBe("d1");
});
