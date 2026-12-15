import {
  blankDraft, buildCombos, comboKey, comboLabel, draftFromRows, priceTable, rowsForSave, validateDesign,
} from "./designModel";

const raha = () => ({
  ...blankDraft("All Stores"),
  name: "Raha",
  basePrice: 37500,
  sizes: ["S", "M", "L"],
  colours: [{ colour: "Antique Mustard" }, { colour: "Emerald" }],
  options: { fabric: ["Velvet"], top: ["Long Kurta"], bottom: ["Palazzo"], dupatta: ["Without Dupatta", "Light Dupatta", "Heavy Dupatta"], extra: [] },
  rules: [
    { kind: "add", match: { dupatta: "Light Dupatta" }, amount: 5500 },
    { kind: "add", match: { dupatta: "Heavy Dupatta" }, amount: 15500 },
  ],
});

describe("combinations", () => {
  test("every ticked option, switched-off ones kept but marked", () => {
    const off = [comboKey({ fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Heavy Dupatta" })];
    const combos = buildCombos(raha().options, off);
    expect(combos).toHaveLength(3);
    expect(combos.filter((c) => c.active)).toHaveLength(2);
  });
  test("Without Dupatta and blank are the same combination", () => {
    expect(comboKey({ top: "Kurta", dupatta: "Without Dupatta" })).toBe(comboKey({ top: "Kurta", dupatta: "" }));
  });
  test("label leaves out the design and colour", () => {
    expect(comboLabel({ fabric: "Velvet", top: "Long Kurta", bottom: "Palazzo", dupatta: "Light Dupatta" })).toBe("Velvet Long Kurta with Palazzo and Light Dupatta");
  });
});

describe("price table", () => {
  test("Raha: 2 colours × 3 dupatta choices with real prices", () => {
    const rows = priceTable(raha());
    expect(rows).toHaveLength(6);
    const prices = rows.filter((r) => r.colour === "Emerald").map((r) => r.price);
    expect(prices).toEqual([37500, 43000, 53000]);
    expect(rows[1].name).toBe("Raha - Antique Mustard Velvet Long Kurta with Palazzo and Light Dupatta");
  });
  test("a size rule adds a row per size", () => {
    const d = raha();
    d.rules.push({ kind: "add", match: { size: "L" }, amount: 1000 });
    const rows = priceTable(d);
    expect(rows).toHaveLength(18);
    expect(rows.find((r) => r.colour === "Emerald" && r.size === "L" && r.combo.endsWith("Heavy Dupatta")).price).toBe(54000);
  });
});

describe("checks before saving", () => {
  test("a good design passes", () => {
    expect(validateDesign(raha())).toEqual([]);
  });
  test("name must be the design only, and unique", () => {
    const d = { ...raha(), name: "Raha Long Kurta" };
    expect(validateDesign(d).join(" ")).toMatch(/design only/);
    expect(validateDesign(raha(), { existingNames: ["raha"] }).join(" ")).toMatch(/already called/);
    expect(validateDesign({ ...raha(), name: "Emerald Raha" }, { colourNames: ["Emerald"] }).join(" ")).toMatch(/contains a colour/);
  });
  test("missing price, colour, top, sizes are listed", () => {
    const d = { ...blankDraft(), name: "Zoya" };
    const errs = validateDesign(d).join(" | ");
    expect(errs).toMatch(/starting price/);
    expect(errs).toMatch(/at least one colour/);
    expect(errs).toMatch(/at least one top/);
  });
  test("clashing fixed prices are refused", () => {
    const d = raha();
    d.rules.push({ kind: "fixed", match: { colour: "Emerald" }, amount: 40000 });
    d.rules.push({ kind: "fixed", match: { dupatta: "Heavy Dupatta" }, amount: 50000 });
    expect(validateDesign(d).join(" ")).toMatch(/both set a fixed price for Raha - Emerald Velvet Long Kurta with Palazzo and Heavy Dupatta/);
  });
  test("advance override must be 0–100 or empty", () => {
    expect(validateDesign({ ...raha(), advanceCustom: 120 }).join(" ")).toMatch(/0 to 100/);
    expect(validateDesign({ ...raha(), advanceStandard: "", advanceCustom: 40 })).toEqual([]);
  });
});

describe("rows to save, and back", () => {
  test("product keeps old columns filled and saves the advance override", () => {
    const { product, colours, variations, rules } = rowsForSave({ ...raha(), advanceCustom: "40" });
    expect(product).toMatchObject({ name: "Raha", is_design: true, base_price: 37500, top_options: ["Long Kurta"], has_dupatta: true, advance_standard_pct: null, advance_custom_pct: 40 });
    expect(colours.map((c) => c.colour)).toEqual(["Antique Mustard", "Emerald"]);
    expect(variations.map((v) => v.dupatta)).toEqual(["Without Dupatta", "Light Dupatta", "Heavy Dupatta"]);
    expect(rules[0]).toMatchObject({ kind: "add", match: { dupatta: "Light Dupatta" }, amount: 5500 });
  });
  test("a saved design opens with the same choices", () => {
    const r = rowsForSave(raha());
    const back = draftFromRows({ id: "p1", ...r.product }, r.colours, r.variations, r.rules);
    expect(back.options.dupatta).toEqual(["Without Dupatta", "Light Dupatta", "Heavy Dupatta"]);
    expect(back.colours.map((c) => c.colour)).toEqual(["Antique Mustard", "Emerald"]);
    expect(priceTable(back).map((x) => x.price)).toEqual(priceTable(raha()).map((x) => x.price));
  });
});

describe("extras", () => {
  const withPotli = () => ({ ...raha(), options: { ...raha().options, dupatta: [], extra: ["Potli"] }, rules: [] });
  test("a ticked extra is optional: sold with and without it", () => {
    expect(buildCombos(withPotli().options).map(comboLabel)).toEqual(["Velvet Long Kurta with Palazzo", "Velvet Long Kurta with Palazzo + Potli"]);
  });
  test("15 Dec: opening and saving switches every mix of the options that are on", () => {
    const sold = [{ top: "Kurta", extra: "" }, { top: "Dress", extra: "Slip" }].map((x) => ({ fabric: "", bottom: "", dupatta: "", active: true, ...x }));
    const back = draftFromRows({ id: "p", name: "Aamish" }, [{ colour: "Ivory" }], [...sold, { ...sold[1], colour_id: "c", active: false }]);
    expect(back.off).toEqual([]);
    expect(rowsForSave(back).variations.filter((v) => v.active).map((v) => [v.top, v.extra]).sort())
      .toEqual([["Dress", ""], ["Dress", "Slip"], ["Kurta", ""], ["Kurta", "Slip"]]);
  });
  test("15 Dec: an option only a switched-off combination uses is not an option any more", () => {
    const rows = [{ dupatta: "Light Dupatta", active: true }, { dupatta: "Without Dupatta", active: false }]
      .map((x) => ({ fabric: "", top: "Kurta", bottom: "Salwar", extra: "", ...x }));
    const back = draftFromRows({ id: "p", name: "Aabroo", default_top: "Kurta", default_bottom: "Salwar", default_color: "Ivory" }, [{ colour: "Ivory" }], rows);
    expect(back.options.dupatta).toEqual(["Light Dupatta"]);
    expect(back).toMatchObject({ defaultTop: "Kurta", defaultBottom: "Salwar", defaultColour: "Ivory" });
    expect(rowsForSave({ ...back, options: { ...back.options, top: ["Choga", "Kurta"] } }).product).toMatchObject({ default_top: "Kurta", default_color: "Ivory" });
  });
});
