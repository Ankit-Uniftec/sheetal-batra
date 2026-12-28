import React, { useEffect, useState } from "react";
import { goesWithText, sizeText, topLabel } from "../../utils/catalogue/accessories";
import { LinePlace } from "../../components/StockPlace/StockPlace";
import OrderProofLine from "../../components/OrderProofLine";
import { fetchProofStatus } from "../../utils/paymentProofs";
import { getItemCategory } from "../../utils/itemCategory";
import { Drawer, Icon, Thumb } from "../CeoDashboard/CeoUi";
import { Stat } from "../CeoDashboard/dashKit";
import { canRenameOrder } from "../../utils/clientName";
import NameWindow from "../ClientName/NameWindow";
import NameHistory, { useNameChanges } from "../ClientName/NameHistory";
import { ClientName, inr, StatusPill } from "./SaCommon";
import {
  balanceOf, colourHex, colourName, dueNote, editHoursLeft, fmtDate, isOwn, orderAmount, paidOf, plural,
} from "./saModel";
import { storeNameOf } from "../../utils/stores";

// ============================================================
// One order in the side panel: where it stands, the money, the products and
// every action the SA has on it (PDFs, attachments, payment, delivery, the
// full order page).
// ============================================================

const Swatch = ({ c }) => {
  const name = colourName(c);
  if (!name) return null;
  return <span className="sa-swatch"><i style={{ background: colourHex(c) || "#e8dfc8" }} />{name}</span>;
};

export default function OrderDrawer({ order: o, ctx, onClose, onBack }) {
  const { actions } = ctx;
  const [proof, setProof] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchProofStatus([o.id]).then((r) => { if (alive) setProof(r); }).catch(() => { if (alive) setProof({ proofs: {}, payments: {} }); });
    return () => { alive = false; };
  }, [o.id, o.total_paid]);

  const [naming, setNaming] = useState(false);
  const nameChanges = useNameChanges({ orderId: o.id, refresh: o.delivery_name });

  const busy = (k) => actions.busy === `${o.id}-${k}`;
  const bal = balanceOf(o);
  const note = dueNote(o);
  const editH = editHoursLeft(o);
  const own = isOwn(o, ctx.email);
  const products = (o.items || []).filter((i) => !i.is_charge);
  const address = [o.delivery_address, o.delivery_city, o.delivery_state, o.delivery_pincode].filter(Boolean).join(", ");

  return (
    <>
    <Drawer wide title={o.order_no} sub={[o.delivery_name || (o.is_stock_order ? "Stock order" : ""), fmtDate(o.created_at)].filter(Boolean).join(" · ")} onClose={onClose} onBack={onBack}>
      <div className="pm-od sa-od">
        <div className="ceo-dstats">
          <Stat label="Status" info="Where the order stands now."><b><StatusPill o={o} /></b></Stat>
          <Stat label="Delivery Date" info="The date promised to the client.">
            <b className={/late/.test(note) ? "is-warn" : undefined}>{o.delivery_date ? fmtDate(o.delivery_date) : "—"}</b>
            {note && <small>{note}</small>}
          </Stat>
          <Stat label="Balance" info="What the client still has to pay: the order total minus everything received.">
            <b className={bal > 0 ? "is-warn" : undefined}>{bal > 0 ? inr(bal) : "Paid"}</b>
          </Stat>
        </div>

        {editH != null && own && (
          <div className="sa-note"><Icon name="edit" /><span>This order can still be changed for <b>{plural(editH, "hour")}</b> (orders can be edited up to 36 hours after they are placed). Open the full order to edit it.</span></div>
        )}
        {services(ctx, o) && <div className="sa-note"><Icon name="alert" /><span>Sold by <b>{o.salesperson}</b>. You can record payments and deliveries; the full order opens read-only.</span></div>}

        <div className="gm-actions">
          <button type="button" className="ceo-btn is-primary" onClick={() => actions.viewFull(o)}><Icon name="doc" />Open Full Order</button>
          {actions.canPay(o) && <button type="button" className="ceo-btn" onClick={() => actions.pay(o)}><Icon name="inr" />Update Payment</button>}
          {actions.canDeliver(o) && <button type="button" className="ceo-btn" onClick={() => actions.markDelivered(o)} disabled={busy("del")}><Icon name="sale" />{busy("del") ? "Saving" : "Mark Delivered"}</button>}
          <button type="button" className="ceo-btn" onClick={() => actions.customerPdf(o)} disabled={busy("cpdf")}><Icon name="download" />{busy("cpdf") ? "Opening" : "Customer PDF"}</button>
          <button type="button" className="ceo-btn" onClick={() => actions.warehousePdf(o)} disabled={busy("wpdf")}><Icon name="warehouse" />{busy("wpdf") ? "Opening" : "Warehouse PDF"}</button>
          {own && canRenameOrder(o) && <button type="button" className="ceo-btn" onClick={() => setNaming(true)}><Icon name="edit" />Change Client Name</button>}
          {(o.attachments || []).length > 0 && (
            <button type="button" className="ceo-btn" onClick={() => actions.attachments(o)} disabled={busy("att")}><Icon name="upload" />{busy("att") ? "Downloading" : `Attachments (${o.attachments.length})`}</button>
          )}
        </div>

        <div className="sa-od-grid">
          <section>
            <p className="pm-dsection">Money</p>
            <div className="sa-money-rows">
              <div><span>Order total</span><b>{inr(orderAmount(o))}</b></div>
              <div><span>Received</span><b>{inr(paidOf(o))}</b></div>
              <div className={bal > 0 ? "is-due" : ""}><span>Balance</span><b>{bal > 0 ? inr(bal) : "Paid in full"}</b></div>
              {o.payment_mode && <div><span>Paid by</span><b>{o.is_split_payment ? "Split payment" : o.payment_mode}</b></div>}
            </div>
            {proof && <div className="sa-proof"><OrderProofLine order={o} proofs={proof.proofs[o.id] || []} payments={proof.payments[o.id] || []} showPopup={ctx.showPopup} /></div>}

            <p className="pm-dsection">Client &amp; Delivery</p>
            <div className="pm-od-details">
              {[
                ["Client", o.delivery_name && <ClientName ctx={ctx} order={o} />], ["Phone", o.delivery_phone], ["Email", o.delivery_email],
                ["Delivery", storeNameOf(o.mode_of_delivery)], ["Address", address], ["Salesperson", ctx.services ? o.salesperson : null],
              ].filter(([, v]) => v).map(([k, v]) => <div key={k} className={`pm-od-item${k === "Address" ? " is-wide" : ""}`}><span>{k}</span><b>{v}</b></div>)}
              {o.cancellation_reason && <div className="pm-od-item is-wide"><span>Cancellation reason</span><b>{o.cancellation_reason}</b></div>}
              {o.exchange_reason && <div className="pm-od-item is-wide"><span>Exchange / return reason</span><b>{o.exchange_reason}</b></div>}
            </div>
            {nameChanges?.length > 0 && <><p className="pm-dsection">Name History</p><NameHistory rows={nameChanges} forOrder={o.id} date={fmtDate} card /></>}
          </section>

          <section>
            <p className="pm-dsection">Products <span className="pm-dsection-note">{plural(products.length, "product")}</span></p>
            <div className="sa-products">
              {products.map((it, i) => (
                <div key={`${it.product_name}-${i}`} className="sa-product">
                  <Thumb src={it.image_url} alt={it.product_name} large />
                  <div className="sa-product-body">
                    <b>{it.product_name || "—"}</b>
                    <small>{[getItemCategory(it), it.size && sizeText(it.size), `Qty ${Number(it.quantity) || 1}`, goesWithText(it)].filter(Boolean).join(" · ")}</small>
                    <div className="sa-garments">
                      {it.top && <span><em>{topLabel(it)}</em> {it.top} <Swatch c={it.top_color || it.color} /></span>}
                      {it.bottom && <span><em>Bottom</em> {it.bottom} <Swatch c={it.bottom_color || it.color} /></span>}
                      {it.includes_dupatta && <span><em>Dupatta</em> <Swatch c={it.dupatta_color} /></span>}
                      {(it.extras || []).map((x, k) => <span key={k}><em>Extra</em> {x.name} <Swatch c={x.color} /></span>)}
                      {(it.additionals || []).filter((a) => a?.name?.trim()).map((a, k) => <span key={`a${k}`}><em>Added</em> {a.name}{Number(a.price) ? ` · ${inr(a.price)}` : ""}</span>)}
                    </div>
                    <LinePlace item={it} />
                    {it.notes && <small className="sa-product-note">Note: {it.notes}</small>}
                  </div>
                  <b className="sa-product-price">{inr(it.price)}</b>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </Drawer>
    {naming && (
      <NameWindow order={o} onClose={() => setNaming(false)}
        onDone={(r) => { setNaming(false); ctx.onOrderRenamed(o, r); }} />
    )}
    </>
  );
}

const services = (ctx, o) => ctx.services && !isOwn(o, ctx.email);
