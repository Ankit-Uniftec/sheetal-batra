import React, { useEffect, useState } from "react";
import { goesWithText, sizeText, topLabel } from "../../utils/catalogue/accessories";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { downloadCustomerPdf, downloadWarehousePdf } from "../../utils/pdfLazy";
import { isB2bStockOrderRow, isPartnerGiftingRow } from "../../utils/b2bStockOrder";
import { canSeeClientIdentity, canSeeOrderMoney } from "../../utils/productionPrivacy";
import { cleanMerchandiserName } from "../../utils/merchandiserName";
import { canUpdateB2bPayment, b2bPaymentState } from "../../utils/recordPayment";
import { addReturned, fetchReturned } from "../../utils/partnerCredit";
import { extrasQty } from "../../utils/orderLine";
import { getItemCategory } from "../../utils/itemCategory";
import { Drawer, Icon, Thumb } from "../CeoDashboard/CeoUi";
import { Stat } from "../CeoDashboard/dashKit";
import { Loading } from "../ProductionManager/PmCommon";
import { measurementGroups, publicImageUrl } from "../OrderView/OrderBits";
import { inr } from "../SaDashboard/SaCommon";
import { colourHex, colourName, dueNote, fmtDate, orderAmount, plural } from "../SaDashboard/saModel";
import { StatePill, dateFor } from "./B2bBits";
import { EDIT_HOURS, approvalOf, awaitsApproval, canEditB2b, editHoursLeft, hasPrice, isRejected, typeOf } from "./b2bModel";
import { openB2bEdit } from "./b2bEdit";
import { codeReach, skipFromLines } from "../../utils/codeScope";
import { storeNameOf } from "../../utils/stores";

// ============================================================
// One B2B order, the same in the dashboard's side panel and on its own page:
// where it stands, what can be done, the money, the partner and the products.
// Production never sees the price, the client's date or who to contact.
// ============================================================

/** The order read in full, with its partner and the partner's contacts. */
export function useB2bOrder(id, enabled = true, version = 0) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    if (!enabled || !id) return undefined;
    let off = false;
    setState({ loading: true });
    (async () => {
      const { data: order, error } = await supabase.from("orders").select("*").eq("id", id).maybeSingle();
      if (off) return;
      if (error || !order) {
        setState({ loading: false, error: error ? "The order could not be loaded. Please try again." : "This order could not be found." });
        return;
      }
      let partner = null;
      let contacts = [];
      if (order.vendor_id) {
        const [v, c] = await Promise.all([
          supabase.from("vendors").select("*").eq("id", order.vendor_id).maybeSingle(),
          supabase.from("vendor_contacts").select("*").eq("vendor_id", order.vendor_id).order("is_primary", { ascending: false }),
        ]);
        partner = v.data || null;
        contacts = c.data || [];
      }
      const [full] = addReturned([order], await fetchReturned(order.id));
      if (!off) setState({ loading: false, order: full, partner, contacts });
    })();
    return () => { off = true; };
  }, [id, enabled, version]);
  return state;
}

/** `like`: the other colours of the product. A colour saved by name only borrows the shade of the same name. */
const shadeOf = (c, like = []) => colourHex(c) || colourHex(like.find((x) => colourHex(x) && colourName(x).toLowerCase() === colourName(c).toLowerCase()));
export const Colour = ({ c, like }) => (colourName(c) ? <span className="sa-swatch"><i style={{ background: shadeOf(c, like) || "#e8dfc8" }} />{colourName(c)}</span> : null);
/** ", on 1 of 2 products" when the collector code was not on every product (utils/codeScope.js). */
const codeNote = (o) => {
  const skip = skipFromLines(o.items, [o.discount_code]);
  if (!skip || !o.discount_code) return "";
  const { on, of } = codeReach(o.items, skip, o.discount_code);
  return on < of ? `, on ${on} of ${of} products` : "";
};

const Row = ({ label, children, due }) => <div className={due ? "is-due" : undefined}><span>{label}</span><b>{children}</b></div>;
const Item = ({ label, wide, children }) => (children ? <div className={`pm-od-item${wide ? " is-wide" : ""}`}><span>{label}</span><b>{children}</b></div> : null);

function Product({ it, money }) {
  const measured = measurementGroups(it.measurements);
  const added = (it.additionals || []).filter((a) => a?.name?.trim());
  const price = (v, each) => (money && Number(v) ? ` · ${inr(v)}${each ? " each" : ""}` : "");
  return (
    <div className="sa-product">
      <Thumb src={publicImageUrl(it.image_url)} alt={it.product_name} large />
      <div className="sa-product-body">
        <b>{it.product_name || "—"}</b>
        <small>{[it.sku_id, getItemCategory(it), it.size && sizeText(it.size), `Qty ${Number(it.quantity) || 1}`, goesWithText(it)].filter(Boolean).join(" · ")}</small>
        <div className="sa-garments">
          {it.top && <span><em>{topLabel(it)}</em> {it.top} <Colour c={it.top_color} /></span>}
          {it.bottom && <span><em>Bottom</em> {it.bottom} <Colour c={it.bottom_color} /></span>}
          {it.includes_dupatta && <span><em>Dupatta</em> {colourName(it.dupatta_color) ? <Colour c={it.dupatta_color} like={[it.top_color, it.bottom_color]} /> : "Included"}</span>}
          {(it.extras || []).map((x, i) => <span key={i}><em>Extra</em> {x.name}{price(x.price, extrasQty(it) > 1)} <Colour c={x.color} like={[it.top_color, it.bottom_color]} /></span>)}
          {added.map((a, i) => <span key={`a${i}`}><em>Added</em> {a.name}{price(a.price)}</span>)}
        </div>
        {measured.length > 0 && (
          <details className="b2b-measures">
            <summary>Measurements (inches)</summary>
            {measured.map(([group, fields]) => <p key={group}><b>{group}</b> {fields.map(([f, v]) => `${f} ${v}`.trim()).join(", ")}</p>)}
          </details>
        )}
        {it.notes && <small className="sa-product-note">Note: {it.notes}</small>}
      </div>
      {money && <b className="sa-product-price">{inr(it.price)}{Number(it.quantity) > 1 && <small className="b2b-each">each</small>}</b>}
    </div>
  );
}

/** `tools(order, slot)` lets a dashboard add to the order: "top" (a decision), "buttons", "below" (more sections) and "foot" (always in view; null for none). */
export default function B2bOrderBody({ order: o, partner, contacts, role, showPopup, tools }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const money = canSeeOrderMoney(role);
  const people = canSeeClientIdentity(role);
  const stock = isB2bStockOrderRow(o);
  const priced = money && hasPrice(o);
  const rejected = isRejected(o);
  const approval = approvalOf(o);
  const canEdit = canEditB2b(o, role);
  const hours = canEdit ? editHoursLeft(o) : null;
  const editClosed = role === "executive" && awaitsApproval(o) && !canEdit && !stock;
  const products = (o.items || []).filter((i) => !i.is_charge);
  const note = people && approval === "approved" ? dueNote(o) : "";
  const pay = b2bPaymentState(o);
  const owes = canUpdateB2bPayment(o);
  // The same note is kept in more than one column: show each text once.
  const texts = [...new Set([o.order_notes, o.delivery_notes, o.comments].filter(Boolean))];
  const notes = texts.filter((n) => !texts.some((m) => m !== n && m.includes(n))).join("\n\n");

  const act = async (key, fail, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) {
      console.error(e);
      showPopup({ title: fail, message: (key === "edit" && e?.message) || "Please try again.", type: "error", confirmText: "Ok" });
    } finally { setBusy(""); }
  };

  return (
    <div className="pm-od sa-od b2b-od">
      <div className="ceo-dstats">
        <Stat label="Status" info="Where the order stands now. It goes to production only after a merchandiser approves it."><b><StatePill o={o} /></b></Stat>
        <Stat label={people ? "Delivery Date" : "Dispatch By"} info={people ? "The date promised to the partner." : "The date the warehouse must finish by: two days before delivery."}>
          <b className={/late/.test(note) ? "is-warn" : undefined}>{dateFor(o, !people) || "—"}</b>
          {note && <small>{note}</small>}
        </Stat>
        <Stat label="Type"><b>{typeOf(o) || "—"}</b></Stat>
        <Stat label="Pieces" info="All pieces in this order."><b>{Number(o.total_quantity) || 1}</b></Stat>
        {priced && <Stat label="Order Value" info="The price after the markdown and any collector code."><b>{inr(orderAmount(o))}</b></Stat>}
      </div>

      {rejected && (
        <div className="sa-note is-problem">
          <Icon name="alert" />
          <span>
            <b>Rejected.</b> {o.rejection_reason || "No reason was given."}
            {o.approved_by && <small className="b2b-by">By {o.approved_by}{o.approved_at ? `, ${fmtDate(o.approved_at)}` : ""}</small>}
          </span>
        </div>
      )}
      {hours != null && <div className="sa-note"><Icon name="edit" /><span>This order can be changed for <b>{plural(hours, "more hour")}</b>. Orders waiting for approval can be edited up to {EDIT_HOURS} hours after they are sent.</span></div>}
      {editClosed && <div className="sa-note"><Icon name="edit" /><span>Editing closed {EDIT_HOURS} hours after this order was sent. For a change, ask a merchandiser to reject it; you can then edit it and send it again.</span></div>}
      {o.order_flag === "Urgent" && <div className="sa-note"><Icon name="alert" /><span><b>Urgent order.</b> {o.urgent_reason || ""}</span></div>}
      {money && o.credit_exceeded && !(tools && awaitsApproval(o)) && <div className="sa-note"><Icon name="inr" /><span><b>Over the credit limit.</b> This order is more than the credit the partner had left.</span></div>}

      {tools?.(o, "top")}
      <div className="gm-actions">
        {canEdit && (
          <button type="button" className={`ceo-btn${tools ? "" : " is-primary"}`} disabled={!!busy} onClick={() => act("edit", "Order Not Opened", () => openB2bEdit(o.id, role, navigate))}>
            <Icon name="edit" />{busy === "edit" ? "Opening" : rejected ? "Edit and Send Again" : "Edit Order"}
          </button>
        )}
        {people && <button type="button" className="ceo-btn" disabled={!!busy} onClick={() => act("cpdf", "PDF Not Ready", () => downloadCustomerPdf(o))}><Icon name="download" />{busy === "cpdf" ? "Opening" : "Customer PDF"}</button>}
        {/* A work order means nothing before approval, so the executive gets it only then. */}
        {(approval === "approved" || role !== "executive") && <button type="button" className="ceo-btn" disabled={!!busy} onClick={() => act("wpdf", "PDF Not Ready", () => downloadWarehousePdf(o, null, true))}><Icon name="warehouse" />{busy === "wpdf" ? "Opening" : "Warehouse PDF"}</button>}
        {partner && ["executive", "merchandiser"].includes(role) && <button type="button" className="ceo-btn" onClick={() => navigate(`/b2b-vendor-orders/${partner.id}`)}><Icon name="orders" />Partner's Orders</button>}
        {tools?.(o, "buttons")}
      </div>

      <div className="sa-od-grid">
        <section>
          {priced && (
            <>
              <p className="pm-dsection">Money</p>
              <div className="sa-money-rows">
                <Row label="Products">{inr(o.subtotal)}</Row>
                <Row label="GST">{inr(o.taxes)}</Row>
                {(o.markdown_percent > 0 || o.discount_percent > 0) && <Row label="Total before discounts">{inr(o.grand_total)}</Row>}
                {o.markdown_percent > 0 && <Row label={`Markdown (${o.markdown_percent}%)`}>− {inr(o.markdown_amount)}</Row>}
                {o.discount_percent > 0 && <Row label={`Collector code${o.discount_code ? ` ${o.discount_code}` : ""} (${o.discount_percent}%)${codeNote(o)}`}>− {inr(o.discount_amount)}</Row>}
                <Row label="Order value">{inr(orderAmount(o))}</Row>
                {(pay.received > 0 || owes) && <Row label="Received">{inr(pay.received)}</Row>}
                {pay.returned > 0 && <Row label="Returned">− {inr(pay.returned)}</Row>}
                {owes && <Row label="Balance" due>{inr(pay.balance)}</Row>}
              </div>
            </>
          )}
          {money && isPartnerGiftingRow(o) && <div className="sa-note"><Icon name="sale" /><span>A gift to the partner. Nothing is charged.</span></div>}

          <p className="pm-dsection">{stock ? "Delivery" : "Partner & Delivery"}</p>
          <div className="pm-od-details">
            <Item label="Partner">{partner && [partner.store_brand_name, partner.vendor_code && `(${partner.vendor_code})`].filter(Boolean).join(" ")}</Item>
            <Item label="Location">{partner?.location}</Item>
            <Item label="PO number">{!stock && o.po_number}</Item>
            <Item label="Merchandiser">{!stock && cleanMerchandiserName(o.merchandiser || o.merchandiser_name)}</Item>
            <Item label="Placed by">{people && o.salesperson}</Item>
            <Item label="Order date">{fmtDate(o.created_at)}</Item>
            <Item label="Approved">{approval === "approved" && fmtDate(o.approved_at)}</Item>
            {people && (
              <>
                <Item label="Gift for">{[o.gift_recipient_name, o.gift_recipient_contact].filter(Boolean).join(" · ")}</Item>
                <Item label="Delivery method">{storeNameOf(o.mode_of_delivery)}</Item>
                <Item label="Address" wide>{o.delivery_address}</Item>
                {(contacts || []).map((c, i) => <Item key={c.id || i} wide label={c.is_primary ? "Main contact" : "Contact"}>{[c.contact_name, c.contact_phone, c.contact_email].filter(Boolean).join(" · ")}</Item>)}
              </>
            )}
            <Item label="Order notes" wide>{notes && <em className="b2b-notes">{notes}</em>}</Item>
          </div>
          {people && o.attachments?.length > 0 && (
            <>
              <p className="pm-dsection">Files</p>
              <div className="gm-actions">{o.attachments.map((url, i) => <a key={url} className="ceo-btn" href={url} target="_blank" rel="noopener noreferrer"><Icon name="doc" />File {i + 1}</a>)}</div>
            </>
          )}
        </section>
        <section>
          <p className="pm-dsection">Products <span className="pm-dsection-note">{plural(products.length, "product")}</span></p>
          <div className="sa-products">{products.map((it, i) => <Product key={it._id || i} it={it} money={priced} />)}</div>
          {tools?.(o, "below")}
        </section>
      </div>
    </div>
  );
}

/** The order in a side panel. `seed` is the row already in the list, for the title. */
export function B2bOrderDrawer({ id, seed, role, showPopup, tools, version, onClose, onBack }) {
  const { loading, error, order, partner, contacts } = useB2bOrder(id, true, version);
  const o = order || seed;
  return (
    <Drawer wide title={o?.order_no || "Order"} sub={o?.created_at ? `Ordered ${fmtDate(o.created_at)}` : ""} onClose={onClose} onBack={onBack} footer={order && tools?.(order, "foot")}>
      {loading && <Loading text="Loading the order" />}
      {error && <div className="ceo-empty">{error}</div>}
      {order && <B2bOrderBody order={order} partner={partner} contacts={contacts} role={role} showPopup={showPopup} tools={tools} />}
    </Drawer>
  );
}
