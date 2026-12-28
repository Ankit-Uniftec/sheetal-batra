import React, { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import downloadCsv from "../../utils/downloadCsv";
import TierBadge from "../../components/TierBadge";
import ClientCircleDrawer from "../../components/CollectorsCircle/ClientCircleDrawer";
import { defaultCfg, loadClientDetail, loadMe, loadSettings, loadTiers, pts, ptsValue } from "../../utils/loyalty";
import { believableDob, birthdayDate, upcomingBirthday, whatsappLink } from "../../utils/birthdays";
import { usualSize } from "../../utils/customerInsights";
import { measurementGroups } from "../OrderView/OrderBits";
import { Drawer, Icon, Seg, Table } from "../CeoDashboard/CeoUi";
import { CsvButton, slug, Stat } from "../CeoDashboard/dashKit";
import ProfileWindow from "../ClientName/ProfileWindow";
import NameHistory, { useNameChanges } from "../ClientName/NameHistory";
import { BirthdayBadge, WishButton } from "./SaBirthdays";
import { Dots, inr, OrdersList } from "./SaCommon";
import { DraftTable } from "./SaDrafts";
import { fmtDate, isCancelled, plural } from "./saModel";

// ============================================================
// One client's profile: orders, store credit, Collectors Circle, personal
// details and saved measurements. Each part is read when the panel opens, and
// a part that cannot be read says so without hiding the others.
// ============================================================

const CREDIT_KIND = {
  opening: "Opening balance", return: "Given for a return", exchange: "Given for an exchange", use: "Used on an order", adjustment: "Adjustment",
};
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

export default function ClientDrawer({ client: c, ctx, onClose, onBack }) {
  const [tab, setTab] = useState("orders");
  const [profile, setProfile] = useState(undefined); // undefined = loading, null = not readable
  const [ledger, setLedger] = useState(undefined);
  const [measures, setMeasures] = useState(undefined);
  const [circle, setCircle] = useState(undefined);
  const [circleOpen, setCircleOpen] = useState(false);
  const [updating, setUpdating] = useState(false);
  const id = c.user_id;
  const nameChanges = useNameChanges({ profileId: id, refresh: JSON.stringify([profile, c.orders.map((o) => o.delivery_name)]) });

  const loadCircle = useCallback(async () => {
    const [detail, s, tiers, me] = await Promise.all([loadClientDetail(id), loadSettings(), loadTiers(), loadMe()]);
    return detail.error ? null : { ...(detail.data || {}), cfg: s.cfg || defaultCfg(), tiers, me };
  }, [id]);

  useEffect(() => {
    let alive = true;
    const put = (set) => (v) => { if (alive) set(v); };
    const read = async (query) => { const { data, error } = await query; return error ? null : data; };
    [setProfile, setLedger, setMeasures, setCircle].forEach((set) => set(undefined));
    setTab("orders");
    read(supabase.from("profiles").select("full_name, phone, email, gender, dob, store_credit, store_credit_expiry").eq("id", id).maybeSingle())
      .then(put(setProfile)).catch(() => put(setProfile)(null));
    read(supabase.from("store_credit_ledger").select("id, order_no, kind, amount, balance_after, created_at").eq("profile_id", id).order("created_at", { ascending: false }))
      .then(put(setLedger)).catch(() => put(setLedger)(null));
    read(supabase.from("customer_measurements").select("id, created_at, measurements, orders(order_no)").eq("customer_id", id).order("created_at", { ascending: false }))
      .then(put(setMeasures)).catch(() => put(setMeasures)(null));
    loadCircle().then(put(setCircle)).catch(() => put(setCircle)(null));
    return () => { alive = false; };
  }, [id, loadCircle]);

  const list = [...c.orders].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const drafts = ctx.drafts.filter((d) => d.customer_id === id);
  const dob = believableDob(profile?.dob) ? profile.dob : ctx.dobs[id];
  const gone = list.filter(isCancelled).length;
  const size = usualSize(list.filter((o) => !isCancelled(o)));

  const credit = Number(profile?.store_credit) || 0;
  const expiry = profile?.store_credit_expiry;
  const expired = credit > 0 && !!expiry && new Date(`${String(expiry).slice(0, 10)}T00:00:00`) < startOfToday();
  const creditNow = expired ? 0 : credit;
  const creditNote = expired ? `${inr(credit)} expired on ${fmtDate(expiry)}` : credit > 0 && expiry ? `Valid till ${fmtDate(expiry)}` : "";

  const t = circle?.tier;
  const tier = t ? {
    tierCode: t.tier_code, tierName: t.tier_name, spend: Number(t.spend_12m) || 0,
    nextTierName: t.next_tier_name, toNext: Math.max(0, (Number(circle.tiers.find((x) => x.name === t.next_tier_name)?.min_spend) || 0) - (Number(t.spend_12m) || 0)),
  } : null;
  const wallet = circle?.wallet || {};
  const worth = (p) => `Worth ${inr(ptsValue(p, circle.cfg))}`;

  const exportCredit = () => downloadCsv({
    filename: `store_credit_${slug(c.name || c.phone)}`,
    headers: ["Date", "What Happened", "Order No", "Added", "Used", "Balance After"],
    rows: ledger.map((r) => [fmtDate(r.created_at), CREDIT_KIND[r.kind] || r.kind, r.order_no || "",
      Number(r.amount) >= 0 ? Number(r.amount) : "", Number(r.amount) < 0 ? Math.abs(r.amount) : "", r.balance_after]),
  });

  // Inside this client's own profile the client column must not open the profile again.
  const listCtx = { ...ctx, openClient: undefined };
  const lost = <p className="pm-muted">This could not be loaded. Please close the profile and open it again.</p>;

  return (
    <>
      <Drawer wide sticky={circleOpen} title={c.name || c.phone || "Client"} sub={[c.phone, c.email].filter(Boolean).join(" · ")} onClose={onClose} onBack={onBack}>
        {(tier || size || upcomingBirthday(dob) !== null) && (
          <div className="sa-client-tags">
            <BirthdayBadge dob={dob} detail />
            {tier && <TierBadge tier={tier} />}
            {size && <i className="sa-pill is-waiting">Usually size {size}</i>}
          </div>
        )}
        <div className="ceo-dstats sa-client-stats">
          <Stat label="Orders" info="Every order placed for this client (stock orders not counted)."><b>{plural(c.orders.length, "order")}</b>{c.last && <small className="sa-keep"><span>Last on {fmtDate(c.last)}{gone > 0 ? "," : ""}</span> {gone > 0 && <span>{gone} cancelled</span>}</small>}</Stat>
          <Stat label="Total Spend" info="The value of this client's orders, leaving out cancelled, returned and refunded ones."><b>{inr(c.spend)}</b></Stat>
          <Stat label="Balance Due" info="What this client still has to pay across their open orders."><b className={c.balance > 0 ? "is-warn" : undefined}>{c.balance > 0 ? inr(c.balance) : "Nothing due"}</b></Stat>
          <Stat label="Store Credit" info="Credit the client can use on a new order today."><b>{profile === undefined ? <Dots /> : profile ? inr(creditNow) : "—"}</b>{creditNote && <small className="sa-keep"><span>{creditNote}</span></small>}</Stat>
          <Stat label="Points" info="Collectors Circle points the client can use now."><b>{circle === undefined ? <Dots /> : circle ? pts(wallet.points_available) : "—"}</b>{circle && Number(wallet.points_pending) > 0 && <small>{pts(wallet.points_pending)} pending</small>}</Stat>
        </div>
        <div className="gm-actions">
          <button type="button" className={`ceo-btn${upcomingBirthday(dob) === 0 && c.phone ? "" : " is-primary"}`} onClick={() => ctx.actions.viewClientHistory(c)}><Icon name="doc" />Open Full Profile</button>
          {upcomingBirthday(dob) === 0 && <WishButton client={c} saName={ctx.sp?.saleperson} />}
          {circle !== null && <button type="button" className="ceo-btn" disabled={!circle} onClick={() => setCircleOpen(true)}><Icon name="gift" />Collectors Circle</button>}
          {c.phone && <a className="ceo-btn" href={`tel:${c.phone}`}><Icon name="bell" />Call</a>}
          {c.phone && <a className="ceo-btn" href={whatsappLink(c.phone)} target="_blank" rel="noreferrer"><Icon name="doc" />WhatsApp</a>}
        </div>

        <div className="sa-tabs">
          <Seg label="Client profile" value={tab} onChange={setTab} options={[
            { value: "orders", label: "Orders" }, { value: "credit", label: "Store Credit" },
            { value: "circle", label: "Collectors Circle" }, { value: "details", label: "Details & Measurements" },
          ]} />
        </div>

        {tab === "orders" && (
          <>
            <OrdersList ctx={listCtx} orders={list} title={`orders_${c.name || c.phone}`} empty="No placed orders yet." />
            {drafts.length > 0 && <><p className="pm-dsection">Drafts <span className="pm-dsection-note">started, not placed yet</span></p><DraftTable drafts={drafts} ctx={ctx} showClient={false} /></>}
          </>
        )}

        {tab === "credit" && (ledger === undefined ? <Dots /> : ledger === null ? lost : (
          <>
          {ledger.length > 0 && <div className="gm-actions"><CsvButton onClick={exportCredit} /></div>}
          <Table
            rows={ledger} empty="No store credit has been given or used."
            columns={[
              { key: "date", label: "Date", render: (r) => fmtDate(r.created_at) },
              { key: "what", label: "What Happened", render: (r) => <span className="sa-cell2"><b>{CREDIT_KIND[r.kind] || r.kind}</b>{r.order_no && <small>{r.order_no}</small>}</span> },
              { key: "amount", label: "Amount", right: true, render: (r) => <span className="sa-cell2"><b>{inr(Math.abs(r.amount))}</b><small>{Number(r.amount) < 0 ? "Used" : "Added"}</small></span> },
              { key: "after", label: "Balance After", right: true, render: (r) => inr(r.balance_after) },
            ]}
          />
          </>
        ))}

        {tab === "circle" && (circle === undefined ? <Dots /> : !circle ? lost : (
          <>
            {tier && <p className="sa-listnote"><TierBadge tier={tier} detail /></p>}
            <div className="ceo-dstats">
              <Stat label="Available" info="Points the client can use now."><b>{pts(wallet.points_available)}</b><small>{worth(wallet.points_available)}</small></Stat>
              <Stat label="Pending" info="Points still waiting for payment, delivery or the end of the return window."><b>{pts(wallet.points_pending)}</b><small>{worth(wallet.points_pending)}</small></Stat>
              <Stat label="Earned" info="All points earned since points started, before returns."><b>{pts(wallet.points_earned)}</b></Stat>
              <Stat label="Expired" info="Points not used in time."><b>{pts(wallet.points_expired)}</b></Stat>
            </div>
            <div className="gm-actions sa-after"><button type="button" className="ceo-btn is-primary" onClick={() => setCircleOpen(true)}><Icon name="gift" />Points, Benefits and Requests</button></div>
          </>
        ))}

        {tab === "details" && (
          <>
            <p className="pm-dsection">Personal Details</p>
            {profile === undefined ? <Dots /> : profile === null ? lost : (
              <div className="pm-od-details">
                {[["Name", profile.full_name || c.name], ["Phone", profile.phone || c.phone], ["Email", profile.email], ["Gender", profile.gender], ["Birthday", birthdayDate(dob)]]
                  .map(([k, v]) => <div key={k} className="pm-od-item"><span>{k}</span><b>{v || "Not given"}</b></div>)}
              </div>
            )}
            <p className="pm-dsection">Profile History</p>
            <NameHistory rows={nameChanges} />
            <div className="gm-actions sa-after"><button type="button" className="ceo-btn" onClick={() => setUpdating(true)}><Icon name="edit" />Update Profile</button></div>
            <p className="pm-dsection">Measurements <span className="pm-dsection-note">in inches, newest first</span></p>
            {measures === undefined ? <Dots /> : measures === null ? lost : !measures.length ? <p className="pm-muted">No saved measurements.</p> : (
              <div className="sa-measures">
                {measures.map((m) => (
                  <div key={m.id}>
                    <b>{fmtDate(m.created_at)}{m.orders?.order_no ? `, order ${m.orders.order_no}` : ""}</b>
                    {measurementGroups(m.measurements).map(([group, fields]) => (
                      <p key={group}><em>{group}</em>{fields.map(([f, v]) => <span key={f}>{f} <b>{v}</b></span>)}</p>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </Drawer>
      {updating && (
        <ProfileWindow profileId={id} onClose={() => setUpdating(false)}
          onDone={(r) => {
            setUpdating(false);
            setProfile((p) => (p ? { ...p, full_name: r.name, email: r.email, gender: r.gender, dob: r.dob } : p));
            ctx.onProfileSaved(id, r);
          }} />
      )}
      {circleOpen && circle && (
        <ClientCircleDrawer profileId={id} onClose={() => setCircleOpen(false)} cfg={circle.cfg} tiers={circle.tiers} me={circle.me} />
      )}
    </>
  );
}
