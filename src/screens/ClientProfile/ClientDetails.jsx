import React, { useState } from "react";
import formatDate from "../../utils/formatDate";
import formatPhoneNumber from "../../utils/formatPhoneNumber";
import { believableDob, birthdayDate } from "../../utils/birthdays";
import { Section, Fact, lineTotal } from "../OrderForm/OrderFormUi";
import { inr, Loading, measurementGroups, Photo } from "../OrderView/OrderBits";
import NameHistory, { useNameChanges } from "../ClientName/NameHistory";
import { addresses } from "./clientModel";
import { Choice, Toolbar } from "./ClientParts";

export function ClientDetails({ client, profile, orders, measurements, accounts, visits, first, staff, clientId, onUpdate }) {
  const nameChanges = useNameChanges({ profileId: staff ? clientId : null, refresh: JSON.stringify([profile?.full_name, profile?.email, profile?.gender, profile?.dob, orders.map((o) => o.delivery_name)]) });
  const places = addresses(orders);
  const bill = orders.find((o) => o.billing_company || o.billing_gstin);
  const saved = measurements.filter((m) => measurementGroups(m.measurements).length);
  return (
    <div className="cp-overview">
      <Section title="Personal details" action={onUpdate && <button type="button" className="of-btn" onClick={onUpdate}>Update profile</button>}>
        <dl className="of-facts">
          <Fact label="Name">{profile?.full_name || client.name}</Fact>
          <Fact label="Phone">{client.phone ? formatPhoneNumber(profile?.phone || client.phone) : "Not given"}</Fact>
          <Fact label="Email">{(profile ? profile.email : client.email) || "Not given"}</Fact>
          <Fact label="Gender">{profile?.gender || "Not given"}</Fact>
          <Fact label="Birthday">{believableDob(profile?.dob) ? birthdayDate(profile.dob) : profile?.dob ? (staff ? "Saved date looks wrong, please ask the client" : "Not given") : "Not given"}</Fact>
          <Fact label="Client since">{formatDate(first || profile?.created_at)}</Fact>
          {bill && <Fact label="Billing">{[bill.billing_company, bill.billing_gstin && `GSTIN ${bill.billing_gstin}`].filter(Boolean).join(", ")}</Fact>}
        </dl>
      </Section>
      {staff && <Section title="Profile history" hint="Changes to the profile, and to the name on single orders"><NameHistory rows={nameChanges} /></Section>}
      <Section title="Delivery addresses" hint="From home deliveries, latest first">
        {!places.length ? <p className="of-muted">No home deliveries yet.</p>
          : <ul className="ov-rows">{places.map((p) => <li key={p.text}><div><b>{p.text}</b><small>{p.count} {p.count === 1 ? "order" : "orders"}, last on {formatDate(p.last)}</small></div></li>)}</ul>}
      </Section>
      <div className="is-wide">
        <Section title="Measurements" hint="Saved from earlier orders, newest first, in inches">
          {!saved.length ? <p className="of-muted">No saved measurements.</p> : (
            <ul className="ov-rows is-stack">
              {saved.map((r, i) => (
                <li key={r.id || i}>
                  <b>{formatDate(r.created_at)}{r.orders?.order_no ? `, order ${r.orders.order_no}` : ""}</b>
                  {measurementGroups(r.measurements).map(([g, fields]) => <p key={g}><span>{g}</span>{fields.map(([k, v]) => <i key={k}>{k} <b>{v}</b></i>)}</p>)}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
      {accounts.length > 1 && (
        <Section title="Accounts with this phone" hint="Their spend and points are counted together">
          <ul className="ov-rows">{accounts.map((a, i) => <li key={a.id || i}><div><b>{a.name || "No name"}</b><small>{a.email || "No email"}</small></div></li>)}</ul>
        </Section>
      )}
      {visits.length > 0 && (
        <Section title="Store visits" hint="Walk-ins noted with this phone number">
          <ul className="ov-rows">{visits.map((v) => <li key={v.id}><div><b>{formatDate(v.created_at)}</b><small>Heard about us from {v.source || "not noted"}</small></div></li>)}</ul>
        </Section>
      )}
    </div>
  );
}

const draftItems = (d) => {
  const f = d.form_data || {};
  return [...(f.orderItems || []), ...(f.selectedProduct ? [{ product_name: f.selectedProduct.name, image_url: f.selectedProduct.image_url, size: f.selectedSize }] : [])];
};
const draftValue = (d) => {
  const f = d.form_data || {};
  return Number.isFinite(f.total) ? f.total : (f.orderItems || []).reduce((s, it) => s + lineTotal(it), 0);
};
const reached = (d) => (d.form_data?.payment ? "Payment" : "Products");

export function ClientDrafts({ drafts, loading, continuing, deleting, onContinue, onDelete }) {
  const [q, setQ] = useState("");
  const [stage, setStage] = useState("");
  if (loading) return <section className="of-card"><Loading text="Loading drafts" /></section>;
  const t = q.trim().toLowerCase();
  const list = drafts.filter((d) => (!stage || reached(d) === stage) && (!t || draftItems(d).some((i) => String(i.product_name || "").toLowerCase().includes(t))));
  return (
    <Section title="Draft orders" hint="Started but not placed. A draft goes away by itself once its order is placed.">
      {drafts.length > 1 && (
        <div className="cp-drafttools">
          <Toolbar q={q} onSearch={setQ} placeholder="Search product" />
          <Choice label="Reached" options={[...new Set(drafts.map(reached))]} value={stage} onChange={setStage} />
        </div>
      )}
      {!list.length ? <p className="of-muted cp-none">{drafts.length ? "No drafts match." : "No drafts."}</p> : (
        <ul className="cp-drafts">
          {list.map((d) => {
            const items = draftItems(d);
            return (
              <li key={d.id}>
                <Photo src={items[0]?.image_url} alt="" />
                <div>
                  <b>{items.slice(0, 2).map((i) => `${i.product_name || "Product"}${i.size ? ` (${i.size})` : ""}`).join(", ") || d.draft_name || "Draft"}{items.length > 2 ? ` and ${items.length - 2} more` : ""}</b>
                  <small>Reached {reached(d).toLowerCase()}, saved {formatDate(d.updated_at || d.created_at)}{d.salesperson_name ? ` by ${d.salesperson_name}` : ""}</small>
                </div>
                <strong>{draftValue(d) > 0 ? inr(draftValue(d)) : ""}</strong>
                <span className="ov-row-btns">
                  <button type="button" className="of-btn is-strong" onClick={() => onContinue(d)} disabled={continuing === d.id}>{continuing === d.id ? "Opening" : "Continue"}</button>
                  <button type="button" className="of-btn is-danger" onClick={() => onDelete(d.id)} disabled={deleting === d.id}>{deleting === d.id ? "Removing" : "Remove"}</button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
