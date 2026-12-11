import React, { useCallback, useEffect, useMemo, useState } from "react";
import { PField } from "./ProductFormUi";
import { sortSizes, sizeLabel, formatUnits } from "./stockRoomModel";
import { loadDesignShopify, saveDesignShopify, suggestLinks, duplicatePicks, productNumberFrom } from "../../utils/catalogue/designShopify";
import { readShopifyProduct, refreshShopifyColour, shopifyNumber } from "../../utils/shopifyInventory";

// ============================================================
// Step 6 of the design form: Shopify, one colour at a time.
//   1. Paste the colour's Shopify product id (or link) and press Read.
//   2. Every size of every combination of that colour is matched to a Shopify
//      variant by size and dupatta style; change any pick, or choose "Not on
//      Shopify" for a size sold only as made to order.
//   3. Save: the links are stored, and the sizes take the Shopify counts at the
//      next sync (or now, with "Copy counts now").
// Counts shown are the app's ready count per combination and size, i.e. the
// same numbers as the Stock Room and the order form.
// ============================================================

const short = (gid) => shopifyNumber(gid) || "";

// 7XL and 8XL both read "Custom" elsewhere; here they are separate sizes, so a label that two sizes share shows the size itself.
const labelFor = (sizes) => {
  const n = {};
  sizes.forEach((s) => { n[sizeLabel(s)] = (n[sizeLabel(s)] || 0) + 1; });
  return (s) => (n[sizeLabel(s)] > 1 ? s : sizeLabel(s));
};
const sameSize = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

function ColourLinker({ colour, sizes, canSave, onSaved }) {
  const showSize = useMemo(() => labelFor(sizes), [sizes]);
  const [productId, setProductId] = useState(short(colour.shopifyLink?.shopify_product_id));
  const [reading, setReading] = useState(false);
  const [shop, setShop] = useState(null); // { product, variants }
  const [rows, setRows] = useState(null); // [{ variationId, size, variantId, why }]
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Current links, so an unchanged colour shows what is stored without reading Shopify.
  const stored = useMemo(() => colour.combos.flatMap((c) => sizes.map((size) => {
    const row = c.sizes.find((r) => sameSize(r.size, size)) || c.sizes.find((r) => sizeLabel(r.size) === sizeLabel(size) && !sizes.some((x) => sameSize(x, r.size)));
    return { variationId: c.id, size, variantId: row?.link || "", count: row ? Number(row.inventory) || 0 : 0, synced: row?.last_synced_at || null };
  })), [colour, sizes]);

  const read = async () => {
    setError(""); setNote("");
    const num = productNumberFrom(productId);
    if (!num) { setError("Enter the Shopify product number, or paste its admin link (…/products/8093434970301)."); return; }
    setReading(true);
    const r = await readShopifyProduct(num);
    setReading(false);
    if (!r.ok) { setError(r.error); return; }
    setShop(r);
    const suggested = suggestLinks(colour.combos, sizes, r.variants);
    // keep a stored link when Shopify still has that variant
    const has = new Set(r.variants.map((v) => v.variant_id));
    setRows(suggested.map((s) => {
      const old = stored.find((x) => x.variationId === s.variationId && x.size === s.size);
      return old?.variantId && has.has(old.variantId) ? { ...s, variantId: old.variantId, why: "" } : s;
    }));
  };

  const variantsById = useMemo(() => Object.fromEntries((shop?.variants || []).map((v) => [v.variant_id, v])), [shop]);
  const dup = useMemo(() => duplicatePicks(rows), [rows]);
  const setPick = (i, variantId) => setRows((list) => list.map((r, j) => (j === i ? { ...r, variantId, why: "" } : r)));

  const save = async () => {
    setError(""); setNote("");
    if (dup.size) { setError("One Shopify variant is picked for two sizes. Each Shopify variant can count one size only."); return; }
    setSaving(true);
    try {
      const res = await saveDesignShopify(colour.id, shopifyNumber(shop.product.id), rows, variantsById, colour);
      let text = `Saved: ${formatUnits(res.linked)} size${res.linked === 1 ? "" : "s"} linked to Shopify.`;
      if (res.colour_link) {
        const c = await refreshShopifyColour(res.colour_link);
        text += c.ok ? " Counts copied from Shopify." : ` Counts will be copied at the next sync (${c.error}).`;
      }
      setNote(text);
      onSaved();
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const unlink = async () => {
    setError(""); setNote(""); setSaving(true);
    try {
      const shared = new Set(colour.combos.filter((c) => c.template).map((c) => c.id));
      await saveDesignShopify(colour.id, "", stored.filter((s) => !shared.has(s.variationId)).map((s) => ({ ...s, variantId: "" })));
      setShop(null); setRows(null); setProductId("");
      setNote("Shopify link removed. Ready counts stay as they are; Shopify no longer changes them.");
      onSaved();
    } catch (e) { setError(e.message); } finally { setSaving(false); }
  };

  const linkedCount = stored.filter((s) => s.variantId).length;
  const comboName = (id) => colour.combos.find((c) => c.id === id)?.label || "";

  return (
    <div className="sr-card" style={{ padding: 14, marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "baseline" }}>
        <b>{colour.colour}</b>
        <span className="sr-help" style={{ margin: 0 }}>
          {colour.shopifyLink ? `Shopify product ${short(colour.shopifyLink.shopify_product_id)} · ${linkedCount} of ${stored.length} sizes linked` : "Not on Shopify"}
          {" · "}{formatUnits(colour.combos.length)} combination{colour.combos.length === 1 ? "" : "s"}
        </span>
      </div>
      {canSave && (
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", marginTop: 8 }}>
          <PField label="Shopify product id or link" htmlFor={`sp-${colour.id}`}>
            <input id={`sp-${colour.id}`} className="sr-input" value={productId} onChange={(e) => setProductId(e.target.value)}
              placeholder="8093434970301 or admin.shopify.com/…/products/8093434970301" style={{ minWidth: 320 }} />
          </PField>
          <button type="button" className="sr-btn" onClick={read} disabled={reading || saving}>{reading ? "Reading…" : "Read from Shopify"}</button>
          {colour.shopifyLink && <button type="button" className="sr-btn" onClick={unlink} disabled={saving}>Remove link</button>}
        </div>
      )}
      {error && <div className="sr-form-err" style={{ marginTop: 8 }}>{error}</div>}
      {note && <p className="sr-callout is-info" style={{ marginTop: 8 }}>{note}</p>}

      {shop && rows && (
        <>
          <p className="sr-help">
            {shop.product.title} ({shop.product.status?.toLowerCase()}) · {formatUnits(shop.variants.length)} Shopify variants.
            Each size below counts the stock of the variant picked for it. Check the picks marked in amber.
          </p>
          <div className="sr-grid-scroll">
            <table className="sr-grid-table">
              <thead><tr><th>Combination</th><th>Size</th><th>Shopify variant</th><th className="n">On Shopify</th><th className="n">Ready now (app)</th></tr></thead>
              <tbody>
                {rows.map((r, i) => {
                  const v = variantsById[r.variantId];
                  const now = stored.find((x) => x.variationId === r.variationId && x.size === r.size);
                  return (
                    <tr key={`${r.variationId}|${r.size}`} style={r.why || dup.has(r.variantId) ? { background: "rgba(213,184,90,.12)" } : undefined}>
                      <td>{comboName(r.variationId)}</td>
                      <td className="sr-g-size">{showSize(r.size)}</td>
                      <td>
                        <select className="sr-input" value={r.variantId} onChange={(e) => setPick(i, e.target.value)} aria-label={`Shopify variant for ${comboName(r.variationId)} ${r.size}`}>
                          <option value="">Not on Shopify (made to order)</option>
                          {shop.variants.map((x) => (
                            <option key={x.variant_id} value={x.variant_id}>{[x.size, x.style].filter(Boolean).join(" · ")}</option>
                          ))}
                        </select>
                        {(r.why || dup.has(r.variantId)) && <div className="sr-help" style={{ marginTop: 2 }}>{dup.has(r.variantId) ? "Picked twice" : r.why}</div>}
                      </td>
                      <td className="n">{v ? (v.available == null ? "?" : formatUnits(v.available)) : "—"}</td>
                      <td className="n">{formatUnits(now?.count || 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {canSave && (
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <button type="button" className="sr-btn sr-btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : `Save ${colour.colour} links`}</button>
            </div>
          )}
        </>
      )}

      {!shop && colour.combos.length > 0 && (
        <div className="sr-grid-scroll" style={{ marginTop: 8 }}>
          <table className="sr-grid-table">
            <thead><tr><th>Combination</th>{sizes.map((s) => <th key={s} className="n">{showSize(s)}</th>)}<th className="n">Total</th></tr></thead>
            <tbody>
              {colour.combos.map((c) => {
                const cells = stored.filter((x) => x.variationId === c.id);
                return (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    {cells.map((x) => (
                      <td key={x.size} className="n" title={x.variantId ? `Counts Shopify variant ${short(x.variantId)}` : "Not linked: counted in the app only"}>
                        {formatUnits(x.count)}{x.variantId ? <sup style={{ color: "var(--sr-gold, #d5b85a)" }}> S</sup> : null}
                      </td>
                    ))}
                    <td className="n"><b>{formatUnits(cells.reduce((a, x) => a + x.count, 0))}</b></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="sr-help">Ready pieces per combination and size. <sup>S</sup> = linked to a Shopify variant (Shopify and the app keep the same count).</p>
        </div>
      )}
    </div>
  );
}

export default function DesignShopifyPanel({ productId, sizes, canSave }) {
  const [colours, setColours] = useState(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    loadDesignShopify(productId).then(setColours).catch((e) => setError(e.message));
  }, [productId]);
  useEffect(() => { load(); }, [load]);

  const sizeList = useMemo(() => sortSizes(sizes || []), [sizes]);
  if (error) return <div className="sr-form-err">{error}</div>;
  if (!colours) return <p className="sr-help">Loading stock and Shopify links…</p>;
  if (!colours.length) return <p className="sr-help">This design has no colours yet: add a colour above and save.</p>;
  const units = colours.reduce((a, c) => a + c.combos.reduce((b, x) => b + x.sizes.reduce((d, r) => d + (Number(r.inventory) || 0), 0), 0), 0);
  return (
    <>
      <p className="sr-help">
        Each colour is one Shopify product. Each combination and size is its own stock row ({formatUnits(units)} ready pieces in all);
        a size linked to a Shopify variant keeps the same count as Shopify, both ways. Sizes with no link are counted in the app only.
        Changes to options or sizes above need a Save before they show here.
      </p>
      {colours.map((c) => <ColourLinker key={c.id} colour={c} sizes={sizeList} canSave={canSave} onSaved={load} />)}
    </>
  );
}
