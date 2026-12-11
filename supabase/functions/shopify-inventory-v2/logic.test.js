// Unit tests for shopify-inventory-v2/logic.ts (pure logic, no network).
// Run: node supabase/functions/shopify-inventory-v2/logic.test.js
// Loads the TypeScript through the Babel already installed with react-scripts.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const babel = require("@babel/core");

const src = fs.readFileSync(path.join(__dirname, "logic.ts"), "utf8");
const { code } = babel.transformSync(src, {
  filename: "logic.ts",
  presets: [require.resolve("@babel/preset-typescript")],
  plugins: [require.resolve("@babel/plugin-transform-modules-commonjs")],
});
const mod = { exports: {} };
new Function("module", "exports", code)(mod, mod.exports);
const L = mod.exports;

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log("ok -", name); };

t("toGid keeps GIDs, builds from numbers, leaves junk", () => {
  assert.strictEqual(L.toGid("gid://shopify/ProductVariant/12", "ProductVariant"), "gid://shopify/ProductVariant/12");
  assert.strictEqual(L.toGid(" 12 ", "Location"), "gid://shopify/Location/12");
  assert.strictEqual(L.toGid(12, "InventoryItem"), "gid://shopify/InventoryItem/12");
  assert.strictEqual(L.toGid("test", "Product"), "test");
  assert.strictEqual(L.toGid(null, "Product"), "");
});

const lvl = (loc, qty) => ({ location: { id: loc }, quantities: [{ name: "available", quantity: qty }] });

t("pickLevel: configured location wins and must exist", () => {
  assert.deepStrictEqual(L.pickLevel("gid://shopify/Location/1", lvl("gid://shopify/Location/1", 4), null), { locationId: "gid://shopify/Location/1", available: 4 });
  assert.ok("error" in L.pickLevel("gid://shopify/Location/1", null, null));
});

t("pickLevel: no location set → exactly one level required", () => {
  assert.deepStrictEqual(L.pickLevel("", null, [lvl("gid://shopify/Location/9", 0)]), { locationId: "gid://shopify/Location/9", available: 0 });
  assert.match(L.pickLevel("", null, [lvl("a", 1), lvl("b", 2)]).error, /several Shopify locations/);
  assert.match(L.pickLevel("", null, []).error, /not stocked/);
});

const product = {
  id: "gid://shopify/Product/1",
  variants: { nodes: [
    { id: "gid://shopify/ProductVariant/11", price: "12500.00", selectedOptions: [{ name: "Size", value: "S" }], inventoryItem: { id: "gid://shopify/InventoryItem/111", inventoryLevels: { nodes: [lvl("L", 3)] } } },
    { id: "gid://shopify/ProductVariant/12", price: "12500.00", selectedOptions: [{ name: "Size", value: "M" }], inventoryItem: { id: "gid://shopify/InventoryItem/112", inventoryLevels: { nodes: [lvl("L", 0)] } } },
    { id: "gid://shopify/ProductVariant/13", price: "0", selectedOptions: [{ name: "Size", value: "Custom Size" }], inventoryItem: { id: "x", inventoryLevels: { nodes: [lvl("L", 9)] } } },
  ] },
};

t("readingsFromProduct reads sizes, skips custom", () => {
  const r = L.readingsFromProduct(product, "");
  assert.strictEqual(r.length, 2);
  assert.deepStrictEqual(r.map((x) => [x.size, x.available, x.price]), [["S", 3, 12500], ["M", 0, 12500]]);
});

t("an untracked Shopify size is never read as stock", () => {
  const mto = { id: "p", variants: { nodes: [
    { id: "v1", price: "1", selectedOptions: [{ name: "Size", value: "S" }], inventoryItem: { id: "i1", tracked: false, inventoryLevels: { nodes: [lvl("L", 100)] } } },
    { id: "v2", price: "1", selectedOptions: [{ name: "Size", value: "M" }], inventoryItem: { id: "i2", tracked: true, inventoryLevels: { nodes: [lvl("L", 1)] } } },
  ] } };
  const r = L.readingsFromProduct(mto, "");
  assert.strictEqual(r[0].available, null);
  assert.match(r[0].error, /not tracked/);
  assert.strictEqual(r[1].available, 1);
  const p = L.planUpdates([{ id: "a", size: "S", inventory: 100, price: 1, shopify_variant_id: "v1", shopify_inventory_item_id: "i1" }], r);
  assert.strictEqual(p.updates.length, 0);
});

t("planUpdates writes only differences, reports unlinked sizes", () => {
  const rows = [
    { id: "a", size: "S", inventory: 5, price: 12500, shopify_variant_id: "gid://shopify/ProductVariant/11", shopify_inventory_item_id: "gid://shopify/InventoryItem/111" },
    { id: "b", size: "M", inventory: 0, price: 12500, shopify_variant_id: "12", shopify_inventory_item_id: null },
    { id: "c", size: "L", inventory: 2, price: 12500, shopify_variant_id: "" },
  ];
  const p = L.planUpdates(rows, L.readingsFromProduct(product, ""));
  assert.deepStrictEqual(p.unlinked, ["L"]);
  assert.strictEqual(p.updates.length, 2);
  assert.deepStrictEqual(p.updates[0], { id: "a", fields: { inventory: 3 }, size: "S", from: 5, to: 3 });
  assert.deepStrictEqual(p.updates[1].fields, { shopify_inventory_item_id: "gid://shopify/InventoryItem/112" });
  assert.strictEqual(p.updates[1].to, null);
});

t("planUpdates: a size with TWO Shopify variants keeps both rows, so the app total = Shopify's", () => {
  const two = { variants: { nodes: [
    ...product.variants.nodes,
    { id: "gid://shopify/ProductVariant/21", price: "12500.00", selectedOptions: [{ name: "Size", value: "S" }], inventoryItem: { id: "gid://shopify/InventoryItem/121", inventoryLevels: { nodes: [lvl("L", 0)] } } },
  ] } };
  const rows = [
    { id: "s1", size: "S", inventory: 3, price: 12500, shopify_variant_id: "11", shopify_inventory_item_id: "gid://shopify/InventoryItem/111" },
    { id: "s2", size: "S", inventory: 0, price: 12500, shopify_variant_id: "21", shopify_inventory_item_id: "gid://shopify/InventoryItem/121" },
  ];
  const p = L.planUpdates(rows, L.readingsFromProduct(two, ""));
  assert.strictEqual(p.updates.length, 0); // both mirror their own variant already
  assert.deepStrictEqual(p.unlinked, []);
});

t("planUpdates: a row copying another row's variant is kept at 0; customs ignored", () => {
  const rows = [
    { id: "a1", size: "S", inventory: 4, price: 12500, shopify_variant_id: "" },
    { id: "a2", size: "S", inventory: 1, price: 12500, shopify_variant_id: "11", shopify_inventory_item_id: "gid://shopify/InventoryItem/111" },
    { id: "a3", size: "S ", inventory: 2, price: 12500, shopify_variant_id: "11", shopify_inventory_item_id: "gid://shopify/InventoryItem/111" },
    { id: "c1", size: "Custom", inventory: 0, price: 0, shopify_variant_id: "13" },
  ];
  const p = L.planUpdates(rows, L.readingsFromProduct(product, ""));
  const byId = Object.fromEntries(p.updates.map((u) => [u.id, u.fields.inventory]));
  assert.deepStrictEqual(byId, { a3: 3, a1: 0, a2: 0 }); // a3 (most stock) keeps variant 11
  assert.deepStrictEqual(p.unlinked, []);
  const after = rows.filter((r) => r.id !== "c1").map((r) => ({ size: r.size.trim(), inventory: byId[r.id] ?? r.inventory }));
  assert.deepStrictEqual(L.inventoryMap(after), { S: 3 });
});

t("planUpdates links sizes by name when only the product id was entered", () => {
  const rows = [
    { id: "n1", size: " s", inventory: 7, price: 12500, shopify_variant_id: null },
    { id: "n2", size: "M", inventory: 0, price: 12500, shopify_variant_id: "gid://shopify/ProductVariant/999" }, // wrong id
    { id: "n3", size: "XXL", inventory: 2, price: 12500, shopify_variant_id: "" },
  ];
  const p = L.planUpdates(rows, L.readingsFromProduct(product, ""));
  assert.deepStrictEqual(p.linked.map((l) => [l.id, l.variantId]), [["n1", "gid://shopify/ProductVariant/11"], ["n2", "gid://shopify/ProductVariant/12"]]);
  const n1 = p.updates.find((u) => u.id === "n1");
  assert.deepStrictEqual(n1.fields, { inventory: 3, shopify_inventory_item_id: "gid://shopify/InventoryItem/111", shopify_variant_id: "gid://shopify/ProductVariant/11" });
  assert.strictEqual(p.updates.find((u) => u.id === "n2").fields.shopify_variant_id, "gid://shopify/ProductVariant/12");
  assert.deepStrictEqual(p.unlinked, ["XXL"]); // reported, never guessed
});

t("matchBySize refuses an ambiguous size", () => {
  assert.strictEqual(L.matchBySize("S", [{ size: "S" }, { size: "s " }]), null);
  assert.deepStrictEqual(L.matchBySize("free  size", [{ size: "Free Size" }]), { size: "Free Size" });
  assert.strictEqual(L.matchBySize("2XL", [{ size: "XXL" }]), null);
});

t("canonicalRow prefers linked, then most stock, then id", () => {
  assert.strictEqual(L.canonicalRow([{ id: "x", inventory: 9, shopify_variant_id: null }, { id: "y", inventory: 0, shopify_variant_id: "5" }]).id, "y");
  assert.strictEqual(L.canonicalRow([{ id: "b", inventory: 0, shopify_variant_id: "5" }, { id: "a", inventory: 0, shopify_variant_id: "5" }]).id, "a");
  assert.strictEqual(L.canonicalRow([]), null);
});

t("inventoryMap keeps sizes in stock only", () => {
  assert.deepStrictEqual(L.inventoryMap([{ size: "S", inventory: 2 }, { size: "M", inventory: 0 }, { size: "S", inventory: 1 }]), { S: 3 });
});

t("deltaFor: adjust needs a non-zero integer; set computes target − current", () => {
  assert.deepStrictEqual(L.deltaFor("adjust", 5, -2, null), { delta: -2 });
  assert.ok("error" in L.deltaFor("adjust", 5, 0, null));     // the old function turned 0 into −1
  assert.ok("error" in L.deltaFor("adjust", 5, 1.5, null));
  assert.deepStrictEqual(L.deltaFor("set", 3, null, 4), { delta: 1 });  // the stale-number case: Shopify 3, set 4 → +1
  assert.deepStrictEqual(L.deltaFor("set", 3, null, 3), { delta: 0 });
  assert.ok("error" in L.deltaFor("set", 3, null, -1));
});

t("isStale recognises the compare-and-swap error", () => {
  assert.ok(L.isStale([{ code: "CHANGE_FROM_QUANTITY_STALE", message: "x" }]));
  assert.ok(!L.isStale([{ code: "INVALID", message: "Location not found" }]));
});

t("soldProductIds takes synced lines only", () => {
  assert.deepStrictEqual(L.soldProductIds([{ items: [{ product_id: "p1", sync_enabled: true }, { product_id: "p2" }] }, { items: null }]), ["p1"]);
});

const reading = (variantId, available, extra = {}) => ({ variantId, size: "M", style: "", price: null, inventoryItemId: "gid://shopify/InventoryItem/" + variantId.split("/").pop(), available, error: null, ...extra });

t("planDesignUpdates copies only the linked variant's count", () => {
  const rows = [
    { id: "r1", size: "S", inventory: 0, link: "11" },                               // number form
    { id: "r2", size: "M", inventory: 2, link: "gid://shopify/ProductVariant/12" },  // unchanged
    { id: "r3", size: "L", inventory: 1, link: "99" },                               // no longer on Shopify
    { id: "r4", size: "XL", inventory: 0, link: "13" },                              // Shopify gave no count
  ];
  const readings = [
    reading("gid://shopify/ProductVariant/11", 3),
    reading("gid://shopify/ProductVariant/12", 2),
    reading("gid://shopify/ProductVariant/13", null, { error: "not stocked" }),
    reading("gid://shopify/ProductVariant/14", 5),                                   // not linked: ignored
  ];
  const p = L.planDesignUpdates(rows, readings);
  assert.deepStrictEqual(p.updates, [{ id: "r1", size: "S", from: 0, to: 3, inventoryItemId: "gid://shopify/InventoryItem/11" }]);
  assert.deepStrictEqual(p.unchanged, ["r2"]);
  assert.deepStrictEqual(p.missing, ["L"]);
  assert.deepStrictEqual(p.failed, ["XL: not stocked"]);
});

t("coloursForShopifyProducts finds design colours sold on the website", () => {
  const links = [{ id: "a", shopify_product_id: "101" }, { id: "b", shopify_product_id: "gid://shopify/Product/102" }, { id: "c", shopify_product_id: "103" }];
  assert.deepStrictEqual(L.coloursForShopifyProducts(["gid://shopify/Product/101", "gid://shopify/Product/102"], links), ["a", "b"]);
  assert.strictEqual(L.colourKey("a"), "c:a");
});

t("nextBatch rotates and wraps", () => {
  const ids = ["a", "b", "c", "d", "e"];
  assert.deepStrictEqual(L.nextBatch(ids, null, 2), { batch: ["a", "b"], cursor: "b" });
  assert.deepStrictEqual(L.nextBatch(ids, "b", 2), { batch: ["c", "d"], cursor: "d" });
  assert.deepStrictEqual(L.nextBatch(ids, "d", 2), { batch: ["e", "a"], cursor: "a" });
  assert.deepStrictEqual(L.nextBatch(ids, "z", 2), { batch: ["a", "b"], cursor: "b" });
  assert.deepStrictEqual(L.nextBatch(["a"], "a", 20), { batch: ["a"], cursor: "a" });
});

t("chunk splits evenly", () => {
  assert.deepStrictEqual(L.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});


// ─── 8 Dec 2026 sync repairs ─────────────────────────────────

t("size option: Size, Kurta Size, Age, stray spaces", () => {
  assert.ok(L.isSizeOption("Size"));
  assert.ok(L.isSizeOption("Size "));
  assert.ok(L.isSizeOption("Kurta Size"));
  assert.ok(L.isSizeOption("kurta  size"));
  assert.ok(L.isSizeOption("Age"));
  assert.ok(!L.isSizeOption("Style"));
  assert.ok(!L.isSizeOption("Colour"));
  assert.strictEqual(L.sizeOf({ selectedOptions: [{ name: "Kurta Size", value: " M " }] }), "M");
  assert.strictEqual(L.sizeOf({ selectedOptions: [{ name: "Age", value: "4-5 Years" }] }), "4-5 Years");
});

t("style: the non-size options, Default Title ignored", () => {
  assert.strictEqual(L.styleOf({ selectedOptions: [{ name: "Size", value: "M" }, { name: "Style", value: "With Light Dupatta" }] }), "With Light Dupatta");
  assert.strictEqual(L.styleOf({ selectedOptions: [{ name: "Size", value: "M" }] }), "");
  assert.strictEqual(L.styleOf({ selectedOptions: [{ name: "Title", value: "Default Title" }] }), "");
});

t("readings carry size and style for Kurta Size designs", () => {
  const product = { variants: { nodes: [
    { id: "v1", price: "100", selectedOptions: [{ name: "Kurta Size", value: "M" }, { name: "Style ", value: "Without Dupatta" }], inventoryItem: { id: "i1", inventoryLevels: { nodes: [lvl("loc", 2)] } } },
    { id: "v2", price: "120", selectedOptions: [{ name: "Kurta Size", value: "M" }, { name: "Style ", value: "With Dupatta" }], inventoryItem: { id: "i2", inventoryLevels: { nodes: [lvl("loc", 0)] } } },
    { id: "v3", price: "120", selectedOptions: [{ name: "Kurta Size", value: "Custom" }], inventoryItem: { id: "i3" } },
  ] } };
  const r = L.readingsFromProduct(product, "");
  assert.deepStrictEqual(r.map((x) => [x.variantId, x.size, x.style, x.available]), [["v1", "M", "Without Dupatta", 2], ["v2", "M", "With Dupatta", 0]]);
});

t("styleFits: with / without / light / heavy, spellings", () => {
  assert.ok(L.styleFits("without", "Without Dupatta"));
  assert.ok(!L.styleFits("without", "With Dupatta"));
  assert.ok(!L.styleFits("without", "Without Pants"));
  assert.ok(L.styleFits("with", "With Dupatta"));
  assert.ok(L.styleFits("with", "With Dupataa"));
  assert.ok(!L.styleFits("with", "Without Dupatta"));
  assert.ok(L.styleFits("light", "With Light Dupatta"));
  assert.ok(!L.styleFits("light", "With Heavy Dupatta"));
  assert.ok(L.styleFits("heavy", "Heavy Dupatta"));
  assert.ok(!L.styleFits("with", ""));
});

t("hintForProduct: name and has_dupatta, no guess when they disagree", () => {
  assert.strictEqual(L.hintForProduct({ name: "RAHA - MUSTARD KURTA WITH PALAZZO AND HEAVY DUPATTA (LXRTS)", has_dupatta: true }), "heavy");
  assert.strictEqual(L.hintForProduct({ name: "Raha - Mustard Kurta with Light Dupatta", has_dupatta: true }), "light");
  assert.strictEqual(L.hintForProduct({ name: "ENA - IVORY KURTA WITH PALAZZO AND DUPATTA (LXRTS)", has_dupatta: true }), "with");
  assert.strictEqual(L.hintForProduct({ name: "AABISAH - RED KURTA AND DHOTI (LXRTS)", has_dupatta: false }), "without");
  assert.strictEqual(L.hintForProduct({ name: "SARA - KURTA WITH SALWAR AND DUPATTA", has_dupatta: false }), null);
  assert.strictEqual(L.hintForProduct({ name: "X", has_dupatta: null }), null);
  assert.strictEqual(L.hintForProduct(null), null);
});

const vgid = (n) => `gid://shopify/ProductVariant/${n}`;
const twoStyles = new Map([[vgid(1), "Without Dupatta"], [vgid(2), "With Dupatta"]]);

t("rowForDupatta: picks the fitting variant", () => {
  const rows = [{ id: "a", inventory: 3, shopify_variant_id: vgid(1) }, { id: "b", inventory: 1, shopify_variant_id: vgid(2) }];
  assert.strictEqual(L.rowForDupatta(rows, twoStyles, "with").row.id, "b"); // the old rule took "a" (more stock)
  assert.strictEqual(L.rowForDupatta(rows, twoStyles, "without").row.id, "a");
});

t("rowForDupatta: keeps the old choice when unsure, and says why", () => {
  const rows = [{ id: "a", inventory: 3, shopify_variant_id: vgid(1) }, { id: "b", inventory: 0, shopify_variant_id: vgid(2) }];
  const noStock = L.rowForDupatta(rows, twoStyles, "with");
  assert.strictEqual(noStock.row, null);
  assert.match(noStock.note, /no stock/);
  assert.strictEqual(L.rowForDupatta(rows, twoStyles, null).row, null);
  assert.match(L.rowForDupatta(rows, twoStyles, "heavy").note, /No Shopify variant/);
  const lightHeavy = new Map([[vgid(1), "With Light Dupatta"], [vgid(2), "With Heavy Dupatta"]]);
  assert.match(L.rowForDupatta(rows, lightHeavy, "with").note, /More than one/);
  assert.strictEqual(L.rowForDupatta([rows[0]], twoStyles, "without").row, null); // one row: nothing to choose
});

t("website sales: designs found by Shopify product id", () => {
  const orders = [
    { items: [{ product_id: null, shopify_product_id: "gid://shopify/Product/11", sync_enabled: true }] },
    { items: [{ product_id: null, shopify_product_id: "12" }, { shopify_product_id: "" }] },
    { items: null },
  ];
  assert.deepStrictEqual(L.soldShopifyProductGids(orders).sort(), ["gid://shopify/Product/11", "gid://shopify/Product/12"]);
  const products = [{ id: "p1", shopify_product_id: "11" }, { id: "p2", shopify_product_id: "gid://shopify/Product/12" }, { id: "p3", shopify_product_id: "13" }];
  assert.deepStrictEqual(L.designsForShopifyProducts(L.soldShopifyProductGids(orders), products).sort(), ["p1", "p2"]);
  assert.deepStrictEqual(L.soldProductIds(orders), []); // the old reader found nothing: the bug
});

t("read sizes: first read plus pages keep one query small", () => {
  assert.ok(L.PRODUCTS_PER_QUERY * L.VARIANTS_FIRST_READ <= 150);
  assert.ok(L.VARIANTS_PER_PAGE <= 100);
});

console.log(`\n${n} passed`);
