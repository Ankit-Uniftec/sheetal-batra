import React from "react";
import { Drawer, Icon } from "../CeoDashboard/CeoUi";
import { Stat } from "../CeoDashboard/dashKit";
import { inr, OrdersList } from "./SaCommon";
import { DraftTable } from "./SaDrafts";
import { fmtDate, plural } from "./saModel";

// One client: what they have bought, what they owe, and every order.
export default function ClientDrawer({ client: c, ctx, onClose, onBack }) {
  const list = [...c.orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const drafts = ctx.drafts.filter((d) => d.customer_id === c.user_id);
  return (
    <Drawer wide title={c.name || c.phone || "Client"} sub={[c.phone, c.email].filter(Boolean).join(" · ")} onClose={onClose} onBack={onBack}>
      <div className="ceo-dstats">
        <Stat label="Orders" info="Every order placed for this client (stock orders not counted)."><b>{plural(c.orders.length, "order")}</b></Stat>
        <Stat label="Total Spend" info="The value of this client's orders, leaving out cancelled, returned and refunded ones."><b>{inr(c.spend)}</b></Stat>
        <Stat label="Balance Due" info="What this client still has to pay across their open orders."><b className={c.balance > 0 ? "is-warn" : undefined}>{c.balance > 0 ? inr(c.balance) : "Nothing due"}</b></Stat>
        <Stat label="Last Order" info="The date of their most recent order."><b>{c.last ? fmtDate(c.last) : "—"}</b></Stat>
      </div>
      <div className="gm-actions">
        <button type="button" className="ceo-btn is-primary" onClick={() => ctx.actions.viewClientHistory(c)}><Icon name="doc" />Open Order History</button>
        {c.phone && <a className="ceo-btn" href={`tel:${c.phone}`}><Icon name="bell" />Call</a>}
        {c.phone && <a className="ceo-btn" href={`https://wa.me/${String(c.phone).replace(/\D/g, "")}`} target="_blank" rel="noreferrer"><Icon name="doc" />WhatsApp</a>}
      </div>
      {drafts.length > 0 && <><p className="pm-dsection">Drafts</p><DraftTable drafts={drafts} ctx={ctx} showClient={false} /></>}
      <p className="pm-dsection">Orders</p>
      <OrdersList ctx={ctx} orders={list} title={`orders_${c.name || c.phone}`} empty="No placed orders yet." />
    </Drawer>
  );
}
