import React, { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { openPieceLabels } from "../../utils/pdfLazy";
import { formatIndianNumber } from "../../utils/formatIndianNumber";
import { buildCombos, comboLabel, rulesForPricing } from "../../utils/catalogue/designModel";
import { priceOf } from "../../utils/catalogue/designPrice";
import {
  CUSTOM_PIECE_MEASUREMENTS, loadCustomPieces, measurementsText, pieceChoiceText, saveCustomPiece, voidCustomPiece,
} from "../../utils/catalogue/customPieces";

// ============================================================
// Release 40 (catalogue plan 14.3): custom pieces of ONE design.
//
// A custom piece is stock of this design that differs from its standard
// options. It is never a new design or product. Start from one of the
// design's combinations, change what differs, say what is customised, and set
// the price (staff enter it; the rule price of the starting combination is
// filled in). Not on Shopify. Sold as-is, always under the Custom policy.
// ============================================================

const money = (n) => `₹${formatIndianNumber(Math.round(Number(n) || 0))}`;
const FIELDS = [["colour", "Colour"], ["fabric", "Fabric"], ["top", "Top"], ["bottom", "Bottom"], ["dupatta", "Dupatta"], ["extra", "Extra"]];
const blank = () => ({ id: null, start: "", colour: "", fabric: "", top: "", bottom: "", dupatta: "", extra: "", size: "", customised: "",
  measurements: {}, photo_url: "", price: "", location_id: "", notes: "" });
const STATUS = { available: "In stock", held: "Being sold", sold: "Sold", void: "Removed" };

export default function CustomPiecesPanel({ productId, draft, sizes, canSave }) {
  const [state, setState] = useState({ loading: true, installed: true, pieces: [] });
  const [locations, setLocations] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showGone, setShowGone] = useState(false);

  const reload = useCallback(async () => {
    const r = await loadCustomPieces([productId], { includeGone: true });
    setState({ loading: false, ...r });
  }, [productId]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    supabase.from("stock_room_location").select("id, name, kind, is_active").eq("is_active", true).neq("kind", "transit").order("name")
      .then(({ data }) => setLocations(data || []));
  }, []);

  // Starting points: every listed combination in every colour of the design.
  const starts = useMemo(() => {
    const combos = buildCombos(draft.options, draft.off).filter((c) => c.active);
    const colours = (draft.colours || []).map((c) => String(c.colour || "").trim()).filter(Boolean);
    const out = [];
    (colours.length ? colours : [""]).forEach((colour) => combos.forEach((c) => {
      const choice = { colour, fabric: c.fabric, top: c.top, bottom: c.bottom, dupatta: c.dupatta, extra: c.extra };
      out.push({ key: `${colour}|${comboLabel(c)}`, label: [colour, comboLabel(c)].filter(Boolean).join(", "), choice });
    }));
    return out;
  }, [draft.options, draft.off, draft.colours]);

  const rulePrice = (choice) => priceOf({ basePrice: draft.basePrice, baseExempt: draft.noDiscount, rules: rulesForPricing(draft.rules) }, choice).price;
  const setF = (patch) => setForm((f) => ({ ...f, ...patch }));
  const pickStart = (key) => {
    const s = starts.find((x) => x.key === key);
    if (!s) { setF({ start: "" }); return; }
    setF({ start: key, ...s.choice, price: String(Math.round(rulePrice({ ...s.choice, size: form.size }))) });
  };
  const edit = (p) => setForm({ ...blank(), ...p, price: String(p.price ?? ""), photo_url: p.photo_url || "", location_id: p.location_id || "",
    notes: p.notes || "", measurements: p.measurements || {}, start: "" });

  const problem = !form ? null
    : !form.size ? "Choose the size."
      : !form.customised.trim() ? "Say what is customised."
        : !(Number(form.price) >= 0 && String(form.price).trim() !== "") ? "Enter the price."
          : null;

  const save = async () => {
    if (problem) { setError(problem); return; }
    if (!canSave) { setError("Saving is switched off on this copy of the app."); return; }
    setBusy(true); setError("");
    try {
      const m = {};
      CUSTOM_PIECE_MEASUREMENTS.forEach((k) => { const v = form.measurements?.[k]; if (v !== "" && v != null) m[k] = Number(v); });
      await saveCustomPiece({
        id: form.id, product_id: productId, colour: form.colour, fabric: form.fabric, top: form.top, bottom: form.bottom,
        dupatta: form.dupatta, extra: form.extra, size: form.size, customised: form.customised.trim(), measurements: m,
        photo_url: form.photo_url.trim(), price: Math.round(Number(form.price)), location_id: form.location_id || null, notes: form.notes.trim(),
      });
      setForm(null);
      await reload();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const remove = async (p) => {
    const reason = window.prompt(`Why is ${p.code} being removed? (damaged, sold elsewhere, entered by mistake…)`);
    if (!reason || !reason.trim()) return;
    setBusy(true); setError("");
    try { await voidCustomPiece(p.id, reason.trim()); await reload(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  // Its label: same 50 × 50 mm label as other pieces, code RAH-CP-M-001, MRP = its price.
  const printLabel = async (p) => {
    setError("");
    try {
      await openPieceLabels(
        [{ code: p.code, product_id: p.product_id, colour: p.colour || "", size: p.size, mrp: p.price }],
        { [p.product_id]: { name: `${draft.name} - ${[pieceChoiceText({ ...p, colour: "" }), "custom piece"].filter(Boolean).join(", ")}` } },
      );
    } catch (e) { setError(e.message || "The label could not be printed."); }
  };

  const locName = (id) => locations.find((l) => l.id === id)?.name || "";
  const shown = state.pieces.filter((p) => showGone || p.status === "available" || p.status === "held");

  if (!state.installed) {
    return <p className="sr-help">Custom pieces are not set up yet: run the Release 40 SQL (r40_05) first.</p>;
  }
  return (
    <div data-testid="custom-pieces-panel">
      <p className="sr-help">
        Pieces of this design that differ from its standard options. The design stays one: a custom piece is never a new design.
        They are not on Shopify, are sold as-is, and always under the Custom policy (Custom advance, not returnable).
      </p>
      {state.loading ? <p className="sr-help">Loading…</p> : (
        <table className="sr-plines-table" style={{ width: "100%", marginBottom: 8 }}>
          <thead><tr><th>Code</th><th>Choices</th><th>Size</th><th>What is customised</th><th>Price</th><th>Where</th><th>Status</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={8} className="sr-help">No custom pieces{showGone ? "" : " in stock"}.</td></tr>}
            {shown.map((p) => (
              <tr key={p.id}>
                <td>{p.code}</td>
                <td>{pieceChoiceText(p) || "—"}</td>
                <td>{p.size}</td>
                <td>{p.customised}{measurementsText(p.measurements) ? <div className="sr-help">{measurementsText(p.measurements)}</div> : null}</td>
                <td>{money(p.price)}</td>
                <td>{locName(p.location_id) || "—"}</td>
                <td>{STATUS[p.status] || p.status}{p.sold_order_no ? ` (${p.sold_order_no})` : ""}</td>
                <td style={{ whiteSpace: "nowrap" }}>
                  {(p.status === "available" || p.status === "held") && <>
                    <button type="button" className="sr-btn" disabled={busy} onClick={() => printLabel(p)}>Label</button>{" "}
                  </>}
                  {p.status === "available" && <>
                    <button type="button" className="sr-btn" disabled={busy} onClick={() => edit(p)}>Edit</button>{" "}
                    <button type="button" className="sr-btn" disabled={busy} onClick={() => remove(p)}>Remove</button>
                  </>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <label className="sr-help" style={{ display: "inline-flex", gap: 6, alignItems: "center", marginRight: 12 }}>
        <input type="checkbox" checked={showGone} onChange={(e) => setShowGone(e.target.checked)} style={{ width: "auto" }} /> Show sold and removed
      </label>
      {!form && <button type="button" className="sr-btn" onClick={() => setForm(blank())} data-testid="add-custom-piece">+ Add custom piece</button>}

      {form && (
        <div style={{ border: "1px solid #e0d6c3", borderRadius: 8, padding: 12, marginTop: 10 }} data-testid="custom-piece-form">
          <div style={{ fontWeight: 600, marginBottom: 8 }}>{form.id ? `Change ${form.code}` : "New custom piece"}</div>
          {!form.id && (
            <div className="sr-field" style={{ marginBottom: 8 }}>
              <label htmlFor="cp-start">Start from a combination of this design</label>
              <select id="cp-start" className="sr-input" value={form.start} onChange={(e) => pickStart(e.target.value)}>
                <option value="">Choose (or fill in below)</option>
                {starts.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            {FIELDS.map(([k, label]) => (
              <div className="sr-field" key={k}>
                <label htmlFor={`cp-${k}`}>{label}</label>
                <input id={`cp-${k}`} className="sr-input" value={form[k] || ""} onChange={(e) => setF({ [k]: e.target.value })} />
              </div>
            ))}
            <div className="sr-field">
              <label htmlFor="cp-size">Size *</label>
              <select id="cp-size" className="sr-input" value={form.size} disabled={!!form.id} onChange={(e) => setF({ size: e.target.value })}>
                <option value="">Choose</option>
                {[...sizes, "Custom"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="sr-field">
              <label htmlFor="cp-price">Price (₹) *</label>
              <input id="cp-price" className="sr-input" type="number" min="0" value={form.price} onChange={(e) => setF({ price: e.target.value })} />
            </div>
            <div className="sr-field">
              <label htmlFor="cp-loc">Where it is</label>
              <select id="cp-loc" className="sr-input" value={form.location_id} onChange={(e) => setF({ location_id: e.target.value })}>
                <option value="">Not set</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          </div>
          <div className="sr-field" style={{ marginTop: 8 }}>
            <label htmlFor="cp-what">What is customised *</label>
            <textarea id="cp-what" className="sr-input" rows={2} value={form.customised} placeholder="e.g. Sleeves 2 inches longer, no lining, extra panel at the back"
              onChange={(e) => setF({ customised: e.target.value })} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8, marginTop: 8 }}>
            {CUSTOM_PIECE_MEASUREMENTS.map((k) => (
              <div className="sr-field" key={k}>
                <label htmlFor={`cp-m-${k}`}>{k} (in)</label>
                <input id={`cp-m-${k}`} className="sr-input" type="number" min="0" step="0.5" value={form.measurements?.[k] ?? ""}
                  onChange={(e) => setF({ measurements: { ...form.measurements, [k]: e.target.value } })} />
              </div>
            ))}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 8 }}>
            <div className="sr-field">
              <label htmlFor="cp-photo">Photo URL</label>
              <input id="cp-photo" className="sr-input" value={form.photo_url} onChange={(e) => setF({ photo_url: e.target.value })} />
            </div>
            <div className="sr-field">
              <label htmlFor="cp-notes">Notes</label>
              <input id="cp-notes" className="sr-input" value={form.notes} onChange={(e) => setF({ notes: e.target.value })} />
            </div>
          </div>
          {(error || problem) && <p style={{ color: "#c62828", fontSize: 13, margin: "8px 0 0" }}>{error || problem}</p>}
          <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
            <button type="button" className="sr-btn sr-btn-primary" disabled={busy || !!problem} onClick={save}>{busy ? "Saving…" : "Save piece"}</button>
            <button type="button" className="sr-btn" disabled={busy} onClick={() => { setForm(null); setError(""); }}>Cancel</button>
          </div>
        </div>
      )}
      {!form && error && <p style={{ color: "#c62828", fontSize: 13 }}>{error}</p>}
    </div>
  );
}
