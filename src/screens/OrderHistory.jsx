import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "../context/AuthContext";
import { useNavigate, useLocation, useSearchParams } from "react-router-dom";
import formatPhoneNumber from "../utils/formatPhoneNumber";
import formatDate from "../utils/formatDate";
import { usePopup } from "../components/Popup";
import { resumeDraft } from "../utils/orderDraft";
import { usualSize } from "../utils/customerInsights";
import { birthdayMessage, birthdayWhen, upcomingBirthday, whatsappLink } from "../utils/birthdays";
import { pts } from "../utils/loyalty";
import ClientCircleDrawer from "../components/CollectorsCircle/ClientCircleDrawer";
import { FlowTop } from "./OrderForm/OrderFormUi";
import ProfileWindow from "./ClientName/ProfileWindow";
import { savedPopup, withNewDetails } from "../utils/clientName";
import useOrderActions from "./OrderView/useOrderActions";
import { inr, Tag, Loading } from "./OrderView/OrderBits";
import { creditNow, listed, summary } from "./ClientProfile/clientModel";
import useClientExtras from "./ClientProfile/useClientExtras";
import { Waiting } from "./ClientProfile/ClientParts";
import ClientOverview from "./ClientProfile/ClientOverview";
import ClientOrders, { ORDER_KEYS } from "./ClientProfile/ClientOrders";
import { ClientCredit, ClientPayments } from "./ClientProfile/ClientMoney";
import { ClientDetails, ClientDrafts } from "./ClientProfile/ClientDetails";
import "./OrderForm/orderForm.css";
import "./OrderView/orderView.css";
import "./ClientProfile/clientProfile.css";

// ============================================================
// One client: overview, orders, payments, store credit, Collectors Circle,
// drafts and details (each tab is a file in ClientProfile/). Opened from the SA, store manager and
// classic associate dashboards; a signed-in customer sees
// their own orders, drafts and profile only.
// What can be done to an order lives in OrderView/useOrderActions.
// ============================================================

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

  // Opened from an Outstanding line: bring that order's card into view.
  const highlightOrderId = location.state?.highlightOrderId || null;
  const staff = !!(fromAssociate && customerFromState);
  // Decided once on arrival, so clicking around never changes what "no tab" means.
  const [firstTab] = useState(() => (staff && !highlightOrderId ? "overview" : "orders"));
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get("tab") || firstTab;
  // Tabs and filters change this page's address without adding a step, and keep
  // who is being viewed: Back always leaves the client, never lands on an old tab.
  const showTab = (params) => {
    const { highlightOrderId: _done, ...state } = location.state || {};
    navigate(`${location.pathname}?${params}`, { replace: true, state });
  };
  const setTab = (key) => { const p = new URLSearchParams(searchParams); p.set("tab", key); showTab(p); };
  // Write the first tab into the address too, so coming back from an order returns to it.
  useEffect(() => {
    if (!searchParams.get("tab")) {
      const p = new URLSearchParams(searchParams); p.set("tab", firstTab);
      navigate(`${location.pathname}?${p}`, { replace: true, state: location.state });
    }
  }, [searchParams, firstTab, navigate, location.pathname, location.state]);
  // Draft orders state
  const [draftOrders, setDraftOrders] = useState([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [deletingDraft, setDeletingDraft] = useState(null);
  const [continuingDraft, setContinuingDraft] = useState(null);

  // Popup hook
  const { showPopup, PopupComponent } = usePopup();

  // Customer info
  const [updating, setUpdating] = useState(false);
  const customerName = (fromAssociate && profile?.full_name) || customerFromState?.name || profile?.full_name || "Customer";
  const customerEmail = (fromAssociate && profile ? profile.email : customerFromState?.email || profile?.email) || "";
  const customerPhone = customerFromState?.phone || profile?.phone || "";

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

  const { buttons, windows } = useOrderActions({
    setOrders, setProfile, staff: !!fromAssociate, readOnly, saEmail, showPopup,
    // Only a store manager comes here without an SA's email; the database checks the role again.
    nameAfterDelivery: !!fromAssociate && !saEmail,
    clientPhone: profile?.phone || customerFromState?.phone,
  });
  const openOrder = (order) => navigate(`/order/${order.id}`, {
    state: { fromAssociate, customer: customerFromState, actions: staff, readOnly, saEmail, isServices: isServicesSA },
  });

  // The client's own account; an email-only client is found through the profile.
  const clientId = staff ? customerFromState.user_id || profile?.id || null : null;
  const shown = useMemo(() => listed(orders), [orders]);
  const orderIds = useMemo(() => orders.map((o) => o.id), [orders]);
  const { payments, ledger, circle, visits } = useClientExtras({
    staff: staff && !loading, clientId, phone: customerPhone, orderIds,
    paidKey: orders.reduce((n, o) => n + (Number(o.total_paid) || 0), 0), creditKey: Number(profile?.store_credit) || 0,
  });

  // On a phone the tabs scroll sideways: keep the open one in sight.
  useEffect(() => {
    const row = document.querySelector(".cp-tabs");
    const on = row?.querySelector('[aria-selected="true"]');
    if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  }, [tabParam, loading]);

  const title = staff ? "Client" : "My Orders";
  if (loading) return <div className="of"><FlowTop title={title} onBack={handleBack} onLogo={handleBack} /><Loading text={staff ? "Loading the client" : "Loading your orders"} /></div>;

  // A regular SA sees only their own orders here, so the words say so.
  const onlyMine = !!(staff && saEmail && !isServicesSA);
  const sum = summary(shown);
  const credit = creditNow(profile);
  const size = usualSize(orders);
  const bday = upcomingBirthday(profile?.dob);
  const tier = circle?.data?.tier;
  let saName = "";
  try { saName = JSON.parse(sessionStorage.getItem("currentSalesperson") || "null")?.name || ""; } catch { /* greeting goes without a name */ }
  const hello = customerPhone && whatsappLink(customerPhone, bday === 0 ? birthdayMessage(customerName, saName) : "");

  const tabs = staff ? [
    ["overview", "Overview"], ["orders", "Orders", shown.length], ["payments", "Payments"], ["credit", "Store Credit"],
    ["circle", "Collectors Circle"], ["drafts", "Drafts", draftOrders.length], ["details", "Details"],
  ] : [["orders", "Orders", shown.length], ["drafts", "Drafts", draftOrders.length], ["details", "Profile"]];
  // Older links say "profile"; anything else unknown opens the first tab.
  const asked = tabParam === "profile" ? "details" : tabParam;
  const tab = tabs.some(([k]) => k === asked) ? asked : firstTab;

  /** Open a tab, with the Orders tab showing only what was asked for. */
  const go = (key, filters) => {
    if (!filters) { setTab(key); return; }
    const p = new URLSearchParams({ tab: key });
    Object.entries(filters).forEach(([k, v]) => p.set(ORDER_KEYS[k], v));
    showTab(p);
  };

  const tiles = [
    { label: onlyMine ? "Orders with you" : "Orders", value: sum.orders, note: sum.last ? `Last on ${formatDate(sum.last)}${sum.cancelled ? `, ${sum.cancelled} cancelled` : ""}` : "None yet", open: () => go("orders", {}) },
    { label: onlyMine ? "Bought from you" : "Total bought", value: inr(sum.spend), note: "Cancelled and returned left out", open: staff ? () => go("payments") : null },
    { label: staff ? "Balance to collect" : "Balance to pay", value: inr(sum.due), note: sum.due > 0 ? `On ${sum.dueOrders} ${sum.dueOrders === 1 ? "order" : "orders"}` : "All paid", open: sum.due > 0 ? () => go("orders", { pay: "due" }) : null, due: sum.due > 0 },
    { label: "Store credit", value: inr(credit.usable), note: credit.expired ? `Expired on ${formatDate(credit.until)}` : credit.usable > 0 ? (credit.until ? `Valid till ${formatDate(credit.until)}` : "Can be used now") : "None available", open: staff ? () => go("credit") : null },
    staff && { label: "Collectors Circle", value: circle === undefined ? "Loading" : tier?.tier_name || "Not available", note: tier ? `${pts(circle.data.wallet?.points_available)} points to use` : "", open: () => go("circle"), text: true },
  ].filter(Boolean);
  const mine = new Set(orders.map((o) => o.id));

  return (
    <div className="of ov cp">
      {PopupComponent}
      {windows}
      {updating && (
        <ProfileWindow profileId={clientId} onClose={() => setUpdating(false)}
          onDone={(r) => {
            setUpdating(false);
            setProfile((p) => (p ? { ...p, full_name: r.name, email: r.email, gender: r.gender, dob: r.dob } : p));
            setOrders((prev) => withNewDetails(prev, r));
            // Coming back to this page must not bring the old details with it.
            const kept = { ...customerFromState, name: r.name, email: r.email };
            sessionStorage.setItem("oh_customer", JSON.stringify(kept));
            if (location.state?.customer) navigate(`${location.pathname}${location.search}`, { replace: true, state: { ...location.state, customer: kept } });
            showPopup(savedPopup(r));
          }} />
      )}
      <FlowTop title={title} onBack={handleBack} onLogo={handleBack} />

      <div className="ov-body">
        <section className="of-card cp-hero">
          <div className="cp-who">
            <div className="ov-who">
              <h2>{customerName}</h2>
              <p>{[customerPhone && formatPhoneNumber(customerPhone), customerEmail].filter(Boolean).join(", ")}</p>
              {staff && (size || bday !== null) && (
                <div className="ov-tags">
                  {size && <Tag>Usually size {size}</Tag>}
                  {bday !== null && <Tag>Birthday {birthdayWhen(bday)}</Tag>}
                </div>
              )}
            </div>
            {staff && customerPhone && (
              <div className="cp-contact">
                <a className="of-btn" href={`tel:${String(customerPhone).replace(/[^\d+]/g, "")}`}>Call</a>
                {hello && <a className={`of-btn${bday === 0 ? " is-primary" : ""}`} href={hello} target="_blank" rel="noreferrer">{bday === 0 ? "Send birthday wishes" : "WhatsApp"}</a>}
              </div>
            )}
          </div>
          <div className={`cp-tiles${staff ? " is-five" : ""}`}>
            {tiles.map((t) => {
              const inside = <><span>{t.label}{t.open && <i aria-hidden="true">›</i>}</span><b className={t.text ? "is-text" : ""}>{t.value}</b><small>{t.note}</small></>;
              return t.open
                ? <button key={t.label} type="button" className={t.due ? "is-due" : ""} onClick={t.open}>{inside}</button>
                : <div key={t.label}>{inside}</div>;
            })}
          </div>
        </section>

        <div className="ov-tabs cp-tabs" role="tablist" aria-label={title}>
          {tabs.map(([k, label, count]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}{count > 0 && <i>{count}</i>}</button>
          ))}
        </div>

        {tab === "overview" && (
          <ClientOverview orders={shown} sum={sum} profile={profile} dob={profile?.dob} circle={circle} drafts={draftOrders} go={go} openOrder={openOrder}
            onlyMine={onlyMine} client={{ name: customerName, phone: customerPhone }} saName={saName} />
        )}
        {tab === "orders" && <ClientOrders orders={shown} buttons={buttons} openOrder={openOrder} highlightId={highlightOrderId} staff={staff} name={customerName} />}
        {tab === "payments" && <ClientPayments orders={shown} payments={payments} openOrder={openOrder} name={customerName} />}
        {tab === "credit" && <ClientCredit orders={shown} ledger={ledger} profile={profile} openOrder={openOrder} name={customerName} />}
        {tab === "circle" && (circle
          ? <section className="of-card"><ClientCircleDrawer inline profileId={clientId} initial={circle.data} cfg={circle.cfg} tiers={circle.tiers} me={circle.me}
            canOpen={(id) => mine.has(id)} onOrder={(id) => openOrder(orders.find((o) => o.id === id))} /></section>
          : <Waiting value={circle} what="Collectors Circle details" />)}
        {tab === "drafts" && <ClientDrafts drafts={draftOrders} loading={draftsLoading} continuing={continuingDraft} deleting={deletingDraft} onContinue={handleContinueDraft} onDelete={handleDeleteDraft} />}
        {tab === "details" && (
          <ClientDetails client={{ name: customerName, phone: customerPhone, email: customerEmail }} profile={profile} orders={shown} measurements={measurementsHistory}
            accounts={circle?.data?.accounts || []} visits={visits} first={sum.first} staff={staff}
            clientId={clientId} onUpdate={staff && clientId && !readOnly ? () => setUpdating(true) : null} />
        )}
      </div>
    </div>
  );
}
