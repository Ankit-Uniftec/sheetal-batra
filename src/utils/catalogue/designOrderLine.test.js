import {
  designChoiceLists, designLineFields, readyCount, readyBySize, repriceDesignLine, choiceOfLine, variationFor, isDesignLine, rulesFromRows,
  defaultDesignColour,
} from "./designOrderLine";

// Raha, as it would come from loadSellableDesigns(): real catalogue prices.
const raha = {
  product: { id: "p-raha", name: "Raha", base_price: 37500, discount_exempt_amount: 0, advance_standard_pct: null, advance_custom_pct: null },
  colours: [
    { id: "c1", colour: "Antique Mustard", active: true },
    { id: "c2", colour: "Emerald", active: true },
    { id: "c3", colour: "Old Rose", active: false },
  ],
  variations: [
    { id: "v1", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Without Dupatta", extra: "", active: true },
    { id: "v2", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Light Dupatta", extra: "", active: true },
    { id: "v3", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Heavy Dupatta", extra: "", active: true },
    { id: "v4", fabric: "Velvet", top: "Short Kurta", bottom: "Palazzo", dupatta: "Heavy Dupatta", extra: "", active: false },
  ],
  rules: [
    { id: "r-light", kind: "add", match: { dupatta: "Light Dupatta" }, amount: "5500", discount_exempt_amount: null, active: true },
    { id: "r-heavy", kind: "add", match: { dupatta: "Heavy Dupatta" }, amount: 15500, discount_exempt_amount: 2000, active: true },
    { id: "r-fixed", kind: "fixed", match: { colour: "Antique Mustard", dupatta: "Heavy Dupatta" }, amount: 54000, discount_exempt_amount: null, active: true },
  ],
  stock: [
    { variation_id: "v2", size: "M", inventory: 2 },
    { variation_id: "v2", size: "L", inventory: 0 },
    { variation_id: "v1", size: "M", inventory: -1 },
  ],
};
const settings = { advance_standard_pct: 25, advance_custom_pct: 50 };
const base = { colour: "Emerald", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", extra: "", size: "M" };

test("choice lists come from the active combinations", () => {
  const l = designChoiceLists(raha);
  expect(l.fabrics).toEqual(["Velvet"]);
  expect(l.dupattas).toEqual(["Without Dupatta", "Light Dupatta", "Heavy Dupatta"]);
});

test("stored rule rows are read with their own no-discount amount", () => {
  const r = rulesFromRows(raha.rules);
  expect(r[0]).toMatchObject({ amount: 5500, discount_exempt_amount: null });
  expect(r[1].discount_exempt_amount).toBe(2000);
});

test("listed combination: name, price, Standard and 25%", () => {
  const f = designLineFields(raha, { ...base, dupatta: "Light Dupatta" }, settings);
  expect(f.product_name).toBe("Raha - Emerald Velvet Long Kurta with Palazzo and Light Dupatta");
  expect(f.price).toBe(43000);
  expect(f.payment_order_type).toBe("Standard");
  expect(f.advance_pct).toBe(25);
  expect(f.variation_id).toBe("v2");
  expect(f.dupatta_type).toBe("Light Dupatta");
  expect(f.is_design).toBe(true);
});

test("heavy dupatta carries its no-discount amount; fixed rule wins for mustard", () => {
  expect(designLineFields(raha, { ...base, dupatta: "Heavy Dupatta" }, settings)).toMatchObject({ price: 53000, discount_exempt: 2000 });
  expect(designLineFields(raha, { ...base, colour: "Antique Mustard", dupatta: "Heavy Dupatta" }, settings).price).toBe(54000);
});

test("without dupatta: no dupatta in the name, no dupatta type", () => {
  const f = designLineFields(raha, { ...base, dupatta: "Without Dupatta" }, settings);
  expect(f.product_name).toBe("Raha - Emerald Velvet Long Kurta with Palazzo");
  expect(f.dupatta_type).toBeNull();
  expect(f.price).toBe(37500);
  expect(f.variation_id).toBe("v1");
});

test("a combination that is switched off or not listed is Custom at 50%", () => {
  const off = designLineFields(raha, { ...base, top: "Short Kurta", dupatta: "Heavy Dupatta" }, settings);
  expect(off).toMatchObject({ payment_order_type: "Custom", advance_pct: 50, listed_combination: false, variation_id: null });
  const other = designLineFields(raha, { ...base, bottom: "Sharara", dupatta: "Light Dupatta" }, settings);
  expect(other.payment_order_type).toBe("Custom");
  expect(other.price).toBe(43000); // starting price plus the dupatta rule
});

test("10 Dec: a colour the design does not have is still Standard, made to order (price unchanged)", () => {
  const f = designLineFields(raha, { ...base, colour: "Old Rose", dupatta: "Light Dupatta" }, settings);
  expect(f).toMatchObject({ payment_order_type: "Standard", design_colour_listed: false, price: 43000, fulfilment: "make" });
  expect(f.custom_why).toEqual([]);
});

test("15 Dec, the old catalogue's rules: Custom size or a changed chart measurement makes the line Custom", () => {
  const { measurementsOffChart } = require("./designOrderLine");
  const chartM = { Bust: 36, Waist: 30, Hip: 40 };
  const std = designLineFields(raha, { ...base, dupatta: "Light Dupatta", size: "M" }, settings,
    { sizeChart: chartM, measurements: { KurtaChogaKaftan: { Bust: 36, Waist: 30, Sleeve: 22 } } });
  expect(std).toMatchObject({ payment_order_type: "Standard", custom_why: [] });
  const changed = designLineFields(raha, { ...base, dupatta: "Light Dupatta", size: "M" }, settings,
    { sizeChart: chartM, measurements: { KurtaChogaKaftan: { Bust: 37 } } });
  expect(changed).toMatchObject({ payment_order_type: "Custom", custom_why: ["Measurements differ from the size chart"], advance_pct: 50 });
  const custom = designLineFields(raha, { ...base, dupatta: "Light Dupatta", size: "Custom" }, settings);
  expect(custom).toMatchObject({ payment_order_type: "Custom", custom_why: ["Custom size"] });
  expect(measurementsOffChart({ a: { Bust: 37 } }, chartM)).toBe(true);
  expect(measurementsOffChart({ a: { Bust: "" } }, chartM)).toBe(false);
  expect(measurementsOffChart({ a: { Bust: 40 } }, null)).toBe(false);
});

test("a customisation makes it Custom, kids % comes off the choice price, then customisations add", () => {
  const f = designLineFields(raha, { ...base, dupatta: "Light Dupatta" }, settings, { kidsPct: 10, additionals: [{ name: "Sleeves", price: 1000 }, { name: " ", price: 500 }] });
  expect(f.price).toBe(Math.round(43000 * 0.9 + 1000));
  expect(f.payment_order_type).toBe("Custom");
  expect(f.advance_pct).toBe(50);
});

test("the design's own advance overrides the setting", () => {
  const own = { ...raha, product: { ...raha.product, advance_standard_pct: 30, advance_custom_pct: 60 } };
  expect(designLineFields(own, { ...base, dupatta: "Light Dupatta" }, settings).advance_pct).toBe(30);
  expect(designLineFields(own, { ...base, bottom: "Sharara", dupatta: "Light Dupatta" }, settings).advance_pct).toBe(60);
});

test("ready pieces count only the exact combination and size, never below zero", () => {
  expect(readyCount(raha, { ...base, dupatta: "Light Dupatta" })).toBe(2);
  expect(readyCount(raha, { ...base, dupatta: "Light Dupatta", size: "L" })).toBe(0);
  expect(readyCount(raha, { ...base, dupatta: "Without Dupatta" })).toBe(0);
  expect(readyBySize(raha, { ...base, dupatta: "Light Dupatta" }, ["S", "M", "L"])).toEqual({ S: 0, M: 2, L: 0 });
  expect(variationFor(raha, { ...base, dupatta: "" }).id).toBe("v1");
});

test("ready is only kept for a listed combination", () => {
  expect(designLineFields(raha, { ...base, dupatta: "Light Dupatta" }, settings, { ready: true }).fulfilment).toBe("ready");
  expect(designLineFields(raha, { ...base, bottom: "Sharara", dupatta: "Light Dupatta" }, settings, { ready: true }).fulfilment).toBe("make");
});

test("cart change: dupatta removed reprices and renames; old products are left alone", () => {
  const line = { _id: "x", ...designLineFields(raha, { ...base, dupatta: "Heavy Dupatta" }, settings), top: "Long Kurta", bottom: "Palazzo", size: "M", includes_dupatta: true, color: { name: "Emerald" } };
  expect(line.price).toBe(53000);
  const changed = repriceDesignLine({ ...line, includes_dupatta: false }, raha, settings);
  expect(changed.price).toBe(37500);
  expect(changed.product_name).toBe("Raha - Emerald Velvet Long Kurta with Palazzo");
  expect(changed._id).toBe("x");
  const old = { product_id: 5, price: 100 };
  expect(repriceDesignLine(old, raha, settings)).toBe(old);
  expect(isDesignLine(old)).toBe(false);
});

test("cart change: a ready piece moved to a size with no stock becomes made to order", () => {
  const line = { ...designLineFields(raha, { ...base, dupatta: "Light Dupatta" }, settings, { ready: true }), top: "Long Kurta", bottom: "Palazzo", size: "M" };
  expect(line.fulfilment).toBe("ready");
  expect(repriceDesignLine({ ...line, size: "L" }, raha, settings).fulfilment).toBe("make");
  expect(choiceOfLine({ ...line, size: "L" })).toMatchObject({ dupatta: "Light Dupatta", size: "L", colour: "Emerald" });
});

describe("dupatta changed on a placed order (step 5b)", () => {
  const { dupattaChangeLine } = require("./designOrderLine");
  const placed = (dupatta, extra = {}) => ({
    ...designLineFields(raha, { ...base, dupatta }, settings), top: "Long Kurta", bottom: "Palazzo", size: "M",
    includes_dupatta: dupatta !== "Without Dupatta", dupatta_color: "Emerald Green", color: { name: "Emerald Green" }, quantity: 1, ...extra,
  });
  test("Light to Heavy moves the saved price by the rule difference", () => {
    const r = dupattaChangeLine(placed("Light Dupatta"), "Heavy Dupatta", raha, settings);
    expect(r.unitDelta).toBe(10000);
    expect(r.line).toMatchObject({ price: 53000, dupatta_type: "Heavy Dupatta", includes_dupatta: true, discount_exempt: 2000 });
    expect(r.line.product_name).toBe("Raha - Emerald Velvet Long Kurta with Palazzo and Heavy Dupatta");
  });
  test("removing the dupatta lowers the price and clears its colour", () => {
    const r = dupattaChangeLine(placed("Heavy Dupatta"), "Without Dupatta", raha, settings);
    expect(r.unitDelta).toBe(-15500);
    expect(r.line).toMatchObject({ price: 37500, dupatta_type: null, includes_dupatta: false, dupatta_color: null });
  });
  test("whatever else was sold in the price stays (customisation price)", () => {
    const r = dupattaChangeLine(placed("Light Dupatta", { price: 45000, customisation_price: 2000 }), "Heavy Dupatta", raha, settings);
    expect(r.line.price).toBe(55000);
  });
  test("ready pieces and kids lines are refused", () => {
    expect(dupattaChangeLine(placed("Light Dupatta", { fulfilment: "ready" }), "Heavy Dupatta", raha, settings).error).toMatch(/ready piece/);
    expect(dupattaChangeLine(placed("Light Dupatta", { isKids: true }), "Heavy Dupatta", raha, settings).error).toMatch(/kids/);
    expect(dupattaChangeLine({ product_id: 5 }, "Heavy Dupatta", raha, settings).error).toBeTruthy();
  });
});

// ---- r41: designs moved from the old catalogue list combinations per colour ----
import { variationFor as variationForR41 } from "./designOrderLine";
test("variationFor: the chosen colour's own combination wins, a colourless one serves the rest", () => {
  const design = {
    colours: [{ id: "c-red", colour: "Deep Red" }, { id: "c-ivory", colour: "Daisy Ivory" }, { id: "c-pink", colour: "Hot Pink" }],
    variations: [
      { id: "all", colour_id: null, fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "", extra: "" },
      { id: "red", colour_id: "c-red", fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "", extra: "" },
      { id: "ivory", colour_id: "c-ivory", fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "", extra: "" },
      { id: "ivory-off", colour_id: "c-ivory", fabric: "", top: "Kurta", bottom: "Dhoti", dupatta: "Dupatta", extra: "", active: false },
    ],
  };
  const pick = (colour, dupatta = "Without Dupatta") => variationForR41(design, { colour, top: "Kurta", bottom: "Dhoti", dupatta, fabric: "", extra: "" })?.id || null;
  expect(pick("deep red")).toBe("red");
  expect(pick("Daisy Ivory")).toBe("ivory");
  expect(pick("Hot Pink")).toBe("all");          // no row of its own: the colourless one
  expect(pick("Daisy Ivory", "Dupatta")).toBe(null); // switched off, and never another colour's row
});

test("a design opens on its main colour, else its first", () => {
  const cols = [{ colour: "Carnation Pink" }, { colour: "Daffodil Yellow" }, { colour: "Mint Green", active: false }];
  expect(defaultDesignColour({ product: { default_color: "Daffodil Yellow" }, colours: cols })).toBe("Daffodil Yellow");
  expect(defaultDesignColour({ product: { default_color: "Orange" }, colours: cols })).toBe("Carnation Pink");
  expect(defaultDesignColour({ product: {}, colours: [] })).toBe("");
});

test("15 Dec: a top or bottom other than the design's default makes the line Custom; colour and dupatta never do", () => {
  const withDefaults = { ...raha, product: { ...raha.product, default_top: "Long Kurta", default_bottom: "Palazzo" } };
  expect(designLineFields(withDefaults, { ...base, dupatta: "Light Dupatta" }, settings)).toMatchObject({ payment_order_type: "Standard", custom_why: [] });
  expect(designLineFields(withDefaults, { ...base, colour: "Old Rose", dupatta: "Heavy Dupatta" }, settings).custom_why).toEqual([]);
  const top = designLineFields(withDefaults, { ...base, top: "Short Kurta", dupatta: "Light Dupatta" }, settings);
  expect(top.custom_why).toEqual(expect.arrayContaining(["Top is not the design's default"]));
  expect(top).toMatchObject({ payment_order_type: "Custom", advance_pct: 50 });
  const bottom = designLineFields(withDefaults, { ...base, bottom: "Salwar", dupatta: "Light Dupatta" }, settings);
  expect(bottom.custom_why).toEqual(expect.arrayContaining(["Bottom is not the design's default"]));
});

test("a line that stops being the ready piece loses its location (release 59)", () => {
  const start = { is_design: true, fulfilment: "ready", top: "Long Kurta", bottom: "Palazzo", top_color: { name: "Emerald" }, bottom_color: { name: "Emerald" }, fabric: "Velvet", size: "M", quantity: 1, stock_place: { id: "l1" } };
  const made = repriceDesignLine({ ...start, fulfilment: "make" }, raha, settings);
  expect(made.fulfilment).toBe("make");
  expect(made.stock_place).toBeNull();
  expect(repriceDesignLine({ ...start, stock_place: undefined }, raha, settings).stock_place).toBeUndefined();
});
