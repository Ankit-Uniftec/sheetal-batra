import React, { useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { extrasQty } from "../../utils/orderLine";
import { topLabel } from "../../utils/catalogue/accessories";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { getItemCategory } from "../../utils/itemCategory";
import { measurementsText } from "../../utils/catalogue/customPieces";
import { LinePlace } from "../../components/StockPlace/StockPlace";
import { Fact } from "../OrderForm/OrderFormUi";

// ============================================================
// Small parts shared by the client page (OrderHistory) and the order page
// (OrderDetailPage). Display only.
// ============================================================

export const inr = (n) => `₹${formatIndianNumber(Math.round(Number(n) || 0))}`;
export const orderAmount = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total ?? 0);

export const publicImageUrl = (src) => {
  if (!src) return null;
  if (/^https?:\/\//i.test(src)) return src;
  return supabase.storage.from("product-images").getPublicUrl(src).data?.publicUrl || src;
};

export function Photo({ src, alt }) {
  const [bad, setBad] = useState(false);
  const url = publicImageUrl(src);
  return url && !bad ? <img src={url} alt={alt || ""} loading="lazy" onError={() => setBad(true)} /> : <span className="of-nophoto">No photo</span>;
}

export function Colour({ color }) {
  if (!color) return null;
  const name = typeof color === "string" ? color : color.name || "";
  const hex = typeof color === "string" ? (color.startsWith("#") ? color : "") : color.hex || "";
  if (!name && !hex) return null;
  return <span className="ov-colour">{hex && <i style={{ background: hex }} />}{name}</span>;
}

const TONES = { delivered: "done", cancelled: "bad", revoked: "bad", exchange_return: "back", return_store_credit: "back", partial_return: "back", refund_requested: "back" };
export const StatusPill = ({ status, label }) => <span className={`ov-pill is-${TONES[String(status || "").toLowerCase()] || "open"}`}>{label}</span>;
export const Tag = ({ children }) => <span className="ov-tag">{children}</span>;

export const Loading = ({ text }) => (
  <div className="ov-loading" role="status"><span aria-hidden="true"><i /><i /><i /></span>{text}</div>
);

/** Saved measurements as [garment name, [[field, value], ...]], empty ones left out. */
export const measurementGroups = (m) => Object.entries(m || {})
  .map(([group, fields]) => [group.replace(/([A-Z])/g, " $1").trim(),
    fields && typeof fields === "object" ? Object.entries(fields).filter(([, v]) => v) : fields ? [["", fields]] : []])
  .filter(([, fields]) => fields.length);

const named = (list) => (list || []).filter((a) => a?.name && a.name.trim() !== "");

/** Everything about one product of a placed order. `staff`: also where a ready piece is taken from (never on the client's own page). */
export function ItemFacts({ item, staff = false }) {
  const garment = (what, colour) => (what || colour ? <>{what || ""}<Colour color={colour} /></> : null);
  const dupatta = item.dupatta_type || (item.includes_dupatta ? "Included" : "");
  const pieceText = [item.customised, measurementsText(item.piece_measurements)].filter(Boolean).join(", ");
  return (
    <dl className="of-facts">
      <Fact label={topLabel(item)}>{garment(item.top, item.top_color)}</Fact>
      <Fact label="Bottom">{garment(item.bottom, item.bottom_color)}</Fact>
      <Fact label="Dupatta">{dupatta && garment(dupatta, item.dupatta_color)}</Fact>
      <Fact label="Fabric">{item.fabric}</Fact>
      <Fact label="Size">{item.size}</Fact>
      <Fact label="Quantity">{item.quantity || 1}</Fact>
      <Fact label="Category">{getItemCategory(item)}</Fact>
      <Fact label="SKU">{item.sku_id}</Fact>
      {staff && item.stock_place && <div><dt>From stock</dt><dd><LinePlace item={item} /></dd></div>}
      {item.extras?.length > 0 && (
        <div className="is-wide"><dt>Extras</dt><dd>{item.extras.map((ex, i) => <span className="ov-extra" key={i}>{ex.name}<Colour color={ex.color} /><em>{inr(ex.price)}{extrasQty(item) > 1 && Number(ex.price) > 0 ? " each" : ""}</em></span>)}</dd></div>
      )}
      {named(item.additionals).length > 0 && (
        <div className="is-wide"><dt>Customisation</dt><dd>{named(item.additionals).map((a, i) => <span className="ov-extra" key={i}>{a.name}<em>{inr(a.price)}</em></span>)}</dd></div>
      )}
      {item.custom_piece_id && (
        <div className="is-wide"><dt>Custom piece {item.custom_piece_code}, from stock, sold as it is</dt><dd>{pieceText || "—"}</dd></div>
      )}
      {item.worn_by && <div className="is-wide"><dt>Celebrity look</dt><dd>Worn by {item.worn_by}</dd></div>}
      {item.notes && <div className="is-wide"><dt>Notes</dt><dd>{item.notes}</dd></div>}
    </dl>
  );
}
