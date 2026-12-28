import { readDesignFile, optionIndex, designExportRows, combinationExportRows, DESIGN_COLUMNS, DESIGN_TEMPLATE_ROWS, designGuideRows } from "./designCsv";

const options = optionIndex([
  { kind: "top", value: "Kurta" }, { kind: "top", value: "Long Kurta" }, { kind: "top", value: "Long Chauga", aliases: ["Long Choga"] }, { kind: "top", value: "Chauga", aliases: ["Choga"] },
  { kind: "bottom", value: "Palazzo" }, { kind: "bottom", value: "Salwar" },
  { kind: "dupatta", value: "Dupatta" }, { kind: "dupatta", value: "Without Dupatta" },
]);
const ctx = {
  options, colours: ["Burnt Orange", "Mint Green", "Red"], designNames: [{ name: "Aabish", store_category: "All Stores" }],
  skus: new Set(["SKU-4138"]), collections: [{ id: "c1", name: "Firozah" }],
};
const read = (data) => readDesignFile({ headers: DESIGN_COLUMNS, data }, ctx);
const base = {
  design: "Raha", store_category: "", base_price: "37500", sizes: "S|M|L", colour: "Burnt Orange",
  top_options: "Kurta|Long Chauga", bottom_options: "Palazzo|Salwar", dupatta_options: "Dupatta|Without Dupatta",
};

test("the template's example imports, guide lines and all", () => {
  const data = [...DESIGN_TEMPLATE_ROWS, ...designGuideRows()].map((r) => ({ ...r, design: r.design.replace(" (EXAMPLE - DELETE BEFORE IMPORT)", "") }));
  const { designs, fileErrors } = read(data);
  expect(fileErrors).toEqual([]);
  expect(designs).toHaveLength(1);
  expect(designs[0].errors).toEqual([]);
  expect(designs[0].draft.colours.map((c) => c.colour)).toEqual(["Burnt Orange", "Mint Green"]);
  expect(designs[0].combos).toBe(7);                              // 2 tops x 2 bottoms x 2 dupattas, one switched off
  expect(designs[0].draft.rules).toEqual([
    expect.objectContaining({ kind: "add", match: { top: "Long Kurta" }, amount: 2000 }),
    expect.objectContaining({ kind: "add", match: { size: "2XL" }, amount: 1500 }),
  ]);
});

test("one design over several rows; later rows may leave design columns blank", () => {
  const { designs } = read([{ ...base, collections: "Firozah", on_sale: "yes" }, { colour: "Mint Green" }, { design: "Raha", colour: "Red" }]);
  expect(designs).toHaveLength(1);
  expect(designs[0]).toMatchObject({ onSale: true, collectionIds: ["c1"], errors: [] });
  expect(designs[0].rows).toEqual([2, 3, 4]);
});

test("old spellings are read as the list's, anything else unknown is refused", () => {
  const { designs } = read([{ ...base, top_options: "Kurta|Long Choga" }]);
  expect(designs[0].errors).toEqual([]);
  expect(designs[0].draft.options.top).toEqual(["Kurta", "Long Chauga"]);
  expect(designs[0].notes[0]).toMatch(/Long Choga" read as "Long Chauga/);
  expect(read([{ ...base, top_options: "Kurtaa" }]).designs[0].errors[0]).toMatch(/top "Kurtaa" is not in the top list/);
});

test("design rows that disagree, unknown colours, existing SKUs and taken names are refused", () => {
  expect(read([base, { design: "Raha", base_price: "40000", colour: "Red" }]).designs[0].errors[0]).toMatch(/base_price "40000" differs/);
  expect(read([{ ...base, colour: "Teal" }]).designs[0].errors[0]).toMatch(/colour "Teal" is not in the colour list/);
  expect(read([{ ...base, design_sku: "SKU-4138" }]).designs[0].errors[0]).toMatch(/already exists/);
  expect(read([{ ...base, design: "Aabish" }]).designs[0].errors.join(" ")).toMatch(/already called "Aabish"/);
  expect(read([{ ...base, collections: "Nope" }]).designs[0].errors[0]).toMatch(/No collection called "Nope"/);
});

test("price rules and switched-off combinations are checked against the design", () => {
  const ok = read([{ ...base, price_rules: "colour=Burnt Orange&top=Kurta:=40000; size=L:-500", combinations_off: "Kurta, Salwar, Dupatta" }]).designs[0];
  expect(ok.errors).toEqual([]);
  expect(ok.draft.rules).toEqual([
    expect.objectContaining({ kind: "fixed", match: { colour: "Burnt Orange", top: "Kurta" }, amount: 40000 }),
    expect.objectContaining({ kind: "add", match: { size: "L" }, amount: -500 }),
  ]);
  expect(ok.draft.off).toHaveLength(1);
  expect(read([{ ...base, price_rules: "top=Chauga:+100" }]).designs[0].errors[0]).toMatch(/has no top "Chauga"/);
  expect(read([{ ...base, combinations_off: "Kurta, Sharara" }]).designs[0].errors[0]).toMatch(/is not a combination/);
});

test("a design exports in the columns it imports from", () => {
  const rows = designExportRows([{
    product: { sku_id: "SKU-5000", name: "Raha", store_category: "All Stores", base_price: 37500, available_size: ["S", "M"], is_draft: false },
    colours: [{ colour: "Mint Green", sort_order: 20 }, { colour: "Burnt Orange", sort_order: 10, image_url: "x.jpg" }],
    variations: [
      { top: "Kurta", bottom: "Palazzo", dupatta: "Dupatta", active: true },
      { top: "Kurta", bottom: "Palazzo", dupatta: "Without Dupatta", active: false },
    ],
    rules: [{ kind: "add", match: { size: "M" }, amount: 1500, active: true }],
    collections: ["Firozah"],
  }]);
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ design_sku: "SKU-5000", colour: "Burnt Orange", colour_image_url: "x.jpg", top_options: "Kurta", dupatta_options: "Dupatta|Without Dupatta",
    combinations_off: "Kurta, Palazzo, Without Dupatta", price_rules: "size=M:+1500", on_sale: "yes", collections: "Firozah" });
  // and reads back (the SKU removed, as for a new design)
  const back = read(rows.map((r) => ({ ...r, design_sku: "" })));
  expect(back.designs[0].errors).toEqual([]);
  expect(back.designs[0].combos).toBe(1);
});

test("combinations export with the values a stock order names them by", () => {
  const rows = combinationExportRows([
    { product: { design_combo: true, name: "Raha - Kurta, Palazzo", design_sku: "SKU-5000", design_name: "Raha", design_colour: "", design_colours: ["Red", "Gold"],
      combo: { top: "Kurta", bottom: "Palazzo", dupatta: "Dupatta", extra: "", sku: "", active: true } }, stock: { sizes: ["S", "M"], total: 2 }, status: "low" },
    { product: { name: "Old product" }, stock: { sizes: [], total: 0 } },
  ]);
  expect(rows).toEqual([expect.objectContaining({ sku_id: "", design_sku: "SKU-5000", color: "Red|Gold", top: "Kurta", dupatta_type: "Dupatta", sizes: "S|M", on_hand: 2 })]);
});

test("gender and category: read from the file, checked against the lists, and exported", () => {
  const base = { design: "Raha", base_price: "100", colour: ctx.colours[0], top_options: "Kurta", sizes: "M" };
  const tags = { ready: true, categories: ["Suits", "Gowns"] };
  const one = (extra, more = { tags }) => readDesignFile({ headers: Object.keys({ ...base, ...extra }), data: [{ ...base, ...extra }] }, { ...ctx, ...more }).designs[0];
  expect(one({ genders: "women|Kids", categories: "suits" }).draft).toMatchObject({ genders: ["Women", "Kids"], categories: ["Suits"] });
  expect(one({}).draft).toMatchObject({ genders: [], categories: [] }); // both optional
  expect(one({ genders: "Ladies", categories: "Capes" }).errors.join(" ")).toMatch(/genders "Ladies".*No category called "Capes"/);
  expect(one({}, {}).draft.genders).toBeUndefined(); // fields not on this database yet
  expect(designExportRows([{ product: { name: "Raha", genders: ["Women"], categories: ["Suits", "Gowns"] } }])[0]).toMatchObject({ genders: "Women", categories: "Suits|Gowns" });
});

test("the template's example row itself is never imported", () => {
  expect(read(DESIGN_TEMPLATE_ROWS).designs[0].errors[0]).toMatch(/template's example design/);
});
