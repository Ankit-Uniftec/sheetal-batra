import React, { useMemo, useState } from "react";
import {
  Topline, SearchField, FilterButton, FilterDrawer, Facet, ActiveFilters, ProductCell, StockBadge, usePaged, SizeSummary,
  Icon, SearchSelect, FormModal, Seg, Modal, Badge, SaleSwitch,
} from "./StockRoomUi";
import { AdvanceSettingsCard } from "./DesignsScreen";
import { loadDesignsForExport } from "../../utils/catalogue/designData";
import { DESIGN_COLUMNS, COMBINATION_COLUMNS, designExportRows, combinationExportRows } from "./designCsv";
import { FormSection, PField, FieldRow, Combo } from "./ProductFormUi";
import { formatUnits, formatInr, sizeLabel, SIZE_SCALE, CUSTOM_SIZE, TYPE_LABELS, TYPE_LXRTS, TYPE_CUSTOM, TYPE_MTO, collectionLabel, isDesignRow, comboLabel, saleState, formatDay } from "./stockRoomModel";
import { loadProductsForExport } from "./stockRoomData";
import { CSV_COLUMNS, buildCsv, downloadCsv } from "../../components/AddProduct/csvHelpers";
import { shopifyNumber } from "../../utils/shopifyInventory";
import NoDiscountBulk from "./NoDiscountBulk";
import { CategoriesWindow } from "./TagFields";
import { categoryOptions, genderFilterOptions, matchesTags, tagLabel, tagText } from "../../utils/catalogue/productTags";
import { allCelebs, celebsFor } from "../../utils/catalogue/celebrities";
import { listingName } from "../../utils/storeCategory";
import { isAccessory } from "../../utils/catalogue/accessories";

// The Shopify ID moved into the product's detail view: a 34-character GID in
// every row pushed the useful columns off-screen on anything but a wide monitor.

const TYPE_DESIGN = "design";
const TYPE_ACCESSORY = "accessory";
const TYPE_OPTIONS = [
  { value: TYPE_DESIGN, label: "Design" },
  { value: TYPE_LXRTS, label: "LXRTS" },
  { value: TYPE_CUSTOM, label: "Custom piece" },
  { value: TYPE_MTO, label: "Made to order" },
  { value: TYPE_ACCESSORY, label: "Accessory" },
];

const STATUS_OPTIONS = [
  { value: "ok", label: "In stock" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Out of stock" },
  { value: "mto", label: "Made to order (design, no ready piece)" },
  { value: "unlimited", label: "Unlimited" },
  { value: "untracked", label: "Not tracked" },
];

const SHOW_OPTIONS = [
  { value: "designs", label: "Designs" },
  { value: "combos", label: "All combinations" },
  { value: "archived", label: "Archived" },
];
const SALE_OPTIONS = [
  { value: "on", label: "On" },
  { value: "part", label: "Partly off" },
  { value: "off", label: "Switched off" },
  { value: "draft", label: "Draft" },
];
const isDesign = (r) => r.isDesignGroup || isDesignRow(r);
// "Worn by" names (r49_01): every name of a design, or the names of one combination's look.
const rowCelebs = (r) => {
  const p = r.product || {};
  if (!p.celebs?.length) return [];
  if (r.isDesignGroup || !p.combo) return allCelebs(p);
  return celebsFor(p, { ...p.combo, colour: p.design_colour });
};
const rowColours = (r) => (r.isDesignGroup ? r.combos.map((c) => c.product.design_colour) : [r.product.design_colour || r.product.default_color])
  .map((c) => String(c || "").trim()).filter(Boolean);

const YES_NO = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }];
const SIZE_FILTER = [...SIZE_SCALE, CUSTOM_SIZE].map((s) => ({ value: s, label: s }));
const DATA_STATES = [
  { value: "dupShopify", label: "Shares a Shopify ID" },
  { value: "noVariants", label: "LXRTS with no sizes in stock records" },
  { value: "noSizes", label: "No sizes listed" },
  { value: "noCollection", label: "In no collection" },
  { value: "noDiscount", label: "Has a no-discount amount" },
];

const EXPORT_STOCK = [
  { value: "", label: "Any status" },
  { value: "held", label: "Has stock on hand" },
  { value: "ok", label: "In stock" },
  { value: "low", label: "Low" },
  { value: "out", label: "Out of stock" },
  { value: "mto", label: "Made to order" },
];

const NO_YEAR = "none";
/** The years in use, newest first, plus "No year set". Empty until a collection has a year. */
const collectionYearOptions = (ledger) => {
  const years = [...new Set((ledger?.collections || []).map((c) => c.year).filter(Boolean))].sort((a, b) => b - a);
  return years.length ? [...years.map((y) => ({ value: String(y), label: String(y) })), { value: NO_YEAR, label: "No year set" }] : [];
};
const collectionsOf = (ledger, id) => (ledger?.collectionsByProduct?.[id] || []).map((c) => ledger.collectionsById[c]).filter(Boolean);
const inCollectionYear = (ledger, id, year) => {
  const list = collectionsOf(ledger, id);
  return year === NO_YEAR ? !list.some((c) => c.year) : list.some((c) => String(c.year) === year);
};

/** Every product (or a filtered set) in the Add Product CSV columns — the same file the importer reads. */
async function downloadProductsCsv(view, rows) {
  const shown = new Set(rows.map((r) => r.id));
  const full = (await loadProductsForExport()).filter((p) => shown.has(p.id));
  const headers = [...CSV_COLUMNS, "type", "on_hand", "stock_value", "shopify_product_id", "no_discount_amount", "collection", "collection_year", "genders", "categories"];
  const data = full.map((p) => {
    const r = view.rowsById[p.id];
    return {
      sku_id: p.sku_id, name: p.name, image_url: p.image_url, base_price: p.base_price,
      top_options: (p.top_options || []).join("|"), bottom_options: (p.bottom_options || []).join("|"),
      default_top: p.default_top, default_bottom: p.default_bottom, default_color: p.default_color,
      store_category: p.store_category, has_dupatta: p.has_dupatta ? "yes" : "no",
      default_dupatta_color: p.default_dupatta_color, is_custom_piece: p.is_custom_piece ? "yes" : "no",
      available_size: (p.available_size || []).join("|"),
      inventory: r?.type === TYPE_MTO || Number(p.inventory) >= 9999 ? "MTO" : p.inventory,
      type: r ? TYPE_LABELS[r.type] : "", on_hand: r?.stock.tracked && !r.stock.unlimited ? r.stock.total : "", stock_value: r ? Math.round(r.value) : "",
      shopify_product_id: p.shopify_product_id || "",
      no_discount_amount: Math.round(Number(p.discount_exempt_amount) || 0),
      collection: collectionsOf(view.ledger, p.id).map((c) => c.name).join("|"),
      collection_year: collectionsOf(view.ledger, p.id).map((c) => c.year || "").join("|"),
      genders: (p.genders || []).join("|"), categories: (p.categories || []).join("|"),
    };
  });
  downloadCsv(`products-export-${new Date().toISOString().slice(0, 10)}.csv`, buildCsv(headers, data));
  return data.length;
}

function ExportProductsForm({ view, onClose, onDone }) {
  const ledger = view.ledger;
  const [collection, setCollection] = useState("");
  const [type, setType] = useState("");
  const [year, setYear] = useState("");
  const [colour, setColour] = useState("");
  const [size, setSize] = useState("");
  const [stock, setStock] = useState("");
  // Which file (11 Dec 2026): designs (re-importable), combinations (for stock orders) or the old catalogue.
  const [file, setFile] = useState("designs");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const colourOf = (r) => (r.product.design_colour || r.product.default_color || "").trim();
  const colours = useMemo(() => Array.from(new Set(view.rows.map(colourOf).filter(Boolean))).sort(), [view.rows]);

  const matches = useMemo(() => view.rows.filter((r) => (file === "old" ? !isDesignRow(r) : isDesignRow(r))).filter((r) => {
    if (collection && !(ledger?.collectionsByProduct?.[r.id] || []).includes(collection)) return false;
    if (year && !inCollectionYear(ledger, r.id, year)) return false;
    if (type && r.type !== type) return false;
    if (colour && colourOf(r) !== colour) return false;
    if (size && !r.stock.sizes.some((s) => sizeLabel(s) === size)) return false;
    if (stock === "held" && !(r.stock.tracked && !r.stock.unlimited && r.stock.total > 0)) return false;
    if (stock === "mto" && r.type !== TYPE_MTO) return false;
    if (["ok", "low", "out"].includes(stock) && r.status !== stock) return false;
    return true;
  }), [view.rows, ledger, collection, year, type, colour, size, stock, file]);
  const designIds = useMemo(() => [...new Set(matches.map((r) => r.product.design_product_id).filter(Boolean))], [matches]);
  const count = file === "designs" ? designIds.length : matches.length;
  const noun = file === "designs" ? "design" : file === "combinations" ? "combination" : "product";
  const stamp = new Date().toISOString().slice(0, 10);

  const yearOptions = collectionYearOptions(ledger);

  const submit = async () => {
    if (!matches.length) { setError("Nothing matches those filters — widen one of them."); return; }
    setSubmitting(true);
    setError("");
    try {
      let n;
      if (file === "old") {
        n = await downloadProductsCsv(view, matches);
      } else if (file === "combinations") {
        const rows = combinationExportRows(matches);
        downloadCsv(`combinations-${stamp}.csv`, buildCsv(COMBINATION_COLUMNS, rows));
        n = rows.length;
      } else {
        const designs = await loadDesignsForExport(designIds);
        const named = designs.map((d) => ({ ...d, collections: collectionsOf(ledger, d.product.id).map((c) => c.name) }))
          .sort((a, b) => a.product.name.localeCompare(b.product.name));
        downloadCsv(`designs-${stamp}.csv`, buildCsv(DESIGN_COLUMNS, designExportRows(named)));
        n = named.length;
      }
      onDone(`${formatUnits(n)} ${noun}${n === 1 ? "" : "s"} exported.`);
    } catch (e) {
      setError(e.message);
      setSubmitting(false);
    }
  };

  return (
    <FormModal title="Export Products" sub="Choose the file and what to include."
      onClose={onClose} onSubmit={submit} submitLabel="Download CSV" submitting={submitting} error={error} width={940} submitInHead>
      <FormSection title="File" />
      <div style={{ marginBottom: 6 }}>
        <Seg label="File" value={file} onChange={setFile} options={[
          { value: "designs", label: "Designs" },
          { value: "combinations", label: "Combinations" },
          { value: "old", label: "Old products" },
        ]} />
      </div>
      <p className="sr-help" style={{ marginBottom: 16 }}>
        {file === "designs" && "One row per design colour, in the columns the designs import reads (sizes, options, switched-off combinations, price rules)."}
        {file === "combinations" && "One row per design combination: its SKU, colour, top, bottom, dupatta type and extra (the values a bulk stock order names it by), sizes and stock on hand."}
        {file === "old" && "The old catalogue (products not yet moved to designs), in the old Add Product columns."}
      </p>
      <FormSection title="Filters" note="Leave everything on All to export everything." />
      <FieldRow>
        <PField label="Collection" htmlFor="ex-col">
          <Combo id="ex-col" value={collection} onChange={setCollection}
            options={[{ value: "", label: "All collections" }, ...(ledger?.collections || []).map((c) => ({ value: c.id, label: collectionLabel(c) }))]} />
        </PField>
        {yearOptions.length > 0 && (
          <PField label="Collection Year" htmlFor="ex-year">
            <Combo id="ex-year" value={year} onChange={setYear} options={[{ value: "", label: "All years" }, ...yearOptions]} />
          </PField>
        )}
        <PField label="Product Type" htmlFor="ex-type">
          <Combo id="ex-type" value={type} onChange={setType}
            options={[{ value: "", label: "All types" }, { value: TYPE_LXRTS, label: "LXRTS (Shopify)" }, { value: TYPE_MTO, label: "Made to Order" }, { value: TYPE_CUSTOM, label: "Custom Piece" }]} />
        </PField>
      </FieldRow>
      <FieldRow>
        <PField label="Colour" htmlFor="ex-colour">
          <Combo id="ex-colour" value={colour} onChange={setColour}
            options={[{ value: "", label: "All colours" }, ...colours.map((c) => ({ value: c, label: c }))]} />
        </PField>
        <PField label="Size" htmlFor="ex-size">
          <Combo id="ex-size" value={size} onChange={setSize}
            options={[{ value: "", label: "All sizes" }, ...[...SIZE_SCALE, CUSTOM_SIZE].map((s) => ({ value: s, label: `Size ${s}` }))]} />
        </PField>
      </FieldRow>
      <FieldRow>
        <PField label="Stock Status" htmlFor="ex-stock">
          <Combo id="ex-stock" value={stock} onChange={setStock} options={EXPORT_STOCK} />
        </PField>
        <div />
      </FieldRow>
      <PField label="Matching" actions={<span className="sr-help" style={{ marginTop: 0 }}>{formatUnits(count)} {noun}{count === 1 ? "" : "s"}{file === "designs" ? ` (${formatUnits(matches.length)} combinations)` : ""}</span>}>
        {matches.length ? (
          <div className="sr-grid-scroll">
            <table className="sr-grid-table">
              <thead><tr><th>Design</th><th>SKU</th><th>Type</th><th>Sizes</th><th className="n">Stock</th></tr></thead>
              <tbody>
                {matches.slice(0, 12).map((r) => (
                  <tr key={r.id}>
                    <td>{r.product.name}</td>
                    <td className="sr-g-size">{r.product.sku_id || "—"}</td>
                    <td>{TYPE_LABELS[r.type]}</td>
                    <td>{r.stock.sizes.map(sizeLabel).join(" ") || "—"}</td>
                    <td className="n">{r.type === TYPE_MTO ? "MTO" : r.stock.unlimited ? "Unlimited" : formatUnits(r.stock.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="sr-form-err">Nothing matches those filters.</div>}
        {matches.length > 12 && <div className="sr-help">Showing the first 12 rows · all {formatUnits(count)} {noun}s will be exported.</div>}
      </PField>
    </FormModal>
  );
}

/** Products put away. One merged into a design can't come back: the design has replaced it. */
function ArchivedList({ view, q, canEditProducts, openArchive }) {
  const rows = useMemo(() => view.archived
    .filter((p) => !p.merged_into && (!q || `${p.name} ${p.sku_id || ""}`.toLowerCase().includes(q)))
    .sort((a, b) => String(b.archived_at || "").localeCompare(String(a.archived_at || "")) || String(a.name).localeCompare(String(b.name))), [view.archived, q]);
  const merged = view.archived.filter((p) => p.merged_into).length;
  const [visible, more] = usePaged(rows, 50, q);
  return (
    <>
      <p className="sr-card-sub">
        {formatUnits(rows.length)} archived product{rows.length === 1 ? "" : "s"}, not on the order forms.
        {merged > 0 && ` ${formatUnits(merged)} more were replaced by a design in the new catalogue and are not listed.`}
      </p>
      <div className="sr-scroller">
        <table className="sr-table sr-rtable" style={{ "--sr-table-min": "640px" }}>
          <thead><tr><th>Product</th><th>Type</th><th>Archived on</th><th className="n">MRP</th><th /></tr></thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id}>
                <td className="is-primary"><ProductCell product={p} /></td>
                <td data-label="Type">{p.is_design ? "Design" : p.is_custom_piece ? "Custom piece" : p.sync_enabled ? "LXRTS" : "Made to order"}</td>
                <td data-label="Archived on">{p.archived_at ? formatDay(p.archived_at) : "—"}</td>
                <td data-label="MRP" className="n">{Number(p.base_price) ? formatInr(p.base_price) : "—"}</td>
                <td>{canEditProducts && <button type="button" className="sr-rowbtn" onClick={() => openArchive(p, false)}>Unarchive</button>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="sr-empty">{q ? "Nothing matches that search." : "Nothing is archived."}</td></tr>}
          </tbody>
        </table>
      </div>
      {more}
    </>
  );
}

const cellName = (r) => `${r.product.design_name || ""} - ${comboLabel(r)}`;
const priceText = (r) => (!r.price ? "—" : r.priceMax > r.price ? `${formatInr(r.price)} to ${formatInr(r.priceMax)}` : formatInr(r.price));

export default function ProductsScreen({ view, openProduct, openDesign, openNewAccessory, openDesignView, canEditProducts, openImport, onBulkDone, user, setSale, openArchive, initialShow }) {
  const [show, setShow] = useState(initialShow || "designs");
  const [sale, setSaleFilter] = useState("");
  const [advance, setAdvance] = useState(false);
  const [bulkNoDiscount, setBulkNoDiscount] = useState(false);
  const ledger = view.ledger;
  const [search, setSearch] = useState("");
  const [drawer, setDrawer] = useState(false);
  const [type, setType] = useState("");
  const [store, setStore] = useState("");
  const [status, setStatus] = useState("");
  const [collection, setCollection] = useState("");
  const [collectionYear, setCollectionYear] = useState("");
  const [color, setColor] = useState("");
  const [size, setSize] = useState("");
  const [heldAt, setHeldAt] = useState("");
  const [hasStock, setHasStock] = useState("");
  const [dupatta, setDupatta] = useState("");
  const [dataState, setDataState] = useState("");
  const [celeb, setCeleb] = useState("");
  const [gender, setGender] = useState("");
  const [category, setCategory] = useState("");
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  const storeOptions = useMemo(() => Array.from(new Set(view.rows.map((r) => (r.product.store_category || "").trim() || "All Stores")))
    .sort().map((s) => ({ value: s, label: listingName(s) })), [view.rows]);

  const colorOptions = useMemo(() => Array.from(new Set(view.rows.flatMap(rowColours)))
    .sort().map((c) => ({ value: c, label: c })), [view.rows]);

  const flagged = useMemo(() => ({
    dupShopify: new Set(view.findings.duplicateShopifyIds.flatMap((d) => d.products.map((x) => x.id))),
    noVariants: new Set(view.findings.lxrtsWithoutVariants.map((x) => x.id)),
  }), [view.findings]);

  const q = search.trim().toLowerCase();
  const source = show !== "combos" ? view.rowsGrouped : view.rows;
  const rows = useMemo(() => source.filter((r) => {
    if (type === TYPE_DESIGN && !isDesign(r)) return false;
    if (type === TYPE_ACCESSORY && !isAccessory(r.product)) return false;
    if (type && type !== TYPE_DESIGN && type !== TYPE_ACCESSORY && (isDesign(r) || r.type !== type)) return false;
    if (color && !rowColours(r).includes(color)) return false;
    if (size && !r.stock.sizes.some((s) => sizeLabel(s) === size)) return false;
    if (heldAt && !(r.isDesignGroup ? r.combos.map((c) => c.id) : [r.id])
      .some((id) => Object.values(ledger?.placementById?.[id]?.byLocation?.[heldAt] || {}).some((n) => n > 0))) return false;
    if (hasStock) {
      const has = r.stock.tracked && (r.stock.unlimited || r.stock.total > 0);
      if ((hasStock === "yes") !== has) return false;
    }
    if (dupatta && (dupatta === "yes") !== !!r.product.has_dupatta) return false;
    if (dataState === "dupShopify" && !flagged.dupShopify.has(r.id)) return false;
    if (dataState === "noVariants" && !flagged.noVariants.has(r.id)) return false;
    if (dataState === "noSizes" && r.stock.sizes.length) return false;
    if (dataState === "noCollection" && (ledger?.collectionsByProduct?.[r.id] || []).length) return false;
    if (dataState === "noDiscount" && !(Number(r.product.discount_exempt_amount) > 0)) return false;
    if (sale && saleState(r) !== sale) return false;
    if (!matchesTags(r.product.genders, gender) || !matchesTags(r.product.categories, category)) return false;
    if (celeb && (celeb === "yes") !== (rowCelebs(r).length > 0)) return false;
    if (store && ((r.product.store_category || "").trim() || "All Stores") !== store) return false;
    if (status && r.status !== status) return false;
    if (collection && !(ledger?.collectionsByProduct?.[r.id] || []).includes(collection)) return false;
    if (collectionYear && !inCollectionYear(ledger, r.id, collectionYear)) return false;
    if (!q) return true;
    const hit = (p) => [p.name, p.sku_id, p.shopify_product_id].some((v) => String(v || "").toLowerCase().includes(q));
    return hit(r.product) || (r.isDesignGroup && r.combos.some((c) => hit(c.product))) || rowCelebs(r).some((n) => n.toLowerCase().includes(q));
  }), [source, type, store, status, collection, collectionYear, color, size, heldAt, hasStock, dupatta, dataState, sale, celeb, gender, category, flagged, ledger, q]);

  const filterKey = [type, store, status, collection, collectionYear, color, size, heldAt, hasStock, dupatta, dataState, sale, celeb, gender, category].join("|");
  const [visible, more] = usePaged(rows, 50, `${show}|${filterKey}|${q}`);
  const activeCount = [type, store, status, collection, collectionYear, color, size, heldAt, hasStock, dupatta, dataState, sale, celeb, gender, category].filter(Boolean).length;
  const clearAll = () => { setCeleb(""); setGender(""); setCategory(""); setType(""); setStore(""); setStatus(""); setCollection(""); setCollectionYear(""); setColor(""); setSize(""); setHeldAt(""); setHasStock(""); setDupatta(""); setDataState(""); setSaleFilter(""); };
  const locationOptions = (ledger?.installed ? ledger.locations : []).map((l) => ({ value: l.id, label: l.name }));
  const dataStateOptions = DATA_STATES.filter((d) => d.value !== "noCollection" || ledger?.installed);
  const { totals } = view;

  const collectionOptions = (ledger?.collections || []).map((c) => ({ value: c.id, label: collectionLabel(c) }));
  const yearOptions = collectionYearOptions(ledger);
  const categoryChoices = useMemo(() => categoryOptions(view.tags.categories, view.rowsGrouped.map((r) => r.product)), [view.tags, view.rowsGrouped]);

  return (
    <>
      <Topline title="Products"
        sub={`${formatUnits(totals.designModels)} designs (${formatUnits(totals.designCombos)} combinations) · ${formatUnits(totals.lxrts)} LXRTS · ${formatUnits(totals.custom)} custom pieces · ${formatUnits(totals.mto)} made to order`}>
        <button type="button" className="sr-btn" onClick={() => setExporting(true)}>
          <Icon name="download" width={1.7} />Export CSV
        </button>
        {canEditProducts && (
          <>
            <button type="button" className="sr-btn" onClick={() => openImport("products")}><Icon name="upload" width={1.7} />Import CSV</button>
            <button type="button" className="sr-btn" onClick={() => setBulkNoDiscount(true)}>No-discount amounts</button>
            <button type="button" className="sr-btn" onClick={() => setAdvance(true)}>Advance setting</button>
            {view.tags.ready && <button type="button" className="sr-btn" onClick={() => setCategoriesOpen(true)}>Categories</button>}
            {view.tags.accessories && <button type="button" className="sr-btn" onClick={openNewAccessory}><Icon name="plus" width={2} />Add accessory</button>}
            <button type="button" className="sr-btn sr-btn-primary" onClick={() => openDesign(null)}><Icon name="plus" width={2} />Add product</button>
          </>
        )}
      </Topline>
      <div className="sr-body">
        {exportError && <p className="sr-callout is-info" style={{ marginBottom: 12 }}>{exportError}</p>}
        <div className="sr-card">
          <div className="sr-card-head">
            <h2>Catalogue</h2>
            <div className="sr-head-tools" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <Seg label="Show" options={SHOW_OPTIONS} value={show} onChange={setShow} />
              <SearchField value={search} onChange={setSearch} placeholder="Design, SKU or Shopify ID" label="Search products" />
              {show !== "archived" && <FilterButton count={activeCount} onClick={() => setDrawer(true)} />}
            </div>
          </div>
          {show === "archived" ? <ArchivedList view={view} q={q} canEditProducts={canEditProducts} openArchive={openArchive} /> : (<>
          <p className="sr-card-sub">{show === "designs"
            ? "One row per design: its stock and value are the sum of its combinations. Switch one off to take it off every order form; its stock stays here."
            : "Every combination of every design as its own row, plus the old products."}</p>
          <ActiveFilters items={[
            { key: "sale", label: "Order forms", value: sale, display: SALE_OPTIONS.find((s) => s.value === sale)?.label, onClear: () => setSaleFilter("") },
            { key: "type", label: "Type", value: type, display: TYPE_OPTIONS.find((t) => t.value === type)?.label, onClear: () => setType("") },
            { key: "gender", label: "Gender", value: gender, display: tagLabel(gender, "Gender"), onClear: () => setGender("") },
            { key: "category", label: "Category", value: category, display: tagLabel(category, "Category"), onClear: () => setCategory("") },
            { key: "store", label: "Store", value: store, onClear: () => setStore("") },
            { key: "status", label: "Stock", value: status, display: STATUS_OPTIONS.find((s) => s.value === status)?.label, onClear: () => setStatus("") },
            { key: "collection", label: "Collection", value: collection, display: ledger?.collectionsById?.[collection]?.name, onClear: () => setCollection("") },
            { key: "collectionYear", label: "Collection year", value: collectionYear, display: collectionYear === NO_YEAR ? "Not set" : collectionYear, onClear: () => setCollectionYear("") },
            { key: "color", label: "Colour", value: color, onClear: () => setColor("") },
            { key: "size", label: "Size", value: size, onClear: () => setSize("") },
            { key: "held", label: "Held at", value: heldAt, display: ledger?.locationsById?.[heldAt]?.name, onClear: () => setHeldAt("") },
            { key: "has", label: "Has stock", value: hasStock, display: hasStock === "yes" ? "Yes" : "No", onClear: () => setHasStock("") },
            { key: "dupatta", label: "Dupatta", value: dupatta, display: dupatta === "yes" ? "Yes" : "No", onClear: () => setDupatta("") },
            { key: "data", label: "Data", value: dataState, display: DATA_STATES.find((d) => d.value === dataState)?.label, onClear: () => setDataState("") },
          ]} />
          {totals.drafts > 0 && sale !== "draft" && (
            <p className="sr-callout is-info" style={{ margin: "0 0 12px" }}>
              <span style={{ flex: 1 }}>{formatUnits(totals.drafts)} design{totals.drafts === 1 ? " is a draft" : "s are drafts"}: saved, but not on the order forms yet.</span>
              <button type="button" className="sr-linkbtn" onClick={() => setSaleFilter("draft")}>Show drafts</button>
            </p>
          )}
          <div className="sr-scroller">
            <table className="sr-table sr-rtable" style={{ "--sr-table-min": "1180px" }}>
              <thead>
                <tr><th>Design</th><th>Type</th><th>Order forms</th><th className="n">On hand</th><th className="n">Stock value</th><th className="n">MRP</th><th>Sizes</th><th className="n">Sold 90d</th><th>Status</th></tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const p = r.product;
                  const sid = shopifyNumber(p.shopify_product_id);
                  const typeCell = isAccessory(p)
                    ? <span>Accessory<span className="sr-muted"> · {p.accessory_type}</span></span>
                    : r.isDesignGroup
                    ? <span>Design<span className="sr-muted"> · {formatUnits(r.combos.length)} combination{r.combos.length === 1 ? "" : "s"}</span></span>
                    : isDesignRow(r) ? "Design combination"
                    : r.type === TYPE_LXRTS
                      ? <span title={sid || "No Shopify ID"}>LXRTS{!sid && <span className="sr-muted"> · no Shopify ID</span>}</span>
                      : TYPE_LABELS[r.type];
                  const state = saleState(r);
                  const draft = state === "draft";
                  const target = isDesignRow(r)
                    ? { id: p.design_product_id, name: cellName(r), pick: { combo: p.combo, colourId: p.combo?.colour_id } }
                    : { id: r.id, name: p.name };
                  const open = () => (r.isDesignGroup && openDesignView ? openDesignView(r.id) : openProduct(r.id));
                  const cellProduct = isDesignRow(r) ? { ...p, name: cellName(r) } : p;
                  return (
                    <tr key={r.id} className={`is-link${state === "off" ? " is-off" : ""}`} onClick={open}>
                      <td className="is-primary"><ProductCell product={cellProduct} /></td>
                      <td data-label="Type">{typeCell}{rowCelebs(r).length > 0 && <span className="sr-celeb-badge" title={`Worn by ${rowCelebs(r).join(", ")}`}>★ Celeb</span>}<div className="sr-muted" style={{ fontSize: 12 }}>{listingName(p.store_category)}{tagText(p) && <span className="sr-tagline">{tagText(p)}</span>}</div></td>
                      <td data-label="Order forms" onClick={(e) => e.stopPropagation()}>
                        {draft
                          ? (r.isDesignGroup && canEditProducts && <button type="button" className="sr-rowbtn" style={{ margin: 0 }} onClick={() => setSale({ ...target, draft: true }, true)}>Put on sale</button>)
                          : p.switched_off ? <span className="sr-muted">Not sold any more</span>
                            : isDesignRow(r) && p.sale_paused ? <span className="sr-muted">Design is off</span>
                              : <SaleSwitch state={state} label={`${target.name} on the order forms`} disabled={!canEditProducts} onChange={(on) => setSale(target, on)} />}
                      </td>
                      <td data-label="On hand" className="n">{!r.stock.tracked ? "—" : r.stock.unlimited ? "Unlimited" : formatUnits(r.stock.total)}</td>
                      <td data-label="Stock value" className="n">{r.value ? formatInr(r.value) : "—"}</td>
                      <td data-label="MRP" className="n">{priceText(r)}</td>
                      <td data-label="Sizes" className="is-wide"><SizeSummary sizes={r.stock.sizes} stock={isDesign(r) ? (r.stock.total > 0 ? r.stock : null) : r.type === TYPE_LXRTS ? r.stock : null} /></td>
                      <td data-label="Sold 90d" className="n">{formatUnits(r.sold90)}</td>
                      <td data-label="Status">{draft ? <Badge tone="low">Draft</Badge> : <StockBadge status={r.status} />}</td>
                    </tr>
                  );
                })}
                {!rows.length && <tr><td colSpan={9} className="sr-empty">{q ? "Nothing matches that search." : "No designs match these filters."}</td></tr>}
              </tbody>
            </table>
          </div>
          {more}
          </>)}
        </div>
      </div>
      {drawer && (
        <FilterDrawer sub={`${formatUnits(rows.length)} of ${formatUnits(source.length)} ${show === "designs" ? "designs" : "rows"}`} onClose={() => setDrawer(false)}
          onClear={clearAll}>
          <Facet label="Type" options={TYPE_OPTIONS.filter((t) => t.value !== TYPE_ACCESSORY || view.tags.accessories)} value={type} onChange={setType} />
          <Facet label="On the order forms" options={SALE_OPTIONS} value={sale} onChange={setSaleFilter} />
          {view.tags.ready && <Facet label="Gender" options={genderFilterOptions} value={gender} onChange={setGender} />}
          {view.tags.ready && (categoryChoices.length > 8 ? (
            <div className="sr-facet">
              <span className="sr-label">Category</span>
              <SearchSelect options={categoryChoices} value={category} onChange={setCategory} placeholder="Any category" label="Category" />
            </div>
          ) : <Facet label="Category" options={categoryChoices} value={category} onChange={setCategory} />)}
          <Facet label="Store listing" options={storeOptions} value={store} onChange={setStore} />
          <Facet label="Stock" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          <Facet label="Has stock" options={YES_NO} value={hasStock} onChange={setHasStock} />
          <Facet label="Size offered" options={SIZE_FILTER} value={size} onChange={setSize} />
          {locationOptions.length > 0 && (
            <div className="sr-facet">
              <span className="sr-label">Held at</span>
              <SearchSelect options={locationOptions} value={heldAt} onChange={setHeldAt} placeholder="Any location" label="Held at" />
            </div>
          )}
          <div className="sr-facet">
            <span className="sr-label">Colour</span>
            <SearchSelect options={colorOptions} value={color} onChange={setColor} placeholder="Any colour" label="Colour" />
          </div>
          <Facet label="Dupatta" options={YES_NO} value={dupatta} onChange={setDupatta} />
          <Facet label="Celebrity looks" options={YES_NO} value={celeb} onChange={setCeleb} />
          <Facet label="Data to check" options={dataStateOptions} value={dataState} onChange={setDataState} />
          {collectionOptions.length > 0 && (
            <div className="sr-facet">
              <span className="sr-label">Collection</span>
              <SearchSelect options={collectionOptions} value={collection} onChange={setCollection} placeholder="Any collection" label="Collection" />
            </div>
          )}
          {yearOptions.length > 0 && <Facet label="Collection year" options={yearOptions} value={collectionYear} onChange={setCollectionYear} />}
        </FilterDrawer>
      )}
      {advance && (
        <Modal title="Minimum advance" onClose={() => setAdvance(false)}>
          <AdvanceSettingsCard user={user} canSave={canEditProducts} />
        </Modal>
      )}
      {categoriesOpen && (
        <CategoriesWindow view={view} user={user} canEdit={canEditProducts} onClose={() => setCategoriesOpen(false)}
          onChanged={(result) => { setCategoriesOpen(false); onBulkDone?.(result); }} />
      )}
      {bulkNoDiscount && (
        <NoDiscountBulk view={view} onClose={() => setBulkNoDiscount(false)}
          onDone={(result) => { setBulkNoDiscount(false); onBulkDone?.(result); }} />
      )}
      {exporting && (
        <ExportProductsForm view={view} onClose={() => setExporting(false)}
          onDone={(text) => { setExporting(false); setExportError(text); }} />
      )}
    </>
  );
}
