import React, { useEffect, useRef, useState } from "react";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { FREE_SIZE, accessoryStyles, alreadyHas, isAccessory, onlySize } from "../../utils/catalogue/accessories";
import { accessoryChoice } from "../../utils/catalogue/accessoryLine";
import { defaultDesignColour, designLineFields, designPhoto } from "../../utils/catalogue/designOrderLine";
import { designColourOptions } from "../../components/DesignPicker";
import { PlaceKey, PlacePicker } from "../../components/StockPlace/StockPlace";
import { SearchableSelect } from "./OrderSelect";
import { Field, Qty, Seg, SizeChips, dateIn } from "./OrderFormUi";

// ============================================================
// "+ Add accessory": a potli, dupatta, veil, shawl or belt for one product of
// the order, or on its own. Used by the store and the B2B order form; they
// build and keep the line (utils/catalogue/accessoryLine.js).
// ============================================================

/**
 * @param forLine  { id, name, extras, includes_dupatta } of the product, or null = on its own
 * @param stockOf  (product, design, choice) => { free, places } of ready pieces; left out = always made to order
 * @param onProduct (product) called when one is picked, to read its stock fresh
 * @param dateLater the product is still being filled in: an empty date follows the product's
 * @param onAdd    async (choice) => problem text, or nothing when it was added
 */
export default function AccessoryWindow({ products, designs, designsLoaded = true, colors, settings, forLine, deliveryDate, noDate, dateLater, noPrice, stockOf, onProduct, onAdd, onClose }) {
  const [productId, setProductId] = useState("");
  const [colour, setColour] = useState("");
  const [styleKey, setStyleKey] = useState("");
  const [size, setSize] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [makeNew, setMakeNew] = useState(false);
  const [placeId, setPlaceId] = useState(undefined);
  const [date, setDate] = useState(deliveryDate || "");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);

  const list = products.filter(isAccessory);
  const product = list.find((p) => String(p.id) === String(productId)) || null;
  const design = product ? designs[product.id] || null : null;
  const waiting = product?.is_design === true && !design;
  const styles = accessoryStyles(design);
  const style = styles.find((s) => s.value === styleKey) || null;
  const sizes = product?.available_size || [];
  const choice = accessoryChoice({ product, colour, style, size });
  const stock = (design && colour && size && stockOf?.(product, design, choice)) || { free: 0, places: [] };
  const ready = stock.free > 0 && !makeNew;
  const place = ready ? stock.places.find((p) => p.id === placeId) || stock.places[0] : undefined;
  const oneOff = product?.is_custom_piece === true;
  const most = ready ? place?.qty ?? stock.free : oneOff ? Math.max(1, Number(product.inventory) || 1) : Infinity;
  const count = Math.min(quantity, most);
  const price = !product ? 0 : design ? designLineFields(design, choice, settings, { ready }).price : Math.round(Number(product.base_price) || 0);
  const twice = product && forLine ? alreadyHas(forLine, product.accessory_type) : "";
  const photo = product && ((design && designPhoto(design, choice)) || product.image_url);

  const pick = (id) => {
    const p = list.find((x) => String(x.id) === String(id)) || null;
    const d = p ? designs[p.id] : null;
    const all = accessoryStyles(d);
    setProductId(p?.id || "");
    setColour(d ? defaultDesignColour(d) : "");
    setStyleKey((all.find((s) => s.top === p?.default_top) || all[0])?.value || "");
    // A one-off piece is one garment: the size its stock is kept in, never a question.
    setSize(onlySize(p) || (p?.is_custom_piece ? p.available_size?.[0] || FREE_SIZE : ""));
    setQuantity(1); setMakeNew(false); setPlaceId(undefined); setProblem("");
    if (p) onProduct?.(p);
  };

  const add = async () => {
    const missing = !product ? "Please choose the accessory."
      : waiting ? (designsLoaded ? "This accessory could not be loaded. Please refresh the page; your order is kept." : "The colours are still loading. Please try again.")
      : design && !colour ? "Please choose the colour."
      : !size ? "Please choose the size."
      : !noDate && !dateLater && !date ? "Please choose the delivery date."
      : !noDate && date && date < dateIn(0) ? "The delivery date has passed. Please choose a new one." : "";
    if (missing) { setProblem(missing); return; }
    setBusy(true);
    try {
      const refused = await onAdd({ product, design, colour, style, size, quantity: count, ready, place, deliveryDate: date });
      if (refused) { setProblem(refused); setBusy(false); }
    } catch (e) {
      setProblem(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="of-acc-back" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="of-acc" role="dialog" aria-modal="true" aria-label="Add accessory" tabIndex={-1} ref={box} data-testid="accessory-window"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
        <div className="of-acc-head">
          <div><h2>Add accessory</h2><small>{forLine ? `With ${forLine.name}` : "On its own"}</small></div>
          <button type="button" className="of-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="of-acc-body">
          <Field label="Accessory">
            <SearchableSelect value={product?.id || ""} onChange={pick} placeholder="Potli, dupatta, veil, shawl, belt"
              options={list.map((p) => ({
                value: p.id, label: p.name, image: p.image_url || "", search: `${p.sku_id || ""} ${p.accessory_type}`,
                note: p.is_custom_piece ? (Number(p.inventory) > 0 ? "One-off piece" : "One-off piece, none in stock") : p.accessory_type,
                meta: noPrice || !Number(p.base_price) ? "" : `₹${formatIndianNumber(p.base_price)}`,
              }))} />
          </Field>
          {twice && <p className="of-note is-custom" role="status">{forLine.name} already has {twice}. Add this only if the client wants both.</p>}
          {product && design && (
            <div className="of-grid of-stack">
              <Field label="Colour" required>
                <SearchableSelect options={designColourOptions(design, colors)} value={colour} onChange={(v) => { setColour(v || ""); setProblem(""); }} placeholder="Choose colour" />
              </Field>
              {styles.length > 0 && (
                <Field label="Style">
                  <SearchableSelect options={styles} value={styleKey} onChange={(v) => { if (v) setStyleKey(v); }} placeholder="Choose style" />
                </Field>
              )}
            </div>
          )}
          {product && !design && !waiting && <p className="of-muted">{oneOff ? "A one-off piece, sold as it is." : "Sold as it is."}</p>}
          {sizes.length > 1 && !oneOff && <Field label="Size" required><SizeChips sizes={sizes} value={size} onPick={(s) => { setSize(s); setProblem(""); }} /></Field>}
          {stock.free > 0 && (
            <Field label="Piece">
              <Seg label="Piece" value={ready ? "ready" : "make"} onChange={(v) => setMakeNew(v === "make")}
                options={[{ value: "ready", label: `From stock (${stock.free})` }, { value: "make", label: "Make to order" }]} />
              {ready && stock.places.length > 0 && <div className="of-acc-places"><PlacePicker places={stock.places} value={place} label="Take from" onPick={(p) => setPlaceId(p.id)} /><PlaceKey places={stock.places} /></div>}
            </Field>
          )}
          {product && (
            <div className="of-grid">
              <Field label="Quantity">
                <Qty value={count} onMinus={() => setQuantity(Math.max(1, count - 1))} onPlus={() => setQuantity(count + 1)} plusDisabled={count >= most} />
              </Field>
              {!noDate && <Field label="Delivery date" required={!dateLater}><input type="date" className="of-input" aria-label="Delivery date" min={dateIn(0)} value={date} onChange={(e) => { setDate(e.target.value); setProblem(""); }} />{dateLater && !date && <small className="of-muted">Same as {forLine.name}</small>}</Field>}
            </div>
          )}
        </div>
        <div className="of-acc-foot">
          {problem && <p className="of-missing" role="alert">{problem}</p>}
          {product && !noPrice && <span className="of-acc-price">{photo && <img src={photo} alt="" />}<b>₹{formatIndianNumber(price * count)}</b></span>}
          <button type="button" className="of-btn is-primary" onClick={add} disabled={busy}>{busy ? "Checking" : "Add accessory"}</button>
        </div>
      </div>
    </div>
  );
}
