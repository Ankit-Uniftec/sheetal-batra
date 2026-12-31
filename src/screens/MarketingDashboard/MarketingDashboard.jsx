import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import useTabParam from "../../hooks/useTabParam";
import LogoLoader from "../../components/LogoLoader";
import Logo from "../../images/logo.png";
import { CalendarIcon, Chips, DateRange, Drawer, FilterGroup, Icon, InfoContext, MenuIcon, OpenContext, PALETTE } from "../CeoDashboard/CeoUi";
import { ListDetail } from "../CeoDashboard/CeoDetail";
import { PM_PERIODS, pmPeriod } from "../ProductionManager/pmPeriod";
import "../CeoDashboard/CeoMakeover.css";
import "../GMDashboard/GmMakeover.css";
import "../ProductionManager/PmRecords2.css";
import "./marketing.css";
import { infoFor } from "./marketingDefinitions";
import { buildMarketing } from "./marketingModel";
import { OverviewPage, ProductsPage, SalesPage, WebsitePage } from "./MarketingPages";

// ============================================================
// Marketing Consultant: sales by channel, best products and website figures.
// The rows come from marketing_orders, which holds no client name, phone, email
// or address, and this login cannot read the client tables (r66_01).
// ============================================================

const NAV = [
  { group: "Dashboard", items: [{ id: "overview", label: "Overview", icon: "overview" }] },
  { group: "Sales", items: [{ id: "sales", label: "Sales", icon: "inr" }] },
  { group: "Marketing", items: [{ id: "products", label: "Products", icon: "products" }, { id: "website", label: "Performance", icon: "trend" }] },
];
const PAGES = { overview: OverviewPage, sales: SalesPage, products: ProductsPage, website: WebsitePage };
const START = { key: "month", from: "", to: "" };
const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function MarketingDashboard() {
  const navigate = useNavigate();
  const [tab, setTab] = useTabParam("overview");
  const page = PAGES[tab] ? tab : "overview";
  const [who, setWho] = useState(null);
  const [sel, setSel] = useState(START);
  const period = useMemo(() => pmPeriod(sel.key, sel.from, sel.to), [sel]);
  const [data, setData] = useState(null); // { from, to, rows }
  const [products, setProducts] = useState([]);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncedAt, setSyncedAt] = useState(null);
  const [navOpen, setNavOpen] = useState(false);
  const [viewOpen, setViewOpen] = useState(false);
  const [stack, setStack] = useState([]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { navigate("/login", { replace: true }); return; }
      const { data: sp, error } = await supabase.from("salesperson").select("email, role, saleperson").eq("email", String(session.user.email || "").toLowerCase()).maybeSingle();
      if (!alive) return;
      if (error) { setProblem("Your access could not be checked. Check the connection and refresh the page."); return; }
      if (sp?.role !== "marketing_consultant") { navigate("/login", { replace: true }); return; }
      setWho(sp);
      // Only for pictures and the catalogue's spelling of a name.
      fetchAllRows("products", (q) => q.select("id, name, image_url").order("id")).then((r) => { if (alive && r.data) setProducts(r.data); });
    })();
    return () => { alive = false; };
  }, [navigate]);

  // One load covers the chosen dates and the same number of days before them.
  const asked = useRef(0);
  const from = dayKey(period.prev.start);
  const to = dayKey(new Date(period.end.getTime() - 1));
  const load = useCallback(async () => {
    const mine = asked.current + 1;
    asked.current = mine;
    setBusy(true);
    const { data: rows, error } = await supabase.rpc("marketing_orders", { p_from: from, p_to: to });
    if (asked.current !== mine) return;
    setBusy(false);
    if (error) { console.error("Marketing figures not loaded:", error.message); setProblem("The figures could not be loaded. Please try again."); return; }
    setProblem("");
    setData({ from, to, rows: rows || [] });
    setSyncedAt(new Date());
  }, [from, to]);
  useEffect(() => { if (who) load(); }, [who, load]);

  const ready = !!data && data.from === from && data.to === to;
  const m = useMemo(() => (ready ? buildMarketing(data.rows, period, products) : null), [ready, data, period, products]);

  const go = (id) => { setTab(id); setNavOpen(false); setStack([]); };
  const open = useCallback((list) => setStack((s) => [...s, list]), []);
  const pick = (next) => setSel((s) => ({ ...s, ...next }));
  const logout = async () => { await supabase.auth.signOut(); navigate("/login"); };
  const ctx = { open, go, periodName: period.label, palette: PALETTE };
  const top = stack[stack.length - 1];
  const Page = PAGES[page];
  const items = NAV.flatMap((g) => g.items);

  return (
    <InfoContext.Provider value={infoFor}>
      <OpenContext.Provider value={open}>
        <div className={`ceo gm mk${navOpen ? " is-nav-open" : ""}`}>
          {!m && !problem && <div className="ceo-welcome" role="status"><LogoLoader /><p className="ceo-welcome-state">Bringing your numbers together</p></div>}
          <button type="button" className="ceo-nav-veil" aria-label="Close menu" onClick={() => setNavOpen(false)} />
          <nav className="ceo-nav" aria-label="Marketing dashboard">
            <button type="button" className="ceo-logo" onClick={() => go("overview")} aria-label="Home"><img src={Logo} alt="Sheetal Batra" /></button>
            {NAV.map((g) => (
              <div className="ceo-nav-group" key={g.group}>
                <span className="ceo-label ceo-nav-title">{g.group}</span>
                {g.items.map((i) => <button key={i.id} type="button" className="ceo-nav-item" aria-current={page === i.id ? "page" : undefined} onClick={() => go(i.id)}><Icon name={i.icon} />{i.label}</button>)}
              </div>
            ))}
            <div className="ceo-nav-foot">
              <div className="ceo-who">
                <span className="ceo-avatar">MC</span>
                <span><b>{who?.saleperson || "Marketing Consultant"}</b><small>{syncedAt ? `Data updated ${syncedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : "Marketing"}</small></span>
              </div>
              <div className="ceo-foot-actions">
                <button type="button" className="ceo-btn" onClick={load} disabled={busy || !who}><Icon name="refresh" />{busy ? "Updating" : "Refresh"}</button>
                <button type="button" className="ceo-btn" onClick={logout}><Icon name="logout" />Log out</button>
              </div>
            </div>
          </nav>

          <main className="ceo-main">
            <div className="ceo-top">
              <button type="button" className="ceo-icon-btn ceo-menu-btn" aria-label="Open menu" onClick={() => setNavOpen(true)}><MenuIcon /></button>
              <button type="button" className="ceo-view" onClick={() => setViewOpen(true)}><CalendarIcon /><b>{period.label}</b><span>vs the {period.days === 1 ? "day" : `${period.days} days`} before</span></button>
            </div>
            <div className="ceo-scroll">
              {problem ? (
                <div className="ceo-empty mk-problem"><p>{problem}</p>{who && <button type="button" className="ceo-btn is-primary" onClick={() => { setProblem(""); load(); }}>Try again</button>}</div>
              ) : m && <Page m={m} ctx={ctx} />}
            </div>
            <div className="ceo-tabbar">
              {items.map((i) => <button key={i.id} type="button" aria-current={page === i.id ? "page" : undefined} onClick={() => go(i.id)}><Icon name={i.icon} />{i.label}</button>)}
              <button type="button" onClick={() => setNavOpen(true)}><MenuIcon />More</button>
            </div>
          </main>

          {viewOpen && (
            <Drawer
              title="Date Range" sub="Every page follows these dates" onClose={() => setViewOpen(false)}
              footer={(
                <>
                  <button type="button" className="ceo-btn" onClick={() => setSel(START)}>Reset</button>
                  <button type="button" className="ceo-btn is-primary" onClick={() => setViewOpen(false)}>Done</button>
                </>
              )}
            >
              <FilterGroup label="Show">
                <Chips options={PM_PERIODS} value={sel.key} onChange={(v) => pick(v === "custom" ? { key: "custom", from: dayKey(period.start), to } : { key: v || sel.key })} />
              </FilterGroup>
              {sel.key === "custom" && <FilterGroup label="Pick the first and last day"><DateRange from={sel.from} to={sel.to} onChange={(a, b) => pick({ from: a, to: b })} /></FilterGroup>}
              <p className="pm-period-note">Showing <b>{period.dates}</b>.</p>
            </Drawer>
          )}
          {top && (
            <Drawer wide title={top.title} sub={top.sub} onClose={() => setStack([])} onBack={stack.length > 1 ? () => setStack((s) => s.slice(0, -1)) : undefined}>
              <ListDetail key={stack.length} list={top} open={open} />
            </Drawer>
          )}
        </div>
      </OpenContext.Provider>
    </InfoContext.Provider>
  );
}
