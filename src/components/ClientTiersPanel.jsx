import React, { useCallback, useEffect, useMemo, useState } from "react";
import downloadCsv from "../utils/downloadCsv";
import TierBadge from "./TierBadge";
import { loadCircleList, loadSettings, loadTiers, loadAdjustments, loadMe, defaultCfg, pts, ptsValue, dmy } from "../utils/loyalty";
import { Dots, Def, ListTools, FiltersDrawer, FilterGroup, Chips, Pager, DateRange, inr } from "./CollectorsCircle/circleUi";
import ClientCircleDrawer from "./CollectorsCircle/ClientCircleDrawer";
import CircleHistory from "./CollectorsCircle/CircleHistory";
import CircleRequests from "./CollectorsCircle/CircleRequests";
import CircleRules from "./CollectorsCircle/CircleRules";
import CircleSettings from "./CollectorsCircle/CircleSettings";
import "./ClientTiersPanel.css";
import "./CollectorsCircle/CollectorsCircle.css";

// ============================================================
// Collectors Circle (Release 39, client policy of 18 Nov 2026, section 7).
// One panel for the Admin (Jahnavi), Assistant CMO (Bhawna), GM, CEO and
// Store Manager dashboards:
//   Clients · Points history · Adjustment requests · Rules & benefits · Settings
// Data from the database (db r39_30): tier, 12-month eligible MRP spend and
// points wallet per client. A store manager only receives their own store's
// clients (decided in the database, not here).
// ============================================================

const TIERS = [
  { code: "collector", name: "The Collector" },
  { code: "patron", name: "The Patron" },
  { code: "insider", name: "The Insider" },
  { code: "registered", name: "Registered Member" },
];
const TABS = [
  { key: "clients", label: "Clients" },
  { key: "history", label: "Points history" },
  { key: "requests", label: "Adjustment requests" },
  { key: "rules", label: "Rules & benefits" },
  { key: "settings", label: "Settings" },
];
const SORTS = [
  { value: "spend", label: "Highest spend" },
  { value: "next", label: "Closest to next tier" },
  { value: "available", label: "Most points available" },
  { value: "pending", label: "Most points pending" },
  { value: "recent", label: "Most recent order" },
  { value: "name", label: "Name A–Z" },
];
const PAGE = 25;

export default function ClientTiersPanel({ title = "Collectors Circle" }) {
  const [tab, setTab] = useState("clients");
  const [me, setMe] = useState({ email: "", role: "" });
  const [cfg, setCfg] = useState(defaultCfg());
  const [settingsRows, setSettingsRows] = useState([]);
  const [tiers, setTiers] = useState([]);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [requests, setRequests] = useState(null);
  const [requestsError, setRequestsError] = useState("");
  const [openId, setOpenId] = useState(null);

  // Filters
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("");
  const [store, setStore] = useState("");
  const [channel, setChannel] = useState("");
  const [points, setPoints] = useState("");
  const [near, setNear] = useState("");
  const [minSpend, setMinSpend] = useState("");
  const [maxSpend, setMaxSpend] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [dateBy, setDateBy] = useState("last");
  const [sort, setSort] = useState("spend");
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(1);

  const loadConfig = useCallback(async () => {
    const [s, t] = await Promise.all([loadSettings(), loadTiers()]);
    setCfg(s.cfg); setSettingsRows(s.rows); setTiers(t);
  }, []);
  const loadList = useCallback(async () => {
    const r = await loadCircleList();
    setError(r.error || ""); setRows(r.rows);
  }, []);
  const loadRequests = useCallback(async () => {
    const r = await loadAdjustments();
    setRequestsError(r.error || ""); setRequests(r.rows);
  }, []);

  useEffect(() => {
    loadMe().then(setMe);
    loadConfig();
    loadList();
    loadRequests();
  }, [loadConfig, loadList, loadRequests]);

  const stores = useMemo(() => [...new Set((rows || []).map((r) => r.store))].sort(), [rows]);
  const channels = useMemo(() => [...new Set((rows || []).flatMap((r) => r.channels.split(", ").filter(Boolean)))].sort(), [rows]);
  const counts = useMemo(() => {
    const c = {}; (rows || []).forEach((r) => { c[r.tier.tierCode] = (c[r.tier.tierCode] || 0) + 1; });
    return c;
  }, [rows]);

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = t.replace(/\D/g, "");
    const lo = minSpend === "" ? null : Number(minSpend);
    const hi = maxSpend === "" ? null : Number(maxSpend);
    const l = (rows || []).filter((r) => {
      if (tier && r.tier.tierCode !== tier) return false;
      if (store && r.store !== store) return false;
      if (channel && !r.channels.split(", ").includes(channel)) return false;
      if (points === "available" && !(r.available > 0)) return false;
      if (points === "pending" && !(r.pending > 0)) return false;
      if (points === "requests" && !(r.openRequests > 0)) return false;
      if (points === "none" && (r.available > 0 || r.pending > 0)) return false;
      if (near && !(r.tier.toNext != null && r.tier.toNext <= Number(near))) return false;
      if (lo != null && r.spend < lo) return false;
      if (hi != null && r.spend > hi) return false;
      const d = String((dateBy === "first" ? r.first : dateBy === "activity" ? r.lastActivity : r.last) || "").slice(0, 10);
      if (from && (!d || d < from)) return false;
      if (to && (!d || d > to)) return false;
      return !t || r.name.toLowerCase().includes(t) || (digits.length >= 3 && r.phone.replace(/\D/g, "").includes(digits));
    });
    const by = {
      spend: (a, b) => b.spend - a.spend,
      next: (a, b) => (a.tier.toNext ?? 9e15) - (b.tier.toNext ?? 9e15),
      available: (a, b) => b.available - a.available,
      pending: (a, b) => b.pending - a.pending,
      recent: (a, b) => String(b.last || "").localeCompare(String(a.last || "")),
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return l.sort(by[sort]);
  }, [rows, q, tier, store, channel, points, near, minSpend, maxSpend, from, to, dateBy, sort]);
  useEffect(() => { setPage(1); }, [q, tier, store, channel, points, near, minSpend, maxSpend, from, to, dateBy, sort]);

  const totals = useMemo(() => {
    const s = { pending: 0, available: 0, spend: 0, requests: 0 };
    list.forEach((r) => { s.pending += r.pending; s.available += r.available; s.spend += r.spend; s.requests += r.openRequests; });
    return s;
  }, [list]);

  const filterCount = [tier, store, channel, points, near, minSpend, maxSpend, from || to ? "d" : "", sort !== "spend" ? sort : ""].filter(Boolean).length;
  const clearFilters = () => { setTier(""); setStore(""); setChannel(""); setPoints(""); setNear(""); setMinSpend(""); setMaxSpend(""); setFrom(""); setTo(""); setDateBy("last"); setSort("spend"); };

  const exportCsv = () => downloadCsv({
    filename: "collectors_circle_clients",
    headers: ["Client", "Phone", "Customer ID", "Tier", "Eligible spend (12 months)", "Orders (12 months)", "Next tier", "To next tier",
      "Points available", "Available value (₹)", "Points pending", "Pending value (₹)", "Points earned", "Points reversed", "Points adjusted", "Points expired",
      "Open adjustment requests", "Home store", "Bought via", "First order (12 months)", "Last order", "Last activity"],
    rows: list.map((r) => [r.name, r.phone, String(r.id).slice(0, 8).toUpperCase(), r.tier.tierName, Math.round(r.spend), r.orders,
      r.tier.nextTierName || "Highest tier", r.tier.toNext == null ? "" : Math.round(r.tier.toNext),
      r.available, ptsValue(r.available, cfg), r.pending, ptsValue(r.pending, cfg), r.earned, r.reversed, r.adjusted, r.expired,
      r.openRequests, r.store, r.channels, dmy(r.first), dmy(r.last), dmy(r.lastActivity)]),
  });

  const myTurn = (requests || []).filter((r) => (r.status === "pending_gm" && me.role === "gm") || (r.status === "pending_admin" && me.role === "admin")).length;
  const openReqCount = (requests || []).filter((r) => ["pending_gm", "pending_admin", "returned"].includes(r.status)).length;
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const refreshAfterChange = () => { loadRequests(); loadList(); };

  return (
    <div className="ctp cc">
      <div className="ctp-head">
        <div>
          <h2>{title}</h2>
          <p>Membership tiers and SB Reward Points: eligible MRP spend over the last 12 months, across stores and the website.</p>
        </div>
      </div>

      <div className="cc-tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "is-on" : ""} onClick={() => setTab(t.key)}>
            {t.label}
            {t.key === "requests" && (myTurn || openReqCount) > 0 && <span className="cc-count">{myTurn || openReqCount}</span>}
          </button>
        ))}
      </div>

      {tab === "clients" && (
        <>
          {error && <p className="ctp-error">{error}</p>}
          <div className="ctp-tiles">
            {TIERS.map((t) => (
              <button key={t.code} type="button" className={`ctp-tile${tier === t.code ? " is-on" : ""}`}
                onClick={() => setTier(tier === t.code ? "" : t.code)} aria-pressed={tier === t.code}>
                <TierBadge tier={{ tierCode: t.code, tierName: t.name }} />
                <b>{rows ? (counts[t.code] || 0).toLocaleString("en-IN") : <Dots />}</b>
                <small>clients</small>
              </button>
            ))}
          </div>

          <div className="cc-wallet">
            {[
              ["Clients shown", list.length.toLocaleString("en-IN"), null, "Clients with an order in the last 12 months that match the filters (staff accounts left out)."],
              ["Eligible spend", inr(totals.spend), null, "Sum of the 12-month eligible MRP spend of the clients shown."],
              ["Points pending", pts(totals.pending), totals.pending, "Earned but not spendable yet (payment, delivery, return window or 14-day hold)."],
              ["Points available", pts(totals.available), totals.available, "Spendable on a future purchase, up to the redemption cap."],
              ["Open requests", totals.requests.toLocaleString("en-IN"), null, "Manual adjustment requests waiting for approval or sent back."],
            ].map(([label, v, p, def]) => (
              <div key={label} className="cc-wtile"><span><Def text={def}>{label}</Def></span><b>{rows ? v : <Dots />}</b>{p != null && rows && <small>{inr(ptsValue(p, cfg))}</small>}</div>
            ))}
          </div>

          <ListTools q={q} setQ={setQ} placeholder="Search client name or phone" filterCount={filterCount}
            onFilters={() => setShowFilters(true)} onExport={exportCsv} canExport={list.length > 0} />

          <FiltersDrawer open={showFilters} onClose={() => setShowFilters(false)} onClear={clearFilters} count={filterCount}
            shown={list.length} total={(rows || []).length}>
            <FilterGroup label="Sort by"><Chips value={sort} onChange={(v) => setSort(v || "spend")} options={SORTS} /></FilterGroup>
            <FilterGroup label="Tier"><Chips value={tier} onChange={setTier} options={TIERS.map((t) => ({ value: t.code, label: t.name }))} /></FilterGroup>
            <FilterGroup label="Points"><Chips value={points} onChange={setPoints} options={[
              { value: "available", label: "Has points available" }, { value: "pending", label: "Has points pending" },
              { value: "none", label: "No points yet" }, { value: "requests", label: "Open adjustment request" }]} /></FilterGroup>
            <FilterGroup label="Close to the next tier"><Chips value={near} onChange={setNear} options={[
              { value: "10000", label: "Within ₹10,000" }, { value: "25000", label: "Within ₹25,000" }, { value: "50000", label: "Within ₹50,000" }]} /></FilterGroup>
            <FilterGroup label="Eligible spend (12 months)">
              <div className="cc-range">
                <label><span>From ₹</span><input type="number" min="0" value={minSpend} onChange={(e) => setMinSpend(e.target.value)} /></label>
                <label><span>To ₹</span><input type="number" min="0" value={maxSpend} onChange={(e) => setMaxSpend(e.target.value)} /></label>
              </div>
            </FilterGroup>
            <FilterGroup label="Date range">
              <Chips value={dateBy} onChange={(v) => setDateBy(v || "last")} options={[
                { value: "last", label: "Last order" }, { value: "first", label: "First order (12 months)" }, { value: "activity", label: "Last activity" }]} />
              <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
            </FilterGroup>
            {stores.length > 1 && <FilterGroup label="Home store"><Chips value={store} onChange={setStore} options={stores.map((s) => ({ value: s, label: s }))} /></FilterGroup>}
            {channels.length > 1 && <FilterGroup label="Bought via (any order in 12 months)"><Chips value={channel} onChange={setChannel} options={channels.map((s) => ({ value: s, label: s }))} /></FilterGroup>}
          </FiltersDrawer>

          {!rows ? <div className="cc-center"><Dots label="Loading clients" /></div> : (
            <>
              <p className="ctp-note">{list.length.toLocaleString("en-IN")} clients · click a client for orders, points earned per order, the points ledger and adjustment requests</p>
              {list.length > 0 && (
                <div className="cc-table-wrap">
                  <table className="cc-table">
                    <thead>
                      <tr>
                        <th>Client</th><th>Tier</th>
                        <th className="r"><Def text="Eligible MRP of fully paid purchases in the last 12 months, pooled across the client's accounts with the same phone.">Spend (12 months)</Def></th>
                        <th><Def text="How much more eligible spend reaches the next tier, and its name.">Next tier</Def></th>
                        <th className="r"><Def text="Points the client can redeem now.">Points available</Def></th>
                        <th className="r"><Def text="Points earned but not spendable yet.">Points pending</Def></th>
                        <th className="r">Orders</th><th>Home store</th><th>Last order</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.slice((page - 1) * PAGE, page * PAGE).map((r) => (
                        <tr key={r.id} className="cc-click" tabIndex={0} onClick={() => setOpenId(r.id)}
                          onKeyDown={(e) => { if (e.key === "Enter") setOpenId(r.id); }}>
                          <td className="wrap"><b>{r.name}</b><small>{r.phone}</small></td>
                          <td className="nw"><TierBadge tier={r.tier} short /></td>
                          <td className="r nw"><b>{inr(r.spend)}</b></td>
                          <td className="wrap">{r.tier.nextTierName ? <><b>{inr(r.tier.toNext)}</b> to {r.tier.nextTierName}</> : <>Highest tier<small>{r.tier.tierName}</small></>}</td>
                          <td className="r nw"><b>{pts(r.available)}</b>{r.available > 0 && <small>{inr(ptsValue(r.available, cfg))}</small>}</td>
                          <td className="r nw">{pts(r.pending)}{r.pending > 0 && <small>{inr(ptsValue(r.pending, cfg))}</small>}</td>
                          <td className="r nw">{r.orders}</td>
                          <td>{r.store}</td>
                          <td className="nw">{dmy(r.last)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {!list.length && !error && <p className="ctp-empty">No clients match.</p>}
              <Pager page={page} pages={pages} setPage={setPage} />
            </>
          )}
        </>
      )}

      {tab === "history" && <CircleHistory cfg={cfg} onOpenClient={setOpenId} />}
      {tab === "requests" && <CircleRequests rows={requests} error={requestsError} me={me} cfg={cfg} onChanged={refreshAfterChange} onOpenClient={setOpenId} />}
      {tab === "rules" && <CircleRules cfg={cfg} tiers={tiers} />}
      {tab === "settings" && <CircleSettings settingsRows={settingsRows} tiers={tiers} canEdit={me.role === "admin"} onSaved={async () => { await loadConfig(); loadList(); }} />}

      {openId && (
        <ClientCircleDrawer profileId={openId} onClose={() => setOpenId(null)} cfg={cfg} tiers={tiers} me={me} onChanged={refreshAfterChange} />
      )}
    </div>
  );
}

