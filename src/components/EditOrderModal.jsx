import React, { useEffect, useMemo, useState } from "react";
import { extrasQty, placedLineExtras } from "../utils/orderLine";
import { getItemCategory, sizeOptionsFor, CATEGORY_KIDS } from "../utils/itemCategory";
import { supabase } from "../lib/supabaseClient";
import { NOTIFICATION_TYPES, sendNotification } from "../utils/notificationService";
import { canSendInvoiceOnWhatsApp, sendWhatsApp, WA_TEMPLATES } from "../utils/whatsappService";
import { fetchLinePieces } from "../utils/breakdownChangeApi";
import { planPieceSync, previewMoney, pieceLock, planToRpcArgs } from "../utils/orderPieceEdit";
import "../screens/OrderHistory.css";
import { MEASUREMENT_FIELDS, GROUP_DISPLAY_NAMES, TOP_GROUPS, BOTTOM_GROUPS } from "../utils/measurementChart";
import { deliveryChoicesFor } from "../utils/stores";
import { loadDesignsByIds } from "../utils/catalogue/designData";
import { loadCatalogueSettings } from "../utils/catalogue/catalogueSettings";
import { choiceOfLine, designChoiceLists, dupattaChangeLine, isDesignLine } from "../utils/catalogue/designOrderLine";
import { extrasOnOffer } from "../utils/catalogue/productExtras";
import { hasDupatta } from "../utils/catalogue/designPrice";
import { NO_DUPATTA } from "../utils/catalogue/designModel";

// ============================================================
// The order edit modal — lifted out of OrderHistory so every dashboard that
// offers "Edit Order" on a card runs the same save (items, delivery, notes,
// stale-PDF purge, warehouse notification) instead of a copy.
// Callers own the eligibility rule (when to show the button) and the list
// update (onSaved receives the fresh row).
// ============================================================

// Measurement categories and fields (same as Screen4)
// Release 38: categories and fields come from the client's chart
// (utils/measurementChart.js), the same one the order form uses.
const CATEGORY_KEY_MAP = Object.fromEntries(
  ["Height", ...TOP_GROUPS, ...BOTTOM_GROUPS].map((k) => [GROUP_DISPLAY_NAMES[k], k])
);
const measurementCategories = Object.keys(CATEGORY_KEY_MAP);
const measurementFields = MEASUREMENT_FIELDS;

const colorName = (c) => (typeof c === "object" && c !== null ? c.name || "" : c || "");

const cleanMeasurements = (measurements) => {
  const cleaned = {};
  for (const [category, fields] of Object.entries(measurements || {})) {
    if (fields && typeof fields === "object") {
      const cleanedFields = {};
      for (const [field, value] of Object.entries(fields)) {
        if (value !== "" && value !== null && value !== undefined) {
          cleanedFields[field] = value;
        }
      }
      if (Object.keys(cleanedFields).length > 0) {
        cleaned[category] = cleanedFields;
      }
    }
  }
  return cleaned;
};

/**
 * @param {object}   order          the orders row being edited
 * @param {function} onClose
 * @param {function} onSaved        (freshOrder) => void — the re-read row
 * @param {function} showPopup      the caller's usePopup().showPopup
 * @param {boolean} [notifyCustomer] false skips the ORDER_EDITED WhatsApp
 *                                  (Comms orders have no paying customer)
 * @param {boolean} [requireReason]  true shows a mandatory "Reason for edit" box;
 *                                  the reason is written to order_edit_log and
 *                                  carried on the ORDER_EDITED notification
 *                                  (Comms, meeting point 9). Off by default, so
 *                                  Store Order History is unchanged.
 * @param {string}  [reasonSource]   order_edit_log.source, e.g. "comms"
 * @param {string}  [editedBy]       order_edit_log.edited_by (the user's email)
 * @param {function}[recheck]        (order) => string|null, run again at Save:
 *                                  a message blocks the save (e.g. the caller's
 *                                  time window ran out while the modal was open)
 */
export default function EditOrderModal({
  order, onClose, onSaved, showPopup, notifyCustomer = true,
  requireReason = false, reasonSource = null, editedBy = null, recheck = null,
}) {
  const [colors, setColors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [reason, setReason] = useState("");
  const [activeCategory, setActiveCategory] = useState(GROUP_DISPLAY_NAMES.KurtaChogaKaftan);
  const item = order.items?.[0] || {};
  const [measurements, setMeasurements] = useState(item.measurements || {});
  const [form, setForm] = useState({
    size: item.size || "",
    top: item.top || "",
    bottom: item.bottom || "",
    top_color: colorName(item.top_color),
    bottom_color: colorName(item.bottom_color),
    delivery_date: order.delivery_date?.slice(0, 10) || "",
    delivery_address: order.delivery_address || "",
    delivery_city: order.delivery_city || "",
    delivery_state: order.delivery_state || "",
    delivery_pincode: order.delivery_pincode || "",
    mode_of_delivery: order.mode_of_delivery || "",
    category: getItemCategory(item),
    comments: order.comments || "",
  });
  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  // Dupatta and extras, per product (point #9).
  const pieceEditable = !/^SB-SHOP/i.test(order.order_no || "");
  const freeOrder = !(Number(order.grand_total) > 0);
  const [pieceItems, setPieceItems] = useState(() => (order.items || []).map((it) => ({
    includes_dupatta: it.includes_dupatta === true,
    dupatta_color: colorName(it.dupatta_color),
    // Release 40: a design line's dupatta is a choice (Without / Light / Heavy).
    dupatta_type: it.includes_dupatta === true ? (it.dupatta_type || "") : NO_DUPATTA,
    extras: Array.isArray(it.extras) ? it.extras : [],
  })));
  // Release 40 (catalogue step 5b): designs of the order's design lines.
  const [designs, setDesigns] = useState({});
  const [designsLoaded, setDesignsLoaded] = useState(false);
  const [catalogueSettings, setCatalogueSettings] = useState(null);
  useEffect(() => {
    const ids = (order.items || []).filter(isDesignLine).map((it) => it.product_id);
    if (!ids.length) return;
    let alive = true;
    Promise.all([loadDesignsByIds(ids), loadCatalogueSettings()]).then(([d, s]) => {
      if (alive) { setDesigns(d); setCatalogueSettings(s); setDesignsLoaded(true); }
    });
    return () => { alive = false; };
  }, [order.items]);
  const [pieceIdx, setPieceIdx] = useState(0);
  const [pieces, setPieces] = useState({ components: [], packedIds: new Set(), loaded: false, failed: false });
  const [extrasList, setExtrasList] = useState([]);
  // The extras each product is sold with (Stock Room), by product id. null = still loading.
  const [productRows, setProductRows] = useState(null);
  const [extrasFailed, setExtrasFailed] = useState(false);
  const [dupattaColors, setDupattaColors] = useState([]);
  const [newExtra, setNewExtra] = useState("");
  const [newExtraColor, setNewExtraColor] = useState("");

  useEffect(() => {
    supabase.from("colors").select("name, hex").order("name").then(({ data, error }) => {
      if (!error && data) setColors(data);
    });
  }, []);

  useEffect(() => {
    if (!pieceEditable) return;
    fetchLinePieces(order.id)
      .then(({ components, packedIds }) => setPieces({ components, packedIds, loaded: true, failed: false }))
      .catch(() => setPieces((p) => ({ ...p, failed: true })));
    supabase.from("extras").select("name, price, sort_order").order("sort_order", { ascending: true })
      .then(({ data, error }) => { if (error) setExtrasFailed(true); else setExtrasList(data || []); });
    const ids = [...new Set((order.items || []).map((it) => it.product_id).filter(Boolean))];
    if (!ids.length) setProductRows({});
    else {
      supabase.from("products").select("id, extra_options, default_extra").in("id", ids)
        .then(({ data, error }) => { if (error) setExtrasFailed(true); else setProductRows(Object.fromEntries((data || []).map((x) => [x.id, x]))); });
    }
    supabase.from("dupatta_colors").select("name").order("name")
      .then(({ data, error }) => { if (!error && data) setDupattaColors(data.map((d) => d.name)); });
  }, [order.id, order.items, pieceEditable]);

  const activePiece = pieceItems[pieceIdx] || { includes_dupatta: false, dupatta_color: "", extras: [] };
  const changePieceItem = (patch) =>
    setPieceItems((prev) => prev.map((p, i) => (i === pieceIdx ? { ...p, ...patch } : p)));
  const removeExtra = (index) => changePieceItem({ extras: activePiece.extras.filter((_, i) => i !== index) });
  const addExtra = () => {
    const details = extrasOffer.find((x) => x.name === newExtra);
    const color = colors.find((c) => c.name === newExtraColor) || { name: newExtraColor, hex: "#888" };
    changePieceItem({
      extras: [...activePiece.extras, { name: newExtra, color, price: freeOrder ? 0 : Number(details?.price) || 0 }],
    });
    setNewExtra("");
    setNewExtraColor("");
  };
  const timesExtras = extrasQty({ ...(order.items || [])[pieceIdx], ...placedLineExtras((order.items || [])[pieceIdx], activePiece.extras) });
  const dupattaLock = activePiece.includes_dupatta
    ? pieceLock(pieces.components, pieces.packedIds, pieceIdx, "dupatta")
    : null;

  // The items with the dupatta and extras edits applied. A dupatta colour left
  // alone keeps exactly what was stored.
  const { items: pieceDraftItems, errors: designErrors } = useMemo(() => {
    const errors = {};
    const items = (order.items || []).map((it, i) => {
    const p = pieceItems[i];
    if (!p) return it;
    // A design line whose dupatta changed: name and price follow the rules
    // (the database works the price out again when saving).
    if (isDesignLine(it)) {
      const before = it.includes_dupatta === true ? (it.dupatta_type || "") : NO_DUPATTA;
      if (p.dupatta_type !== before) {
        const r = dupattaChangeLine(it, p.dupatta_type, designs[it.product_id], catalogueSettings);
        if (r.error) { errors[i] = r.error; return { ...it, ...placedLineExtras(it, p.extras) }; }
        return {
          ...r.line,
          dupatta_color: !r.line.includes_dupatta ? null
            : p.dupatta_color === colorName(it.dupatta_color) ? it.dupatta_color : (p.dupatta_color || null),
          ...placedLineExtras(it, p.extras),
        };
      }
    }
    return {
      ...it,
      includes_dupatta: p.includes_dupatta,
      dupatta_color: !p.includes_dupatta
        ? null
        : p.dupatta_color === colorName(it.dupatta_color) ? it.dupatta_color : (p.dupatta_color || null),
      ...placedLineExtras(it, p.extras),
    };
    });
    return { items, errors };
  }, [order.items, pieceItems, designs, catalogueSettings]);
  // Only what this product is sold with, as on the order form. Extras already on
  // the order stay listed above, whatever the Stock Room says now.
  const activeLine = pieceDraftItems[pieceIdx];
  const activeDesign = isDesignLine(activeLine) ? designs[activeLine.product_id] : null;
  const extrasReady = !extrasFailed && !!productRows && (!isDesignLine(activeLine) || !!activeDesign);
  const extrasOffer = extrasReady && activeLine
    ? extrasOnOffer({ product: productRows[activeLine.product_id], design: activeDesign, all: extrasList, choice: choiceOfLine(activeLine), noPrice: freeOrder })
    : [];
  const designErrorText = Object.values(designErrors)[0] || null;
  // Design lines whose dupatta (and so price) changed: saved through
  // edit_order_pieces even when no piece is added or removed (Light ↔ Heavy).
  const designChanged = pieceDraftItems.some((it, i) => isDesignLine(it)
    && (it.price !== order.items[i]?.price || it.dupatta_type !== order.items[i]?.dupatta_type));

  const piecePlan = useMemo(
    () => (pieceEditable && pieces.loaded
      ? planPieceSync(order, pieceDraftItems, pieces.components, pieces.packedIds)
      : null),
    [pieceEditable, pieces, order, pieceDraftItems]
  );
  const pieceChanged = !!piecePlan?.changed || (designChanged && !!piecePlan);
  const pieceMoney = previewMoney(order, pieceDraftItems);
  const pieceProblem = designErrorText ? designErrorText
    : !pieceChanged && !piecePlan?.blocked.length ? null
    : piecePlan.blocked.length ? piecePlan.blocked.map((b) => `${b.barcode} ${b.why}`).join(". ")
    : pieceMoney.belowPaid ? `The new total would be below the ₹${Number(order.total_paid || 0).toLocaleString("en-IN")} already paid.`
    : null;
  const needReason = requireReason || pieceChanged;

  const updateMeasurement = (categoryKey, field, value) => {
    setMeasurements((prev) => ({
      ...prev,
      [categoryKey]: { ...(prev[categoryKey] || {}), [field]: value },
    }));
  };

  const handleSave = async (confirmed = false) => {
    const trimmedReason = reason.trim();
    if (needReason && !trimmedReason) return;
    if (pieceProblem) return;
    // Release 40: a dupatta change on a design line changes the price. Ask
    // first (client decision, 8 Dec 2026).
    if (designChanged && pieceMoney.delta !== 0 && !confirmed) {
      const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN")}`;
      showPopup({
        type: "confirm",
        title: "Change the price?",
        message: `The dupatta change ${pieceMoney.delta > 0 ? "adds" : "takes off"} ${inr(Math.abs(pieceMoney.delta))}. `
          + `Order total ${inr(pieceMoney.oldTotal)} → ${inr(pieceMoney.newTotal)}, balance to pay ${inr(pieceMoney.newDue)}. `
          + "The difference is charged in full (no discount).",
        confirmText: "Yes, change the price",
        cancelText: "No, go back",
        showCancel: true,
        onConfirm: () => handleSave(true),
      });
      return;
    }
    const blocked = recheck?.(order);
    if (blocked) {
      showPopup({ type: "error", title: "Can't edit this order", message: blocked, confirmText: "OK" });
      return;
    }
    setSaving(true);
    try {
      const topColorObj = colors.find(c => c.name === form.top_color) || { name: form.top_color, hex: "#888" };
      const bottomColorObj = colors.find(c => c.name === form.bottom_color) || { name: form.bottom_color, hex: "#888" };

      const updatedItems = pieceDraftItems.map((it, i) => i === 0 ? {
        ...it,
        size: form.size,
        top: form.top,
        bottom: form.bottom,
        top_color: topColorObj,
        bottom_color: bottomColorObj,
        measurements: cleanMeasurements(measurements),
      } : it);

      // Pieces and money first, in one database step. A refusal stops the whole
      // save, so nothing below runs for an edit that did not land.
      if (pieceChanged) {
        const { data: { user: authUser } } = await supabase.auth.getUser();
        const { data: pieceResult, error: pieceError } = await supabase.rpc("edit_order_pieces", {
          p_order_id: order.id,
          p_items: updatedItems,
          ...planToRpcArgs(piecePlan),
          p_reason: trimmedReason,
          p_by: editedBy || authUser?.email || null,
          p_source: reasonSource || "order_history",
        });
        if (pieceError) throw pieceError;
        if (!pieceResult?.success) {
          showPopup({ type: "error", title: "Can't save this change", message: pieceResult?.message || "The change could not be saved.", confirmText: "OK" });
          return;
        }
      }

      // Delete old PDF files from storage to force regeneration
      try {
        if (order.order_no) {
          const paths = [`orders/${order.order_no}_customer.pdf`];
          (order.items || []).forEach((_, i) => paths.push(`orders/${order.order_no}_warehouse_${i + 1}.pdf`));
          await supabase.storage.from("invoices").remove(paths);
        }
      } catch (err) {
        /* PDF cleanup failed */
      }

      const { error } = await supabase.from("orders").update({
        items: updatedItems,
        delivery_date: form.delivery_date,
        delivery_address: form.delivery_address,
        delivery_city: form.delivery_city,
        delivery_state: form.delivery_state,
        delivery_pincode: form.delivery_pincode,
        mode_of_delivery: form.mode_of_delivery,
        comments: form.comments || "",
        updated_at: new Date().toISOString(),
        warehouse_url: null,
        warehouse_urls: null,
        customer_url: null,
      }).eq("id", order.id);
      if (error) throw error;

      // The reason is recorded AFTER the edit lands, so a failed save never
      // leaves a log row for an edit that did not happen. If only this insert
      // fails, the edit stands and the user is told the reason was not stored
      // (it still travels on the ORDER_EDITED notification below).
      let reasonNotSaved = false;
      if (requireReason && !pieceChanged) { // edit_order_pieces has already logged it
        const { error: logErr } = await supabase.from("order_edit_log").insert({
          order_id: order.id,
          order_no: order.order_no,
          reason: trimmedReason,
          edited_by: editedBy,
          source: reasonSource,
        });
        if (logErr) {
          console.error("order_edit_log insert failed (order WAS updated):", logErr);
          reasonNotSaved = true;
        }
      }

      // Re-read so the PDF regenerates from the saved measurements
      const { data: freshOrder } = await supabase.from("orders").select("*").eq("id", order.id).single();
      if (freshOrder) onSaved?.(freshOrder);
      onClose();
      showPopup(reasonNotSaved
        ? { type: "warning", title: "Order Updated", message: "The order was updated, but the reason for the edit could not be saved. Please tell the admin.", confirmText: "OK" }
        : { type: "success", title: "Order Updated", message: pieceChanged ? "Order has been updated. The pieces changed, so please reprint the work order." : "Order has been updated successfully!", confirmText: "OK" });

      // The edited-order message carries the invoice: not above ₹1,99,999 (client, temporary).
      if (notifyCustomer && canSendInvoiceOnWhatsApp(freshOrder || order)) {
        sendWhatsApp({
          customerName: order.delivery_name,
          customerPhone: order.delivery_phone,
          customerCountry: order.delivery_country,
          template: WA_TEMPLATES.ORDER_EDITED,
          pdfUrl: freshOrder?.customer_url,
        }).catch(err => console.error("WA edited error:", err));
      }

      sendNotification(NOTIFICATION_TYPES.ORDER_EDITED, {
        orderId: order.id,
        orderNo: order.order_no,
        metadata: {
          client_name: order.delivery_name,
          ...(requireReason ? { edit_reason: trimmedReason } : {}),
        },
      }).catch(err => console.error("Edit notification error:", err));

      if (order.salesperson_store === "Private") {
        sendNotification(NOTIFICATION_TYPES.PVT_ORDER_EDITED, {
          orderId: order.id,
          orderNo: order.order_no,
          metadata: { client_name: order.delivery_name },
        }).catch(err => console.error("PVT edit notification error:", err));
      }
    } catch (err) {
      showPopup({ type: "error", title: "Error", message: "Failed: " + err.message, confirmText: "OK" });
    } finally {
      setSaving(false);
    }
  };

  const categoryKey = CATEGORY_KEY_MAP[activeCategory];

  return (
    <div className="oh-modal-overlay">
      <div className="oh-modal oh-modal-large">
        <div className="oh-modal-header">
          <h3>Edit Order</h3>
          <button className="oh-modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="oh-modal-body">
          {/* Category Indicator */}
          <div className="oh-category-badge" style={{
            marginBottom: '15px',
            padding: '6px 12px',
            background: form.category === CATEGORY_KIDS ? '#e8f5e9' : '#fce4ec',
            borderRadius: '4px',
            display: 'inline-block',
            fontSize: '13px',
            fontWeight: '500',
            color: form.category === CATEGORY_KIDS ? '#2e7d32' : '#c2185b'
          }}>
            Category: {form.category}
          </div>

          {/* Top & Bottom with Colors */}
          <div className="oh-modal-row">
            <div className="oh-modal-field">
              <label>Top</label>
              <input type="text" value={form.top} onChange={set("top")} />
            </div>
            <div className="oh-modal-field">
              <label>Top Color</label>
              <select value={form.top_color} onChange={set("top_color")} className="oh-color-select">
                <option value="">Select Color</option>
                {colors.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div className="oh-modal-row">
            <div className="oh-modal-field">
              <label>Bottom</label>
              <input type="text" value={form.bottom} onChange={set("bottom")} />
            </div>
            <div className="oh-modal-field">
              <label>Bottom Color</label>
              <select value={form.bottom_color} onChange={set("bottom_color")} className="oh-color-select">
                <option value="">Select Color</option>
                {colors.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div className="oh-modal-row">
            <div className="oh-modal-field">
              <label>Size</label>
              <select value={form.size} onChange={set("size")}>
                <option value="">Select</option>
                {form.size && !sizeOptionsFor(form.category).includes(form.size) && <option value={form.size}>{form.size}</option>}
                {sizeOptionsFor(form.category).map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="oh-modal-field">
              <label>Delivery Date</label>
              <input type="date" value={form.delivery_date} onChange={set("delivery_date")} />
            </div>
            <div className="oh-modal-field">
              <label>Mode of Delivery</label>
              <select value={form.mode_of_delivery} onChange={set("mode_of_delivery")}>
                {deliveryChoicesFor(form.mode_of_delivery).map((c) => <option key={c.label} value={c.value}>{c.label}</option>)}
              </select>
            </div>
          </div>

          <div className="oh-modal-field full">
            <label>Address</label>
            <input type="text" value={form.delivery_address} onChange={set("delivery_address")} />
          </div>
          <div className="oh-modal-row">
            <div className="oh-modal-field">
              <label>City</label>
              <input type="text" value={form.delivery_city} onChange={set("delivery_city")} />
            </div>
            <div className="oh-modal-field">
              <label>State</label>
              <input type="text" value={form.delivery_state} onChange={set("delivery_state")} />
            </div>
            <div className="oh-modal-field">
              <label>Pincode</label>
              <input type="text" value={form.delivery_pincode} onChange={set("delivery_pincode")} />
            </div>
          </div>

          {/* Measurements Section */}
          <div className="oh-measurements-section">
            <h4>Custom Measurements (in)</h4>
            <div className="oh-measure-container">
              <div className="oh-measure-menu">
                {measurementCategories.map((cat) => (
                  <div
                    key={cat}
                    className={`oh-measure-item ${activeCategory === cat ? "active" : ""}`}
                    onClick={() => setActiveCategory(cat)}
                  >
                    {cat}
                  </div>
                ))}
              </div>
              <div className="oh-measure-fields">
                <div className="oh-measure-grid">
                  {(measurementFields[categoryKey] || []).map((field) => (
                    <div className="oh-measure-field" key={field}>
                      <label>{field}</label>
                      <input
                        type="number"
                        value={measurements[categoryKey]?.[field] || ""}
                        onChange={(e) => updateMeasurement(categoryKey, field, e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Dupatta and extras (point #9). Website orders keep Breakdown Changes. */}
          {pieceEditable && (
            <div style={{ marginTop: '15px', padding: '12px', border: '1px solid #e0d6c3', borderRadius: '8px' }}>
              <div style={{ fontWeight: 600, marginBottom: '10px' }}>Dupatta and Extras</div>

              {pieces.failed ? (
                <p style={{ margin: 0, fontSize: '13px', color: '#c62828' }}>
                  Could not load this order's pieces, so dupatta and extras can't be changed right now.
                </p>
              ) : !pieces.loaded ? (
                <p style={{ margin: 0, fontSize: '13px', color: '#666' }}>Loading pieces...</p>
              ) : (
                <>
                  {pieceItems.length > 1 && (
                    <div className="oh-modal-field" style={{ marginBottom: '10px' }}>
                      <label>Product</label>
                      <select value={pieceIdx} onChange={(e) => { setPieceIdx(Number(e.target.value)); setNewExtra(""); setNewExtraColor(""); }}>
                        {(order.items || []).map((it, i) => (
                          <option key={i} value={i}>{it.product_name || `Product ${i + 1}`}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {isDesignLine(order.items?.[pieceIdx]) ? (
                  <div className="oh-modal-row">
                    <div className="oh-modal-field">
                      <label>Dupatta {dupattaLock ? `(locked: ${dupattaLock})` : ""}</label>
                      <select
                        value={activePiece.dupatta_type}
                        disabled={!!dupattaLock || !designs[order.items[pieceIdx].product_id]}
                        onChange={(e) => changePieceItem({ dupatta_type: e.target.value, includes_dupatta: hasDupatta(e.target.value) })}
                      >
                        {(designs[order.items[pieceIdx].product_id]
                          ? designChoiceLists(designs[order.items[pieceIdx].product_id]).dupattas
                          : [activePiece.dupatta_type || NO_DUPATTA]
                        ).map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </div>
                    <div className="oh-modal-field">
                      <label>Dupatta Color</label>
                      <select
                        value={activePiece.dupatta_color}
                        disabled={!activePiece.includes_dupatta}
                        onChange={(e) => changePieceItem({ dupatta_color: e.target.value })}
                      >
                        <option value="">Select Color</option>
                        {activePiece.dupatta_color && !dupattaColors.includes(activePiece.dupatta_color) && (
                          <option value={activePiece.dupatta_color}>{activePiece.dupatta_color}</option>
                        )}
                        {dupattaColors.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>
                  ) : (
                  <div className="oh-modal-row">
                    <div className="oh-modal-field">
                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          type="checkbox"
                          style={{ width: 'auto' }}
                          checked={activePiece.includes_dupatta}
                          disabled={!!dupattaLock}
                          onChange={(e) => changePieceItem({ includes_dupatta: e.target.checked })}
                        />
                        Dupatta included {dupattaLock ? `(locked: ${dupattaLock})` : ""}
                      </label>
                    </div>
                    <div className="oh-modal-field">
                      <label>Dupatta Color</label>
                      <select
                        value={activePiece.dupatta_color}
                        disabled={!activePiece.includes_dupatta}
                        onChange={(e) => changePieceItem({ dupatta_color: e.target.value })}
                      >
                        <option value="">Select Color</option>
                        {activePiece.dupatta_color && !dupattaColors.includes(activePiece.dupatta_color) && (
                          <option value={activePiece.dupatta_color}>{activePiece.dupatta_color}</option>
                        )}
                        {dupattaColors.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>
                  )}

                  <div className="oh-modal-field full" style={{ marginTop: '10px' }}>
                    <label>Extras</label>
                    {activePiece.extras.length === 0 && (
                      <div style={{ fontSize: '13px', color: '#666' }}>No extras on this product.</div>
                    )}
                    {activePiece.extras.map((x, i) => {
                      const lock = pieceLock(pieces.components, pieces.packedIds, pieceIdx, "extra", i);
                      return (
                        <div key={`${x.name}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', padding: '4px 0' }}>
                          <span style={{ flex: 1 }}>
                            {x.name}{colorName(x.color) ? ` (${colorName(x.color)})` : ""}{freeOrder ? "" : ` · ₹${Number(x.price || 0).toLocaleString("en-IN")}${timesExtras > 1 ? ` × ${timesExtras}` : ""}`}
                          </span>
                          {lock
                            ? <span style={{ color: '#666' }}>Locked: {lock}</span>
                            : <button type="button" className="oh-modal-btn cancel" onClick={() => removeExtra(i)}>Remove</button>}
                        </div>
                      );
                    })}
                  </div>

                  {extrasOffer.length === 0 ? (
                    <p style={{ margin: '10px 0 0', fontSize: '13px', color: '#666' }}>
                      {extrasReady ? "This product is not sold with any extras. They are set in the Stock Room."
                        : extrasFailed || (productRows && designsLoaded) ? "Could not load this product's extras, so none can be added right now."
                        : "Loading extras..."}
                    </p>
                  ) : (
                    <div className="oh-modal-row" style={{ marginTop: '10px' }}>
                      <div className="oh-modal-field">
                        <label>Add Extra</label>
                        <select value={newExtra} onChange={(e) => setNewExtra(e.target.value)}>
                          <option value="">Select Extra</option>
                          {extrasOffer.map((x) => (
                            <option key={x.name} value={x.name}>
                              {x.name}{freeOrder ? "" : ` (₹${Number(x.price || 0).toLocaleString("en-IN")})`}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="oh-modal-field">
                        <label>Extra Color</label>
                        <select value={newExtraColor} onChange={(e) => setNewExtraColor(e.target.value)}>
                          <option value="">Select Color</option>
                          {colors.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                        </select>
                      </div>
                      <button
                        type="button"
                        className="oh-modal-btn save"
                        disabled={!newExtra || !newExtraColor}
                        onClick={addExtra}
                      >
                        Add
                      </button>
                    </div>
                  )}

                  {pieceChanged && (
                    <div style={{ marginTop: '10px', padding: '8px 10px', background: '#fff8e1', borderRadius: '6px', fontSize: '13px' }}>
                      {piecePlan.add.length > 0 && <div>Adds: {piecePlan.add.map((a) => a.barcode).join(", ")}</div>}
                      {piecePlan.remove.length > 0 && <div>Removes: {piecePlan.remove.map((c) => c.barcode).join(", ")}</div>}
                      {piecePlan.relabel.length > 0 && <div>Renames: {piecePlan.relabel.map((r) => r.label).join(", ")}</div>}
                      {designChanged && <div>Dupatta changed: the price follows the design's price rules.</div>}
                      {pieceMoney.delta !== 0 && (
                        <div>Total: ₹{pieceMoney.oldTotal.toLocaleString("en-IN")} → ₹{pieceMoney.newTotal.toLocaleString("en-IN")} (balance ₹{pieceMoney.newDue.toLocaleString("en-IN")})</div>
                      )}
                    </div>
                  )}
                  {pieceProblem && (
                    <div style={{ marginTop: '8px', fontSize: '13px', color: '#c62828' }}>{pieceProblem}</div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Order Notes */}
          <div className="oh-modal-field full" style={{ marginTop: '15px' }}>
            <label>Order Notes</label>
            <textarea
              className="oh-textarea"
              placeholder="Add notes for this order..."
              value={form.comments}
              onChange={set("comments")}
              rows={3}
              style={{ minHeight: '80px' }}
            />
          </div>

          {needReason && (
            <div className="oh-modal-field full" style={{ marginTop: '15px' }}>
              <label>Reason for edit *</label>
              <textarea
                className="oh-textarea"
                placeholder="Why is this order being changed?"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
              />
            </div>
          )}
        </div>
        <div className="oh-modal-footer">
          <button className="oh-modal-btn cancel" onClick={onClose}>Cancel</button>
          <button
            className="oh-modal-btn save"
            onClick={() => handleSave()}
            disabled={saving || !!pieceProblem || (needReason && !reason.trim())}
            title={needReason && !reason.trim() ? "Enter a reason for the edit first" : undefined}
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
