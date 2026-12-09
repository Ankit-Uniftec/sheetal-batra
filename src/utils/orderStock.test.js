import { stockActionFor, dupattaHintOf } from "./orderStock";

test("old lines keep today's stock movement", () => {
  expect(stockActionFor({ product_id: 5, sync_enabled: true, quantity: 2 })).toEqual({ kind: "lxrts", qty: 2 });
  expect(stockActionFor({ product_id: 5 })).toEqual({ kind: "product", qty: 1 });
  expect(stockActionFor({ product_name: "Customisation", is_charge: true }).kind).toBe("none");
});

test("design lines: only a ready piece moves stock; made to order moves nothing", () => {
  expect(stockActionFor({ product_id: "d", is_design: true, fulfilment: "ready", variation_id: "v2", quantity: 1 })).toEqual({ kind: "design-ready", qty: 1 });
  expect(stockActionFor({ product_id: "d", is_design: true, fulfilment: "make", variation_id: "v2" }).kind).toBe("none");
  expect(stockActionFor({ product_id: "d", is_design: true, fulfilment: "ready", variation_id: null }).kind).toBe("none");
  // a design line never falls back to the design's products.inventory (the "unlimited" marker)
  expect(stockActionFor({ product_id: "d", is_design: true }).kind).toBe("none");
});

test("dupatta choice sent to Shopify", () => {
  expect(dupattaHintOf({ is_design: true, includes_dupatta: true, dupatta_type: "Light Dupatta" })).toBe("light");
  expect(dupattaHintOf({ is_design: true, includes_dupatta: true, dupatta_type: "Heavy Dupatta" })).toBe("heavy");
  expect(dupattaHintOf({ is_design: true, includes_dupatta: false, dupatta_type: "Heavy Dupatta" })).toBe("without");
  expect(dupattaHintOf({ is_design: true, includes_dupatta: true, dupatta_type: "Organza Dupatta" })).toBe("with");
  expect(dupattaHintOf({ product_id: 5 })).toBeNull();
});
