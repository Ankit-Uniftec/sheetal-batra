import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { usePopup } from "../../components/Popup";
import ComponentJourneyModal from "../../components/ComponentJourneyModal";
import LogoLoader from "../../components/LogoLoader";
import NotificationBell from "../../components/NotificationBell";
import UpdatePaymentModal from "../../components/UpdatePaymentModal";
import useTabParam from "../../hooks/useTabParam";
import Logo from "../../images/logo.png";
import { canCancelB2bAnytime } from "../../utils/appEnvironment";
import { clearB2bOrderFlow, clearB2bStockOrder, startB2bGifting, startB2bStockOrder, startNewB2bOrder } from "../../utils/b2bStockOrder";
import { B2B_SENIOR } from "../../utils/b2bRoleGuard";
import { paymentRecordedPopup, recordPayment } from "../../utils/recordPayment";
import { storeByName } from "../../utils/stores";
import { CalendarIcon, Chips, DateRange, Drawer, FilterGroup, GlobalSearch, Icon, MenuIcon, PageHead } from "../CeoDashboard/CeoUi";
import { PM_PERIODS, pmPeriod } from "../ProductionManager/pmPeriod";
import "../ProductionManager/PmRecords2.css";
import CalendarPage from "../SaDashboard/SaCalendar";
import { inr } from "../SaDashboard/SaCommon";
import { dayKey, isClosed, productsOf } from "../SaDashboard/saModel";
import { forWhom } from "../B2b/B2bBits";
import B2bFrame, { OFFLINE, useB2bGate, useB2bPanels } from "../B2b/B2bFrame";
import B2bOrders from "../B2b/B2bOrders";
import { awaitsApproval, b2bState, isRejected } from "../B2b/b2bModel";
import { loadPieces } from "./merchActions";
import MerchInsights from "./MerchInsights";
import { AfterPanel, DecidePanel, DecisionButtons, DecisionNotes, OrderButtons, OrderPieces, QcPanel, StopPanel } from "./MerchOrderPanels";
import { ChartPanel, ChartsPanel, PartnerFormPanel, PartnerPanel, PartnerPayPanel } from "./MerchPartnerPanels";
import { ConsignmentPage, PartnersPage } from "./MerchPartners";
import { ApprovalsPage, CancelPage } from "./MerchQueues";
import { ExchangesPage, StockPage, WarehousesPage } from "./MerchStock";
import MerchToday from "./MerchToday";
import useMerchData, { readConsignment } from "./useMerchData";
import "./merch.css";

// ============================================================
// B2B Merchandiser dashboard: decides B2B orders, follows and cancels them,
// keeps the partners with their credit and payments, and sees consignment,
// stock and analytics. The older one stays at /classic for now.
// ============================================================

const HOME = "/b2b-merchandiser-dashboard";
const PERIOD_KEY = "sb-merch-period";
const THIS_MONTH = { key: "month", from: "", to: "" };
const MAX_STARS = 5;
const readPeriod = () => {
  try { const v = JSON.parse(sessionStorage.getItem(PERIOD_KEY) || "null"); if (v?.key) return v; } catch { /* nothing saved */ }
  return THIS_MONTH;
};

const NAV = [
  { group: "", items: [{ id: "dashboard", label: "Today", icon: "overview" }] },
  {
    group: "Orders",
    items: [
      { id: "approvals", label: "Approvals", icon: "sale" }, { id: "orders", label: "All Orders", icon: "orders" },
      { id: "calendar", label: "Calendar", icon: "calendar" }, { id: "cancel", label: "Cancel", icon: "close" },
    ],
  },
  { group: "Partners", items: [{ id: "partners", label: "Partners", icon: "products" }, { id: "consignment", label: "Consignment", icon: "transfer" }] },
  { group: "Stock", items: [{ id: "stock", label: "B2B Stock", icon: "stock" }, { id: "warehouses", label: "Warehouses", icon: "warehouse" }, { id: "exchanges", label: "Exchanges", icon: "movements" }] },
  { group: "Insight", items: [{ id: "analytics", label: "Analytics", icon: "trend" }] },
];
// A senior executive decides nothing: their own orders take the place of Approvals.
const NAV_SENIOR = NAV.map((g) => ({ ...g, items: g.items.map((i) => (i.id === "approvals" ? { id: "mine", label: "My Orders", icon: "sale" } : i)) }));
const pagesOf = (nav) => nav.flatMap((g) => g.items);
// The names the older dashboard used in its addresses.
const OLD = { vendors: "partners", cancel_order: "cancel" };
const stillOpen = (o) => !isClosed(o) && b2bState(o) !== "Dispatched";
const DATED = ["dashboard", "analytics"]; // pages the date range applies to

/** One of our own side panels. It reads the shared data when it is drawn, so it always shows the latest. */
function Panel({ p, nav, ctxRef }) {
  const props = { ctx: ctxRef.current, ...nav };
  switch (p.type) {
    case "decide": return props.ctx.approves && <DecidePanel key={p.order.id} order={p.order} approve={p.approve} {...props} />;
    case "stop": return <StopPanel key={p.order.id} order={p.order} revoke={p.revoke} {...props} />;
    case "after": return <AfterPanel key={p.order.id} order={p.order} {...props} />;
    case "qc": return <QcPanel key={p.order.id} order={p.order} {...props} />;
    case "partner": return <PartnerPanel key={p.vendorId} vendorId={p.vendorId} {...props} />;
    case "partnerForm": return <PartnerFormPanel key={p.vendorId || "new"} vendorId={p.vendorId} {...props} />;
    case "pay": return <PartnerPayPanel key={p.vendorId} vendorId={p.vendorId} {...props} />;
    case "charts": return <ChartsPanel {...props} />;
    case "chart": return <ChartPanel key={p.chart?.id || "new"} chart={p.chart} {...props} />;
    default: return null;
  }
}

export default function MerchDashboard() {
  const navigate = useNavigate();
  const { showPopup, PopupComponent } = usePopup();
  const gate = useB2bGate(["merchandiser", B2B_SENIOR]);
  const approves = !gate.senior;
  const title = approves ? "B2B Merchandiser" : "B2B Executive";
  const nav = approves ? NAV : NAV_SENIOR;
  const email = String(gate.user?.email || "").toLowerCase();
  const data = useMerchData(!!email);
  const { loading, error, orders, partners, vendors, setVendors, load, changed } = data;
  const [profile, setProfile] = useState(null);
  const name = profile?.saleperson || "";
  const anytime = useMemo(() => canCancelB2bAnytime(email), [email]);

  const [tab] = useTabParam("dashboard");
  const pages = useMemo(() => pagesOf(nav), [nav]);
  const page = pages.some((p) => p.id === tab) ? tab : OLD[tab] || "dashboard";
  const [navOpen, setNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [journey, setJourney] = useState(null); // { orderNo, components } | { loading }
  const [paying, setPaying] = useState(null);
  const [paySaving, setPaySaving] = useState(false);
  const [sel, setSel] = useState(readPeriod);
  const period = useMemo(() => pmPeriod(sel.key, sel.from, sel.to), [sel]);
  const pickPeriod = (next) => {
    const v = { ...sel, ...next };
    setSel(v);
    try { sessionStorage.setItem(PERIOD_KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  };

  // ------------------------------------------------------------ side panels
  const ctxRef = useRef({});
  const orderTools = useCallback((o, slot) => {
    const ctx = ctxRef.current;
    if (slot === "top") return ctx.approves && awaitsApproval(o) ? <DecisionNotes order={o} ctx={ctx} /> : null;
    if (slot === "foot") return ctx.approves && awaitsApproval(o) ? <DecisionButtons order={o} ctx={ctx} /> : null;
    if (slot === "buttons") return <OrderButtons order={o} ctx={ctx} />;
    return <OrderPieces order={o} ctx={ctx} />;
  }, []);
  const renderPanel = (p, nav) => <Panel p={p} nav={nav} ctxRef={ctxRef} />;

  // ------------------------------------------------------------ actions
  const openJourney = async (o) => {
    setJourney({ loading: true });
    try {
      const components = await loadPieces(o.id);
      if (components.length) { setJourney({ orderNo: o.order_no, components }); return; }
      showPopup({ type: "info", title: "No Pieces Yet", message: `${o.order_no} has no barcoded pieces, so there is no journey to show.`, confirmText: "Ok" });
    } catch (e) { showPopup({ type: "error", title: "Journey Not Loaded", message: e.message, confirmText: "Ok" }); }
    setJourney(null);
  };
  const savePayment = async (payment) => {
    if (!paying || paySaving) return;
    setPaySaving(true);
    try {
      const r = await recordPayment(paying, payment, email);
      await changed(paying.id);
      setPaying(null);
      showPopup({ ...paymentRecordedPopup(r), confirmText: "Ok" });
    } catch (e) {
      console.error("B2B payment failed:", e);
      showPopup({ type: "error", title: "Payment Not Recorded", message: e?.message || "The payment could not be saved. Nothing was recorded.", confirmText: "Ok" });
    } finally { setPaySaving(false); }
  };
  const isStarred = useCallback((v) => !!name && (v.starred_by || []).includes(name), [name]);
  const toggleStar = async (v) => {
    if (!name) return;
    const on = isStarred(v);
    if (!on && vendors.filter(isStarred).length >= MAX_STARS) {
      showPopup({ type: "warning", title: "Five Stars Used", message: `You can star up to ${MAX_STARS} partners. Take the star off one first.`, confirmText: "Ok" });
      return;
    }
    const starred_by = on ? v.starred_by.filter((n) => n !== name) : [...(v.starred_by || []), name];
    const { error: e } = await supabase.from("vendors").update({ starred_by }).eq("id", v.id);
    if (e) showPopup({ type: "error", title: "Star Not Saved", message: e.message, confirmText: "Ok" });
    else setVendors((list) => list.map((x) => (x.id === v.id ? { ...x, starred_by } : x)));
  };
  const partnerSaved = (row) => setVendors((list) => (list.some((v) => v.id === row.id) ? list.map((v) => (v.id === row.id ? { ...v, ...row } : v)) : [...list, row]));

  const { openOrder, openOrders, openPanel, close, panel } = useB2bPanels({ partners, role: gate.role, showPopup, byId: data.byId, orderTools, version: data.version, renderPanel });
  const openPartner = useCallback((vendorId) => openPanel({ type: "partner", vendorId }), [openPanel]);

  // Back on the dashboard = no order is being entered or edited (see clearB2bOrderFlow).
  useEffect(() => { clearB2bOrderFlow(); }, []);
  const scrollRef = useRef(null);
  // Any change of page, the browser's Back too, starts at the top with no panel left open.
  useEffect(() => { scrollRef.current?.scrollTo(0, 0); close(); setPeriodOpen(false); setProfileOpen(false); }, [page, close]);
  useEffect(() => {
    if (!email) return;
    supabase.from("salesperson").select("saleperson, store_name, phone, sales_target, can_place_b2b_stock_orders").eq("email", email).maybeSingle()
      .then(({ data: p }) => setProfile(p || null));
  }, [email]);
  // The first load fills the screen; a refresh keeps the page in place.
  const [ready, setReady] = useState(false);
  useEffect(() => { if (email && !loading && !error) setReady(true); }, [email, loading, error]);

  // A page opens with its own list, not the last page's search and filters.
  const go = (id, params = {}) => {
    setNavOpen(false);
    close();
    const query = new URLSearchParams({ ...(id !== "dashboard" && { tab: id }), ...params }).toString();
    navigate(query ? `${HOME}?${query}` : HOME);
  };
  const newOrder = () => { startNewB2bOrder(); navigate("/b2b-vendor-selection"); };
  const newGift = () => { startB2bGifting(); navigate("/b2b-vendor-selection", { state: { isB2bGifting: true } }); };
  const newStock = () => { startB2bStockOrder(); navigate("/b2b-product-form", { state: { isB2bStockOrder: true } }); };
  const logout = async () => { clearB2bStockOrder(); await supabase.auth.signOut(); navigate("/login"); };

  const index = useMemo(() => [
    ...vendors.map((v) => ({ key: `v${v.id}`, kind: "Partner", label: v.store_brand_name || v.legal_name, meta: [v.vendor_code, v.location].filter(Boolean).join(" · "), text: `${v.store_brand_name} ${v.legal_name} ${v.vendor_code}`, go: () => openPartner(v.id) })),
    ...orders.map((o) => ({ key: `p${o.id}`, kind: "Product", label: productsOf(o) || o.order_no, meta: `${o.order_no} · ${forWhom(o, partners)}`, text: `${productsOf(o)} ${o.legacy_order_no || ""}`, go: () => openOrder(o) })),
  ], [orders, partners, vendors, openPartner, openOrder]);
  // A rejected order has no delivery to plan, and a dispatched one is on its way.
  const planned = useMemo(() => orders.filter((o) => !isRejected(o)), [orders]);
  const mine = useMemo(() => orders.filter((o) => String(o.salesperson_email || "").toLowerCase() === email), [orders, email]);
  const waiting = useMemo(() => orders.filter(awaitsApproval).length, [orders]);

  const offline = gate.status === "offline";
  if (offline || (error && !ready)) {
    return <B2bFrame title={title} onBack={() => navigate("/login")} problem={offline ? OFFLINE : error} onRetry={offline ? gate.check : load} />;
  }

  const initials = (name || "B2B").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const target = Number(profile?.sales_target) || 0;
  const ctx = {
    ...data, period, name, email, approves, mine, anytime, target, showPopup, openOrder, openOrders, openPanel, openPartner, openJourney, journeyBusy: !!journey?.loading,
    payOrder: setPaying, isStarred, toggleStar, partnerSaved, loadConsignment: readConsignment, go, newOrder, newGift,
  };
  ctxRef.current = ctx;

  return (
    <>
      {PopupComponent}
      <div className={`ceo gm pm sa b2b mer${navOpen ? " is-nav-open" : ""}`}>
        {!ready && <div className="ceo-welcome" role="status"><LogoLoader /><p className="ceo-welcome-state">Getting the B2B orders ready</p></div>}
        <button type="button" className="ceo-nav-veil" aria-label="Close menu" onClick={() => setNavOpen(false)} />
        <nav className="ceo-nav" aria-label="B2B dashboard">
          <button type="button" className="ceo-logo" onClick={() => go("dashboard")} aria-label="Home"><img src={Logo} alt="Sheetal Batra" /></button>
          <div className="sa-nav-cta">
            <button type="button" className="ceo-btn is-primary" onClick={newOrder}><Icon name="plus" />New Order</button>
            <button type="button" className="ceo-btn" onClick={newGift}><Icon name="gift" />Partner Gift</button>
            {profile?.can_place_b2b_stock_orders && <button type="button" className="ceo-btn" onClick={newStock}><Icon name="stock" />Stock Order</button>}
          </div>
          {nav.map((g) => (
            <div className="ceo-nav-group" key={g.group || "home"}>
              {g.group && <span className="ceo-label ceo-nav-title">{g.group}</span>}
              {g.items.map((item) => (
                <button key={item.id} type="button" className="ceo-nav-item" aria-current={page === item.id ? "page" : undefined} onClick={() => go(item.id)}>
                  {item.icon === "calendar" ? <CalendarIcon /> : <Icon name={item.icon} />}{item.label}
                  {item.id === "approvals" && waiting > 0 && <span className="sa-nav-n" title="Orders waiting for approval">{waiting}</span>}
                </button>
              ))}
            </div>
          ))}
          <div className="ceo-nav-foot">
            <button type="button" className="ceo-who pm-who" onClick={() => { setNavOpen(false); setProfileOpen(true); }} title="Your profile">
              <span className="ceo-avatar">{initials}</span>
              <span><b title={name}>{name || email}</b><small>{title}</small></span>
            </button>
            <div className="ceo-foot-actions">
              <button type="button" className="ceo-btn" onClick={load} disabled={loading}><Icon name="refresh" />{loading ? "Updating" : "Refresh"}</button>
              <button type="button" className="ceo-btn" onClick={logout}><Icon name="logout" />Log out</button>
            </div>
          </div>
        </nav>

        <main className="ceo-main">
          <div className="ceo-top">
            <button type="button" className="ceo-icon-btn ceo-menu-btn" aria-label="Open menu" onClick={() => setNavOpen(true)}><MenuIcon /></button>
            <GlobalSearch
              pages={pages} orders={orders} products={[]} clients={[]} extra={index} placeholder="Search orders, PO numbers, partners or products"
              onPage={go} onOrder={openOrder} onClient={() => {}} onDesign={() => {}}
            />
            {DATED.includes(page) && <button type="button" className="ceo-view" onClick={() => setPeriodOpen(true)}><CalendarIcon /><b>{period.label}</b><span>Date range</span></button>}
            <div className="ceo-top-end">
              {page !== "dashboard" && <button type="button" className="ceo-btn is-primary sa-top-new" onClick={newOrder}><Icon name="plus" /><span>New Order</span></button>}
              <NotificationBell userEmail={email} look="soft" onOrderClick={(id) => id && openOrder(data.byId[id] || { id })} />
            </div>
          </div>

          <div className="ceo-scroll" ref={scrollRef}>
            {ready && (
              <>
                {(error || data.failed) && <div className="sa-note is-problem"><Icon name="alert" /><span>{error || data.failed}</span></div>}
                {page === "dashboard" && <MerchToday ctx={ctx} openPeriod={() => setPeriodOpen(true)} />}
                {page === "approvals" && <ApprovalsPage ctx={ctx} />}
                {page === "mine" && (
                  <div className="ceo-page">
                    <PageHead title="My Orders" desc="The orders you placed. Tap one for its details, or to change and send a rejected one again." />
                    <B2bOrders orders={mine} partners={partners} title="my_orders" onOpen={openOrder} empty="No orders yet. Tap New Order to place the first one." />
                  </div>
                )}
                {page === "orders" && (
                  <div className="ceo-page">
                    <PageHead title="All Orders" desc="Every B2B order. Tap one for its details, PDFs, payments, pieces and changes." />
                    <B2bOrders orders={orders} partners={partners} title="orders" onOpen={openOrder} />
                  </div>
                )}
                {page === "calendar" && <CalendarPage ctx={{ shown: planned, isOpen: stillOpen, services: false, email, openOrders }} />}
                {page === "cancel" && <CancelPage ctx={ctx} />}
                {page === "partners" && <PartnersPage ctx={ctx} />}
                {page === "consignment" && <ConsignmentPage ctx={ctx} />}
                {page === "stock" && <StockPage />}
                {page === "warehouses" && <WarehousesPage ctx={ctx} />}
                {page === "exchanges" && <ExchangesPage ctx={ctx} />}
                {page === "analytics" && <MerchInsights ctx={ctx} />}
              </>
            )}
          </div>

          <div className="ceo-tabbar">
            {[["dashboard", "Today", "overview"], approves ? ["approvals", "Approvals", "sale"] : ["mine", "My Orders", "sale"], ["orders", "Orders", "orders"], ["partners", "Partners", "products"]].map(([id, label, icon]) => (
              <button key={id} type="button" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={icon} />{label}</button>
            ))}
            <button type="button" onClick={() => setNavOpen(true)}><MenuIcon />More</button>
          </div>
        </main>
        {panel}

        {periodOpen && (
          <Drawer
            title="Date Range" sub="Today and Analytics use these dates" onClose={() => setPeriodOpen(false)}
            footer={(
              <>
                <button type="button" className="ceo-btn" onClick={() => pickPeriod(THIS_MONTH)}>Reset</button>
                <button type="button" className="ceo-btn is-primary" onClick={() => setPeriodOpen(false)}>Done</button>
              </>
            )}
          >
            <FilterGroup label="Show">
              <Chips
                options={PM_PERIODS} value={sel.key}
                onChange={(v) => pickPeriod(v === "custom" ? { key: "custom", from: dayKey(period.start), to: dayKey(new Date(period.end.getTime() - 1)) } : { key: v || sel.key })}
              />
            </FilterGroup>
            {sel.key === "custom" && <FilterGroup label="Pick the first and last day"><DateRange from={sel.from} to={sel.to} onChange={(from, to) => pickPeriod({ from, to })} /></FilterGroup>}
            <p className="pm-period-note">Showing <b>{period.dates}</b>.</p>
          </Drawer>
        )}
        {profileOpen && (
          <Drawer title="Your Profile" onClose={() => setProfileOpen(false)}>
            <div className="pm-od-details">
              {[["Name", name], ["Email", email], ["Role", title], ["Store", storeByName(profile?.store_name)?.label || profile?.store_name], ["Phone", profile?.phone], ["Monthly target", target > 0 && inr(target)]].filter(([, v]) => v)
                .map(([k, v]) => <div key={k} className="pm-od-item"><span>{k}</span><b>{v}</b></div>)}
            </div>
            <div className="gm-actions"><button type="button" className="ceo-btn" onClick={logout}><Icon name="logout" />Log out</button></div>
          </Drawer>
        )}
      </div>
      {journey && !journey.loading && createPortal(<ComponentJourneyModal orderNo={journey.orderNo} components={journey.components} onClose={() => setJourney(null)} />, document.body)}
      {paying && createPortal(<UpdatePaymentModal order={paying} saving={paySaving} onCancel={() => { if (!paySaving) setPaying(null); }} onConfirm={savePayment} />, document.body)}
    </>
  );
}
