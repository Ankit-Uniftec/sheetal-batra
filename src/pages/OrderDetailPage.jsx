import React, { useEffect, useState } from "react";
import { goesWithText } from "../utils/catalogue/accessories";
import { supabase } from "../lib/supabaseClient";
import { staffEmail } from "../lib/tabLogin";
import { useAuth } from "../context/AuthContext";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import formatPhoneNumber from "../utils/formatPhoneNumber";
import formatDate from "../utils/formatDate";
import { downloadWarehousePdf } from "../utils/pdfLazy";
import { usePopup } from "../components/Popup";
import { NOTIFICATION_TYPES, sendNotification } from "../utils/notificationService";
import { sendWhatsApp, WA_TEMPLATES } from "../utils/whatsappService";
import AlterationModal from "../components/AlterationModal";
import PaymentProofsPanel from "../components/PaymentProofsPanel";
import ExchangePanel from "../components/ExchangePanel";
import { isExchangeOrder } from "../utils/exchange";
import { FlowTop, Section, Fact } from "../screens/OrderForm/OrderFormUi";
import NameHistory, { useNameChanges } from "../screens/ClientName/NameHistory";
import useOrderActions, { OrderButtons } from "../screens/OrderView/useOrderActions";
import { inr, orderAmount, measurementGroups, Photo, StatusPill, Tag, Loading, ItemFacts } from "../screens/OrderView/OrderBits";
import "../screens/OrderForm/orderForm.css";
import "../screens/OrderView/orderView.css";
import { storeNameOf } from "../utils/stores";

// ============================================================
// One order. Every dashboard opens it to look at an order; an SA or store
// manager who came from the client (state.actions) can also act on it here.
// ============================================================

const STATUS_TEXT = {
  delivered: "Delivered", cancelled: "Cancelled", revoked: "Revoked", pending: "Order Received", order_received: "Order Received",
  in_production: "In Production", ready: "Ready", shipped: "Shipped", exchange_return: "Exchange/Return",
  return_store_credit: "Return (Store Credit)", partial_return: "Partial Return", refund_requested: "Refund Requested",
};
const getStatusText = (s) => STATUS_TEXT[s?.toLowerCase()] || s || "Active";

export default function OrderDetailPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { orderId } = useParams();

  const fromAssociate = location.state?.fromAssociate;
  const fromProductionManager = location.state?.fromProductionManager;
  const customerFromState = location.state?.customer;

  const [order, setOrder] = useState(null);
  const [alterations, setAlterations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pdfLoading, setPdfLoading] = useState(false);

  // Alteration modal state
  const [alterationModal, setAlterationModal] = useState({
    isOpen: false,
    item: null,
    itemIndex: null,
  });

  // Popup hook
  const { showPopup, PopupComponent } = usePopup();

  // Fetch order and its alterations
  useEffect(() => {
    const fetchOrderData = async () => {
      try {
        setLoading(true);

        // Fetch the main order
        const { data: orderData, error: orderError } = await supabase
          .from("orders")
          .select("*")
          .eq("id", orderId)
          .single();

        if (orderError) throw orderError;
        setOrder(orderData);

        // Fetch alterations for this order
        const { data: alterationsData, error: altError } = await supabase
          .from("orders")
          .select("*")
          .eq("parent_order_id", orderId)
          .eq("is_alteration", true)
          .order("created_at", { ascending: true });

        if (!altError) {
          setAlterations(alterationsData || []);
        }

      } catch (err) {
        console.error("Error fetching order:", err);
        showPopup({
          type: "error",
          title: "Error",
          message: "Failed to load order details",
          confirmText: "OK",
        });
      } finally {
        setLoading(false);
      }
    };

    if (orderId) {
      fetchOrderData();
    }
  }, [orderId]);

  // Get alteration count for a specific item
  const getItemAlterationCount = (itemIndex) => {
    return alterations.filter(a => a.parent_item_index === itemIndex).length;
  };

  // Get alterations for a specific item
  const getItemAlterations = (itemIndex) => {
    return alterations.filter(a => a.parent_item_index === itemIndex);
  };

  // Check if alteration can be requested for this order
  // Inverse of Edit button: Edit available when within 36hrs AND pending
  // Alteration available when Edit is NOT available
  const canRequestAlteration = () => {
    if (!order) return false;
    
    // Can't alter an alteration order
    if (order.is_alteration) return false;
    
    // Calculate if Edit would be available
    const hoursSinceOrder = (new Date() - new Date(order.created_at)) / (1000 * 60 * 60);
    const status = order.status?.toLowerCase();
    const isPending = status === "pending" || status === "order_received";
    const editIsAvailable = hoursSinceOrder <= 36 && isPending;
    
    // Alteration is available when Edit is NOT available
    return !editIsAvailable;
  };

  // Check if alteration can be requested for a specific item
  const canAlterItem = (itemIndex) => {
    if (!canRequestAlteration()) return false;
    const count = getItemAlterationCount(itemIndex);
    return count < 2; // Max 2 alterations per product
  };

  // Open alteration modal
  const openAlterationModal = (item, itemIndex) => {
    setAlterationModal({
      isOpen: true,
      item,
      itemIndex,
    });
  };

  // Close alteration modal
  const closeAlterationModal = () => {
    setAlterationModal({
      isOpen: false,
      item: null,
      itemIndex: null,
    });
  };

  // Handle alteration submission
  const handleAlterationSubmit = async (alterationData) => {
    try {
      const item = alterationModal.item;
      const itemIndex = alterationModal.itemIndex;
      const alterationCount = getItemAlterationCount(itemIndex);
      const newAlterationNumber = alterationCount + 1;

      // Generate alteration order number
      const alterationOrderNo = newAlterationNumber === 1
        ? `${order.order_no}-A`
        : `${order.order_no}-A${newAlterationNumber}`;

      // Prepare the new alteration order
      const alterationOrder = {
        // Copy relevant fields from parent order
        user_id: order.user_id,
        delivery_name: order.delivery_name,
        delivery_email: order.delivery_email,
        delivery_phone: order.delivery_phone,
        delivery_country: alterationData.delivery_type === "Home Delivery" 
          ? (alterationData.delivery_country || order.delivery_country)
          : "India",
        delivery_address: alterationData.delivery_type === "Home Delivery"
          ? (alterationData.delivery_address || order.delivery_address)
          : "",
        delivery_city: alterationData.delivery_type === "Home Delivery"
          ? (alterationData.delivery_city || order.delivery_city)
          : "",
        delivery_state: alterationData.delivery_type === "Home Delivery"
          ? (alterationData.delivery_state || order.delivery_state)
          : "",
        delivery_pincode: alterationData.delivery_type === "Home Delivery"
          ? (alterationData.delivery_pincode || order.delivery_pincode)
          : "",
        mode_of_delivery: alterationData.delivery_type,
        delivery_date: alterationData.delivery_date,
        
        // Salesperson info — carry the store too so the alteration shows up
        // under the originating store on dashboards (was previously missing,
        // causing alterations to land in the "Other" channel bucket).
        salesperson: order.salesperson,
        salesperson_phone: order.salesperson_phone,
        salesperson_email: order.salesperson_email,
        salesperson_store: order.salesperson_store,

        // Order details
        order_no: alterationOrderNo,
        order_type: order.order_type,
        order_flag: alterationData.status === "Upcoming Occasion" ? "Urgent" : "Normal",

        // Items - only the selected product with updated measurements
        items: [{
          ...item,
          measurements: alterationData.measurements || item.measurements,
          size: alterationData.size || item.size,
        }],
        total_quantity: 1,

        // Pricing - alterations are typically free (service)
        grand_total: 0,
        advance_payment: 0,
        remaining_payment: 0,
        net_total: 0,

        // Alteration specific fields
        parent_order_id: order.id,
        parent_item_index: itemIndex,
        is_alteration: true,
        alteration_number: newAlterationNumber,
        alteration_type: alterationData.alteration_type,
        alteration_location: alterationData.alteration_location,
        alteration_notes: alterationData.notes || "",
        alteration_attachments: alterationData.attachments || [],

        // Status
        status: "order_received",
        created_at: new Date().toISOString(),
      };

      // Insert the alteration order
      const { data: insertedOrder, error: insertError } = await supabase
        .from("orders")
        .insert(alterationOrder)
        .select()
        .single();

      if (insertError) throw insertError;

      // Mint barcodes for the alteration's garment pieces. Every alteration
      // runs a production flow and is tracked by scan — alteration_location
      // says *where* that happens (store vs warehouse), not *whether* the
      // piece is tracked. Barcodes carry the parent sequence plus the
      // alteration suffix (DLC-003625A-TOP) so a piece on the floor reads
      // back to its parent order. Non-blocking: the alteration row is
      // already persisted, so a component failure can't lose the order.
      try {
        const { ensureOrderComponents } = await import("../utils/barcodeService");
        await ensureOrderComponents({
          ...insertedOrder,
          items: alterationOrder.items,
        });
      } catch (compError) {
        console.error("Alteration component generation failed:", compError);
      }

      // Update local state
      setAlterations(prev => [...prev, insertedOrder]);

      // Close modal
      closeAlterationModal();

      // Show success message
      showPopup({
        type: "success",
        title: "Alteration Submitted",
        message: `Alteration request ${alterationOrderNo} has been created successfully!${
          alterationData.alteration_location === "Warehouse" 
            ? " Warehouse has been notified." 
            : ""
        }`,
        confirmText: "OK",
      });

      // Notify warehouse — Alteration Created (only for warehouse alterations)
      if (alterationData.alteration_location === "Warehouse") {
        sendNotification(NOTIFICATION_TYPES.ALTERATION_CREATED, {
          orderId: insertedOrder.id,
          orderNo: alterationOrderNo,
          metadata: {
            client_name: order.delivery_name,
            parent_order: order.order_no,
          },
        }).catch(err => console.error("Alteration notification error:", err));
      }

      // WhatsApp to client — Alteration (all alterations, regardless of location)
      sendWhatsApp({
        customerName: order.delivery_name,
        customerPhone: order.delivery_phone,
        customerCountry: order.delivery_country,
        template: WA_TEMPLATES.ALTERATION,
      }).catch(err => console.error("WA alteration error:", err));

    } catch (err) {
      console.error("Error creating alteration:", err);
      showPopup({
        type: "error",
        title: "Error",
        message: "Failed to create alteration: " + err.message,
        confirmText: "OK",
      });
    }
  };

  // For those who only look: the warehouse PDF (the SA's buttons have every file).
  const openWarehousePdf = async () => {
    setPdfLoading(true);
    try {
      await downloadWarehousePdf(order);
    } catch (error) {
      console.error("PDF download failed:", error);
      showPopup({ type: "error", title: "PDF Not Ready", message: "The PDF could not be opened. Please try again.", confirmText: "OK" });
    } finally {
      setPdfLoading(false);
    }
  };

  // The CEO dashboard opens orders with { fromCeo, actions }: the same buttons
  // and time windows as the SA, minus Exchange (it books on an SA's store).
  const fromCeo = !!location.state?.fromCeo;
  const canAct = !!((fromAssociate || fromCeo) && location.state?.actions);
  const { buttons, windows } = useOrderActions({
    // One order here: run the list change on it and keep the result.
    setOrders: (change) => setOrder((cur) => (cur ? change([cur]).find((x) => x.id === cur.id) || cur : cur)),
    staff: true, readOnly: !!location.state?.readOnly, saEmail: location.state?.saEmail || null, noExchange: fromCeo, askRevokeReason: fromCeo, stockRules: fromCeo, nameAfterDelivery: fromCeo || !location.state?.saEmail, // the CEO or a store manager
    clientPhone: customerFromState?.phone, showPopup,
  });
  const nameChanges = useNameChanges({ orderId: canAct ? order?.id : null, refresh: order?.delivery_name });

  // Navigation. Back should WALK history, not push a fresh route — pushing
  // "/orderHistory" created a new entry, so the user's subsequent Back from
  // there could never reach the dashboard tab they started on. history already
  // holds the exact previous URL (customer state included); react-router v6
  // tracks the position in history.state.idx, so idx > 0 means "there is a
  // previous in-app entry to return to". The hardcoded route stays only as the
  // deep-link fallback (opened directly, nothing behind us).
  const canGoBack = window.history.state?.idx > 0;
  const handleBack = () => {
    if (fromProductionManager) {
      // Keep the PM special-case: it restores the orders tab AND highlights
      // the order card on arrival (state the plain history entry can't carry).
      navigate("/production-manager-dashboard", {
        state: { activeTab: "orders", highlightOrderId: order?.id || null }
      });
    } else if (canGoBack) {
      navigate(-1);
    } else if (fromAssociate) {
      navigate("/orderHistory", {
        state: { fromAssociate: true, customer: customerFromState }
      });
    } else {
      navigate("/AssociateDashboard");
    }
  };

  if (loading || !order) {
    return (
      <div className="of ov">
        {PopupComponent}
        <FlowTop title="Order" onBack={handleBack} onLogo={handleBack} />
        {loading ? <Loading text="Loading the order" /> : (
          <div className="ov-body">
            <section className="of-card ov-empty"><p>This order could not be found.</p><button type="button" className="of-btn" onClick={handleBack}>Go back</button></section>
          </div>
        )}
      </div>
    );
  }

  const items = order.items || [];

  // Shipping address, only meaningful for Home Delivery. Empty string when the
  // order is picked up in store or when no address parts were captured.
  const deliveryAddress =
    order.mode_of_delivery === "Home Delivery"
      ? [
          order.delivery_address,
          order.delivery_city,
          order.delivery_state,
          order.delivery_pincode,
          order.delivery_country
        ].filter(Boolean).join(", ")
      : "";

  // Check if alteration section should be shown (inverse of Edit availability)
  // A stock order opened by the CEO has no client: no payment and no alteration request.
  const ceoStock = fromCeo && !!order.is_stock_order;
  const canShowAlterationSection = !ceoStock && canRequestAlteration();

  const received = Math.max(Number(order.total_paid) || 0, Number(order.advance_payment) || 0);
  const balance = Math.max(0, Number(order.remaining_payment) || 0);
  const payable = orderAmount(order);
  const closed = ["cancelled", "revoked"].includes(String(order.status || "").toLowerCase());
  const paidPct = payable > 0 ? Math.max(0, Math.min(100, Math.round(((payable - balance) / payable) * 100))) : 100;
  const goTo = (id) => id && navigate(`/order/${id}`, { state: location.state });

  return (
    <div className="of ov">
      {PopupComponent}
      {windows}
      <AlterationModal
        isOpen={alterationModal.isOpen}
        onClose={closeAlterationModal}
        onSubmit={handleAlterationSubmit}
        item={alterationModal.item}
        itemIndex={alterationModal.itemIndex}
        order={order}
        existingAlterations={getItemAlterations(alterationModal.itemIndex)}
      />
      {/* The logo does the same as Back: the old jump to /AssociateDashboard signed out anyone
          who is not a sales associate (GM, CEO, store manager) opening an order. */}
      <FlowTop title="Order" onBack={handleBack} onLogo={handleBack} />

      <div className="ov-body">
        <section className="of-card ov-hero">
          <div className="ov-who">
            <div className="ov-title">
              <h2>{order.order_no}</h2>
              <StatusPill status={order.status} label={getStatusText(order.status)} />
              {order.order_flag === "Urgent" && <Tag>Urgent</Tag>}
              {order.is_gifting && <Tag>Gift</Tag>}
              {isExchangeOrder(order) && <Tag>Exchange</Tag>}
              {order.is_alteration && <Tag>Alteration</Tag>}
            </div>
            {/* The client is named only for the SA or store manager who came from that client. */}
            <p>{[canAct && order.delivery_name, `Ordered ${formatDate(order.created_at)}`, order.delivery_date && `Delivery ${formatDate(order.delivery_date)}`].filter(Boolean).join("  ·  ")}</p>
          </div>
          {canAct ? <div><OrderButtons set={buttons(order)} openAll /></div> : (
            <div className="ov-buttons"><button type="button" className="of-btn" onClick={openWarehousePdf} disabled={pdfLoading}>{pdfLoading ? "Opening" : "Warehouse PDF"}</button></div>
          )}
        </section>

        <div className="ov-cols">
          <main className="of-main">
            <Section title={items.length === 1 ? "Product" : `Products (${items.length})`}>
              <ul className="of-pv-items">
                {items.map((item, index) => {
                  const itemAlterations = getItemAlterations(index);
                  const count = itemAlterations.length;
                  const canAlter = canAlterItem(index);
                  const measured = measurementGroups(item.measurements);
                  return (
                    <li key={index}>
                      <Photo src={item.image_url} alt={item.product_name} />
                      <div>
                        <div className="of-pv-name"><h3>{item.product_name}</h3>{!ceoStock && <b>{inr(item.price)}</b>}</div>
                        {goesWithText(item) && <p className="of-muted">{goesWithText(item)}</p>}
                        <ItemFacts item={item} staff={!!(fromAssociate || fromCeo)} />
                        {measured.length > 0 && (
                          <details className="of-pv-measures">
                            <summary>Measurements (inches)</summary>
                            {measured.map(([group, fields]) => <p key={group}><b>{group}</b>{fields.map(([f, v]) => `${f} ${v}`.trim()).join(", ")}</p>)}
                          </details>
                        )}
                        {count > 0 && (
                          <div className="ov-alts">
                            <h4>Alterations</h4>
                            {itemAlterations.map((alt) => (
                              <button type="button" key={alt.id} onClick={() => goTo(alt.id)}>
                                <b>{alt.order_no}</b><StatusPill status={alt.status} label={getStatusText(alt.status)} />
                                <small>{[alt.alteration_type, alt.alteration_location, alt.delivery_date && `delivery ${formatDate(alt.delivery_date)}`].filter(Boolean).join(", ")}</small>
                              </button>
                            ))}
                          </div>
                        )}
                        {canShowAlterationSection && (
                          <div className="ov-alter">
                            <button type="button" className="of-btn" onClick={() => openAlterationModal(item, index)} disabled={!canAlter}>Request alteration</button>
                            {count > 0 && <small>{canAlter ? `${count} of 2 used` : "Both alterations are used for this product"}</small>}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Section>

            {order.is_alteration && (
              <Section title="Alteration" action={<button type="button" className="of-btn" onClick={() => goTo(order.parent_order_id)}>Original order</button>}>
                <dl className="of-facts">
                  <Fact label="Type">{order.alteration_type}</Fact>
                  <Fact label="Done at">{order.alteration_location}</Fact>
                  <Fact label="Number">{order.alteration_number ? `${order.alteration_number} of 2` : ""}</Fact>
                  {order.alteration_notes && <div className="is-wide"><dt>Notes</dt><dd>{order.alteration_notes}</dd></div>}
                  {order.alteration_attachments?.length > 0 && (
                    <div className="is-wide"><dt>Attachments</dt><dd className="ov-files">{order.alteration_attachments.map((url, i) => <a key={i} className="of-btn" href={url} target="_blank" rel="noopener noreferrer">Attachment {i + 1}</a>)}</dd></div>
                  )}
                </dl>
              </Section>
            )}

            {/* Exchanges (r42): exchange orders made from this order, or the order this one exchanges */}
            <ExchangePanel order={order} showPopup={showPopup} onOpen={goTo} />
          </main>

          <aside className="of-main">
            {!ceoStock && <Section title="Payment">
              {!closed && !order.is_alteration && payable > 0 && (
                <div className="ov-paid">
                  <p><b>{balance > 0 ? inr(balance) : "Fully paid"}</b>{balance > 0 && <span>still to collect</span>}</p>
                  <div role="img" aria-label={`${paidPct}% paid`}><i style={{ width: `${paidPct}%` }} /></div>
                </div>
              )}
              <dl className="of-totals">
                <div><dt>Total</dt><dd>{inr(order.grand_total)}</dd></div>
                {order.discount_amount > 0 && <div><dt>Discount</dt><dd>−{inr(order.discount_amount)}</dd></div>}
                {order.store_credit_used > 0 && <div><dt>Store credit</dt><dd>−{inr(order.store_credit_used)}</dd></div>}
                <div className="is-total"><dt>To pay</dt><dd>{inr(order.net_total)}</dd></div>
                <div><dt>Advance</dt><dd>{inr(order.advance_payment)}</dd></div>
                {/* Only once a balance has been collected, so the rows always add up. */}
                {received > (Number(order.advance_payment) || 0) && <div><dt>Received in all</dt><dd>{inr(received)}</dd></div>}
                <div><dt>Balance</dt><dd>{inr(order.remaining_payment)}</dd></div>
                {order.payment_mode && <div><dt>Paid by</dt><dd>{order.payment_mode}</dd></div>}
              </dl>
            </Section>}

            {/* Payment proofs (meeting point 26): staff only, never on a customer's own order page,
                because a proof is usually a screenshot of someone's bank or UPI app. */}
            {fromAssociate && (
              <PaymentProofsPanel order={order} showPopup={showPopup} uploadedBy={staffEmail() || user?.email || null} className="of-card ov-proofs" />
            )}

            <Section title="Delivery">
              <dl className="of-facts is-single">
                <Fact label="How">{storeNameOf(order.mode_of_delivery)}</Fact>
                <Fact label="Delivery date">{order.delivery_date ? formatDate(order.delivery_date) : ""}</Fact>
                <Fact label="Delivered on">{order.delivered_at ? formatDate(order.delivered_at) : ""}</Fact>
                <Fact label="Address">{deliveryAddress}</Fact>
                <Fact label="Notes">{order.delivery_notes}</Fact>
                <Fact label="Order type">{order.order_type || "Standard"}</Fact>
                <Fact label="Sales associate">{order.salesperson && <>{order.salesperson}{order.salesperson_phone && <small>{formatPhoneNumber(order.salesperson_phone)}</small>}</>}</Fact>
              </dl>
            </Section>
            {nameChanges?.length > 0 && (
              <Section title="Name history" hint="Changes to the client's name or email on this order"><NameHistory rows={nameChanges} forOrder={order.id} /></Section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
