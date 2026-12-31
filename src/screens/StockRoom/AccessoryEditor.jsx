import React, { useEffect, useMemo, useState } from "react";
import { FormModal } from "./StockRoomUi";
import { ColourDot, Combo, FieldRow, FormSection, MultiSelect, PField, Pills, Switch } from "./ProductFormUi";
import { TagFields } from "./TagFields";
import { checkStockRoomLogin, createCollection, newRequestId, receiveStock, setProductCollections } from "./stockRoomData";
import { comboId } from "./designStockRows";
import { COUNT_CHANGES_ON } from "./stockRoomShopify";
import { collectionLabel, SIZE_SCALE } from "./stockRoomModel";
import { STORE_CATEGORIES, listingName } from "../../utils/storeCategory";
import { blankDraft, draftFromRows } from "../../utils/catalogue/designModel";
import { loadDesign, loadDesignOptions, saveDesign, setDesignOnSale } from "../../utils/catalogue/designData";
import { loadCategoryList } from "../../utils/catalogue/productTagsData";
import { ACCESSORY_TYPES, FREE_SIZE, accessoryStyles, blankAccessory, openingKey, openingLines, validateAccessory, withPiece } from "../../utils/catalogue/accessories";

// ============================================================
// Stock Room: the short form for a potli, dupatta, veil, shawl or belt
// (client point 14). One page: what it is, price, colours, opening stock.
// Saved as a design with one piece (utils/catalogue/accessories.js), so stock,
// barcodes and the order forms treat it like any other design.
// ============================================================

const SIZES = [FREE_SIZE, ...SIZE_SCALE.filter((s) => s !== FREE_SIZE)];
const typeOptions = ACCESSORY_TYPES.map((t) => ({ value: t, label: t }));
const same = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

export default function AccessoryEditor({ productId, user, canSave, ledger, onClose, onDone, onFullForm }) {
  const isEdit = !!productId;
  const savedCollectionIds = (isEdit && ledger?.collectionsByProduct?.[productId]) || [];
  const [collectionIds, setCollectionIds] = useState(savedCollectionIds);
  const [extraCollections, setExtraCollections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState(() => blankAccessory(blankDraft()));
  const [styles, setStyles] = useState([]);
  const [colors, setColors] = useState([]);
  const [names, setNames] = useState([]);
  const [categoryList, setCategoryList] = useState([]);
  const [onSale, setOnSale] = useState(true);
  const [savedOnSale, setSavedOnSale] = useState(false);
  const [places, setPlaces] = useState([]);   // locations with an opening stock column
  const [opening, setOpening] = useState({}); // { [openingKey]: "3" }
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [opts, saved, tags] = await Promise.all([loadDesignOptions(), isEdit ? loadDesign(productId) : null, loadCategoryList()]);
        if (!alive) return;
        setColors(opts.colors);
        setNames(opts.designNames);
        setCategoryList(tags.categories);
        if (saved) {
          setDraft(draftFromRows(saved.product, saved.colours, saved.variations, saved.rules));
          setStyles(accessoryStyles(saved));
          setOnSale(saved.product.is_draft !== true);
          setSavedOnSale(saved.product.is_draft !== true);
        } else if (tags.ready) setDraft((d) => ({ ...d, genders: [], categories: [] }));
      } catch (e) {
        if (alive) setLoadError(e.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [isEdit, productId]);

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const hexOf = (name) => colors.find((c) => same(c.name, name))?.hex || null;
  const colourOptions = useMemo(() => colors.map((c) => ({ value: c.name, label: c.name })), [colors]);
  const collections = [...(ledger?.collections || []), ...extraCollections];
  const colourNames = draft.colours.map((c) => c.colour);
  const setColourNames = (list) => set({
    colours: list.map((name) => {
      const c = { name, hex: hexOf(name) };
      return draft.colours.find((x) => same(x.colour, name)) || { colour: name, topColor: c, bottomColor: null, dupattaColor: null, imageUrl: "" };
    }),
  });
  const setPhoto = (name, imageUrl) => set({ colours: draft.colours.map((c) => (c.colour === name ? { ...c, imageUrl } : c)) });

  const addCollection = async (typed) => {
    const name = (typed || "").trim();
    if (!name) return;
    try {
      let c = collections.find((x) => same(x.name, name));
      if (!c) {
        await checkStockRoomLogin(user?.email);
        c = await createCollection(name);
        setExtraCollections((xs) => [...xs, c]);
      }
      setCollectionIds((ids) => (ids.includes(c.id) ? ids : [...ids, c.id]));
    } catch (e) {
      setErrors([e.message]);
    }
  };

  const showStock = !isEdit && !!ledger?.installed && COUNT_CHANGES_ON;
  const locationChoices = (ledger?.locations || []).filter((l) => l.is_active !== false && l.id !== ledger.transitId && !places.includes(l.id)).map((l) => ({ value: l.id, label: l.name }));
  const placeName = (id) => ledger?.locationsById?.[id]?.name || "Location";
  const counted = showStock ? opening : {};
  const openingTotal = places.reduce((n, id) => n + draft.colours.reduce((m, c) => m + draft.sizes.reduce((k, s) => k + (Number(counted[openingKey(c.colour, s, id)]) || 0), 0), 0), 0);

  const submit = async () => {
    const sameListing = names.filter((d) => d.id !== draft.id && (d.store_category || "All Stores") === draft.storeCategory).map((d) => d.name);
    const problems = validateAccessory(draft, { existingNames: sameListing, opening: counted });
    setErrors(problems);
    if (problems.length) return;
    if (!canSave) { setErrors(["Saving products is switched off on this copy of the app."]); return; }
    setSaving(true);
    try {
      await checkStockRoomLogin(user?.email);
      const saved = await saveDesign(withPiece(draft), user?.email);
      // The accessory is saved from here on: a later step that fails is reported, never saved twice.
      const notes = [];
      const step = async (what, work) => { try { await work(); } catch (e) { notes.push(`${what}: ${e.message}`); } };
      let isOn = savedOnSale;
      if (onSale !== savedOnSale) await step("It could not be put on or taken off sale", async () => { await setDesignOnSale(saved.id, onSale); isOn = onSale; });
      if (ledger?.installed) await step("The collection was not saved", () => setProductCollections(saved.id, collectionIds, savedCollectionIds));
      const received = [];
      if (openingTotal) {
        await step("Opening stock was not saved, add it with Receive", async () => {
          const rows = await loadDesign(saved.id);
          for (const p of openingLines({ opening: counted, locationIds: places, sizes: draft.sizes, variations: rows.variations, colours: rows.colours })) {
            await step(`Opening stock at ${placeName(p.locationId)} was not saved, add it with Receive`, async () => {
              await receiveStock({ requestId: newRequestId(), locationId: p.locationId, note: "Opening stock",
                lines: p.lines.map((l) => ({ productId: comboId(saved.id, l.variationId), size: l.size, qty: l.qty })) });
              received.push(...p.lines.map((l) => l.qty));
            });
          }
        });
      }
      const pieces = received.reduce((n, x) => n + x, 0);
      onDone({
        text: `${draft.name.trim()} saved (${saved.sku}). ${isOn ? "It is in the product list of the order forms." : "It is a draft: not on the order forms yet."}${pieces ? ` ${pieces} piece${pieces === 1 ? "" : "s"} added to stock.` : ""}${notes.length ? ` ${notes.join(" ")}` : ""}`,
        tone: notes.length ? "crit" : "ok",
      });
    } catch (e) {
      setErrors([e.message]);
      setSaving(false);
    }
  };

  const title = isEdit ? `Edit accessory${draft.name ? ` · ${draft.name}` : ""}` : "New accessory";
  if (loading || loadError) {
    return (
      <FormModal title={title} onClose={onClose} onSubmit={() => {}} submitLabel="Save accessory" disabled error={loadError}>
        {!loadError && <p className="sr-help">Loading…</p>}
      </FormModal>
    );
  }

  return (
    <FormModal title={title} sub={draft.sku ? `${draft.sku} · ${onSale ? "On sale" : "Draft"}` : "Potli, dupatta, veil, shawl, belt and the like"}
      onClose={onClose} onSubmit={submit} submitLabel="Save accessory" submitting={saving} width={860}
      error={errors.length ? (errors.length === 1 ? errors[0] : `Please fix ${errors.length} things: ${errors.join(" ")}`) : ""}>
      <FieldRow>
        <PField label="Name" htmlFor="ac-name">
          <input id="ac-name" className="sr-input" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="Gul-E-Makhmal Potli" autoFocus={!isEdit} />
        </PField>
        <PField label="Type" htmlFor="ac-type">
          <Combo id="ac-type" options={typeOptions} value={draft.accessoryType} onChange={(v) => set({ accessoryType: v })} placeholder="Choose the type" />
        </PField>
      </FieldRow>
      <FieldRow three>
        <PField label="Price (₹, incl. GST)" htmlFor="ac-price">
          <input id="ac-price" className="sr-input" type="number" min="0" inputMode="numeric" value={draft.basePrice} onChange={(e) => set({ basePrice: e.target.value })} placeholder="5500" />
        </PField>
        <PField label="No-discount amount (₹)" htmlFor="ac-nd" help="Part of the price that % discount codes leave out.">
          <input id="ac-nd" className="sr-input" type="number" min="0" inputMode="numeric" value={draft.noDiscount ?? ""} onChange={(e) => set({ noDiscount: e.target.value })} placeholder="0" />
        </PField>
        <PField label="Store listing" htmlFor="ac-store">
          <Combo id="ac-store" options={STORE_CATEGORIES.map((s) => ({ value: s, label: listingName(s) }))} value={draft.storeCategory} onChange={(v) => set({ storeCategory: v })} />
        </PField>
      </FieldRow>
      <FieldRow>
        <PField label="Photo link (optional)" htmlFor="ac-photo">
          <input id="ac-photo" className="sr-input" value={draft.imageUrl} onChange={(e) => set({ imageUrl: e.target.value })} placeholder="https://…" />
        </PField>
        {ledger?.installed ? (
          <MultiSelect id="ac-collections" label="Collection (optional)" placeholder="Not set" values={collectionIds} onChange={setCollectionIds}
            options={collections.map((c) => ({ value: c.id, label: collectionLabel(c) }))} createLabel="Create collection" onCreate={addCollection} />
        ) : <div />}
      </FieldRow>
      {draft.genders && <TagFields id="ac" listed={categoryList} genders={draft.genders} categories={draft.categories} onChange={set}
        genderHelp={draft.genders.length ? `The order form lists it under ${draft.genders.join(", ")} only.` : "Not set: the order form lists it under Women, Men and Kids."} />}
      <PField label="On sale" help={onSale ? "In the product list of the order forms once saved." : "Draft: saved, but not on the order forms."}>
        <Switch on={onSale} onChange={setOnSale} label="On sale on the order forms" />
      </PField>
      <PField label="Size" help={draft.sizes.length === 1 && draft.sizes[0] === FREE_SIZE ? "Free Size is filled in by itself on an order. Add sizes only if it is made in several." : "The order forms ask for the size when there is more than one."}>
        <Pills options={SIZES} values={draft.sizes} onToggle={(s) => set({ sizes: SIZES.filter((x) => (x === s ? !draft.sizes.includes(s) : draft.sizes.includes(x))) })} />
      </PField>

      <FormSection title={showStock ? "Colours and opening stock" : "Colours"}
        note={showStock ? "Each colour has its own stock. Leave the stock empty if it is only made to order." : "Each colour has its own stock. Change stock with Receive, Transfer and Recount."} />
      <MultiSelect id="ac-colours" label="Colours" placeholder="Choose colours" options={colourOptions} values={colourNames} onChange={setColourNames} />
      {draft.colours.length > 0 && (
        <>
          {showStock && locationChoices.length > 0 && (
            <PField label="Opening stock at" htmlFor="ac-place" help={places.length ? "Add another location if the pieces are in more than one place." : "Choose where the ready pieces are; a column appears for the count."}>
              <Combo id="ac-place" options={locationChoices} value={undefined} clearOnPick placeholder="Add a location" onChange={(id) => setPlaces((p) => [...p, id])} />
            </PField>
          )}
          <div className="sr-grid-scroll sr-ac-colours">
            <table className="sr-grid-table">
              <thead>
                <tr>
                  <th>Colour</th>
                  {showStock && places.length > 0 && draft.sizes.length > 1 && <th>Size</th>}
                  <th>Photo link (optional)</th>
                  {showStock && places.map((id) => (
                    <th key={id} className="n">{placeName(id)}
                      <button type="button" className="sr-th-x" aria-label={`Remove ${placeName(id)}`} onClick={() => setPlaces((p) => p.filter((x) => x !== id))}>×</button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {draft.colours.map((c) => (showStock && places.length ? draft.sizes : [draft.sizes[0] || ""]).map((s, i) => (
                  <tr key={`${c.colour}|${s}`}>
                    <td>{i === 0 && <span className="sr-ac-colour"><ColourDot hex={hexOf(c.colour)} />{c.colour}</span>}</td>
                    {showStock && places.length > 0 && draft.sizes.length > 1 && <td>{s}</td>}
                    <td>{i === 0 && <input className="sr-input" value={c.imageUrl} onChange={(e) => setPhoto(c.colour, e.target.value)} placeholder="Uses the main photo" aria-label={`Photo link for ${c.colour}`} />}</td>
                    {showStock && places.map((id) => {
                      const k = openingKey(c.colour, s, id);
                      return (
                        <td key={id} className="n">
                          <input className="sr-input is-num" type="number" min="0" step="1" inputMode="numeric" placeholder="0" value={opening[k] ?? ""}
                            onChange={(e) => setOpening((o) => ({ ...o, [k]: e.target.value }))} aria-label={`${c.colour}${draft.sizes.length > 1 ? `, ${s}` : ""} at ${placeName(id)}`} />
                        </td>
                      );
                    })}
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
          {showStock && places.length > 0 && <p className="sr-help">{openingTotal ? `${openingTotal} piece${openingTotal === 1 ? "" : "s"} of opening stock.` : "No opening stock yet."}</p>}
        </>
      )}
      {draft.colours.length > 1 && (
        <PField label="Usual colour (optional)" htmlFor="ac-usual" help="The order forms open on it. Not set: staff choose the colour each time.">
          <Combo id="ac-usual" value={colourNames.find((n) => same(n, draft.defaultColour)) || ""} onChange={(v) => set({ defaultColour: v })}
            options={[{ value: "", label: "Not set" }, ...colourNames.map((n) => ({ value: n, label: n }))]} />
        </PField>
      )}
      {isEdit && (
        <p className="sr-help sr-ac-more">
          {styles.length > 0 && <>Comes in {styles.length} styles: {styles.map((s) => s.label).join(", ")}. </>}
          Styles, price rules, minimum advance and Shopify links are in the{" "}
          <button type="button" className="sr-linkbtn" onClick={onFullForm}>full product form</button>.
        </p>
      )}
    </FormModal>
  );
}
