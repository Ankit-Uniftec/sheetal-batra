import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { birthdayList, fetchBirthdays } from "../../utils/birthdays";
import { fetchProfileNames, savedPopup, withNewDetails } from "../../utils/clientName";
import { usePopup } from "../../components/Popup";
import useTabParam from "../../hooks/useTabParam";
import NotificationBell from "../../components/NotificationBell";
import LogoLoader from "../../components/LogoLoader";
import Logo from "../../images/logo.png";
import DeliveryPaymentModal from "../../components/DeliveryPaymentModal";
import UpdatePaymentModal from "../../components/UpdatePaymentModal";
import { canUpdatePayment, recordPayment, paymentRecordedPopup } from "../../utils/recordPayment";
import { canMarkDelivered, isDirectDelivery, markOrderDelivered, confirmDelivery } from "../../utils/deliverOrder";
import { startOrderMode, clearOrderMode } from "../../utils/orderMode";
import { resumeDraft } from "../../utils/orderDraft";
import { releaseAllHeld } from "../../utils/stockPieces";
import { storeByName } from "../../utils/stores";
import { CalendarIcon, Chips, DateRange, Drawer, FilterGroup, GlobalSearch, Icon, MenuIcon, PageHead, num } from "../CeoDashboard/CeoUi";
import { DEFAULT_PERIOD, PM_PERIODS, pmPeriod } from "../ProductionManager/pmPeriod";
import WalkInTab from "../WalkInTab";
import ExhibitionPanel from "../../components/ExhibitionPanel";
import ProductionHeadVendors from "../../components/ProductionHeadVendors";
import "../../components/ProductionHeadVendors.css";
import "../CeoDashboard/CeoMakeover.css";
import "../GMDashboard/GmMakeover.css";
import "../ProductionManager/PmMakeover.css";
import "./SaMakeover.css";
import { buildClients, dayKey, displayable, isCancelled, isOwn, plural } from "./saModel";
import { OrdersList } from "./SaCommon";
import OrderDrawer from "./SaOrderDrawer";
import ClientDrawer from "./SaClientDrawer";
import TodayPage from "./SaToday";
import OrdersPage from "./SaOrders";
import ClientsPage from "./SaClients";
import DraftsPage from "./SaDrafts";
import CalendarPage from "./SaCalendar";
import OutstandingPage from "./SaOutstanding";
import StockPage from "./SaStock";

// ============================================================
// Sales Associate dashboard (Release 39). Everything the old dashboard did,
// rebuilt in the building blocks of the PM / GM / CEO dashboards. The old
// layout stays at /AssociateDashboard/classic, linked from the menu.
// ============================================================

const ORDER_COLUMNS = [
  "id", "order_no", "created_at", "delivery_date", "delivered_at", "status", "salesperson", "salesperson_email",
  "net_total", "grand_total_after_discount", "grand_total", "advance_payment", "total_paid", "remaining_payment",
  "payment_mode", "is_split_payment", "total_quantity", "is_stock_order", "is_alteration", "alteration_location",
  "is_rework", "warehouse_stage", "user_id", "delivery_name", "delivery_email", "delivery_phone", "delivery_address",
  "delivery_city", "delivery_state", "delivery_pincode", "mode_of_delivery", "items", "attachments",
  "cancellation_reason", "exchange_reason", "customer_url", "warehouse_urls", "vendor_id", "is_b2b",
  "salesperson_store", "is_comms", "refund_status",
].join(", ");

const PERIOD_KEY = "sb-sa-period";
const readPeriod = () => {
  try { const v = JSON.parse(sessionStorage.getItem(PERIOD_KEY) || "null"); if (v && v.key) return v; } catch { /* nothing saved */ }
  return { key: "month", from: "", to: "" };
};
const SA_PERIODS = PM_PERIODS;

export default function SaDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showPopup, PopupComponent } = usePopup();

  const [loading, setLoading] = useState(true);
  const [sp, setSp] = useState(null);
  const [orders, setOrders] = useState([]);
  const [drafts, setDrafts] = useState([]); // orders started and not placed, newest first
  const [draftBusy, setDraftBusy] = useState("");
  const [monthlyTarget, setMonthlyTarget] = useState(null);
  const [syncedAt, setSyncedAt] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useTabParam("today");
  const [navOpen, setNavOpen] = useState(false);
  const [stack, setStack] = useState([]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [periodSel, setPeriodSel] = useState(readPeriod);
  const period = useMemo(() => pmPeriod(periodSel.key, periodSel.from, periodSel.to), [periodSel]);
  const pickPeriod = (next) => {
    const v = { ...periodSel, ...next };
    setPeriodSel(v);
    try { sessionStorage.setItem(PERIOD_KEY, JSON.stringify(v)); } catch { /* storage blocked */ }
  };

  // Payment / delivery windows and the re-check of the SA's password.
  const [payOrder, setPayOrder] = useState(null);
  const [deliverOrder, setDeliverOrder] = useState(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [pwShow, setPwShow] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);

  const email = String(sp?.email || "").toLowerCase();
  const services = sp?.role === "sa_services";
  // Staff rows still say "Delhi Store"; show the current store name.
  const storeName = storeByName(sp?.store_name)?.label || sp?.store_name || "";
  const isExhibition = /exhib/i.test(sp?.store_name || "") || /exhib/i.test(sp?.designation || "");
  const isPvtHead = String(sp?.designation || "").trim().toLowerCase() === "private sa";

  // Back on the dashboard = the order in progress was left: release held pieces.
  useEffect(() => { releaseAllHeld(); }, []);

  // Every page opens at its top, not where the last one was left.
  const scrollRef = useRef(null);
  useEffect(() => { scrollRef.current?.scrollTo(0, 0); }, [activeTab]);

  // ------------------------------------------------------------ data
  const loadOrders = useCallback(async (me) => {
    const { data, error } = await fetchAllRows("orders", (q) => {
      let x = q.select(ORDER_COLUMNS).order("created_at", { ascending: false });
      if (me.role !== "sa_services") x = x.eq("salesperson_email", String(me.email).toLowerCase());
      return x;
    });
    if (error) throw error;
    return data || [];
  }, []);

  const loadDrafts = useCallback(async (me) => {
    const { data: rows, error } = await supabase.from("draft_orders").select("id, customer_id, draft_name, form_data, created_at, updated_at")
      .eq("salesperson_email", String(me.email).toLowerCase()).order("updated_at", { ascending: false });
    if (error) console.warn("Drafts not loaded:", error.message);
    const ids = [...new Set((rows || []).map((d) => d.customer_id).filter(Boolean))];
    if (!ids.length) return [];
    const { data: profs } = await supabase.from("profiles").select("id, full_name, phone, email").in("id", ids);
    const byId = Object.fromEntries((profs || []).map((p) => [p.id, p]));
    return rows.map((d) => ({ ...d, client: byId[d.customer_id] || null }));
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user?.email) { navigate("/login", { replace: true }); return; }
      const { data: me } = await supabase.from("salesperson").select("*").eq("email", user.email.toLowerCase()).single();
      if (off) return;
      if (!me || (me.role !== "salesperson" && me.role !== "sa_services")) {
        await supabase.auth.signOut();
        navigate("/login", { replace: true });
        return;
      }
      setSp(me);
      if ((/exhib/i.test(me.store_name || "") || /exhib/i.test(me.designation || "")) && activeTab === "today") setActiveTab("exhibitions");
      const now = new Date(); const y = now.getFullYear(); const m = now.getMonth() + 1;
      const target = supabase.from("sa_monthly_targets").select("target_amount, year, month")
        .eq("salesperson_email", user.email.toLowerCase())
        .or(`year.lt.${y},and(year.eq.${y},month.lte.${m})`)
        .order("year", { ascending: false }).order("month", { ascending: false }).limit(1);
      try {
        const [list, draftRows, t] = await Promise.all([loadOrders(me), loadDrafts(me), target]);
        if (off) return;
        setOrders(list);
        setDrafts(draftRows);
        setMonthlyTarget(Number(t.data?.[0]?.target_amount) || null);
        setSyncedAt(new Date());
      } catch (err) {
        console.error("SA dashboard data failed:", err);
        showPopup({ title: "Data Not Loaded", message: "Your orders could not be loaded. Please refresh the page.", type: "error", confirmText: "Ok" });
      } finally {
        if (!off) setLoading(false);
      }
    })();
    return () => { off = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Coming back from an order (or after logging out) the SA confirms their password.
  useEffect(() => {
    const ask = location.state?.fromBuyerVerification
      || sessionStorage.getItem("fromBuyerVerification") === "true"
      || sessionStorage.getItem("requirePasswordVerificationOnDashboard") === "true"
      || sessionStorage.getItem("requirePasswordVerificationOnReturn") === "true";
    if (!ask) return;
    setPwOpen(true);
    // Stays set until the right password is entered: a refresh must not open the dashboard.
    sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");
  }, [location.state, location.key]);

  const refresh = async () => {
    if (!sp) return;
    setRefreshing(true);
    try {
      const [list, draftRows] = await Promise.all([loadOrders(sp), loadDrafts(sp)]);
      setOrders(list); setDrafts(draftRows); setSyncedAt(new Date());
    } catch {
      showPopup({ title: "Not Updated", message: "The data could not be updated. Please try again.", type: "error", confirmText: "Ok" });
    } finally { setRefreshing(false); }
  };

  // ------------------------------------------------------------ derived
  const shown = useMemo(() => orders.filter((o) => !(o.is_alteration && o.alteration_location !== "In-Store")), [orders]);
  const mine = useMemo(() => displayable(orders, { email, services }), [orders, email, services]);
  // Where a name was changed, an order may carry another name than the client's profile.
  const [renamed, setRenamed] = useState({});
  useEffect(() => { fetchProfileNames().then(setRenamed).catch(() => { /* the order's name shows */ }); }, [syncedAt]);
  const onProfileSaved = (id, r) => {
    setRenamed((all) => ({ ...all, [id]: r.name }));
    setDobs((all) => ({ ...all, [id]: r.dob }));
    setOrders((prev) => withNewDetails(prev, r));
    showPopup(savedPopup(r));
  };
  const onOrderRenamed = (o, r) => {
    // The client keeps their name, whatever this order now says.
    if (clientsById[o.user_id]) setRenamed((all) => ({ ...all, [o.user_id]: clientsById[o.user_id].name }));
    setOrders((prev) => withNewDetails(prev, r));
    showPopup({ title: "Name Changed", message: `Order ${o.order_no} is now under ${r.name}. Its PDFs will show the new name.`, type: "success", confirmText: "Ok" });
  };
  const clients = useMemo(() => {
    const people = [...new Map(drafts.filter((d) => d.client).map((d) => [d.client.id, d.client])).values()];
    return buildClients(orders.filter((o) => !services || isOwn(o, email)), people)
      .map((c) => (renamed[c.user_id] ? { ...c, name: renamed[c.user_id] } : c));
  }, [orders, drafts, services, email, renamed]);
  // Dates of birth are read after the page is up, so they never slow it down.
  const [dobs, setDobs] = useState({});
  useEffect(() => {
    let off = false;
    if (clients.length) fetchBirthdays(clients.map((c) => c.user_id)).then((d) => { if (!off) setDobs(d); }).catch(() => { /* no badges */ });
    return () => { off = true; };
  }, [clients]);
  const birthdays = useMemo(() => birthdayList(clients, dobs, { isCancelled }), [clients, dobs]);
  const ordersById = useMemo(() => Object.fromEntries(orders.map((o) => [o.id, o])), [orders]);
  const clientsById = useMemo(() => Object.fromEntries(clients.map((c) => [c.user_id, c])), [clients]);
  const salesTarget = monthlyTarget > 0 ? monthlyTarget : Number(sp?.sales_target) > 0 ? Number(sp.sales_target) : 800000;

  // ------------------------------------------------------------ panels
  const open = useCallback((layer) => setStack((s) => [...s, layer]), []);
  const openOrder = useCallback((o) => open({ type: "order", id: o.id }), [open]);
  const openOrders = useCallback(({ title, sub, orders: list }) => open({ type: "orders", title, sub, ids: list.map((o) => o.id) }), [open]);
  const openClient = useCallback((c) => open({ type: "client", id: c.user_id }), [open]);
  const go = useCallback((id) => { setActiveTab(id); setNavOpen(false); setStack([]); }, [setActiveTab]);
  const top = stack[stack.length - 1];
  const back = stack.length > 1 ? () => setStack((s) => s.slice(0, -1)) : undefined;
  const closeAll = () => setStack([]);
  const patch = (fresh) => setOrders((prev) => prev.map((o) => (o.id === fresh.id ? { ...o, ...fresh } : o)));

  // ------------------------------------------------------------ actions
  const saPayload = () => ({
    name: sp?.saleperson, email: String(sp?.email || "").toLowerCase(), phone: sp?.phone,
    store: sp?.store_name, designation: sp?.designation || "", role: sp?.role,
  });
  const parkSession = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) sessionStorage.setItem("associateSession", JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, user: { email: session.user?.email } }));
    sessionStorage.setItem("returnToAssociate", "true");
    sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");
    sessionStorage.setItem("currentSalesperson", JSON.stringify(saPayload()));
  };
  const startOrder = async () => {
    if (!sp) { showPopup({ title: "Access Denied", message: "Salesperson data not found. Please log in again.", type: "error", confirmText: "Ok" }); return; }
    await parkSession();
    startOrderMode("client");
    navigate("/buyerVerification", { state: { fromAssociate: true } });
  };
  const startStockOrder = async () => {
    if (!sp) { showPopup({ title: "Access Denied", message: "Salesperson data not found. Please log in again.", type: "error", confirmText: "Ok" }); return; }
    const { data: perm } = await supabase.from("salesperson").select("can_place_stock_orders").eq("email", email).single();
    if (!perm?.can_place_stock_orders) {
      clearOrderMode();
      showPopup({ title: "Not Allowed", message: "You do not have permission to place stock orders.", type: "error", confirmText: "Ok" });
      return;
    }
    await parkSession();
    startOrderMode("stock");
    navigate("/product", { state: { fromAssociate: true, isStockOrder: true } });
  };
  const continueDraft = async (d) => {
    setDraftBusy(`${d.id}-open`);
    try {
      sessionStorage.setItem("currentSalesperson", JSON.stringify(saPayload()));
      await resumeDraft({ draftId: d.id, phone: d.client?.phone, navigate });
    } catch (e) {
      setDraftBusy("");
      showPopup({ title: "Draft Not Opened", message: e?.message || "Please try again.", type: "error", confirmText: "Ok" });
    }
  };
  const removeDraft = (d) => showPopup({
    title: "Remove this draft?", message: `The draft for ${d.client?.full_name || d.client?.phone || "this client"} will be deleted. This cannot be undone.`,
    type: "confirm", confirmText: "Remove", cancelText: "Keep it",
    onConfirm: async () => {
      setDraftBusy(`${d.id}-del`);
      const { error } = await supabase.from("draft_orders").delete().eq("id", d.id);
      setDraftBusy("");
      if (error) showPopup({ title: "Not Removed", message: "The draft could not be removed. Please try again.", type: "error", confirmText: "Ok" });
      else setDrafts((prev) => prev.filter((x) => x.id !== d.id));
    },
  });
  /** The order page, with everything that can be done to the order. */
  const viewFull = (o, extra = {}) => {
    sessionStorage.setItem("currentSalesperson", JSON.stringify(saPayload()));
    navigate(`/order/${o.id}`, {
      state: {
        customer: { user_id: o.user_id, name: o.delivery_name, email: o.delivery_email, phone: o.delivery_phone },
        fromAssociate: true, actions: true, readOnly: services && !isOwn(o, email), saEmail: email, isServices: services, ...extra,
      },
    });
  };
  const viewClientHistory = (c) => {
    sessionStorage.setItem("currentSalesperson", JSON.stringify(saPayload()));
    navigate("/orderHistory", { state: { customer: { user_id: c.user_id, name: c.name, email: c.email, phone: c.phone }, fromAssociate: true, saEmail: email, isServices: services } });
  };
  const withBusy = async (key, fn) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };
  const customerPdf = (o) => withBusy(`${o.id}-cpdf`, async () => {
    try { const { downloadCustomerPdf } = await import("../../utils/pdfLazy"); await downloadCustomerPdf(o); }
    catch (e) { console.error(e); showPopup({ title: "PDF Not Ready", message: "The customer PDF could not be opened. Please try again.", type: "error", confirmText: "Ok" }); }
  });
  const warehousePdf = (o) => withBusy(`${o.id}-wpdf`, async () => {
    try { const { downloadWarehousePdf } = await import("../../utils/pdfLazy"); await downloadWarehousePdf(o, null, true); }
    catch (e) { console.error(e); showPopup({ title: "PDF Not Ready", message: "The warehouse PDF could not be opened. Please try again.", type: "error", confirmText: "Ok" }); }
  });
  const attachments = (o) => withBusy(`${o.id}-att`, async () => {
    try {
      for (const [i, url] of (o.attachments || []).entries()) {
        const res = await fetch(url);
        const blob = await res.blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${o.order_no}_${decodeURIComponent(String(url).split("/").pop().split("?")[0]) || `file_${i + 1}`}`;
        document.body.appendChild(a); a.click(); a.remove();
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch (e) { console.error(e); showPopup({ title: "Download Failed", message: "The attachments could not be downloaded.", type: "error", confirmText: "Ok" }); }
  });
  const markDelivered = (o) => {
    if (isDirectDelivery(o)) {
      showPopup({
        title: "Mark as Delivered?", message: `Mark ${o.order_no} as delivered?`, type: "confirm", confirmText: "Mark Delivered", cancelText: "Cancel",
        onConfirm: () => withBusy(`${o.id}-del`, async () => {
          try { patch({ id: o.id, ...(await markOrderDelivered(o)) }); showPopup({ title: "Delivered", message: `${o.order_no} is marked as delivered.`, type: "success", confirmText: "Ok" }); }
          catch (e) { showPopup({ title: "Not Saved", message: e?.message || "Could not mark the order delivered.", type: "error", confirmText: "Ok" }); }
        }),
      });
      return;
    }
    setDeliverOrder(o);
  };
  const confirmDeliver = async (delivery) => {
    if (!deliverOrder) return;
    setSaving(true);
    try {
      const r = await confirmDelivery(deliverOrder, delivery, email);
      patch({ id: deliverOrder.id, ...r.patch });
      setDeliverOrder(null);
      showPopup({ title: r.title, message: r.message, type: "success", confirmText: "Ok" });
    } catch (e) {
      showPopup({ title: "Not Saved", message: e?.message || "Could not record the delivery.", type: "error", confirmText: "Ok" });
    } finally { setSaving(false); }
  };
  const confirmPay = async (payment) => {
    if (!payOrder) return;
    setSaving(true);
    try {
      const r = await recordPayment(payOrder, payment, email);
      if (r.fresh) patch({ id: payOrder.id, ...r.fresh });
      setPayOrder(null);
      showPopup(paymentRecordedPopup(r));
    } catch (e) {
      showPopup({ title: "Payment Not Saved", message: e?.message || "The payment could not be recorded.", type: "error", confirmText: "Ok" });
    } finally { setSaving(false); }
  };
  const handleLogout = async () => {
    await supabase.auth.signOut();
    sessionStorage.setItem("requirePasswordVerificationOnDashboard", "true");
    clearOrderMode();
    navigate("/login");
  };
  const verifyPassword = async () => {
    if (!pw) return;
    setPwBusy(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const { error } = await supabase.auth.signInWithPassword({ email: user?.email || email, password: pw });
      if (error) { showPopup({ title: "Incorrect Password", message: "Please check the password and try again.", type: "error", confirmText: "Ok" }); return; }
      ["fromBuyerVerification", "requirePasswordVerificationOnDashboard", "requirePasswordVerificationOnReturn"].forEach((k) => sessionStorage.removeItem(k));
      if (location.state?.fromBuyerVerification) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
      setPwOpen(false); setPw("");
    } finally { setPwBusy(false); }
  };

  const ctx = {
    sp, email, services, storeName, orders, shown, mine, clients, drafts, period, salesTarget, ordersById, clientsById, dobs, birthdays,
    openOrder, openOrders, openClient, onProfileSaved, onOrderRenamed, go, startOrder, showPopup,
    actions: {
      draftBusy, continueDraft, removeDraft, busy, customerPdf, warehousePdf, attachments, markDelivered, viewFull, viewClientHistory,
      pay: (o) => setPayOrder(o),
      canPay: (o) => (isOwn(o, email) || services) && canUpdatePayment(o),
      canDeliver: (o) => (isOwn(o, email) || services) && canMarkDelivered(o),
    },
  };

  // ------------------------------------------------------------ navigation
  const NAV = [
    {
      group: "Sell",
      items: [
        !isExhibition && { id: "today", label: "Today", icon: "overview" },
        { id: "orders", label: "Orders", icon: "orders" },
        { id: "drafts", label: "Drafts", icon: "edit", count: drafts.length },
        { id: "clients", label: "Clients", icon: "products" },
        { id: "walkin", label: "Walk-ins", icon: "receive" },
        isExhibition && { id: "exhibitions", label: "Exhibitions", icon: "pin" },
      ].filter(Boolean),
    },
    { group: "Money", items: [{ id: "outstanding", label: "Outstanding", icon: "inr" }] },
    { group: "Plan", items: [{ id: "calendar", label: "Calendar", icon: "calendar" }] },
    {
      group: "Stock",
      items: [
        { id: "inventory", label: "Inventory", icon: "stock" },
        isPvtHead && { id: "vendors", label: "Vendors", icon: "transfer" },
      ].filter(Boolean),
    },
  ];
  const pages = NAV.flatMap((g) => g.items);
  const searchIndex = useMemo(() => clients.map((c) => ({
    key: `c${c.user_id}`, kind: "Client", label: c.name || c.phone || "Client", meta: [c.phone, plural(c.orders.length, "order")].filter(Boolean).join(" · "),
    text: `${c.name} ${c.phone}`, go: () => openClient(c),
  })).concat(orders.map((o) => ({
    key: `p${o.id}`, kind: "Product", label: (o.items || []).map((i) => i.product_name).filter(Boolean).join(", ") || o.order_no, meta: `${o.order_no} · ${o.delivery_name || ""}`,
    text: (o.items || []).map((i) => i.product_name).join(" "), go: () => openOrder(o),
  }))), [clients, orders, openClient, openOrder]);
  const name = sp?.saleperson || "";
  const initials = (name || "SA").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  const showPeriod = ["today"].includes(activeTab);

  return (
    <>
      {PopupComponent}
      <div className={`ceo gm pm sa${navOpen ? " is-nav-open" : ""}`}>
        {loading && (
          <div className="ceo-welcome" role="status">
            <LogoLoader />
            <p className="ceo-welcome-state">Getting your day ready</p>
          </div>
        )}

        <button type="button" className="ceo-nav-veil" aria-label="Close menu" onClick={() => setNavOpen(false)} />
        <nav className="ceo-nav" aria-label="Sales dashboard">
          <button type="button" className="ceo-logo" onClick={() => go(isExhibition ? "exhibitions" : "today")} aria-label="Home"><img src={Logo} alt="Sheetal Batra" /></button>
          {!isExhibition && (
            <div className="sa-nav-cta">
              <button type="button" className="ceo-btn is-primary" onClick={startOrder}><Icon name="plus" />New Order</button>
              {sp?.can_place_stock_orders && <button type="button" className="ceo-btn" onClick={startStockOrder}><Icon name="stock" />Stock Order</button>}
            </div>
          )}
          {NAV.map((g) => (
            <div className="ceo-nav-group" key={g.group}>
              <span className="ceo-label ceo-nav-title">{g.group}</span>
              {g.items.map((item) => (
                <button key={item.id} type="button" className="ceo-nav-item" aria-current={activeTab === item.id ? "page" : undefined} onClick={() => go(item.id)}>
                  {item.icon === "calendar" ? <CalendarIcon /> : <Icon name={item.icon} />}{item.label}{item.count > 0 && <span className="sa-nav-n">{item.count}</span>}
                </button>
              ))}
            </div>
          ))}
          <div className="ceo-nav-group">
            <button type="button" className="ceo-nav-item" onClick={() => navigate("/AssociateDashboard/classic")}><Icon name="movements" />Old Sales dashboard</button>
          </div>
          <div className="ceo-nav-foot">
            <button type="button" className="ceo-who pm-who" onClick={() => { setNavOpen(false); setProfileOpen(true); }} title="Your profile">
              <span className="ceo-avatar">{initials}</span>
              <span><b title={name}>{name || sp?.email}</b><small>{[storeName, sp?.designation].filter(Boolean).join(" · ") || "Sales Associate"}</small></span>
            </button>
            <div className="ceo-foot-actions">
              <button type="button" className="ceo-btn" onClick={refresh} disabled={refreshing}><Icon name="refresh" />{refreshing ? "Updating" : "Refresh"}</button>
              <button type="button" className="ceo-btn" onClick={handleLogout}><Icon name="logout" />Log out</button>
            </div>
          </div>
        </nav>

        <main className="ceo-main">
          <div className="ceo-top">
            <button type="button" className="ceo-icon-btn ceo-menu-btn" aria-label="Open menu" onClick={() => setNavOpen(true)}><MenuIcon /></button>
            <GlobalSearch
              pages={pages} orders={orders} products={[]} clients={[]} extra={searchIndex}
              placeholder="Search orders, clients, phone numbers or products"
              onPage={go} onOrder={openOrder} onClient={() => {}} onDesign={() => {}}
            />
            {showPeriod && (
              <button type="button" className="ceo-view" onClick={() => setPeriodOpen(true)}>
                <CalendarIcon /><b>{period.label}</b><span>Date range</span>
              </button>
            )}
            <div className="ceo-top-end">
              {!isExhibition && activeTab !== "today" && <button type="button" className="ceo-btn is-primary sa-top-new" onClick={startOrder}><Icon name="plus" /><span>New Order</span></button>}
              <NotificationBell userEmail={sp?.email} look="soft" onOrderClick={(id) => { const o = ordersById[id]; if (o) openOrder(o); }} />
            </div>
          </div>

          <div className="ceo-scroll" ref={scrollRef}>
            {!loading && (
              <>
                {activeTab === "today" && !isExhibition && <TodayPage ctx={ctx} openPeriod={() => setPeriodOpen(true)} />}
                {activeTab === "orders" && <OrdersPage ctx={ctx} />}
                {activeTab === "drafts" && <DraftsPage ctx={ctx} />}
                {activeTab === "clients" && <ClientsPage ctx={ctx} />}
                {activeTab === "calendar" && <CalendarPage ctx={ctx} />}
                {activeTab === "outstanding" && <OutstandingPage ctx={ctx} />}
                {activeTab === "walkin" && (
                  <div className="ceo-page">
                    <PageHead title="Walk-ins" desc="Clients who visited the store, and what they were looking for." />
                    <div className="pm-classic sa-embed"><WalkInTab saEmail={sp?.email} showPopup={showPopup} /></div>
                  </div>
                )}
                {(activeTab === "inventory" || activeTab === "stock") && <StockPage ctx={ctx} />}
                {activeTab === "exhibitions" && isExhibition && (
                  <div className="ceo-page">
                    <PageHead title="Exhibitions" desc="Exhibition orders and approvals." />
                    <div className="pm-classic sa-embed"><ExhibitionPanel currentUserEmail={sp?.email} /></div>
                  </div>
                )}
                {activeTab === "vendors" && isPvtHead && (
                  <div className="ceo-page">
                    <PageHead title="Vendors" desc="Private orders made with outside vendors." />
                    <div className="pm-classic sa-embed"><ProductionHeadVendors currentUserEmail={sp?.email} /></div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="ceo-tabbar">
            {[["today", "Today", "overview"], ["orders", "Orders", "orders"], ["clients", "Clients", "products"], ["outstanding", "Money", "inr"]].map(([id, label, icon]) => (
              <button key={id} type="button" aria-current={activeTab === id ? "page" : undefined} onClick={() => go(id)}><Icon name={icon} />{label}</button>
            ))}
            <button type="button" onClick={() => setNavOpen(true)}><MenuIcon />More</button>
          </div>
        </main>

        {top && top.type === "orders" && (
          <Drawer wide title={top.title} sub={top.sub} onClose={closeAll} onBack={back}>
            <OrdersList key={`${stack.length}${top.title}`} ctx={ctx} title={top.title} orders={top.ids.map((id) => ordersById[id]).filter(Boolean)} />
          </Drawer>
        )}
        {top && top.type === "order" && ordersById[top.id] && (
          <OrderDrawer order={ordersById[top.id]} ctx={ctx} onClose={closeAll} onBack={back} />
        )}
        {top && top.type === "client" && clientsById[top.id] && (
          <ClientDrawer client={clientsById[top.id]} ctx={ctx} onClose={closeAll} onBack={back} />
        )}

        {periodOpen && (
          <Drawer
            title="Date Range" sub="The figures on Today show this range" onClose={() => setPeriodOpen(false)}
            footer={(
              <>
                <button type="button" className="ceo-btn" onClick={() => pickPeriod({ key: "month", from: "", to: "" })}>Reset</button>
                <button type="button" className="ceo-btn is-primary" onClick={() => setPeriodOpen(false)}>Done</button>
              </>
            )}
          >
            <FilterGroup label="Show">
              <Chips
                options={SA_PERIODS}
                value={periodSel.key}
                onChange={(v) => (v === "custom" ? pickPeriod({ key: "custom", from: dayKey(period.start), to: dayKey(new Date(period.end.getTime() - 1)) }) : pickPeriod({ key: v || DEFAULT_PERIOD }))}
              />
            </FilterGroup>
            {periodSel.key === "custom" && (
              <FilterGroup label="Pick the first and last day">
                <DateRange from={periodSel.from} to={periodSel.to} onChange={(a, b) => pickPeriod({ from: a, to: b })} />
              </FilterGroup>
            )}
            <p className="pm-period-note">Showing <b>{period.dates}</b>{period.days > 1 ? ` (${num(period.days)} days)` : ""}.</p>
          </Drawer>
        )}
        {profileOpen && (
          <Drawer title="Your Profile" sub="Your account in the store system" onClose={() => setProfileOpen(false)}>
            <div className="pm-od-details">
              {[
                ["Name", sp?.saleperson], ["Email", sp?.email], ["Phone", sp?.personal_phone ? `+91 ${sp.personal_phone}` : sp?.phone],
                ["Store", storeName], ["Designation", sp?.designation], ["Joined", sp?.join_date ? new Date(sp.join_date).toLocaleDateString("en-IN") : ""],
                ["Data updated", syncedAt ? syncedAt.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : ""],
              ].filter(([, v]) => v).map(([k, v]) => <div key={k} className="pm-od-item"><span>{k}</span><b>{v}</b></div>)}
            </div>
            <div className="gm-actions"><button type="button" className="ceo-btn" onClick={handleLogout}><Icon name="logout" />Log out</button></div>
          </Drawer>
        )}

        {pwOpen && (
          <div className="sa-lock" role="dialog" aria-modal="true" aria-label="Confirm it's you">
            <form className="sa-lock-card" onSubmit={(e) => { e.preventDefault(); verifyPassword(); }}>
              <img src={Logo} alt="" className="sa-lock-logo" />
              <h2>Welcome back{name ? `, ${name.split(" ")[0]}` : ""}</h2>
              <p>Enter your password to continue. This keeps your dashboard safe after an order or when the tablet is shared.</p>
              <span className="sa-lock-field">
                <input type={pwShow ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Your password" autoFocus autoComplete="current-password" />
                <button type="button" onClick={() => setPwShow((v) => !v)}>{pwShow ? "Hide" : "Show"}</button>
              </span>
              <button type="submit" className="ceo-btn is-primary" disabled={!pw || pwBusy}>{pwBusy ? "Checking" : "Continue"}</button>
              <button type="button" className="sa-lock-out" onClick={handleLogout}>Not you? Log out</button>
            </form>
          </div>
        )}
      </div>

      {deliverOrder && (
        <DeliveryPaymentModal order={deliverOrder} saving={saving} onCancel={() => { if (!saving) setDeliverOrder(null); }} onConfirm={confirmDeliver} />
      )}
      {payOrder && (
        <UpdatePaymentModal order={payOrder} saving={saving} onCancel={() => { if (!saving) setPayOrder(null); }} onConfirm={confirmPay} />
      )}
    </>
  );
}
