import React, { useEffect, useRef, useState, useMemo } from "react";
import { supabase } from "../lib/supabaseClient";
import { isExchangeOrder } from "../utils/exchange";
import { getItemCategory } from "../utils/itemCategory";
import { useAuth } from "../context/AuthContext";
import { useNavigate, useLocation } from "react-router-dom";
import formatPhoneNumber from "../utils/formatPhoneNumber";
import formatDate from "../utils/formatDate";
import { usePopup } from "../components/Popup";
import { resumeDraft } from "../utils/orderDraft";
import useTabParam from "../hooks/useTabParam";
import useFilterParam, { useClearFilterParams } from "../hooks/useFilterParam";
import { usePeriodFilterParam } from "../components/PeriodFilter";
import Paginator from "../components/Paginator";
import { fetchClientTiers } from "../utils/clientTier";
import { summariseCustomer } from "../utils/customerInsights";
import TierBadge from "../components/TierBadge";
import { FlowTop, Section, Fact, lineTotal } from "./OrderForm/OrderFormUi";
import useOrderActions, { OrderButtons } from "./OrderView/useOrderActions";
import { inr, orderAmount, measurementGroups, Photo, Colour, StatusPill, Tag, Loading } from "./OrderView/OrderBits";
import "./OrderForm/orderForm.css";
import "./OrderView/orderView.css";

// ============================================================
// One client: their orders and profile. Opened from the SA, store manager and
// classic associate dashboards; a signed-in customer sees their own orders.
// What can be done to an order lives in OrderView/useOrderActions.
// ============================================================

// Status filter helpers — mirror getStatusText/getStatusClass normalization.
const STATUS_FILTER_LABELS = {
  active: "Active",
  delivered: "Delivered",
  cancelled: "Cancelled",
  revoked: "Revoked",
  exchange_return: "Exchange/Return",
  return_store_credit: "Return (Store Credit)",
  partial_return: "Partial Return",
  refund_requested: "Refund Requested",
};

const normalizeOrderStatus = (status) => {
  const s = status?.toLowerCase();
  return STATUS_FILTER_LABELS[s] ? s : "active";
};

export default function OrderHistory() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Who we are viewing must survive a tab switch. The tab lives in the URL
  // (useTabParam → setSearchParams), and setSearchParams pushes a new history
  // entry WITHOUT carrying location.state forward — so one click on "Profile"
  // dropped location.state.customer, the fetch fell through to the "logged-in
  // user" branch, and the page silently showed the SA's OWN orders/profile
  // instead of the client's. Mirror the customer into sessionStorage on arrival
  // (same durability trick already used for the SA flags below) and read
  // through it, so every tab/back navigation keeps the same client.
  const customerFromState = useMemo(() => {
    if (location.state?.customer) return location.state.customer;
    try {
      return JSON.parse(sessionStorage.getItem("oh_customer") || "null");
    } catch {
      return null;
    }
  }, [location.state?.customer]);

  const fromAssociate = location.state?.fromAssociate
    ?? (sessionStorage.getItem("oh_fromAssociate") === "true");

  // Persist SA flags in sessionStorage so they survive back-navigation
  const readOnly = (location.state?.readOnly ?? JSON.parse(sessionStorage.getItem("oh_readOnly") || "false"));
  const saEmail = (location.state?.saEmail ?? sessionStorage.getItem("oh_saEmail")) || null;
  const isServicesSA = (location.state?.isServices ?? JSON.parse(sessionStorage.getItem("oh_isServices") || "false"));

  useEffect(() => {
    if (location.state?.customer) {
      sessionStorage.setItem("oh_customer", JSON.stringify(location.state.customer));
      sessionStorage.setItem("oh_fromAssociate", JSON.stringify(!!location.state.fromAssociate));
    }
    if (location.state?.saEmail !== undefined) {
      sessionStorage.setItem("oh_saEmail", location.state.saEmail || "");
      sessionStorage.setItem("oh_readOnly", JSON.stringify(location.state.readOnly || false));
      sessionStorage.setItem("oh_isServices", JSON.stringify(location.state.isServices || false));
    }
  }, [location.state]);

  const [orders, setOrders] = useState([]);
  const [profile, setProfile] = useState(null);
  const [measurementsHistory, setMeasurementsHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useTabParam("orders");
  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const ordersPerPage = 5;

  // Opened from an Outstanding line: bring that order's card into view.
  const highlightOrderId = location.state?.highlightOrderId || null;
  // Draft orders state
  const [draftOrders, setDraftOrders] = useState([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [deletingDraft, setDeletingDraft] = useState(null);
  const [continuingDraft, setContinuingDraft] = useState(null);

  // Search + filter state lives in the URL so opening an order and pressing
  // Back returns to the same filtered list instead of a reset one.
  const [searchQuery, setSearchQuery] = useFilterParam("q");

  const [statusFilter, setStatusFilter] = useFilterParam("status");
  // Order-date scope — URL-persisted PeriodFilter (legacy ?from/?to links
  // still apply as a custom range).
  const {
    control: periodControl, timeline: periodTimeline,
    inPeriod, range: periodRange,
  } = usePeriodFilterParam("all", { variant: "select", label: "Order date:" });
  // One navigation for Clear, or the setters clobber each other (see the hook).
  const clearListFilters = useClearFilterParams(["status", "period", "from", "to"]);

  // Popup hook
  const { showPopup, PopupComponent } = usePopup();

  // Reset to page 1 when search or filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter, periodRange]);

  // Customer info
  const customerName = customerFromState?.name || profile?.full_name || "Customer";
  const customerEmail = customerFromState?.email || profile?.email || "";
  const customerPhone = customerFromState?.phone || profile?.phone || "";

  // Collectors Circle tier of the client whose orders these are (staff view).
  const [clientTier, setClientTier] = useState(null);
  const tierClientId = fromAssociate ? customerFromState?.user_id : null;
  useEffect(() => {
    let off = false;
    if (!tierClientId) { setClientTier(null); return undefined; }
    fetchClientTiers([tierClientId]).then((m) => { if (!off) setClientTier(m[tierClientId] || null); });
    return () => { off = true; };
  }, [tierClientId]);

  // Filter orders by search query
  const filteredOrders = useMemo(() => {
    // First, filter by alteration location
    // Show regular orders + In-Store alterations only (not Warehouse alterations)
    const baseOrders = orders.filter((order) => {
      if (order.is_alteration) {
        return order.alteration_location === "In-Store";
      }
      return true;
    });

    // Status + created_at date-range filters
    const filteredByControls = baseOrders.filter((order) => {
      if (statusFilter && normalizeOrderStatus(order.status) !== statusFilter) return false;
      if (periodRange && !inPeriod(order.created_at)) return false;
      return true;
    });

    // Then apply search filter
    if (!searchQuery.trim()) return filteredByControls;

    const query = searchQuery.toLowerCase().trim();
    return filteredByControls.filter((order) => {
      const item = order.items?.[0] || {};
      return (
        order.order_no?.toLowerCase().includes(query) ||
        item.product_name?.toLowerCase().includes(query) ||
        item.sku_id?.toLowerCase().includes(query) ||
        order.status?.toLowerCase().includes(query) ||
        order.delivery_address?.toLowerCase().includes(query) ||
        order.salesperson?.toLowerCase().includes(query)
      );
    });
  }, [orders, searchQuery, statusFilter, periodRange, inPeriod]);

  // Distinct normalized statuses present in the data (for the filter dropdown)
  const statusOptions = useMemo(() => {
    const present = new Set(orders.map((o) => normalizeOrderStatus(o.status)));
    return Object.keys(STATUS_FILTER_LABELS).filter((k) => present.has(k));
  }, [orders]);

  // Pagination - use filteredOrders instead of orders
  const totalPages = Math.ceil(filteredOrders.length / ordersPerPage);
  const startIndex = (currentPage - 1) * ordersPerPage;
  const currentOrders = filteredOrders.slice(startIndex, startIndex + ordersPerPage);

  // Once, when the list has loaded: go to the page holding the order, then scroll to it.
  const highlightDone = useRef(false);
  useEffect(() => {
    if (!highlightOrderId || highlightDone.current) return undefined;
    const index = filteredOrders.findIndex((o) => o.id === highlightOrderId);
    if (index < 0) return undefined;
    highlightDone.current = true;
    setCurrentPage(Math.floor(index / ordersPerPage) + 1);
    const timer = setTimeout(() => {
      document.querySelector(`[data-order-id="${highlightOrderId}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 300);
    return () => clearTimeout(timer);
  }, [highlightOrderId, filteredOrders, ordersPerPage]);
  // Load orders
  useEffect(() => {
    const fetchData = async () => {
      try {
        if (fromAssociate && customerFromState) {
          // Build orders query
          let query = supabase.from("orders").select("*");

          if (customerFromState.user_id) {
            query = query.eq("user_id", customerFromState.user_id);

            // ✅ Also fetch profile by user_id
            const { data: profileData } = await supabase
              .from("profiles")
              .select("*")
              .eq("id", customerFromState.user_id)
              .single();
            setProfile(profileData || null);

            // ✅ Fetch measurements history
            const { data: measurementsData } = await supabase
              .from("customer_measurements")
              .select("*, orders(order_no)")
              .eq("customer_id", customerFromState.user_id)
              .order("created_at", { ascending: false });
            setMeasurementsHistory(measurementsData || []);

          } else if (customerFromState.email) {
            query = query.eq("delivery_email", customerFromState.email);

            // ✅ Also fetch profile by email
            const { data: profileData } = await supabase
              .from("profiles")
              .select("*")
              .eq("email", customerFromState.email)
              .single();
            setProfile(profileData || null);

            // Measurements are keyed by customer_id, so resolve it from the
            // profile we just matched by email — otherwise this branch left
            // Measurements History permanently empty for email-only clients.
            if (profileData?.id) {
              const { data: measurementsData } = await supabase
                .from("customer_measurements")
                .select("*, orders(order_no)")
                .eq("customer_id", profileData.id)
                .order("created_at", { ascending: false });
              setMeasurementsHistory(measurementsData || []);
            } else {
              setMeasurementsHistory([]);
            }
          }

          const { data } = await query.order("created_at", { ascending: false });

          // Regular SA only sees their own orders, sa_services sees all
          if (saEmail && !isServicesSA) {
            setOrders((data || []).filter(o => o.salesperson_email?.toLowerCase() === saEmail.toLowerCase()));
          } else {
            setOrders(data || []);
          }

        } else {
          if (!user) { setLoading(false); return; }
          const [{ data: ordersData }, { data: profileData }, { data: measurementsData }] = await Promise.all([
            supabase.from("orders").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
            supabase.from("profiles").select("*").eq("id", user.id).single(),
            supabase.from("customer_measurements").select("*, orders(order_no)").eq("customer_id", user.id).order("created_at", { ascending: false }),
          ]);
          setOrders(ordersData || []);
          setProfile(profileData || null);
          setMeasurementsHistory(measurementsData || []);
        }
      } catch (err) {
        console.error("Error:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [user, fromAssociate, customerFromState]);

  useEffect(() => {
    const fetchDraftOrders = async () => {
      // When an SA is viewing a client, the drafts must be the CLIENT's — never
      // fall back to the logged-in SA's id, which would list the SA's own drafts
      // under the client's Profile tab. A client with no user_id simply has no
      // drafts to show.
      const customerId = fromAssociate && customerFromState
        ? customerFromState.user_id
        : user?.id;
      if (!customerId) { setDraftOrders([]); return; }

      setDraftsLoading(true);
      try {
        const { data, error } = await supabase
          .from("draft_orders")
          .select("*")
          .eq("customer_id", customerId)
          .order("created_at", { ascending: false });

        if (error) {
          console.error("Error fetching drafts:", error);
        } else {
          setDraftOrders(data || []);
        }
      } catch (err) {
        console.error("Draft fetch error:", err);
      } finally {
        setDraftsLoading(false);
      }
    };

    fetchDraftOrders();
  }, [user?.id, fromAssociate, customerFromState]);

  // Delete a draft order
  const handleDeleteDraft = async (draftId) => {
    showPopup({
      type: "confirm",
      title: "Remove this draft?",
      message: "The draft will be deleted. This cannot be undone.",
      confirmText: "Remove",
      cancelText: "Keep it",
      onConfirm: async () => {
        setDeletingDraft(draftId);
        try {
          const { error } = await supabase
            .from("draft_orders")
            .delete()
            .eq("id", draftId);

          if (error) throw error;

          setDraftOrders(prev => prev.filter(d => d.id !== draftId));
          showPopup({
            type: "success",
            title: "Draft Removed",
            message: "The draft order has been removed.",
            confirmText: "OK",
          });
        } catch (err) {
          console.error("Delete draft error:", err);
          showPopup({
            type: "error",
            title: "Error",
            message: "Failed to delete draft: " + err.message,
            confirmText: "OK",
          });
        } finally {
          setDeletingDraft(null);
        }
      },
    });
  };


  // Continue a draft order (with auto-signin)
  const handleContinueDraft = async (draft) => {
    setContinuingDraft(draft.id);

    try {
      // Get customer phone from profile
      const customerPhone = profile?.phone || customerFromState?.phone;

      if (!customerPhone) {
        showPopup({
          type: "error",
          title: "Phone Not Found",
          message: "Customer phone number not found. Cannot continue draft.",
          confirmText: "OK",
        });
        setContinuingDraft(null);
        return;
      }

      await resumeDraft({ draftId: draft.id, phone: customerPhone, navigate });
    } catch (err) {
      console.error("Continue draft error:", err);
      showPopup({
        type: "error",
        title: "Error",
        message: err.message,
        confirmText: "OK",
      });
    } finally {
      setContinuingDraft(null);
    }
  };


  const handleBack = () => {
    sessionStorage.removeItem("oh_saEmail");
    sessionStorage.removeItem("oh_readOnly");
    sessionStorage.removeItem("oh_isServices");
    // Drop the viewed client too, or the next visit (a customer viewing their
    // own history, or a different client) would inherit this one.
    sessionStorage.removeItem("oh_customer");
    sessionStorage.removeItem("oh_fromAssociate");
    // Walk history so the user lands back on the dashboard TAB they left
    // (?tab= is in the URL of the previous entry). Pushing the bare dashboard
    // route dumped them on the default tab. Hardcoded route only remains as
    // the deep-link fallback (no in-app history behind us: idx === 0).
    if (window.history.state?.idx > 0) navigate(-1);
    else navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard");
  };

  const getStatusText = (status) => {
    switch (status?.toLowerCase()) {
      case "delivered": return "Delivered";
      case "cancelled": return "Cancelled";
      case "revoked": return "Revoked";
      case "exchange_return": return "Exchange/Return";
      case "return_store_credit": return "Return (Store Credit)";
      case "partial_return": return "Partial Return";
      case "refund_requested": return "Refund Requested";
      default: return "Active";
    }
  };

  const staff = !!(fromAssociate && customerFromState);
  const { buttons, windows } = useOrderActions({
    setOrders, setProfile, staff: !!fromAssociate, readOnly, saEmail, showPopup,
    clientPhone: profile?.phone || customerFromState?.phone,
  });
  const openOrder = (order) => navigate(`/order/${order.id}`, {
    state: { fromAssociate, customer: customerFromState, actions: staff, readOnly, saEmail, isServices: isServicesSA },
  });

  const title = staff ? "Client" : "My Orders";
  if (loading) return <div className="of"><FlowTop title={title} onBack={handleBack} onLogo={handleBack} /><Loading text={staff ? "Loading the client" : "Loading your orders"} /></div>;

  // What the SA wants to know first. A regular SA sees only their own orders here, so the words say so.
  const known = summariseCustomer(profile, orders, null);
  const isGone = (o) => ["cancelled", "revoked"].includes(String(o.status || "").toLowerCase());
  const counted = orders.filter((o) => !o.is_alteration && !isGone(o));
  const due = counted.reduce((s, o) => s + Math.max(0, Number(o.remaining_payment) || 0), 0);
  const onlyMine = staff && saEmail && !isServicesSA;
  const tiles = [
    { label: onlyMine ? "Orders with you" : "Orders", value: counted.length, note: counted[0] ? `Last on ${formatDate(counted[0].created_at)}` : "None yet" },
    { label: onlyMine ? "Bought from you" : "Total bought", value: inr(counted.reduce((s, o) => s + orderAmount(o), 0)), note: "Cancelled orders left out" },
    { label: staff ? "Balance to collect" : "Balance to pay", value: inr(due), note: due > 0 ? "On open orders" : "All paid" },
    { label: "Store credit", value: inr(profile?.store_credit), note: profile?.store_credit > 0 ? `Valid till ${formatDate(profile.store_credit_expiry)}` : "None available" },
  ];
  const filtersOn = !!statusFilter || periodTimeline !== "all";
  const extraNames = (item) => [...(item.extras || []), ...(item.additionals || [])].filter((a) => a?.name?.trim()).map((a) => a.name);

  return (
    <div className="of ov">
      {PopupComponent}
      {windows}
      <FlowTop title={title} onBack={handleBack} onLogo={handleBack} />

      <div className="ov-body">
        <section className="of-card ov-hero">
          <div className="ov-who">
            <h2>{customerName}</h2>
            <p>{[customerPhone && formatPhoneNumber(customerPhone), customerEmail].filter(Boolean).join("  ·  ")}</p>
            {staff && (clientTier || known.usualSize || known.birthday !== null) && (
              <div className="ov-tags">
                {clientTier && <TierBadge tier={clientTier} detail />}
                {known.usualSize && <Tag>Usually size {known.usualSize}</Tag>}
                {known.birthday !== null && <Tag>{known.birthday === 0 ? "Birthday today" : known.birthday > 0 ? `Birthday in ${known.birthday} days` : "Birthday just passed"}</Tag>}
              </div>
            )}
          </div>
          <dl className="ov-tiles">
            {tiles.map((t) => <div key={t.label}><dt>{t.label}</dt><dd>{t.value}</dd><small>{t.note}</small></div>)}
          </dl>
        </section>

        <div className="ov-tabs" role="tablist" aria-label={title}>
          <button type="button" role="tab" aria-selected={tab === "orders"} onClick={() => setTab("orders")}>Orders</button>
          <button type="button" role="tab" aria-selected={tab === "profile"} onClick={() => setTab("profile")}>
            Profile{draftOrders.length > 0 && <i>{draftOrders.length} {draftOrders.length === 1 ? "draft" : "drafts"}</i>}
          </button>
        </div>

        {tab === "orders" && (
          <>
            <div className="ov-tools">
              <div className="ov-search">
                <input type="search" className="of-input" placeholder="Search order no., product or SKU" aria-label="Search orders" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
              </div>
              <select className="of-input ov-select" aria-label="Status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                {statusOptions.map((s) => <option key={s} value={s}>{STATUS_FILTER_LABELS[s]}</option>)}
              </select>
              {periodControl}
              {filtersOn && <button type="button" className="of-btn" onClick={() => clearListFilters()}>Clear</button>}
            </div>

            {filteredOrders.length === 0 && (
              <section className="of-card ov-empty">
                <p>{searchQuery ? `Nothing found for "${searchQuery}".` : filtersOn ? "No orders match these filters." : "No orders yet."}</p>
              </section>
            )}

            {currentOrders.map((order) => {
              const items = order.items || [];
              const balance = Math.max(0, Number(order.remaining_payment) || 0);
              return (
                <article key={order.id} data-order-id={order.id} className={`of-card ov-order${order.id === highlightOrderId ? " is-focus" : ""}`}>
                  <header>
                    <div>
                      <h3>{order.order_no || "Order"}</h3>
                      <StatusPill status={order.status} label={getStatusText(order.status)} />
                      {isExchangeOrder(order) && <Tag>Exchange</Tag>}
                      {order.is_gifting && <Tag>Gift</Tag>}
                      {order.is_alteration && <Tag>Alteration</Tag>}
                    </div>
                    <p>Ordered {formatDate(order.created_at) || "—"}{order.delivery_date ? `, delivery ${formatDate(order.delivery_date)}` : ""}</p>
                  </header>
                  <div className="ov-order-body">
                    <ul className="ov-lines">
                      {items.slice(0, 3).map((item, i) => (
                        <li key={i}>
                          <Photo src={item.image_url} alt={item.product_name} />
                          <div>
                            <b>{item.product_name || "Product"}</b>
                            <span className="ov-line-facts">
                              {item.size && <span>Size {item.size}</span>}
                              <span>Qty {item.quantity || 1}</span>
                              <span>{getItemCategory(item)}</span>
                              {(item.top || item.top_color?.name) && <span>{item.top}<Colour color={item.top_color} /></span>}
                              {(item.bottom || item.bottom_color?.name) && <span>{item.bottom}<Colour color={item.bottom_color} /></span>}
                            </span>
                            {extraNames(item).length > 0 && <small>With {extraNames(item).join(", ")}</small>}
                          </div>
                        </li>
                      ))}
                      {items.length > 3 && <li className="ov-lines-more">and {items.length - 3} more</li>}
                    </ul>
                    <dl className="ov-money">
                      <div><dt>Amount</dt><dd>{inr(orderAmount(order))}</dd></div>
                      {!isGone(order) && !order.is_alteration && (
                        <div className={balance > 0 ? "is-due" : ""}><dt>{balance > 0 ? "Balance" : "Payment"}</dt><dd>{balance > 0 ? inr(balance) : "Fully paid"}</dd></div>
                      )}
                      {order.salesperson && (
                        <div className="is-sa"><dt>Sales associate</dt><dd>{order.salesperson}{order.salesperson_phone && <small>{formatPhoneNumber(order.salesperson_phone)}</small>}</dd></div>
                      )}
                    </dl>
                  </div>
                  <footer>
                    <OrderButtons set={buttons(order)} primary={<button type="button" className="of-btn is-primary" onClick={() => openOrder(order)}>Open order</button>} />
                  </footer>
                </article>
              );
            })}
            <Paginator page={currentPage} totalPages={totalPages} onChange={setCurrentPage} />
          </>
        )}

        {tab === "profile" && (
          <div className="ov-profile">
            <Section title="Personal details">
              <dl className="of-facts">
                <Fact label="Name">{profile?.full_name || customerName}</Fact>
                <Fact label="Phone">{customerPhone || profile?.phone ? formatPhoneNumber(profile?.phone || customerPhone) : ""}</Fact>
                <Fact label="Email">{profile?.email || customerEmail}</Fact>
                <Fact label="Gender">{profile?.gender}</Fact>
                <Fact label="Birthday">{profile?.dob ? formatDate(profile.dob) : ""}</Fact>
                {known.lastAddress && (
                  <div className="is-wide"><dt>Last delivery address</dt><dd>{["address", "city", "state", "pincode", "country"].map((k) => known.lastAddress[k]).filter(Boolean).join(", ")}</dd></div>
                )}
              </dl>
            </Section>

            <Section title="Draft orders" hint="Started but not placed yet">
              {draftsLoading ? <Loading text="Loading drafts" /> : draftOrders.length === 0 ? <p className="of-muted">No drafts.</p> : (
                <ul className="ov-rows">
                  {draftOrders.map((draft) => {
                    const form = draft.form_data || {};
                    const lines = form.orderItems || [];
                    const names = [...lines.map((it) => `${it.product_name}${it.size ? ` (${it.size})` : ""}`),
                      form.selectedProduct && `${form.selectedProduct.name}${form.selectedSize ? ` (${form.selectedSize})` : ""}`].filter(Boolean);
                    const total = lines.reduce((sum, it) => sum + lineTotal(it), 0);
                    return (
                      <li key={draft.id}>
                        <div>
                          <b>{names.slice(0, 3).join(", ") || draft.draft_name || "Draft"}{names.length > 3 ? ` and ${names.length - 3} more` : ""}</b>
                          <small>
                            {new Date(draft.created_at).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                            {draft.salesperson_name ? `, by ${draft.salesperson_name}` : ""}{total > 0 ? `, ${inr(total)}` : ""}
                          </small>
                        </div>
                        <span className="ov-row-btns">
                          <button type="button" className="of-btn is-strong" onClick={() => handleContinueDraft(draft)} disabled={continuingDraft === draft.id}>{continuingDraft === draft.id ? "Opening" : "Continue"}</button>
                          <button type="button" className="of-btn is-danger" onClick={() => handleDeleteDraft(draft.id)} disabled={deletingDraft === draft.id}>{deletingDraft === draft.id ? "Removing" : "Remove"}</button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            <Section title="Measurements" hint="Saved from earlier orders, newest first, in inches">
              {measurementsHistory.length === 0 ? <p className="of-muted">No saved measurements.</p> : (
                <ul className="ov-rows is-stack">
                  {measurementsHistory.map((record, idx) => (
                    <li key={record.id || idx}>
                      <b>{formatDate(record.created_at)}{record.orders?.order_no ? `, order ${record.orders.order_no}` : ""}</b>
                      {measurementGroups(record.measurements).map(([group, fields]) => (
                        <p key={group}><span>{group}</span>{fields.map(([f, v]) => <i key={f}>{f} <b>{v}</b></i>)}</p>
                      ))}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}
