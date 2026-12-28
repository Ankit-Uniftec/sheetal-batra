import React, { useEffect, useMemo, useState } from "react";
import { FormModal } from "./StockRoomUi";
import { PField, FieldRow, Combo, MultiSelect, Pills, SelectAllLink, Switch } from "./ProductFormUi";
import { checkStockRoomLogin, createCollection, setProductCollections, setCollectionYears } from "./stockRoomData";
import { collectionLabel } from "./stockRoomModel";
import { SIZE_OPTIONS } from "../../components/AddProduct/csvHelpers";
import { STORE_CATEGORIES, listingName } from "../../utils/storeCategory";
import { formatIndianNumber } from "../../utils/formatIndianNumber";
import {
  NO_PART, OPTION_KINDS, OPTION_LABELS, blankDraft, buildCombos, comboLabel, draftFromRows, priceTable, ruleChoices, validateDesign,
} from "../../utils/catalogue/designModel";
import { advancePctFor } from "../../utils/catalogue/designPrice";
import { loadCatalogueSettings } from "../../utils/catalogue/catalogueSettings";
import { loadDesign, loadDesignOptions, saveDesign, setDesignOnSale } from "../../utils/catalogue/designData";
import CustomPiecesPanel from "./CustomPiecesPanel";
import DesignShopifyPanel from "./DesignShopifyPanel";
import { TagFields } from "./TagFields";
import { loadCategoryList } from "../../utils/catalogue/productTagsData";
import { lookValue, lookOf, lookLabel } from "../../utils/catalogue/celebrities";

// ============================================================
// Stock Room — the new-style design editor (catalogue upgrade, step 3).
//
// One page in six parts: Design, Colours, Options, Prices, Advance, and
// Sizes / Shopify. The name is built from the choices; the price comes from a
// starting price and rules, and the full price table is shown before saving.
// A design is saved as a draft: the order form does not offer it until
// new-style designs go on sale (steps 4 and 5). Old products are untouched.
// ============================================================

// "Free Size": accessories (odhnis, scarves, belts) made as designs (r49_02).
const SIZES = [...SIZE_OPTIONS.filter((s) => s !== "7XL" && s !== "8XL" && s !== "XXL"), "Free Size"];
const RULE_KEYS = ["colour", "fabric", "top", "bottom", "dupatta", "extra", "size"];
const RULE_KEY_LABELS = { colour: "Colour", fabric: "Fabric", top: "Top", bottom: "Bottom", dupatta: "Dupatta", extra: "Extra", size: "Size" };
const TABLE_LIMIT = 150;
const money = (n) => `₹${formatIndianNumber(Math.round(Number(n) || 0))}`;

const colourValue = (c) => (c ? c.name : "");

// The form in steps (11 Dec 2026): one part at a time instead of one long page.
const STEPS = [
  { id: "design", label: "Design", intro: <>Name, store listing, collection, <b>starting price</b> and the <b>sizes</b> it is made in. Colours and garments come next and are added to the name.</> },
  { id: "colours", label: "Colours", intro: <>Each colour of this design. Picking a colour fills the <b>top, bottom and dupatta</b> colours; change any of them if they differ.</> },
  { id: "options", label: "Options", intro: <>Tick the tops, bottoms and dupattas this design comes in. Every mix of them is a <b>combination</b> and is offered on the order form; each can have its own price (Prices step) and its own Shopify link.</> },
  { id: "prices", label: "Prices", intro: <>Optional. <b>Add</b> rules add to the starting price (all matching ones add up); a <b>Fixed</b> rule sets an exact price. The table shows every resulting price.</> },
  { id: "celebs", label: "Worn by", intro: <>Optional. <b>Celebrities</b> who wore this design. A name on the whole design shows on every combination; a name on one look shows only there. The order forms show a <b>Celeb</b> badge, find the design by the name and say who wore the chosen look.</> },
  { id: "advance", label: "Advance", intro: <>Optional. Leave empty to use the setting; fill in only if this design needs its own minimum advance.</> },
  { id: "stock", label: "Stock & Shopify", intro: <>Ready pieces per combination and size, and each colour's <b>Shopify product</b>. Receive, move, sell and recount pieces in the Stock Room.</> },
  { id: "custom", label: "Custom pieces", intro: <>Ready pieces made in a combination that is not listed (a client's custom order kept as stock).</> },
];

/** Which step a validation message belongs to. */
function stepOfError(text) {
  if (/price rule|₹0 or less/i.test(text)) return "prices";
  if (/advance/i.test(text)) return "advance";
  if (/design name|called|name/i.test(text)) return "design";
  if (/colour/i.test(text)) return "colours";
  if (/top|combination/i.test(text)) return "options";
  return "design";
}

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
  const [categoryList, setCategoryList] = useState([]);
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [showAllPrices, setShowAllPrices] = useState(false);
  const [step, setStep] = useState("design");
  // On sale = offered on the order form (products.is_draft false).
  // A new product goes on the order forms when saved, unless this is switched off.
  const [onSale, setOnSale] = useState(!isEdit);
  const [savedOnSale, setSavedOnSale] = useState(false);
  const [comboQuery, setComboQuery] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [opts, s, saved, tags] = await Promise.all([
          loadDesignOptions(), loadCatalogueSettings(), isEdit ? loadDesign(productId) : Promise.resolve(null), loadCategoryList(),
        ]);
        if (!alive) return;
        setLists(opts.lists);
        setColors(opts.colors);
        setDesignNames(opts.designNames);
        setSettings(s);
        setCategoryList(tags.categories);
        // The two fields show only where the database has them (r60_01).
        if (!saved && tags.ready) setDraft((d) => ({ ...d, genders: [], categories: [] }));
        if (saved) {
          setDraft({ ...draftFromRows(saved.product, saved.colours, saved.variations, saved.rules),
            celebs: (saved.celebs || []).map((r) => ({ name: r.name, look: lookValue(r.colour, r.combo_key) })) });
          setOnSale(saved.product.is_draft !== true);
          setSavedOnSale(saved.product.is_draft !== true);
        }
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
  // "No bottom" is always on offer; "No top" and "No fabric named" only where a saved design has it.
  const optionList = (k) => {
    const base = NO_PART[k] && k !== "dupatta" && (k === "bottom" || draft.options[k].includes(NO_PART[k])) ? [...lists[k], NO_PART[k]] : lists[k];
    // No plain "Dupatta": a dupatta is always a type (Light, Medium, Heavy, Khada, Odhni...).
    return k === "dupatta" ? base.filter((v) => String(v).trim().toLowerCase() !== "dupatta" || draft.options.dupatta.includes(v)) : base;
  };
  // Extras never make combinations; the field shows only while an older design still has one.
  const optionKinds = OPTION_KINDS.filter((k) => k !== "extra" || draft.options.extra.length > 0);
  const realOf = (k) => draft.options[k].filter((v) => !(NO_PART[k] && String(v).toLowerCase() === String(NO_PART[k]).toLowerCase()));
  const setOption = (kind, values) => set({ options: { ...draft.options, [kind]: values } });
  const createOption = (kind, text) => {
    const v = String(text || "").trim();
    if (!v) return;
    if (!lists[kind].some((x) => x.toLowerCase() === v.toLowerCase())) setLists((l) => ({ ...l, [kind]: [...l[kind], v] }));
    if (!draft.options[kind].some((x) => x.toLowerCase() === v.toLowerCase())) setOption(kind, [...draft.options[kind], v]);
  };

  // ── worn by ──
  const celebRows = draft.celebs || [];
  const setCeleb = (i, patch) => set({ celebs: celebRows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const addCeleb = (look = "") => set({ celebs: [...celebRows, { name: "", look }] });
  const removeCeleb = (i) => set({ celebs: celebRows.filter((_, j) => j !== i) });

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
    if (problems.length) { setStep(stepOfError(problems[0])); return; }
    if (!canSave) { setErrors(["Saving designs is switched off on this copy of the app."]); return; }
    setSaving(true);
    try {
      await checkStockRoomLogin(user?.email);
      const saved = await saveDesign(draft, user?.email);
      if (onSale !== savedOnSale || (!isEdit && onSale)) await setDesignOnSale(saved.id, onSale);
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
      onDone({ text: `${draft.name.trim()} saved (${saved.sku}). ${onSale ? "It is on sale on the order form." : "It is a draft: not offered on the order form yet."}${collectionNote}`, tone: collectionNote ? "crit" : "ok" });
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

  const activeCombos = combos.filter((c) => c.active).length;
  const namedColours = draft.colours.filter((c) => String(c.colour || "").trim()).length;
  const errorSteps = new Set(errors.filter((e) => !/^Nothing was saved/.test(e)).map(stepOfError));
  const steps = STEPS.filter((st) => isEdit || (st.id !== "stock" && st.id !== "custom"));
  const stepState = {
    design: { done: !!draft.name.trim() && Number(draft.basePrice) > 0 && draft.sizes.length > 0, note: draft.sizes.length ? `${draft.sizes.length} sizes` : "name, price, sizes" },
    colours: { done: namedColours > 0, note: namedColours ? `${namedColours} colour${namedColours === 1 ? "" : "s"}` : "add colours" },
    options: { done: draft.options.top.length > 0 && activeCombos > 0, note: draft.options.top.length ? `${activeCombos} combination${activeCombos === 1 ? "" : "s"}` : "tick options" },
    prices: { optional: true, note: priceRange },
    celebs: { optional: true, note: celebRows.filter((r) => r.name?.trim()).length ? `${celebRows.filter((r) => r.name?.trim()).length} name${celebRows.filter((r) => r.name?.trim()).length === 1 ? "" : "s"}` : "optional" },
    advance: { optional: true, note: draft.advanceStandard || draft.advanceCustom ? "own %" : "setting" },
    stock: { optional: true, note: "per colour" },
    custom: { optional: true, note: "optional" },
  };
  const at = steps.findIndex((st) => st.id === step);
  const current = steps[at] || steps[0];
  const go = (i) => { setStep(steps[Math.max(0, Math.min(steps.length - 1, i))].id); document.querySelector(".sr-form-modal .sr-modal-body")?.scrollTo?.(0, 0); };

  const nav = (
    <nav className="sr-steps" aria-label="Design form steps">
      {steps.map((st, i) => {
        const state = stepState[st.id];
        const err = errorSteps.has(st.id);
        return (
          <button key={st.id} type="button" className={`sr-step${state.done ? " is-done" : ""}${err ? " is-error" : ""}`}
            aria-current={st.id === current.id ? "step" : undefined} onClick={() => go(i)}>
            <span className="sr-step-n">{err ? "!" : state.done ? "✓" : i + 1}</span>
            <span className="sr-step-t"><b>{st.label}</b><small>{err ? "needs a fix" : state.note}</small></span>
          </button>
        );
      })}
    </nav>
  );
  const foot = (
    <div className="sr-foot-steps">
      <button type="button" className="sr-btn" onClick={at > 0 ? () => go(at - 1) : onClose} disabled={saving}>{at > 0 ? "← Back" : "Cancel"}</button>
      <span className="sr-foot-pos">Step {at + 1} of {steps.length} · {current.label}</span>
      {at < steps.length - 1 && <button type="button" className="sr-btn" onClick={() => go(at + 1)}>Next: {steps[at + 1].label} →</button>}
      <button type="submit" className="sr-btn sr-btn-primary" disabled={saving}>{saving ? "Saving…" : "Save design"}</button>
    </div>
  );

  const q = comboQuery.trim().toLowerCase();
  const shownCombos = q ? combos.filter((c) => comboLabel(c).toLowerCase().includes(q)) : combos;

  return (
    <FormModal
      title={isEdit ? `Edit design · ${draft.name || ""}` : "New design"}
      sub={`${draft.sku ? `${draft.sku} · ` : ""}${onSale ? "On sale" : "Draft · not on the order form yet"} · price ${priceRange}`}
      onClose={onClose} onSubmit={submit} submitLabel="Save design" submitting={saving} width={980}
      nav={nav} foot={foot}
      error={errors.length ? (errors.length === 1 ? errors[0] : `Please fix ${errors.length} things: ${errors.join(" · ")}`) : ""}>
      <p className="sr-step-intro">{current.intro}</p>

      {current.id === "design" && (
        <>
          <FieldRow>
            <PField label="Design name" htmlFor="de-name" help={draft.name ? `Example name: ${table[0]?.name || draft.name}` : "e.g. Raha"}>
              <input id="de-name" className="sr-input" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Raha" autoFocus={!isEdit} />
            </PField>
            <PField label="Store listing" htmlFor="de-store">
              <select id="de-store" className="sr-input" value={draft.storeCategory} onChange={(e) => set({ storeCategory: e.target.value })}>
                {STORE_CATEGORIES.map((st) => <option key={st} value={st}>{listingName(st)}</option>)}
              </select>
            </PField>
          </FieldRow>
          <PField label="On sale" help={onSale ? "Offered on the order form once saved." : "Draft: saved, but not offered on the order form until switched on."}>
            <Switch on={onSale} onChange={setOnSale} label="On sale on the order form" />
          </PField>
          {ledger?.installed && (
            <FieldRow>
              <MultiSelect id="de-collections" label="Collections" placeholder="Choose collections"
                options={collections.map((c) => ({ value: c.id, label: collectionLabel(c) }))}
                values={collectionIds} onChange={setCollectionIds}
                createLabel="Create collection" onCreate={addCollection}
                help="A design can belong to several collections." />
              {hasYears && chosenCollections.length <= 1 && (
                <PField label="Collection year" htmlFor="de-year"
                  help={chosenCollections.length ? `The year ${chosenCollections[0].name} was launched. It applies to every design in it.` : "Choose a collection first."}>
                  {chosenCollections.length
                    ? <Combo id="de-year" value={yearOf(chosenCollections[0])} onChange={(v) => setYears((y) => ({ ...y, [chosenCollections[0].id]: v }))}
                        options={[{ value: "", label: "Not set" }, ...[...new Set([...YEARS, ...(chosenCollections[0].year ? [chosenCollections[0].year] : [])])].map((y) => ({ value: String(y), label: String(y) }))]} />
                    : <Combo id="de-year" value="" disabled options={[{ value: "", label: "Not set" }]} onChange={() => {}} />}
                </PField>
              )}
              {!hasYears && <div />}
            </FieldRow>
          )}
          {ledger?.installed && hasYears && chosenCollections.length > 1 && (
            <FieldRow three>
              {chosenCollections.map((c) => (
                <PField key={c.id} label={`Year: ${c.name}`} htmlFor={`de-year-${c.id}`}>
                  <Combo id={`de-year-${c.id}`} value={yearOf(c)} onChange={(v) => setYears((y) => ({ ...y, [c.id]: v }))}
                    options={[{ value: "", label: "Not set" }, ...[...new Set([...YEARS, ...(c.year ? [c.year] : [])])].map((y) => ({ value: String(y), label: String(y) }))]} />
                </PField>
              ))}
            </FieldRow>
          )}
          {draft.genders && <TagFields id="de" listed={categoryList} genders={draft.genders} categories={draft.categories} onChange={set} />}
          <FieldRow three>
            <PField label="Starting price (₹, incl. GST)" htmlFor="de-price">
              <input id="de-price" className="sr-input" type="number" min="0" value={draft.basePrice} onChange={(e) => set({ basePrice: e.target.value })} />
            </PField>
            <PField label="No-discount amount (₹)" htmlFor="de-nd" help="Part of the price that % discount codes leave out.">
              <input id="de-nd" className="sr-input" type="number" min="0" value={draft.noDiscount} onChange={(e) => set({ noDiscount: e.target.value })} />
            </PField>
            <PField label="Main photo link (optional)" htmlFor="de-img" help="Each colour can have its own photo.">
              <input id="de-img" className="sr-input" value={draft.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} placeholder="https://…" />
            </PField>
          </FieldRow>
          <PField label={`Sizes offered (${draft.sizes.length} of ${SIZES.length})`}
            actions={<SelectAllLink all={SIZES.filter((s) => s !== "Free Size")} values={draft.sizes} onChange={(v) => set({ sizes: v })} />}>
            <Pills options={SIZES} values={draft.sizes}
              onToggle={(sz) => set({ sizes: draft.sizes.includes(sz) ? draft.sizes.filter((x) => x !== sz) : SIZES.filter((x) => x === sz || draft.sizes.includes(x)) })} />
          </PField>
        </>
      )}

      {current.id === "colours" && (
        <>
          {draft.colours.map((c, i) => (
            <div key={c.id || `new-${i}`} className="sr-colour-card">
              <div className="sr-colour-card-head">
                <b>Colour {i + 1}{c.colour ? ` · ${c.colour}` : ""}</b>
                {draft.colours.length > 1 && <button type="button" className="sr-linkbtn" onClick={() => removeColour(i)}>Remove</button>}
              </div>
              <FieldRow>
                <PField label="Colour">
                  <Combo options={colourOptions} value={c.colour} onChange={(v) => pickColour(i, v)} placeholder="Choose or type a colour"
                    createLabel="Use colour" onCreate={(t) => t && pickColour(i, t)} ariaLabel={`Colour ${i + 1}`} />
                </PField>
                <PField label="Photo link (optional)">
                  <input className="sr-input" value={c.imageUrl} onChange={(e) => setColour(i, { imageUrl: e.target.value })} placeholder="https://…" aria-label={`Photo link for colour ${i + 1}`} />
                </PField>
              </FieldRow>
              <FieldRow three>
                {[["topColor", "Top colour"], ["bottomColor", "Bottom colour"], ["dupattaColor", "Dupatta colour"]].map(([k, l]) => (
                  <PField key={k} label={l}>
                    <Combo options={colourOptions} value={colourValue(c[k])} onChange={(v) => setColour(i, { [k]: colourByName.get(v) || { name: v, hex: null } })}
                      placeholder="Same as colour" ariaLabel={`${l} for colour ${i + 1}`} />
                  </PField>
                ))}
              </FieldRow>
            </div>
          ))}
          <button type="button" className="sr-btn" onClick={addColour}>＋ Add colour</button>
        </>
      )}

      {current.id === "options" && (
        <>
          <FieldRow three>
            {optionKinds.map((k) => (
              <MultiSelect key={k} id={`de-opt-${k}`} label={k === "extra" ? "Extra with its own stock (older ready stock only)" : OPTION_LABELS[k]} options={optionList(k).map((v) => ({ value: v, label: v }))}
                values={draft.options[k]} onChange={(v) => setOption(k, v)} placeholder={`Choose ${OPTION_LABELS[k].toLowerCase()}`}
                createLabel={k === "extra" ? undefined : k === "dupatta" ? "Add dupatta type" : `Add ${OPTION_LABELS[k].toLowerCase()}`} onCreate={k === "extra" ? undefined : (t) => createOption(k, t)}
                help={k === "dupatta" ? "Tick each type it comes in (Light, Medium, Heavy Dupatta, Khada Dupatta, Odhni), and Without Dupatta if it is also sold without." : k === "extra" ? "Kept only for ready pieces made with an extra. Untick once they are sold: extras are offered under Extras clients can add."
                  : k === "bottom" ? "Also tick No bottom if a top is sold on its own, e.g. a Dress." : undefined} />
            ))}
          </FieldRow>
          <FieldRow three>
            {[["defaultTop", "Default top", realOf("top")], ["defaultBottom", "Default bottom", realOf("bottom")],
              ["defaultColour", "Default colour", draft.colours.map((c) => c.colour).filter(Boolean)]].map(([f, l, list]) => (
              <PField key={f} label={l} htmlFor={`de-${f}`} help={f === "defaultColour" ? "The colour the order form opens on." : "A client who changes it makes the line Custom (custom advance)."}>
                <select id={`de-${f}`} className="sr-input" value={list.find((x) => x.toLowerCase() === String(draft[f] || "").toLowerCase()) || list[0] || ""} onChange={(e) => set({ [f]: e.target.value })}>
                  {list.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </PField>
            ))}
          </FieldRow>
          <MultiSelect id="de-addons" label="Extras clients can add" options={lists.extra.map((v) => ({ value: v, label: v }))}
            values={draft.addOns || []} onChange={(v) => set({ addOns: v })} placeholder="Choose extras, e.g. Potli"
            help="The order forms offer these with any combination, at the price in the extras list." />
          <PField label={`Combinations: ${combos.length}, all offered`}
            help="Made from the tops, bottoms and dupattas above. To stop selling one for a while, switch it off in the Stock Room.">
            {combos.length ? (
              <div className="sr-combos">
                {combos.length > 8 && (
                  <div className="sr-combos-tools">
                    <input className="sr-input" value={comboQuery} onChange={(e) => setComboQuery(e.target.value)} placeholder="Filter, e.g. Palazzo" aria-label="Filter combinations" />
                    {q && <span className="sr-help" style={{ margin: 0 }}>{shownCombos.length} of {combos.length} shown</span>}
                  </div>
                )}
                <div className="sr-combos-list">
                  {shownCombos.map((c) => <div key={c.key} className="sr-combo-row">{comboLabel(c)}</div>)}
                  {!shownCombos.length && <div className="sr-combo-empty">No combination matches.</div>}
                </div>
              </div>
            ) : <p className="sr-help">Tick at least one top above; the combinations appear here.</p>}
          </PField>
        </>
      )}

      {current.id === "prices" && (
        <>
          {draft.rules.map((r, i) => (
            <div key={r.id || `rule-${i}`} className="sr-rule-card">
              <div className="sr-colour-card-head">
                <b>Rule {i + 1} · {r.kind === "add" ? "adds to the price" : "fixed price"}</b>
                <button type="button" className="sr-linkbtn" onClick={() => removeRule(i)}>Remove</button>
              </div>
              <FieldRow three>
                <PField label="Type">
                  <select className="sr-input" value={r.kind} onChange={(e) => setRule(i, { kind: e.target.value })} aria-label={`Rule ${i + 1} type`}>
                    <option value="add">Add to the price</option>
                    <option value="fixed">Fixed price</option>
                  </select>
                </PField>
                <PField label={r.kind === "add" ? "Amount to add (₹)" : "Price (₹)"}>
                  <input className="sr-input" type="number" value={r.amount} onChange={(e) => setRule(i, { amount: e.target.value })} aria-label={`Rule ${i + 1} amount`} />
                </PField>
                <PField label={r.kind === "add" ? "No-discount to add (₹, optional)" : "No-discount (₹, optional)"}>
                  <input className="sr-input" type="number" value={r.discountExempt} onChange={(e) => setRule(i, { discountExempt: e.target.value })} aria-label={`Rule ${i + 1} no-discount amount`} />
                </PField>
              </FieldRow>
              <PField label="Applies when (leave Any for all)">
                <div className="sr-rule-match">
                  {RULE_KEYS.filter((k) => choices[k].length).map((k) => (
                    <select key={k} className="sr-input" value={r.match?.[k] || ""} onChange={(e) => setRuleValue(i, k, e.target.value)} aria-label={`Rule ${i + 1} ${RULE_KEY_LABELS[k]}`}>
                      <option value="">{RULE_KEY_LABELS[k]}: Any</option>
                      {choices[k].map((v) => <option key={v} value={v}>{RULE_KEY_LABELS[k]}: {v}</option>)}
                    </select>
                  ))}
                </div>
              </PField>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <button type="button" className="sr-btn" onClick={() => addRule("add")}>＋ Add amount rule</button>
            <button type="button" className="sr-btn" onClick={() => addRule("fixed")}>＋ Fixed price rule</button>
          </div>
          <PField label={`Price table · ${table.length} combination${table.length === 1 ? "" : "s"} · ${priceRange}`} help="Every price this design can be sold at, before discounts and the kids percentage.">
            <div style={{ maxHeight: 340, overflow: "auto", border: "1px solid #eee", borderRadius: 8 }}>
              <table className="sr-table" style={{ width: "100%" }}>
                <thead><tr><th>Name on the order</th>{table.some((r) => r.size) && <th>Size</th>}<th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>No-discount</th><th>How</th></tr></thead>
                <tbody>
                  {(showAllPrices ? table : table.slice(0, TABLE_LIMIT)).map((r, i) => (
                    <tr key={i} style={r.clash ? { background: "#fdecea" } : undefined}>
                      <td style={{ whiteSpace: "normal" }}>{r.name}</td>
                      {table.some((x) => x.size) && <td>{r.size}</td>}
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(r.price)}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>{money(r.discountExempt)}</td>
                      <td style={{ fontSize: 12, color: "#666", whiteSpace: "normal" }}>{r.parts.map((pt) => `${pt.label} ${money(pt.amount)}`).join(" + ")}{r.clash ? " · two fixed prices clash" : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.length > TABLE_LIMIT && !showAllPrices && (
              <button type="button" className="sr-linkbtn" onClick={() => setShowAllPrices(true)}>Show all {table.length}</button>
            )}
          </PField>
        </>
      )}

      {current.id === "celebs" && (() => {
        const colourNames = draft.colours.map((c) => String(c.colour || "").trim()).filter(Boolean);
        const sold = combos.filter((c) => c.active);
        const looks = [
          { value: "", label: "Whole design (every colour and combination)" },
          ...colourNames.map((c) => ({ value: lookValue(c, ""), label: `${c}, every combination` })),
          ...(sold.length > 1 ? sold.map((c) => ({ value: lookValue("", c.key), label: `${comboLabel(c)}, any colour` })) : []),
          ...colourNames.flatMap((col) => sold.map((c) => ({ value: lookValue(col, c.key), label: `${col} · ${comboLabel(c)}` }))),
        ];
        const known = new Set(looks.map((l) => l.value));
        return (
          <>
            {celebRows.map((r, i) => (
              <div key={i} className="sr-celeb-row">
                <PField label={`Name ${i + 1}`} htmlFor={`de-celeb-${i}`}>
                  <input id={`de-celeb-${i}`} className="sr-input" value={r.name} onChange={(e) => setCeleb(i, { name: e.target.value })} placeholder="e.g. Aakriti Ahuja" />
                </PField>
                <PField label="Worn in" htmlFor={`de-celeb-look-${i}`}>
                  <select id={`de-celeb-look-${i}`} className="sr-input" value={r.look} onChange={(e) => setCeleb(i, { look: e.target.value })}>
                    {!known.has(r.look) && <option value={r.look}>{lookLabel(lookOf(r.look), combos)}</option>}
                    {looks.map((l) => <option key={l.value || "all"} value={l.value}>{l.label}</option>)}
                  </select>
                </PField>
                <button type="button" className="sr-linkbtn sr-celeb-x" onClick={() => removeCeleb(i)} aria-label={`Remove name ${i + 1}`}>Remove</button>
              </div>
            ))}
            {!celebRows.length && <p className="sr-help">No celebrity names yet.</p>}
            <button type="button" className="sr-btn" onClick={() => addCeleb("")}>＋ Add a name</button>
          </>
        );
      })()}

      {current.id === "advance" && (
        <FieldRow>
          <PField label="Standard: a listed combination (%)" htmlFor="de-adv-s" help={`Empty = setting (${stdDefault}%).`}>
            <input id="de-adv-s" className="sr-input" type="number" min="0" max="100" placeholder={`${stdDefault} (setting)`} value={draft.advanceStandard}
              onChange={(e) => set({ advanceStandard: e.target.value })} />
          </PField>
          <PField label="Custom: anything else (%)" htmlFor="de-adv-c" help={`Empty = setting (${custDefault}%).`}>
            <input id="de-adv-c" className="sr-input" type="number" min="0" max="100" placeholder={`${custDefault} (setting)`} value={draft.advanceCustom}
              onChange={(e) => set({ advanceCustom: e.target.value })} />
          </PField>
        </FieldRow>
      )}

      {current.id === "stock" && isEdit && <DesignShopifyPanel productId={productId} sizes={draft.sizes?.length ? draft.sizes : SIZES} canSave={canSave} />}
      {current.id === "custom" && isEdit && <CustomPiecesPanel productId={productId} draft={draft} sizes={draft.sizes?.length ? draft.sizes : SIZES} canSave={canSave} />}
      {!isEdit && at === steps.length - 1 && (
        <p className="sr-help">After saving, open the design again to link Shopify and add custom pieces.</p>
      )}
    </FormModal>
  );
}
