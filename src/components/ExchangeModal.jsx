import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import formatIndianNumber from "../utils/formatIndianNumber";
import {
  EXCHANGE_REASONS, EXCHANGE_TYPES, SIZES, MAX_PHOTOS, MAX_PHOTO_BYTES, reasonOf, exchangeEligibility,
  returnedValue, buildSameProductOrder, createExchange, uploadExchangePhotos, saveExchangeContext,
} from "../utils/exchange";
import { switchToClientSession } from "../utils/clientSession";
import "./ExchangeModal.css";

/**
 * Exchange request (db r42_01). Same product: creates the exchange order
 * (SB-…-E) at once. Different product: opens the order form for the client,
 * with the returned value as a credit on the new order.
 *
 * @param order        the order whose items come back (full row)
 * @param salesperson  { name, email, phone, store } of the staff member
 * @param clientPhone  the client's phone (for the order form hand-over)
 * @param onClose      () => void
 * @param onDone       (orderRow) => void   after a same-product exchange is created
 */
export default function ExchangeModal({ order, salesperson = {}, clientPhone, onClose, onDone }) {
  const navigate = useNavigate();
  const items = useMemo(() => (Array.isArray(order?.items) ? order.items : []), [order]);
  const elig = useMemo(() => exchangeEligibility(order), [order]);

  const [picked, setPicked] = useState(items.length === 1 ? [0] : []);
  const [type, setType] = useState("");
  const [sizes, setSizes] = useState({});
  const [reasonCode, setReasonCode] = useState("");
  const [note, setNote] = useState("");
  const [override, setOverride] = useState("");
  const [tags, setTags] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const reason = reasonOf(reasonCode);
  const ourFault = !!reason?.ourFault;
  const value = returnedValue(order, picked);
  const waits = type === "different_product" && !ourFault;
  // Outside the rules (window passed, custom, extras, ...) any reason can be used,
  // with a note saying why (db r51_06). Greyed-out reasons used to block staff.
  const needsOverride = !elig.normalOk;

  const togglePick = (i) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i].sort((a, b) => a - b)));

  const onPhotos = (e) => {
    const list = Array.from(e.target.files || []);
    const bad = list.find((f) => !/^image\/(jpeg|png)$/.test(f.type));
    const big = list.find((f) => f.size > MAX_PHOTO_BYTES);
    if (list.length > MAX_PHOTOS) setError(`Up to ${MAX_PHOTOS} photos.`);
    else if (bad) setError(`${bad.name} is not a JPEG or PNG photo.`);
    else if (big) setError(`${big.name} is larger than 5 MB.`);
    else { setError(""); setPhotos(list); }
  };

  const problem = () => {
    if (!picked.length) return "Choose the items being exchanged.";
    if (!type) return "Choose the exchange type.";
    if (type === "same_product" && picked.some((i) => !sizes[i])) return "Choose the new size for each item (or Same size for a replacement).";
    if (!reason) return "Choose a reason.";
    if (reasonCode === "other" && !note.trim()) return "Write the reason in the note.";
    if (needsOverride && !override.trim()) return "Write why this order is exchanged outside the rules.";
    if (!ourFault && !tags) return "Confirm the piece is unused with its tags on.";
    if (type === "different_product" && !clientPhone) return "The client's phone number is missing, so the order form can't be opened for them.";
    return "";
  };

  const submit = async () => {
    const p = problem();
    if (p) { setError(p); return; }
    setBusy(true);
    setError("");
    try {
      const photoUrls = photos.length ? await uploadExchangePhotos(order.order_no, photos) : [];
      const exchange = {
        exchange_type: type, reason_code: reasonCode, note: note.trim() || null,
        window_override_note: needsOverride ? override.trim() : null, tags_confirmed: ourFault ? tags : true,
        photos: photoUrls, items: picked,
      };
      if (type === "same_product") {
        const newSizes = Object.fromEntries(picked.map((i) => [i, sizes[i] === "same" ? items[i].size : sizes[i]]));
        const row = await createExchange(order.id, buildSameProductOrder(order, picked, newSizes, salesperson), exchange);
        onDone?.(row);
        return;
      }
      saveExchangeContext({
        originalId: order.id, originalNo: order.order_no, clientName: order.delivery_name || "",
        returnedValue: value, ourFault, exchange,
        itemsText: picked.map((i) => `${items[i].product_name || "Item"}${items[i].size ? ` (${items[i].size})` : ""}`).join(", "),
      });
      await switchToClientSession(clientPhone);
      navigate("/product", { state: { exchange: true } });
    } catch (e) {
      setError(e.message || String(e));
      setBusy(false);
    }
  };

  return (
    <div className="xm-overlay" role="dialog" aria-modal="true" aria-label="Exchange">
      <div className="xm-modal">
        <div className="xm-head">
          <h3>Exchange</h3>
          <button className="xm-x" onClick={onClose} disabled={busy} aria-label="Close">✕</button>
        </div>
        <div className="xm-body">
          <p className="xm-order"><b>{order.order_no}</b> · {order.delivery_name || "Client"} · ₹{formatIndianNumber(Number(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0))}</p>
          {!elig.normalOk && <p className="xm-warn">{elig.message}</p>}

          <div className="xm-field">
            <label>Items being exchanged *</label>
            <div className="xm-items">
              {items.map((it, i) => (
                <label key={i} className="xm-item">
                  <input type="checkbox" checked={picked.includes(i)} onChange={() => togglePick(i)} disabled={items.length === 1} />
                  <span>{it.product_name || "Item"}{it.size ? ` · Size ${it.size}` : ""}</span>
                  <em>₹{formatIndianNumber(returnedValue(order, [i]))}</em>
                </label>
              ))}
            </div>
          </div>

          <div className="xm-field">
            <label>Exchange type *</label>
            <div className="xm-radios">
              {EXCHANGE_TYPES.map((t) => (
                <label key={t.value} className={`xm-radio${type === t.value ? " is-on" : ""}`}>
                  <input type="radio" name="xm-type" value={t.value} checked={type === t.value} onChange={() => setType(t.value)} />
                  {t.label}
                </label>
              ))}
            </div>
          </div>

          {type === "same_product" && picked.map((i) => (
            <div className="xm-field" key={`size-${i}`}>
              <label>New size for {items[i].product_name || "item"} (now {items[i].size || "no size"}) *</label>
              <select value={sizes[i] || ""} onChange={(e) => setSizes((s) => ({ ...s, [i]: e.target.value }))}>
                <option value="">Choose size</option>
                <option value="same">Same size (replacement)</option>
                {SIZES.filter((s) => s !== items[i].size).map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          ))}

          <div className="xm-field">
            <label>Reason *</label>
            <select value={reasonCode} onChange={(e) => setReasonCode(e.target.value)}>
              <option value="">Choose reason</option>
              {EXCHANGE_REASONS.map((r) => (
                <option key={r.value} value={r.value}>{r.label}</option>
              ))}
            </select>
          </div>

          <div className="xm-field">
            <label>Note{reasonCode === "other" ? " *" : ""}</label>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the client said, what is wrong with the piece…" />
          </div>

          {needsOverride && (
            <div className="xm-field">
              <label>Why is this exchanged outside the rules? *</label>
              <textarea value={override} onChange={(e) => setOverride(e.target.value)} placeholder="e.g. stitching opened at the seam, reported after 5 days" />
            </div>
          )}

          <div className="xm-field">
            <label>Photos of the piece (optional, up to {MAX_PHOTOS})</label>
            <input type="file" accept="image/jpeg,image/png" multiple onChange={onPhotos} />
          </div>

          {!ourFault && (
            <label className="xm-check">
              <input type="checkbox" checked={tags} onChange={(e) => setTags(e.target.checked)} />
              The piece is unused, in perfect condition, with all original tags *
            </label>
          )}

          {picked.length > 0 && type && (
            <div className="xm-summary">
              <div><span>Value given back</span><b>₹{formatIndianNumber(value)}</b></div>
              {type === "same_product" ? (
                <ul>
                  <li>An exchange order (<b>…-E</b>) is created now with the new size, linked to this order. Nothing to pay.</li>
                  <li>Production starts now.</li>
                  <li>When the original piece comes back, mark it received on the order page.</li>
                </ul>
              ) : (
                <ul>
                  <li>Next, the order form opens for the client to choose the new product.</li>
                  <li>₹{formatIndianNumber(value)} is taken off the new order. Dearer: the client pays the difference. Cheaper: the rest becomes store credit.</li>
                  <li>{waits ? "Production starts once the returned piece is received and accepted." : "Production starts as soon as the order is placed (our fault)."}</li>
                </ul>
              )}
            </div>
          )}

          {error && <p className="xm-error" role="alert">{error}</p>}
        </div>
        <div className="xm-foot">
          <button className="xm-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="xm-btn is-primary" onClick={submit} disabled={busy}>
            {busy ? "Working…" : type === "different_product" ? "Continue to order form" : "Create exchange order"}
          </button>
        </div>
      </div>
    </div>
  );
}
