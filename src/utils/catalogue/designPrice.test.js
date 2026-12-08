import {
  advancePctFor, buildDesignName, describeMatch, findClashes, hasDupatta, isListedCombination,
  orderAdvancePct, priceOf, ruleMatches,
} from "./designPrice";
import examples from "./priceExamples.json";

describe("design name", () => {
  test("full name in the confirmed order", () => {
    expect(buildDesignName("Raha", { colour: "Antique Mustard", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Light Dupatta" }))
      .toBe("Raha - Antique Mustard Velvet Long Kurta with Palazzo and Light Dupatta");
  });
  test("no dupatta drops 'and …'", () => {
    expect(buildDesignName("Raha", { colour: "Antique Mustard", fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Without Dupatta" }))
      .toBe("Raha - Antique Mustard Velvet Long Kurta with Palazzo");
  });
  test("missing parts are left out, spaces tidied", () => {
    expect(buildDesignName(" Zoya ", { colour: "Daisy  Ivory", top: "Anarkali" })).toBe("Zoya - Daisy Ivory Anarkali");
    expect(buildDesignName("Zoya", { colour: "Ivory", top: "Kurta", dupatta: "Heavy Dupatta" })).toBe("Zoya - Ivory Kurta and Heavy Dupatta");
    expect(buildDesignName("Zoya", {})).toBe("Zoya");
  });
  test("no-dupatta spellings", () => {
    ["", "Without Dupatta", "no dupatta", "NA", "None"].forEach((v) => expect(hasDupatta(v)).toBe(false));
    expect(hasDupatta("Light Dupatta")).toBe(true);
  });
});

describe("price: shared examples (same file checks the database copy)", () => {
  examples.cases.forEach((c, i) => {
    test(`case ${i + 1}: ${c.design} ${JSON.stringify(c.choice)}`, () => {
      const r = priceOf(examples.designs[c.design], c.choice);
      expect(r.price).toBe(c.price);
      expect(r.discountExempt).toBe(c.discountExempt);
      expect(r.fixedRule).toBe(c.fixedRule);
      expect(r.clash).toBe(c.clash);
    });
  });

  test("shows how the price was reached", () => {
    const r = priceOf(examples.designs.raha, { colour: "Emerald", dupatta: "Light Dupatta" });
    expect(r.parts).toEqual([{ label: "Starting price", amount: 37500 }, { label: "Light Dupatta", amount: 5500 }]);
  });

  test("rules match on every value, case and spaces ignored", () => {
    expect(ruleMatches({ colour: "Red", dupatta: "Heavy Dupatta" }, { colour: " red", dupatta: "HEAVY  dupatta" })).toBe(true);
    expect(ruleMatches({ colour: "Red", dupatta: "Heavy Dupatta" }, { colour: "Red" })).toBe(false);
    expect(ruleMatches({}, {})).toBe(true);
    expect(describeMatch({ dupatta: "Heavy Dupatta", colour: "Antique Mustard" })).toBe("Antique Mustard + Heavy Dupatta");
    expect(describeMatch({ size: "6XL" })).toBe("Size 6XL");
  });
});

describe("clashes are found before saving", () => {
  test("equally specific fixed rules with different amounts on one combination", () => {
    const combos = [{ colour: "Red", dupatta: "Heavy Dupatta" }, { colour: "Blue", dupatta: "Heavy Dupatta" }];
    expect(findClashes(examples.designs.clash.rules, combos)).toEqual([{ a: "c-a", b: "c-b", choice: combos[0] }]);
  });
  test("same amount, or no shared combination, is not a clash", () => {
    expect(findClashes(examples.designs.clash.rules, [{ colour: "Red", top: "Long Kurta" }])).toEqual([]);
    expect(findClashes(examples.designs.clash.rules, [{ colour: "Blue" }])).toEqual([]);
  });
});

describe("advance: setting, per-design override, listed combinations", () => {
  const variations = [
    { fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Light Dupatta", extra: "" },
    { fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Without Dupatta", extra: "" },
    { fabric: "Velvet", top: "Short Kurta", bottom: "Salwar", dupatta: "", extra: "", active: false },
  ];
  test("listed combination (colour and size ignored) = standard", () => {
    expect(isListedCombination(variations, { colour: "Any", size: "M", fabric: "velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Light Dupatta" })).toBe(true);
    expect(isListedCombination(variations, { fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "" })).toBe(true); // "" = Without Dupatta
  });
  test("a garment the design is not listed in, or a switched-off one = custom", () => {
    expect(isListedCombination(variations, { fabric: "Velvet", top: "Long Kurta", bottom: "Salwar", dupatta: "Light Dupatta" })).toBe(false);
    expect(isListedCombination(variations, { fabric: "Velvet", top: "Short Kurta", bottom: "Salwar", dupatta: "" })).toBe(false);
  });
  test("default 25 / 50, setting changes it, design overrides the setting", () => {
    expect(advancePctFor(null, null, true)).toBe(25);
    expect(advancePctFor(null, null, false)).toBe(50);
    const settings = { advance_standard_pct: 30, advance_custom_pct: 60 };
    expect(advancePctFor({}, settings, true)).toBe(30);
    expect(advancePctFor({ advance_standard_pct: null, advance_custom_pct: "40" }, settings, false)).toBe(40);
    expect(advancePctFor({ advance_standard_pct: 0 }, settings, true)).toBe(0); // 0 is a real choice, not "unset"
  });
  test("order % = highest line, as today", () => {
    expect(orderAdvancePct([25, 50, 25])).toBe(50);
    expect(orderAdvancePct([])).toBe(25);
    expect(orderAdvancePct([], { advance_standard_pct: 20 })).toBe(20);
  });
});

describe("minAdvancePctForOrder (payment page)", () => {
  const { minAdvancePctForOrder } = require("./designPrice");
  const s = { advance_standard_pct: 25, advance_custom_pct: 50 };
  test("old lines: today's 25 / 50, from the setting", () => {
    expect(minAdvancePctForOrder([{ payment_order_type: "Standard" }], "Standard", s)).toBe(25);
    expect(minAdvancePctForOrder([{ payment_order_type: "Standard" }, { payment_order_type: "Custom" }], "Custom", s)).toBe(50);
    expect(minAdvancePctForOrder([{}], "Custom", s)).toBe(50); // line without a type follows the order
    expect(minAdvancePctForOrder([{ payment_order_type: "Standard" }], "Standard", { advance_standard_pct: 30, advance_custom_pct: 60 })).toBe(30);
  });
  test("settings missing: 25 / 50", () => {
    expect(minAdvancePctForOrder([{ payment_order_type: "Custom" }], "Custom", null)).toBe(50);
    expect(minAdvancePctForOrder([], "Standard", null)).toBe(25);
  });
  test("design lines carry their own %; the order takes the highest", () => {
    expect(minAdvancePctForOrder([{ is_design: true, advance_pct: 30 }, { payment_order_type: "Standard" }], "Standard", s)).toBe(30);
    expect(minAdvancePctForOrder([{ is_design: true, advance_pct: 60, payment_order_type: "Custom" }, { payment_order_type: "Custom" }], "Custom", s)).toBe(60);
    expect(minAdvancePctForOrder([{ is_design: true, advance_pct: 20 }], "Standard", s)).toBe(20);
    expect(minAdvancePctForOrder([{ is_design: true, advance_pct: null, payment_order_type: "Custom" }], "Custom", s)).toBe(50);
  });
});
