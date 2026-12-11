import React, { useEffect, useMemo, useState } from "react";
import { FormModal } from "./StockRoomUi";
import { FormSection, PField, FieldRow, Combo, MultiSelect, Switch, Pills } from "./ProductFormUi";
import { checkStockRoomLogin, createCollection, setProductCollections, setCollectionYears } from "./stockRoomData";
import { collectionLabel } from "./stockRoomModel";
import { SIZE_OPTIONS } from "../../components/AddProduct/csvHelpers";
import { STORE_CATEGORIES } from "../../utils/storeCategory";
import { formatIndianNumber } from "../../utils/formatIndianNumber";
import {
  OPTION_KINDS, OPTION_LABELS, blankDraft, buildCombos, comboLabel, draftFromRows, priceTable, ruleChoices, validateDesign,
} from "../../utils/catalogue/designModel";
import { advancePctFor } from "../../utils/catalogue/designPrice";
import { loadCatalogueSettings } from "../../utils/catalogue/catalogueSettings";
import { loadDesign, loadDesignOptions, saveDesign } from "../../utils/catalogue/designData";
import CustomPiecesPanel from "./CustomPiecesPanel";
import DesignShopifyPanel from "./DesignShopifyPanel";

// ============================================================
// Stock Room — the new-style design editor (catalogue upgrade, step 3).
//
// One page in six parts: Design, Colours, Options, Prices, Advance, and
// Sizes / Shopify. The name is built from the choices; the price comes from a
// starting price and rules, and the full price table is shown before saving.
// A design is saved as a draft: the order form does not offer it until
// new-style designs go on sale (steps 4 and 5). Old products are untouched.
// ============================================================

const SIZES = SIZE_OPTIONS.filter((s) => s !== "7XL" && s !== "8XL" && s !== "XXL");
const RULE_KEYS = ["colour", "fabric", "top", "bottom", "dupatta", "extra", "size"];
const RULE_KEY_LABELS = { colour: "Colour", fabric: "Fabric", top: "Top", bottom: "Bottom", dupatta: "Dupatta", extra: "Extra", size: "Size" };
const TABLE_LIMIT = 150;
const money = (n) => `₹${formatIndianNumber(Math.round(Number(n) || 0))}`;

const colourValue = (c) => (c ? c.name : "");

// Collection years offered (as the product form): next year's can be set up early, back to 2015.
const NEXT_YEAR = new Date().getFullYear() + 1;
const YEARS = Array.from({ length: NEXT_YEAR - 2015 + 1 }, (_, i) => NEXT_YEAR - i);

export default function DesignEditor({ productId, user, canSave, ledger, onClose, onDone }) {
  const isEdit = !!productId;
  // Collections (Stock Room tables, the same as the product form). The year belongs to the collection.
  const savedCollectionIds = (isEdit && ledger?.collectionsByProduct?.[productId]) || [];
  const [collectionIds, setCollectionIds] = useState(savedCollectionIds);
  const [extraCollections, setExtraCollections] = useState([]);
  const [years, setYears] = useState({}); // { [collectionId]: "2026" | "" }, only the ones changed here
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState(blankDraft());
  const [lists, setLists] = useState({ fabric: [], top: [], bottom: [], dupatta: [], extra: [] });
  const [colors, setColors] = useState([]);
  const [designNames, setDesignNames] = useState([]);
  const [settings, setSettings] = useState(null);
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [showAllPrices, setShowAllPrices] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [opts, s, saved] = await Promise.all([
          loadDesignOptions(), loadCatalogueSettings(), isEdit ? loadDesign(productId) : Promise.resolve(null),
        ]);
        if (!alive) return;
        setLists(opts.lists);
        setColors(opts.colors);
        setDesignNames(opts.designNames);
        setSettings(s);
        if (saved) setDraft(draftFromRows(saved.product, saved.colours, saved.variations, saved.rules));
      } catch (e) {
        if (alive) setLoadError(e.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [isEdit, productId]);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const collections = useMemo(() => [...(ledger?.collections || []), ...extraCollections], [ledger, extraCollections]);
  const hasYears = collections.some((c) => c.year !== undefined);
  const savedYear = (c) => (c.year ? String(c.year) : "");
  const yearOf = (c) => years[c.id] ?? savedYear(c);
  const chosenCollections = collectionIds.map((id) => collections.find((c) => c.id === id)).filter(Boolean);
  const addCollection = async (typed) => {
    const n = (typed || "").trim();
    if (!n) { setErrors(["Type a collection name, then choose Create Collection."]); return; }
    const existing = collections.find((c) => c.name.toLowerCase() === n.toLowerCase());
    try {
      if (!existing) await checkStockRoomLogin(user?.email);
      const c = existing || await createCollection(n);
      if (!existing) setExtraCollections((xs) => [...xs, c]);
      setCollectionIds((ids) => (ids.includes(c.id) ? ids : [...ids, c.id]));
      setErrors([]);
    } catch (e) {
      setErrors([e.message]);
    }
  };
  const colourOptions = useMemo(() => colors.map((c) => ({ value: c.name, label: c.name, hex: c.hex || null })), [colors]);
  const colourByName = useMemo(() => new Map(colors.map((c) => [c.name, { name: c.name, hex: c.hex || null }])), [colors]);
  const combos = useMemo(() => buildCombos(draft.options, draft.off), [draft.options, draft.off]);
  const table = useMemo(() => priceTable(draft), [draft]);
  const choices = useMemo(() => ruleChoices(draft), [draft]);
  const sameListing = designNames.filter((d) => d.id !== draft.id && (d.store_category || "All Stores") === draft.storeCategory).map((d) => d.name);
  const prices = table.map((r) => r.price);
  const priceRange = prices.length ? (Math.min(...prices) === Math.max(...prices) ? money(prices[0]) : `${money(Math.min(...prices))} to ${money(Math.max(...prices))}`) : "—";

  // ── colours ──
  const setColour = (i, patch) => set({ colours: draft.colours.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const addColour = () => set({ colours: [...draft.colours, { colour: "", topColor: null, bottomColor: null, dupattaColor: null, imageUrl: "" }] });
  const removeColour = (i) => set({ colours: draft.colours.filter((_, j) => j !== i) });
  const pickColour = (i, name) => {
    const c = colourByName.get(name) || { name, hex: null };
    const cur = draft.colours[i];
    // A new colour fills the garment colours too; they can still be changed.
    setColour(i, { colour: name, topColor: cur.topColor || c, bottomColor: cur.bottomColor || c, dupattaColor: cur.dupattaColor || c });
  };

  // ── options ──
  const setOption = (kind, values) => set({ options: { ...draft.options, [kind]: values } });
  const createOption = (kind, text) => {
    const v = String(text || "").trim();
    if (!v) return;
    if (!lists[kind].some((x) => x.toLowerCase() === v.toLowerCase())) setLists((l) => ({ ...l, [kind]: [...l[kind], v] }));
    if (!draft.options[kind].some((x) => x.toLowerCase() === v.toLowerCase())) setOption(kind, [...draft.options[kind], v]);
  };
  const toggleCombo = (key, on) => set({ off: on ? draft.off.filter((k) => k !== key) : [...draft.off, key] });

  // ── rules ──
  const setRule = (i, patch) => set({ rules: draft.rules.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const setRuleValue = (i, key, value) => {
    const match = { ...(draft.rules[i].match || {}) };
    if (value) match[key] = value; else delete match[key];
    setRule(i, { match });
  };
  const addRule = (kind) => set({ rules: [...draft.rules, { kind, match: {}, amount: "", discountExempt: "", note: "" }] });
  const removeRule = (i) => set({ rules: draft.rules.filter((_, j) => j !== i) });

  const submit = async () => {
    const problems = validateDesign(draft, { existingNames: sameListing, colourNames: colors.map((c) => c.name) });
    setErrors(problems);
    if (problems.length) return;
    if (!canSave) { setErrors(["Saving designs is switched off on this copy of the app."]); return; }
    setSaving(true);
    try {
      await checkStockRoomLogin(user?.email);
      const saved = await saveDesign(draft, user?.email);
      let collectionNote = "";
      if (ledger?.installed) {
        try {
          await setProductCollections(saved.id, collectionIds, savedCollectionIds);
          const changed = chosenCollections.filter((c) => yearOf(c) !== savedYear(c));
          if (changed.length) await setCollectionYears(Object.fromEntries(changed.map((c) => [c.id, yearOf(c) ? Number(yearOf(c)) : null])));
        } catch (e) {
          collectionNote = ` ${e.message}. Open the design again to set the collection.`;
        }
      }
      onDone({ text: `${draft.name.trim()} saved${isEdit ? "" : " as a draft"} (${saved.sku}).${isEdit ? "" : " It is not offered on the order form yet."}${collectionNote}`, tone: collectionNote ? "crit" : "ok" });
    } catch (e) {
      setErrors([e.message]);
    } finally {
      setSaving(false);
    }
  };

  if (loading || loadError) {
    return (
      <FormModal title={isEdit ? "Edit design" : "New design"} onClose={onClose} onSubmit={() => {}} submitLabel="Save" disabled error={loadError}>
        {!loadError && <p className="sr-help">Loading…</p>}
      </FormModal>
    );
  }

  const stdDefault = advancePctFor(null, settings, true);
  const custDefault = advancePctFor(null, settings, false);

  return (
    <FormModal
      title={isEdit ? `Edit design · ${draft.name || ""}` : "New design"}
      sub={`${draft.sku ? `${draft.sku} · ` : ""}Draft · not on the order form yet · price ${priceRange}`}
      onClose={onClose} onSubmit={submit} submitLabel="Save design" submitting={saving} width={980}
      error={errors.length ? (errors.length === 1 ? errors[0] : `Please fix ${errors.length} things: ${errors.join(" · ")}`) : ""}>

      {/* 1. Design */}
      <FormSection title="1. Design" note="The design only. Colour, garments and dupatta are chosen below and added to the name." />
      <FieldRow>
        <PField label="Design name" htmlFor="de-name" help={draft.name ? `Example name: ${table[0]?.name || draft.name}` : "e.g. Raha"}>
          <input id="de-name" className="sr-input" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Raha" />
        </PField>
        <PField label="Store listing" htmlFor="de-store">
          <select id="de-store" className="sr-input" value={draft.storeCategory} onChange={(e) => set({ storeCategory: e.target.value })}>
            {STORE_CATEGORIES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </PField>
      </FieldRow>
      {ledger?.installed && (
        <MultiSelect id="de-collections" label="Collection Name" placeholder="Search collections"
          options={collections.map((c) => ({ value: c.id, label: collectionLabel(c) }))}
          values={collectionIds} onChange={setCollectionIds}
          createLabel="Create Collection" onCreate={addCollection}
          help="A design can belong to several collections." />
      )}
      {ledger?.installed && hasYears && (
        <FieldRow>
          {chosenCollections.map((c) => (
            <PField key={c.id} label={chosenCollections.length > 1 ? `Collection Year: ${c.name}` : "Collection Year"} htmlFor={`de-year-${c.id}`}
              help={`The year ${c.name} was launched. It applies to every design in this collection.`}>
              <Combo id={`de-year-${c.id}`} value={yearOf(c)} onChange={(v) => setYears((y) => ({ ...y, [c.id]: v }))}
                options={[{ value: "", label: "Not set" },
                  ...[...new Set([...YEARS, ...(c.year ? [c.year] : [])])].map((y) => ({ value: String(y), label: String(y) }))]} />
            </PField>
          ))}
          {!chosenCollections.length && (
            <PField label="Collection Year" htmlFor="de-year" help="Choose a collection first.">
              <Combo id="de-year" value="" disabled options={[{ value: "", label: "Not set" }]} onChange={() => {}} />
            </PField>
          )}
          {chosenCollections.length % 2 === (chosenCollections.length ? 1 : 0) && <div />}
        </FieldRow>
      )}
      <FieldRow three>
        <PField label="Starting price (₹, incl. GST)" htmlFor="de-price">
          <input id="de-price" className="sr-input" type="number" min="0" value={draft.basePrice} onChange={(e) => set({ basePrice: e.target.value })} />
        </PField>
        <PField label="No-discount amount (₹)" htmlFor="de-nd" help="Part of the price % discount codes leave out. Rules can add to it.">
          <input id="de-nd" className="sr-input" type="number" min="0" value={draft.noDiscount} onChange={(e) => set({ noDiscount: e.target.value })} />
        </PField>
        <PField label="Main photo link (optional)" htmlFor="de-img" help="Each colour can have its own photo.">
          <input id="de-img" className="sr-input" value={draft.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} placeholder="https://…" />
        </PField>
      </FieldRow>
      <PField label="Sizes offered">
        <Pills options={SIZES} values={draft.sizes}
          onToggle={(s) => set({ sizes: draft.sizes.includes(s) ? draft.sizes.filter((x) => x !== s) : SIZES.filter((x) => x === s || draft.sizes.includes(x)) })} />
      </PField>

      {/* 2. Colours */}
      <FormSection title="2. Colours" note="Each colour fills the top, bottom and dupatta colours. Staff can still change them on a made-to-order piece." />
      {draft.colours.map((c, i) => (
        <div key={c.id || `new-${i}`} className="sr-frow is-3" style={{ alignItems: "end", borderBottom: "1px solid #eee", paddingBottom: 8, marginBottom: 8 }}>
          <PField label={`Colour ${i + 1}`}>
            <Combo options={colourOptions} value={c.colour} onChange={(v) => pickColour(i, v)} placeholder="Choose or type a colour"
              createLabel="Use colour" onCreate={(t) => t && pickColour(i, t)} ariaLabel={`Colour ${i + 1}`} />
          </PField>
          <PField label="Top · Bottom · Dupatta colour">
            <div style={{ display: "flex", gap: 6 }}>
              {["topColor", "bottomColor", "dupattaColor"].map((k) => (
                <Combo key={k} options={colourOptions} value={colourValue(c[k])} onChange={(v) => setColour(i, { [k]: colourByName.get(v) || { name: v, hex: null } })}
                  placeholder={k.replace("Color", "")} ariaLabel={`${k} for colour ${i + 1}`} />
              ))}
            </div>
          </PField>
          <PField label="Photo link" actions={draft.colours.length > 1 && <button type="button" className="sr-linkbtn" onClick={() => removeColour(i)}>Remove</button>}>
            <input className="sr-input" value={c.imageUrl} onChange={(e) => setColour(i, { imageUrl: e.target.value })} placeholder="https://…" />
          </PField>
        </div>
      ))}
      <button type="button" className="sr-btn" onClick={addColour}>＋ Add colour</button>

      {/* 3. Options */}
      <FormSection title="3. Options" note="Tick what this design is sold in. Every combination is listed below; switch off any that is not sold." />
      <FieldRow>
        {OPTION_KINDS.slice(0, 2).map((k) => (
          <MultiSelect key={k} id={`de-opt-${k}`} label={OPTION_LABELS[k]} options={lists[k].map((v) => ({ value: v, label: v }))}
            values={draft.options[k]} onChange={(v) => setOption(k, v)} createLabel={`Add ${OPTION_LABELS[k].toLowerCase()}`} onCreate={(t) => createOption(k, t)} />
        ))}
      </FieldRow>
      <FieldRow three>
        {OPTION_KINDS.slice(2).map((k) => (
          <MultiSelect key={k} id={`de-opt-${k}`} label={OPTION_LABELS[k]} options={lists[k].map((v) => ({ value: v, label: v }))}
            values={draft.options[k]} onChange={(v) => setOption(k, v)}
            createLabel={k === "dupatta" ? undefined : `Add ${OPTION_LABELS[k].toLowerCase()}`} onCreate={k === "dupatta" ? undefined : (t) => createOption(k, t)}
            help={k === "dupatta" ? "Pick Without Dupatta too if it is also sold without." : undefined} />
        ))}
      </FieldRow>
      <PField label={`Combinations (${combos.filter((c) => c.active).length} of ${combos.length} sold)`}
        help="A combination listed here takes the standard advance; anything else a client asks for takes the custom advance.">
        <div style={{ maxHeight: 220, overflow: "auto", border: "1px solid #eee", borderRadius: 8 }}>
          {combos.map((c) => (
            <div key={c.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 10px", borderBottom: "1px solid #f3f3f3" }}>
              <span style={{ opacity: c.active ? 1 : 0.5 }}>{comboLabel(c)}</span>
              <Switch on={c.active} onChange={(on) => toggleCombo(c.key, on)} label={`Sold: ${comboLabel(c)}`} />
            </div>
          ))}
        </div>
      </PField>

      {/* 4. Prices */}
      <FormSection title="4. Prices" note="Add: adds to the starting price (all matching ones add up). Fixed: this exact price, replacing everything else; the rule naming most values wins." />
      {draft.rules.map((r, i) => (
        <div key={r.id || `rule-${i}`} style={{ border: "1px solid #eee", borderRadius: 8, padding: 10, marginBottom: 8 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong>Rule {i + 1}</strong>
            <select className="sr-input" style={{ width: 120 }} value={r.kind} onChange={(e) => setRule(i, { kind: e.target.value })} aria-label={`Rule ${i + 1} type`}>
              <option value="add">Add</option>
              <option value="fixed">Fixed price</option>
            </select>
            <input className="sr-input" style={{ width: 130 }} type="number" placeholder={r.kind === "add" ? "+ amount ₹" : "price ₹"} value={r.amount}
              onChange={(e) => setRule(i, { amount: e.target.value })} aria-label={`Rule ${i + 1} amount`} />
            <input className="sr-input" style={{ width: 170 }} type="number" placeholder={r.kind === "add" ? "+ no-discount ₹ (optional)" : "no-discount ₹ (optional)"} value={r.discountExempt}
              onChange={(e) => setRule(i, { discountExempt: e.target.value })} aria-label={`Rule ${i + 1} no-discount amount`} />
            <button type="button" className="sr-linkbtn" onClick={() => removeRule(i)}>Remove</button>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {RULE_KEYS.filter((k) => choices[k].length).map((k) => (
              <label key={k} style={{ display: "flex", flexDirection: "column", fontSize: 12 }}>
                {RULE_KEY_LABELS[k]}
                <select className="sr-input" style={{ minWidth: 120 }} value={r.match?.[k] || ""} onChange={(e) => setRuleValue(i, k, e.target.value)}>
                  <option value="">Any</option>
                  {choices[k].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </label>
            ))}
          </div>
        </div>
      ))}
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button type="button" className="sr-btn" onClick={() => addRule("add")}>＋ Add amount rule</button>
        <button type="button" className="sr-btn" onClick={() => addRule("fixed")}>＋ Fixed price rule</button>
      </div>
      <PField label={`Price table · ${table.length} combination${table.length === 1 ? "" : "s"} · ${priceRange}`} help="Every price this design can be sold at, before discounts and the kids percentage.">
        <div style={{ maxHeight: 320, overflow: "auto", border: "1px solid #eee", borderRadius: 8 }}>
          <table className="sr-table" style={{ width: "100%" }}>
            <thead><tr><th>Name on the order</th>{table.some((r) => r.size) && <th>Size</th>}<th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>No-discount</th><th>How</th></tr></thead>
            <tbody>
              {(showAllPrices ? table : table.slice(0, TABLE_LIMIT)).map((r, i) => (
                <tr key={i} style={r.clash ? { background: "#fdecea" } : undefined}>
                  <td>{r.name}</td>
                  {table.some((x) => x.size) && <td>{r.size}</td>}
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(r.price)}</td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(r.discountExempt)}</td>
                  <td style={{ fontSize: 12, color: "#666" }}>{r.parts.map((p) => `${p.label} ${money(p.amount)}`).join(" + ")}{r.clash ? " · two fixed prices clash" : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {table.length > TABLE_LIMIT && !showAllPrices && (
          <button type="button" className="sr-linkbtn" onClick={() => setShowAllPrices(true)}>Show all {table.length}</button>
        )}
      </PField>

      {/* 5. Advance */}
      <FormSection title="5. Minimum advance" note={`Leave empty to use the setting (now ${stdDefault}% standard, ${custDefault}% custom). Fill in to give this design its own.`} />
      <FieldRow>
        <PField label="Standard: a listed combination (%)" htmlFor="de-adv-s">
          <input id="de-adv-s" className="sr-input" type="number" min="0" max="100" placeholder={`${stdDefault} (setting)`} value={draft.advanceStandard}
            onChange={(e) => set({ advanceStandard: e.target.value })} />
        </PField>
        <PField label="Custom: anything else (%)" htmlFor="de-adv-c">
          <input id="de-adv-c" className="sr-input" type="number" min="0" max="100" placeholder={`${custDefault} (setting)`} value={draft.advanceCustom}
            onChange={(e) => set({ advanceCustom: e.target.value })} />
        </PField>
      </FieldRow>

      {/* 6. Stock and Shopify */}
      <FormSection title="6. Ready stock and Shopify" note="Receive, place, move, sell and recount ready pieces in the Stock Room (Stock, switch Show to All combinations or open the design)." />
      {isEdit
        ? <DesignShopifyPanel productId={productId} sizes={draft.sizes?.length ? draft.sizes : SIZES} canSave={canSave} />
        : <p className="sr-help">Save the design first, then link each colour to its Shopify product here.</p>}

      {/* 7. Custom pieces (Release 40, plan 14.3) */}
      <FormSection title="7. Custom pieces" />
      {isEdit
        ? <CustomPiecesPanel productId={productId} draft={draft} sizes={draft.sizes?.length ? draft.sizes : SIZES} canSave={canSave} />
        : <p className="sr-help">Save the design first, then add its custom pieces here.</p>}
    </FormModal>
  );
}
