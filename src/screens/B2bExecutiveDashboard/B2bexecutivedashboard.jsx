import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { usePopup } from "../../components/Popup";
import useTabParam from "../../hooks/useTabParam";
import NotificationBell from "../../components/NotificationBell";
import LogoLoader from "../../components/LogoLoader";
import Logo from "../../images/logo.png";
import { clearB2bOrderFlow, startB2bGifting, startNewB2bOrder } from "../../utils/b2bStockOrder";
import { storeByName } from "../../utils/stores";
import { CalendarIcon, Chips, DateRange, Drawer, FilterGroup, GlobalSearch, Icon, MenuIcon, PageHead } from "../CeoDashboard/CeoUi";
import { Loading } from "../ProductionManager/PmCommon";
import { PM_PERIODS, pmPeriod } from "../ProductionManager/pmPeriod";
import CalendarPage from "../SaDashboard/SaCalendar";
import { dayKey, plural, productsOf } from "../SaDashboard/saModel";
import { forWhom } from "../B2b/B2bBits";
import B2bFrame, { OFFLINE, useB2bGate, useB2bPanels } from "../B2b/B2bFrame";
import B2bOrders from "../B2b/B2bOrders";
import useB2bOrders from "../B2b/useB2bOrders";
import { buildPartners, isRejected } from "../B2b/b2bModel";
import { openB2bEdit } from "../B2b/b2bEdit";
import ExecPartners from "./ExecPartners";
import ExecToday from "./ExecToday";

// ============================================================
// B2B Executive dashboard: the executive's own orders, their partners, every
// B2B order, the delivery calendar, and the way into a new order or a gift.
// ============================================================

const HOME = "/b2b-executive-dashboard";
const PERIOD_KEY = "sb-b2b-period";
const THIS_MONTH = { key: "month", from: "", to: "" };
const readPeriod = () => {
  try { const v = JSON.parse(sessionStorage.getItem(PERIOD_KEY) || "null"); if (v?.key) return v; } catch { /* nothing saved */ }
  return THIS_MONTH;
};

const NAV = [
  {
    group: "Sell",
    items: [
      { id: "dashboard", label: "Today", icon: "overview" },
      { id: "orders", label: "My Orders", icon: "orders" },
      { id: "partners", label: "Partners", icon: "products" },
      { id: "all", label: "All B2B Orders", icon: "stock" },
    ],
  },
  { group: "Plan", items: [{ id: "calendar", label: "Calendar", icon: "calendar" }] },
];
const PAGES = NAV.flatMap((g) => g.items);

function AllOrders({ role, showPopup }) {
  const { loading, error, orders, partners, load } = useB2bOrders("all");
  const { openOrder, panel } = useB2bPanels({ partners, role, showPopup });
  return (
    <div className="ceo-page">
      <PageHead title="All B2B Orders" desc="Every B2B order, whoever placed it. Tap one for its details." />
      {loading && <Loading text="Loading the orders" />}
      {!loading && error && <div className="ceo-empty b2b-problem"><p>{error}</p><button type="button" className="ceo-btn" onClick={load}>Try again</button></div>}
      {!loading && !error && <B2bOrders orders={orders} partners={partners} title="all_orders" onOpen={openOrder} />}
      {panel}
    </div>
  );
}

export default function B2bExecutiveDashboard() {
  const navigate = useNavigate();
  const { showPopup, PopupComponent } = usePopup();
  const gate = useB2bGate(["executive"]);
  // A senior executive works in the Merchandiser dashboard; every way "home" passes here.
  useEffect(() => { if (gate.senior) navigate("/b2b-merchandiser-dashboard", { replace: true }); }, [gate.senior, navigate]);
  const email = gate.senior ? "" : String(gate.user?.email || "").toLowerCase();
  const { loading, error, orders, partners, load } = useB2bOrders(email || null, (q) => q.eq("salesperson_email", email));
  const { openOrder, openOrders, close, panel } = useB2bPanels({ partners, role: gate.role, showPopup });

  const [tab] = useTabParam("dashboard");
  const page = PAGES.some((p) => p.id === tab) ? tab : "dashboard";
  const [profile, setProfile] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [editing, setEditing] = useState("");
  const [sel, setSel] = useState(readPeriod);
  const period = useMemo(() => pmPeriod(sel.key, sel.from, sel.to), [sel]);
  const pickPeriod = (next) => {
    const v = { ...sel, ...next };
    setSel(v);
    try { sessionStorage.setItem(PERIOD_KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  };

  // Back on the dashboard = no order is being entered or edited (see clearB2bOrderFlow).
  useEffect(() => { clearB2bOrderFlow(); }, []);
  const scrollRef = useRef(null);
  // Any change of page, the browser's Back too, starts at the top with no panel left open.
  useEffect(() => { scrollRef.current?.scrollTo(0, 0); close(); setPeriodOpen(false); setProfileOpen(false); }, [page, close]);
  useEffect(() => {
    if (!email) return;
    supabase.from("salesperson").select("saleperson, store_name, phone").eq("email", email).maybeSingle()
      .then(({ data }) => setProfile(data || null));
  }, [email]);

  // The first load fills the screen; a refresh keeps the page in place.
  const [ready, setReady] = useState(false);
  useEffect(() => { if (email && !loading && !error) setReady(true); }, [email, loading, error]);

  // A page opens with its own list, not the last page's search and filters.
  const go = (id, status) => {
    setNavOpen(false);
    close();
    const query = [id !== "dashboard" && `tab=${id}`, status && `status=${status}`].filter(Boolean).join("&");
    navigate(query ? `${HOME}?${query}` : HOME);
  };
  const newOrder = () => { startNewB2bOrder(); navigate("/b2b-vendor-selection"); };
  const newGift = () => { startB2bGifting(); navigate("/b2b-vendor-selection", { state: { isB2bGifting: true } }); };
  const logout = async () => { await supabase.auth.signOut(); navigate("/login"); };
  const openPartner = (id) => navigate(`/b2b-vendor-orders/${id}`);
  const edit = async (o) => {
    setEditing(o.id);
    try { await openB2bEdit(o.id, gate.role, navigate); } catch (e) {
      setEditing("");
      showPopup({ title: "Order Not Opened", message: e?.message || "Please try again.", type: "error", confirmText: "Ok" });
    }
  };

  const index = useMemo(() => [
    ...buildPartners(orders, partners).map((p) => ({
      key: `v${p.id}`, kind: "Partner", label: p.name, meta: [p.code, plural(p.orders, "order")].filter(Boolean).join(" · "),
      text: `${p.name} ${p.code}`, go: () => navigate(`/b2b-vendor-orders/${p.id}`),
    })),
    ...orders.map((o) => ({
      key: `p${o.id}`, kind: "Product", label: productsOf(o) || o.order_no, meta: `${o.order_no} · ${forWhom(o, partners)}`,
      text: productsOf(o), go: () => openOrder(o),
    })),
  ], [orders, partners, navigate, openOrder]);

  const offline = gate.status === "offline";
  if (offline || (error && !ready)) {
    return <B2bFrame title="B2B Executive" onBack={() => navigate("/login")} problem={offline ? OFFLINE : error} onRetry={offline ? gate.check : load} />;
  }

  const name = profile?.saleperson || "";
  const initials = (name || "B2B").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const store = storeByName(profile?.store_name)?.label || profile?.store_name || "";
  const toFix = orders.filter(isRejected).length;
  const ctx = { orders, partners, period, name, openOrder, openOrders, openPartner, go, newOrder, newGift, edit, editing };

  return (
    <>
      {PopupComponent}
      <div className={`ceo gm pm sa b2b${navOpen ? " is-nav-open" : ""}`}>
        {!ready && <div className="ceo-welcome" role="status"><LogoLoader /><p className="ceo-welcome-state">Getting your orders ready</p></div>}
        <button type="button" className="ceo-nav-veil" aria-label="Close menu" onClick={() => setNavOpen(false)} />
        <nav className="ceo-nav" aria-label="B2B dashboard">
          <button type="button" className="ceo-logo" onClick={() => go("dashboard")} aria-label="Home"><img src={Logo} alt="Sheetal Batra" /></button>
          <div className="sa-nav-cta">
            <button type="button" className="ceo-btn is-primary" onClick={newOrder}><Icon name="plus" />New Order</button>
            <button type="button" className="ceo-btn" onClick={newGift}><Icon name="gift" />Partner Gift</button>
          </div>
          {NAV.map((g) => (
            <div className="ceo-nav-group" key={g.group}>
              <span className="ceo-label ceo-nav-title">{g.group}</span>
              {g.items.map((item) => (
                <button key={item.id} type="button" className="ceo-nav-item" aria-current={page === item.id ? "page" : undefined} onClick={() => go(item.id)}>
                  {item.icon === "calendar" ? <CalendarIcon /> : <Icon name={item.icon} />}{item.label}
                  {item.id === "orders" && toFix > 0 && <span className="sa-nav-n" title="Rejected orders to fix">{toFix}</span>}
                </button>
              ))}
            </div>
          ))}
          <div className="ceo-nav-foot">
            <button type="button" className="ceo-who pm-who" onClick={() => { setNavOpen(false); setProfileOpen(true); }} title="Your profile">
              <span className="ceo-avatar">{initials}</span>
              <span><b title={name}>{name || email}</b><small>B2B Executive</small></span>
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
              pages={PAGES} orders={orders} products={[]} clients={[]} extra={index} placeholder="Search orders, PO numbers, partners or products"
              onPage={go} onOrder={openOrder} onClient={() => {}} onDesign={() => {}}
            />
            {page === "dashboard" && <button type="button" className="ceo-view" onClick={() => setPeriodOpen(true)}><CalendarIcon /><b>{period.label}</b><span>Date range</span></button>}
            <div className="ceo-top-end">
              {page !== "dashboard" && <button type="button" className="ceo-btn is-primary sa-top-new" onClick={newOrder}><Icon name="plus" /><span>New Order</span></button>}
              <NotificationBell userEmail={email} look="soft" onOrderClick={(id) => id && openOrder(orders.find((o) => o.id === id) || { id })} />
            </div>
          </div>

          <div className="ceo-scroll" ref={scrollRef}>
            {ready && (
              <>
                {error && <div className="sa-note is-problem"><Icon name="alert" /><span>{error}</span></div>}
                {page === "dashboard" && <ExecToday ctx={ctx} openPeriod={() => setPeriodOpen(true)} />}
                {page === "orders" && (
                  <div className="ceo-page">
                    <PageHead title="My Orders" desc="Every order you placed. Tap one for its details, PDFs and changes." />
                    <B2bOrders orders={orders} partners={partners} title="my_orders" onOpen={openOrder} empty="No orders yet. Tap New Order to place the first one." />
                  </div>
                )}
                {page === "partners" && <ExecPartners ctx={ctx} />}
                {page === "all" && <AllOrders role={gate.role} showPopup={showPopup} />}
                {page === "calendar" && <CalendarPage ctx={{ shown: orders, services: false, email, openOrders }} />}
              </>
            )}
          </div>

          <div className="ceo-tabbar">
            {[["dashboard", "Today", "overview"], ["orders", "Orders", "orders"], ["partners", "Partners", "products"], ["all", "All B2B", "stock"]].map(([id, label, icon]) => (
              <button key={id} type="button" aria-current={page === id ? "page" : undefined} onClick={() => go(id)}><Icon name={icon} />{label}</button>
            ))}
            <button type="button" onClick={() => setNavOpen(true)}><MenuIcon />More</button>
          </div>
        </main>
        {panel}

        {periodOpen && (
          <Drawer
            title="Date Range" sub="The figures on Today use these dates" onClose={() => setPeriodOpen(false)}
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
                onChange={(v) => pickPeriod(v === "custom" ? { key: "custom", from: dayKey(period.start), to: dayKey(new Date(period.end.getTime() - 1)) } : { key: v || "month" })}
              />
            </FilterGroup>
            {sel.key === "custom" && <FilterGroup label="Pick the first and last day"><DateRange from={sel.from} to={sel.to} onChange={(from, to) => pickPeriod({ from, to })} /></FilterGroup>}
            <p className="pm-period-note">Showing <b>{period.dates}</b>.</p>
          </Drawer>
        )}
        {profileOpen && (
          <Drawer title="Your Profile" onClose={() => setProfileOpen(false)}>
            <div className="pm-od-details">
              {[["Name", name], ["Email", email], ["Role", "B2B Executive"], ["Store", store], ["Phone", profile?.phone]].filter(([, v]) => v)
                .map(([k, v]) => <div key={k} className="pm-od-item"><span>{k}</span><b>{v}</b></div>)}
            </div>
            <div className="gm-actions"><button type="button" className="ceo-btn" onClick={logout}><Icon name="logout" />Log out</button></div>
          </Drawer>
        )}
      </div>
    </>
  );
}
