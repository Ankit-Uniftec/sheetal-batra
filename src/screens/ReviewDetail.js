import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { placedAs, rememberPlaced } from "../utils/placedOnce";
import { settleCreditUsedOnOrder } from "../utils/storeCredit";
import { readExchangeContext, clearExchangeContext, cleanError } from "../utils/exchange";
import { useAuth } from "../context/AuthContext";
import SignatureCanvas from "react-signature-canvas";
import Logo from "../images/logo.png";
import formatIndianNumber from "../utils/formatIndianNumber";
import "./Screen7.css";
import formatPhoneNumber from "../utils/formatPhoneNumber";
import { Section, Field, Fact, FlowTop } from "./OrderForm/OrderFormUi";
import { PreviewItems } from "./OrderForm/OrderPreview";
import useLeaveOrder from "./OrderForm/useLeaveOrder";
import { isCustomerLogin, removeOrderDraft } from "../utils/orderDraft";
import { forgetCustomerInsights } from "../utils/customerInsights";
import "./OrderForm/orderForm.css";
import { generateAllPdfs } from "../utils/pdfLazy";
import { usePopup } from "../components/Popup";
import { isOrderMode, clearOrderMode } from "../utils/orderMode";
import { NOTIFICATION_TYPES, sendNotification } from "../utils/notificationService";
import { canSendInvoiceOnWhatsApp, sendWhatsApp, WA_TEMPLATES } from "../utils/whatsappService";
import AdvanceProofPicker from "../components/AdvanceProofPicker";
import { uploadPendingAdvanceProofs } from "../utils/pendingAdvanceProof";
import { logShippingWaiver } from "../utils/shippingWaiver";
import { advanceProofParts } from "../utils/paymentProofs";
import { changeShopifyStock } from "../utils/shopifyInventory";
import useStockHoldKeepAlive from "../hooks/useStockHoldKeepAlive";
import { sellStockPieces, writeHeldCodes } from "../utils/stockPieces";
import { shortReadyLines } from "../utils/catalogue/designData";
import { linesOffSale, offSaleMessage } from "../utils/catalogue/salePause";
import { holdCustomPiece, sellCustomPieces, writeCustomHolds } from "../utils/catalogue/customPieces";
import { stockActionFor, moveDesignReadyStock } from "../utils/orderStock";
import { takeFromPlaces } from "../utils/stockPlaces";
import useOrderStep from "../hooks/useOrderStep";
import { storeNameOf } from "../utils/stores";

// Auto Signature Logo URL
const AUTO_SIGNATURE_URL = "https://qlqvchcvuwjnfranqcmx.supabase.co/storage/v1/object/public/signature/logo.png";

const getISTTimestamp = () => {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(now.getTime() + istOffset);
  return istDate.toISOString().slice(0, 19).replace('T', ' ');
};

const toISODate = (value) => {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  if (/^\d{2}-\d{2}-\d{4}$/.test(value)) {
    const [dd, mm, yyyy] = value.split("-");
    return `${yyyy}-${mm}-${dd}`;
  }
  try {
    return new Date(value).toISOString().slice(0, 10);
  } catch {
    return null;
  }
};

const compressSignature = (signaturePad) => {
  return new Promise((resolve) => {
    const canvas = signaturePad.getCanvas();
    const newCanvas = document.createElement("canvas");
    newCanvas.width = canvas.width;
    newCanvas.height = canvas.height;
    const ctx = newCanvas.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, newCanvas.width, newCanvas.height);
    ctx.drawImage(canvas, 0, 0);
    newCanvas.toBlob((blob) => resolve(blob), "image/jpeg", 0.8);
  });
};

const checkEmptyFields = (obj, prefix = "") => {
  const emptyFields = [];
  for (const [key, value] of Object.entries(obj)) {
    const fieldPath = prefix ? `${prefix}.${key}` : key;
    if (value === "" || value === null || value === undefined) {
      emptyFields.push({ field: fieldPath, value, type: typeof value });
    } else if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      emptyFields.push(...checkEmptyFields(value, fieldPath));
    }
  }
  return emptyFields;
};
// ========== END DEBUG HELPERS ==========

export default function ReviewDetail() {
  useStockHoldKeepAlive(); // Release 35: scanned pieces stay held while the order is open
  const isSubmitting = React.useRef(false);
  const { showPopup, PopupComponent } = usePopup();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const orderStep = useOrderStep("store", 3);
  const order = orderStep.stale ? undefined : location.state?.orderPayload;
  // SBFREESHIP (Release 18): { code, amount, reason } when the SA waived the
  // shipping charge. Deliberately NOT in the order payload — logged after the
  // order is saved, never blocking.
  const shippingWaiver = location.state?.shippingWaiver || null;
  // One-time zero-advance code used on the form (marked used after the save).
  const advanceWaiverCode = location.state?.advanceWaiverCode || null;

  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState("Placing order...");
  const sigRef = useRef(null);
  const [signed, setSigned] = useState(false);
  const [autoSigned, setAutoSigned] = useState(false); // the Sheetal Batra logo instead of the client's signature
  const clearSignature = () => { sigRef.current?.clear(); setSigned(false); setAutoSigned(false); };
  // The pad is as wide as its card. It is only re-made when the card changes
  // width (the tablet is turned), never because the keyboard opened: that used
  // to wipe a signature.
  const [padWidth, setPadWidth] = useState(0);
  const padBox = useCallback((el) => { if (el) setPadWidth(Math.floor(el.clientWidth)); }, []);
  const padBoxRef = useRef(null);
  useEffect(() => {
    const onResize = () => {
      const w = Math.floor(padBoxRef.current?.clientWidth || 0);
      setPadWidth((cur) => { if (!w || w === cur) return cur; setSigned(false); return w; });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Private-SA-only mandatory fields, captured on this screen.
  // Persist to orders.exb_name + orders.sb_representative_name on insert.
  // EXB Name prefills from the exhibition the SA opened "+ New Order" on (it
  // was already entered on the exhibition dashboard and seeded into
  // `exhibitionOrder`), so it doesn't have to be retyped. SA Name is left
  // blank for the SA to enter themselves.
  const exbCtxInit = (() => {
    try { return JSON.parse(sessionStorage.getItem("exhibitionOrder") || "null") || {}; }
    catch { return {}; }
  })();
  const typed = (() => { try { return JSON.parse(sessionStorage.getItem("reviewFormData") || "{}"); } catch { return {}; } })();
  const [exbName, setExbName] = useState(typed.exbName ?? (exbCtxInit.exhibition_name || ""));
  const [sbRepName, setSbRepName] = useState(typed.sbRepName || "");
  useEffect(() => { sessionStorage.setItem("reviewFormData", JSON.stringify({ exbName, sbRepName })); }, [exbName, sbRepName]);
  // Whether to send the order PDF to the client via WhatsApp.
  // Regular SA: always true (asked before signature only for Private SA).
  // Stored as a ref so it doesn't trigger re-renders mid-flow.
  const sendPdfRef = React.useRef(true);

  const isPrivateSA = (() => {
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      return sp.designation === "Private SA";
    } catch { return false; }
  })();

  // Exhibition orders — gate for the mandatory EXB Name + SB Representative
  // Name fields. Detected from the SA's store (read from sessionStorage during
  // the order flow) or the order's salesperson_store as a fallback.
  const isExhibition = (() => {
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      if (sp.store && /exhib/i.test(sp.store)) return true;
    } catch {}
    return /exhib/i.test(order?.salesperson_store || "");
  })();

  // Stock-order detection — set by the SA's "Place Stock Order" button and
  // carried through ProductForm. Stock orders skip the OTP/customer flow,
  // skip Private-SA verification, force the order_no to the STOCK prefix
  // (via p_store: 'Internal' in the RPC), and skip WhatsApp.
  const isStockOrder = order?.is_stock_order === true || isOrderMode("stock");

  // Advance proof picked on the payment screen (or here) — one per non-cash
  // part of the advance (Release 12). Uploaded straight after the order is
  // inserted (below). A plain call, not a hook: cheap, and must not sit behind
  // any early return.
  const { askLeave, leaveDialog } = useLeaveOrder({
    customerId: user?.id,
    canDraft: !isStockOrder && !isOrderMode("comms") && !readExchangeContext() && isCustomerLogin(user),
  });
  const advanceParts = advanceProofParts(order ? { ...order, is_stock_order: isStockOrder } : null);

  const totalAmount = Number(order?.grand_total) || 0;
  const advancePayment = Number(order?.advance_payment) || 0;
  const discountPercent = Number(order?.discount_percent) || 0;
  const discountAmount = Number(order?.discount_amount) || 0;
  const netPayable = Number(order?.net_total) || 0;
  const shippingCharge = Number(order?.shipping_charge) || 0;
  const remaining = Number(order?.remaining_payment) || 0;
  const storeCreditUsed = Number(order?.store_credit_used) || 0;
  // Exchange (r42): this order is an exchange order (SB-…-E) for the items given back.
  const [exchangeCtx] = useState(() => readExchangeContext());
  const exchangeCreditUsed = exchangeCtx ? Number(order?.exchange_credit) || 0 : 0;
  // const loyaltyPointsRedeemed = Number(order?.loyalty_points_redeemed) || 0;
  // const loyaltyDiscount = Number(order?.loyalty_discount) || 0;

  const pricing = {
    discountPercent, discountAmount, netPayable, remaining, storeCreditUsed,
    // loyaltyPointsRedeemed, loyaltyDiscount 
  };

  // Signed: place it. Not signed: ask once, so a missed signature is never an accident.
  const signAndPlace = () => {
    if (autoSigned) { handleAutoSignature(); return; }
    if (signed && sigRef.current && !sigRef.current.isEmpty()) { saveSignatureAndContinue(); return; }
    showPopup({
      type: "confirm",
      title: "No signature yet",
      message: "Ask the client to sign, or auto sign with the Sheetal Batra logo.",
      confirmText: "Auto sign and place",
      cancelText: "Go back and sign",
      onConfirm: handleAutoSignature,
      onCancel: () => padBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }),
    });
  };

  const handlePlaceOrder = () => {
    if (loading || isSubmitting.current) return;
    // Stock orders have no customer: no signature and no PDF to send.
    if (isStockOrder) {
      sendPdfRef.current = false;
      handleAutoSignature();
      return;
    }
    // Exhibition order mandatory fields gate
    if (isExhibition && (!exbName.trim() || !sbRepName.trim())) {
      showPopup({
        type: "warning",
        title: "Missing Required Fields",
        message: "EXB Name and SA Name are required to place an exhibition order.",
        confirmText: "OK",
      });
      return;
    }
    if (isPrivateSA) {
      // Decided before placing, so there is no popup after the order is saved.
      showPopup({
        type: "confirm",
        title: "Send PDF to Client?",
        message: "Do you want to send the order PDF to the client via WhatsApp after placing the order?",
        confirmText: "Yes, Send",
        cancelText: "No, Skip",
        onConfirm: () => { sendPdfRef.current = true; setTimeout(signAndPlace, 0); },
        onCancel: () => { sendPdfRef.current = false; setTimeout(signAndPlace, 0); },
      });
      return;
    }
    sendPdfRef.current = true; // regular SA: always send the PDF
    signAndPlace();
  };

  // ============================================================
  // SHARED: Process order after signature URL is obtained
  // ============================================================

  const processOrderWithSignature = async (signatureUrl) => {
    // ✅ Prevent double submission — once an insert succeeds, the lock stays held
    // for the rest of this component's lifecycle (orderInsertSucceeded). For
    // pre-insert failures (validation, network), the lock is released in finally
    // so the user can retry.
    if (isSubmitting.current) return;
    isSubmitting.current = true;
    let orderInsertSucceeded = false;

    try {
    // ✅ BLOCK if no salesperson data
    if (!order.salesperson && !order.salesperson_email) {
      const spSession = sessionStorage.getItem("currentSalesperson");
      if (!spSession) {
        showPopup({
          title: "Error",
          message: "Salesperson data is missing. Please login again from Associate Dashboard.",
          type: "error",
          confirmText: "Ok",
        });
        setLoading(false);
        return;
      }
    }
    const emptyFields = checkEmptyFields(order);
    if (emptyFields.length > 0) {
    }

    setLoadingMessage("Validating order data...");

    // 2️⃣ PREPARE ORDER DATA
    const normalizedOrder = {
      ...order,
      discount_percent: pricing.discountPercent,
      discount_amount: pricing.discountAmount,
      grand_total_after_discount: pricing.netPayable,
      net_total: pricing.netPayable,
      remaining_payment: pricing.remaining,
      signature_url: signatureUrl,
      created_at: getISTTimestamp(),
      delivery_date: toISODate(order.delivery_date),
      join_date: toISODate(order.join_date),
      billing_date: toISODate(order.billing_date),
      expected_delivery: toISODate(order.expected_delivery),
    };


    // ✅ SALESPERSON VALIDATION & AUTO-FILL
    // Check if salesperson data is missing and try to recover it
    const missingSalesperson = !normalizedOrder.salesperson || !normalizedOrder.salesperson_email;
    const missingStore = !normalizedOrder.salesperson_store;

    if (missingSalesperson || missingStore) {
      setLoadingMessage("Fetching salesperson data...");

      try {
        // Try 1: Get from sessionStorage (currentSalesperson)
        const savedSP = sessionStorage.getItem("currentSalesperson");
        if (savedSP) {
          const spData = JSON.parse(savedSP);
          if (!normalizedOrder.salesperson && spData.name) {
            normalizedOrder.salesperson = spData.name;
          }
          if (!normalizedOrder.salesperson_email && spData.email) {
            normalizedOrder.salesperson_email = spData.email.toLowerCase();
          }
          if (!normalizedOrder.salesperson_phone && spData.phone) {
            normalizedOrder.salesperson_phone = spData.phone;
          }
          if (!normalizedOrder.salesperson_store && spData.store) {
            normalizedOrder.salesperson_store = spData.store;
          }
        }

        // Try 2: Get from associateSession and fetch from database
        if (!normalizedOrder.salesperson_email) {
          const associateSession = sessionStorage.getItem("associateSession");
          if (associateSession) {
            const session = JSON.parse(associateSession);
            const associateEmail = session?.user?.email;
            if (associateEmail) {
              const { data: spData } = await supabase
                .from("salesperson")
                .select("saleperson, email, phone, store_name")
                .eq("email", associateEmail.toLowerCase())
                .single();

              if (spData) {
                normalizedOrder.salesperson = spData.saleperson;
                normalizedOrder.salesperson_email = spData.email.toLowerCase();
                normalizedOrder.salesperson_phone = spData.phone;
                normalizedOrder.salesperson_store = spData.store_name;
              }
            }
          }
        }

        // Try 3: If we have email but missing other data, fetch from salesperson table
        if (normalizedOrder.salesperson_email && (!normalizedOrder.salesperson || !normalizedOrder.salesperson_store)) {
          const { data: spData } = await supabase
            .from("salesperson")
            .select("saleperson, email, phone, store_name")
            .eq("email", normalizedOrder.salesperson_email.toLowerCase())
            .single();

          if (spData) {
            if (!normalizedOrder.salesperson) normalizedOrder.salesperson = spData.saleperson;
            if (!normalizedOrder.salesperson_store) normalizedOrder.salesperson_store = spData.store_name;
            if (!normalizedOrder.salesperson_phone) normalizedOrder.salesperson_phone = spData.phone;
          }
        }

        // Normalize email to lowercase
        if (normalizedOrder.salesperson_email) {
          normalizedOrder.salesperson_email = normalizedOrder.salesperson_email.toLowerCase();
        }

      } catch (e) {
      }
    } else {
      // Even if we have salesperson data, normalize email to lowercase
      if (normalizedOrder.salesperson_email) {
        normalizedOrder.salesperson_email = normalizedOrder.salesperson_email.toLowerCase();
      }
    }

    // Hard requirement: by this point one of the 3 recovery passes above
    // should have set salesperson_store. If none did, refuse to write — a
    // silent default would mis-attribute the order's store and pollute
    // store-wise dashboards (e.g. Ludhiana order showing under Delhi).
    if (!normalizedOrder.salesperson_store || !String(normalizedOrder.salesperson_store).trim()) {
      console.error("Salesperson store could not be resolved. Aborting order placement.", {
        salesperson: normalizedOrder.salesperson,
        salesperson_email: normalizedOrder.salesperson_email,
      });
      showPopup({
        title: "Salesperson Store Missing",
        message: "Could not determine the salesperson's store. Please return to the dashboard and start over. If this persists, contact admin to verify the salesperson profile has a store assigned.",
        type: "error",
        confirmText: "Ok",
      });
      setLoading(false);
      return;
    }

    setLoadingMessage("Saving order...");

    // Remove measurement saving flags from order data
    let { save_measurements, measurements_to_save, store_credit_remaining, ...orderDataToInsert } = normalizedOrder;

    // ============================================================
    // PRIVATE ORDER GUARD — defense in depth
    // ============================================================
    // The client may report `isPrivateSA = true` (read from sessionStorage), but
    // sessionStorage is tamper-able. Before trusting that, re-fetch the SA's
    // designation from the database using their email. Only if the DB confirms
    // "Private SA" do we treat this as a private order. This prevents:
    //  - A non-Private SA spoofing a private (₹0) order
    //  - A regular order's monetary fields leaking into a private order
    let isConfirmedPrivateOrder = false;
    // Stock orders are not customer/private orders — skip the entire Private SA
    // verification block. The is_stock_order flag is already set on the payload
    // by ProductForm.
    if (isPrivateSA && !isStockOrder) {
      // Client claims Private SA — verify it against the DB before accepting.
      if (!normalizedOrder.salesperson_email) {
        showPopup({
          title: "Cannot Verify Private Order",
          message: "Salesperson email is missing — cannot confirm this is a private order. Please log in again from the dashboard.",
          type: "error",
          confirmText: "OK",
        });
        setLoading(false);
        return;
      }
      try {
        const { data: spRow, error: spErr } = await supabase
          .from("salesperson")
          .select("designation")
          .eq("email", normalizedOrder.salesperson_email.toLowerCase())
          .single();
        if (spErr) throw spErr;
        isConfirmedPrivateOrder = spRow?.designation === "Private SA";
      } catch (err) {
        // Lookup failed (network/RLS) — fail closed: do not place a private order without confirming permission
        console.error("Could not verify SA designation:", err);
        showPopup({
          title: "Verification Failed",
          message: "Could not verify private-order permission. Please retry — if the problem continues, log in again.",
          type: "error",
          confirmText: "OK",
        });
        setLoading(false);
        return;
      }

      if (!isConfirmedPrivateOrder) {
        // Client said Private SA but DB disagrees — block the order outright.
        // Accepting it would let a regular SA spoof a private-order flag via tampered sessionStorage.
        console.warn("Private SA flag mismatch: sessionStorage said yes, DB said no. Blocking order.");
        showPopup({
          title: "Order Blocked",
          message: "Your account is not configured for private orders. Please re-login from the dashboard and try again.",
          type: "error",
          confirmText: "OK",
        });
        setLoading(false);
        return;
      }
    }

    if (isConfirmedPrivateOrder) {
      // Confirmed Private SA — flag the order so it's auditable later.
      // Note: monetary fields are NOT zeroed here. Private orders zero out only
      // the product's BASE price (handled in ProductForm.js); extras and the
      // SA's "additional customizations" line items still carry their real
      // prices and roll up into grand_total. Forcing all amounts to 0 here
      // would erase the SA's pricing for those add-ons.
      orderDataToInsert.is_private_order = true;
    } else {
      // Explicitly mark non-private orders as such for clear audit trail
      orderDataToInsert.is_private_order = false;
    }

    // Exhibition orders — persist the EXB metadata captured on this screen.
    // The form-side gate already enforces these are non-empty when isExhibition.
    if (isExhibition) {
      orderDataToInsert.exb_name = exbName.trim();
      orderDataToInsert.sb_representative_name = sbRepName.trim();
    }

    // Link the order to the Active Exhibition it was started from (point 5),
    // and store Net SB Revenue (point 6): gross × (1 − commission%/100), computed
    // once here so managerial dashboards can read it without re-deriving.
    // The exhibitionOrder session blob is set by ExhibitionPanel's "+ New Order".
    try {
      const exbCtx = JSON.parse(sessionStorage.getItem("exhibitionOrder") || "null");
      if (exbCtx?.exhibition_id) {
        orderDataToInsert.exhibition_id = exbCtx.exhibition_id;
        // Backfill EXB metadata from the chosen exhibition if not typed in.
        if (!orderDataToInsert.exb_name && exbCtx.exhibition_name) orderDataToInsert.exb_name = exbCtx.exhibition_name;
        if (!orderDataToInsert.sb_representative_name && exbCtx.sb_representative) orderDataToInsert.sb_representative_name = exbCtx.sb_representative;

        // Net SB Revenue off the order's headline value (net payable / grand total).
        const gross = Number(orderDataToInsert.net_total ?? orderDataToInsert.grand_total_after_discount ?? orderDataToInsert.grand_total ?? 0) || 0;
        const split = Number(exbCtx.commission_split) || 0;
        orderDataToInsert.net_sb_revenue = Math.round(gross * (1 - split / 100));
      }
    } catch { /* ignore malformed session */ }

    // STOCK ORDER FLAG — propagate to the row so dashboards can filter on it.
    // Re-verify the permission HERE, at the write boundary, not just where the
    // button is drawn. Hiding the sidebar item is cosmetic: the mode lives in
    // sessionStorage, so a flag set before the permission was revoked (or an
    // abandoned flow resumed via Back) would otherwise still raise a stock
    // order. Fail loudly rather than silently downgrading to a client order —
    // a stock order written as a priced customer order corrupts revenue.
    if (isStockOrder) {
      // The Private-SA block above carries its own email guard, but it is
      // skipped for stock orders — so check here before querying.
      const spEmail = (normalizedOrder.salesperson_email || "").toLowerCase();
      if (!spEmail) {
        throw Object.assign(new Error(
          "Salesperson email is missing — cannot verify stock-order permission. Please log in again from the dashboard."
        ), { userFacing: true });
      }
      const { data: spPerm, error: spPermError } = await supabase
        .from("salesperson")
        .select("can_place_stock_orders")
        .eq("email", spEmail)
        .maybeSingle();
      if (spPermError) throw spPermError;
      if (!spPerm?.can_place_stock_orders) {
        clearOrderMode();
        throw Object.assign(new Error(
          "You no longer have permission to place stock orders. This order was not saved. Please start a new order."
        ), { userFacing: true });
      }
      orderDataToInsert.is_stock_order = true;
    } else {
      // Non-stock orders never carry an explicit head — the override is a
      // stock-only feature and the channel resolver owns every other order.
      // Stripped at the write boundary (not just left unset) so an abandoned
      // stock flow resumed as a client order cannot smuggle the field through
      // sessionStorage and silently reroute a real customer order's
      // escalations. Same reasoning as the stock-permission re-check above.
      delete orderDataToInsert.production_head_designation;
    }

    // The same order open in another tab, or come back to with Back or a refresh.
    const alreadyNo = placedAs(normalizedOrder.items || order.items);
    if (alreadyNo) {
      throw Object.assign(new Error(
        `This order was already placed as ${alreadyNo}. It was not saved a second time. Please go back to the dashboard.`
      ), { userFacing: true });
    }

    // Archived or switched off in the Stock Room since it was added.
    const offSale = await linesOffSale(normalizedOrder.items || order.items || []);
    if (offSale.length) throw Object.assign(new Error(offSaleMessage(offSale)), { userFacing: true });

    // Release 40 (catalogue step 4): ready pieces of new-style designs are
    // checked again here, just before placing. Two people can sell the last
    // piece; the one who places second is asked to make it to order instead.
    const shortLines = await shortReadyLines(normalizedOrder.items || order.items || []);
    if (shortLines.length) {
      const list = shortLines.map(({ line, have }) => `${line.product_name} (size ${line.size}): ${have} ready`).join("; ");
      throw Object.assign(new Error(
        `A ready piece has just been sold: ${list}. Please go back to the products page and choose Make to order or another size. This order was not saved.`
      ), { userFacing: true });
    }

    // Release 40 (plan 14.4): every custom piece on the order must still be
    // held for this SA (holding again extends it). If one has been taken, stop
    // before an order number is made.
    const customIds = (normalizedOrder.items || order.items || []).map((it) => it.custom_piece_id).filter(Boolean);
    for (const it of (normalizedOrder.items || order.items || []).filter((x) => x.custom_piece_id)) {
      try {
        await holdCustomPiece(it.custom_piece_id, JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}").name);
      } catch (e) {
        throw Object.assign(new Error(
          `Custom piece ${it.custom_piece_code || ""} is no longer available (${e.message}). Please go back and remove it. This order was not saved.`
        ), { userFacing: true });
      }
    }

    setLoadingMessage("Generating invoice PDFs...");

    let insertedOrder;
    if (exchangeCtx) {
      // 3-4 EXCHANGE ORDER (r42): one database call numbers it SB-…-E, links it to
      // the original order and its items, and gives any value left over as store credit.
      const newValue = (Number(orderDataToInsert.net_total) || 0) + (Number(orderDataToInsert.store_credit_used) || 0)
        + (Number(orderDataToInsert.exchange_credit) || 0);
      const { data: exchangeRow, error: exchangeError } = await supabase.rpc("create_exchange_order", {
        p_original_id: exchangeCtx.originalId,
        p_order: orderDataToInsert,
        p_exchange: { ...exchangeCtx.exchange, new_value: newValue },
      });
      if (exchangeError) {
        console.error("❌ Exchange order error:", exchangeError);
        const shown = new Error(cleanError(exchangeError));
        shown.userFacing = true;
        throw shown;
      }
      insertedOrder = exchangeRow;
    } else {
      // 3️⃣ GENERATE ORDER NUMBER
      // Stock orders use the 'Internal' store key, which the RPC maps to the
      // STOCK prefix (e.g. SB-STOCK-MMYY-000001).
      // salesperson_store is guaranteed non-empty by the guard above (line 338).
      // For stock orders, force the "Internal" namespace regardless.
      const rpcStore = isStockOrder ? "Internal" : normalizedOrder.salesperson_store;
      const { data: orderNo, error: orderNoError } = await supabase.rpc(
        "generate_order_no",
        { p_store: rpcStore }
      );

      if (orderNoError) {
        console.error("❌ Order number generation error:", orderNoError);
        throw orderNoError;
      }

      // ✅ Validate order number was generated
      if (!orderNo) {
        console.error("❌ Order number is null/empty");
        throw new Error("Failed to generate order number. Please try again.");
      }

      // 3.5️⃣ DUPLICATE CHECK — prevent back/reload double submission
      // Stock orders have no customer (user_id is null), so the user_id-keyed
      // duplicate check below doesn't apply. Skip it for stock.
      const istNow = Date.now() + (5.5 * 60 * 60 * 1000);
      const thirtySecondsAgo = new Date(istNow - 30 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      const { data: recentOrders } = isStockOrder
        ? { data: [] }
        : await supabase
          .from("orders")
          .select("id, order_no, grand_total, items")
          .eq("user_id", order.user_id)
          .gte("created_at", thirtySecondsAgo)
          .limit(3);

      if (recentOrders && recentOrders.length > 0) {
        const currentItem = normalizedOrder.items?.[0] || order.items?.[0] || {};
        const isDupe = recentOrders.some(recent => {
          if (Number(recent.grand_total) !== Number(normalizedOrder.grand_total)) return false;
          const recentItem = recent.items?.[0] || {};
          return (
            recentItem.product_name === currentItem.product_name &&
            recentItem.top === currentItem.top &&
            recentItem.bottom === currentItem.bottom &&
            recentItem.top_color?.name === currentItem.top_color?.name &&
            recentItem.bottom_color?.name === currentItem.bottom_color?.name &&
            recentItem.size === currentItem.size
          );
        });

        if (isDupe) {
          const match = recentOrders[0];
          showPopup({
            title: "Order Already Placed",
            message: `Your order (${match.order_no}) was already placed successfully.`,
            type: "warning",
            confirmText: "OK",
          });
          setLoading(false);
          return;
        }
      }

      // 4️⃣ INSERT ORDER
      const { data: insertedRow, error: insertError } = await supabase
        .from("orders")
        .insert({ ...orderDataToInsert, order_no: orderNo, status: "order_received" })
        .select()
        .single();

      if (insertError) {
        console.error("❌ Order insert error:", insertError);
        console.error("❌ Error details:", JSON.stringify(insertError, null, 2));
        // The database refuses an order that uses more store credit than the client
        // has (r31_01). That reason is shown as it is, so the team knows what to fix.
        if (/store credit/i.test(insertError.message || "")) {
          const shown = new Error(insertError.message);
          shown.userFacing = true;
          throw shown;
        }
        throw insertError;
      }
      insertedOrder = insertedRow;
    }

    if (!insertedOrder) {
      console.error("❌ No order returned after insert");
      throw new Error("Order insert failed");
    }

    // ✅ ORDER PERSISTED — from this point on, never allow another insert attempt
    // for this component instance. The lock will not be released by `finally` below.
    orderInsertSucceeded = true;
    rememberPlaced(normalizedOrder.items || order.items, insertedOrder.order_no);

    // Release 59: the ready pieces leave the locations chosen on the order. Before
    // the PDFs, so a location that was emptied meanwhile prints as "to confirm".
    if (!isStockOrder) {
      const placedItems = await takeFromPlaces(insertedOrder.id, insertedOrder.items);
      if (placedItems) {
        insertedOrder = { ...insertedOrder, items: placedItems };
        if (normalizedOrder.items) normalizedOrder.items = normalizedOrder.items.map((it, i) => (it?.stock_place ? { ...it, stock_place: placedItems[i]?.stock_place } : it));
      }
    }

    // 4.1 STORE CREDIT, straight after the order is saved
    // The database takes the credit off in the same moment the order is saved
    // (r31_01), so it can no longer be skipped by a closed page or a failed step
    // below. This only confirms it, and does it the old way if r31_01 is not run.
    // It used to save a balance remembered from when the form opened, which also
    // went wrong when another change happened in between.
    if (Number(order.store_credit_used) > 0) {
      try {
        await settleCreditUsedOnOrder(insertedOrder.id, order.user_id, order.store_credit_used);
      } catch (err) {
        console.error("❌ Store credit deduction error:", err);
        showPopup({
          title: "Store Credit Not Updated",
          message: `Order ${insertedOrder.order_no} is placed, but the client's store credit balance could not be reduced. Please tell the admin team before the client uses it again.`,
          type: "warning",
          confirmText: "OK",
        });
      }
    }


    // Clear the exhibition-order context so it doesn't leak into the next order.
    // (The order-placed screen gets a copy, for another order at the same exhibition.)
    const exhibitionBlob = sessionStorage.getItem("exhibitionOrder");
    sessionStorage.removeItem("exhibitionOrder");

    // 4.5️⃣ GENERATE ORDER COMPONENTS (for barcode tracking)
    // An exchange for a different product waits for the returned piece: its
    // barcodes are made when the piece is accepted (ExchangePanel).
    if (insertedOrder.production_waits) {
      console.log("Exchange order waits for the returned piece: barcodes later");
    } else try {
      const { generateOrderComponents } = await import("../utils/barcodeService");
      const orderForComponents = {
        ...insertedOrder,
        items: normalizedOrder.items || order.items || [],
      };
      const components = await generateOrderComponents(orderForComponents);
      console.log(`✅ Generated ${components.length} components for barcode tracking`);
    } catch (compError) {
      console.error("❌ Component generation failed (non-blocking):", compError);
      // Non-blocking — order is already placed, components can be created later
    }

    // 4.6 ADVANCE PROOF (Release 12) — as soon as the order exists (the file
    //     is stored under its id), so closing the app later loses nothing.
    //     Runs as the customer's session; r12_02 lets the order's owner add an
    //     advance proof in its first hour. Never blocks: a failure is shown on
    //     the order-placed screen and the SA adds it from Update Payment.
    const advanceProof = await uploadPendingAdvanceProofs(
      insertedOrder, advanceParts, normalizedOrder.salesperson_email || null);

    // 4.65 One-time zero-advance code: mark it used for this order. Never
    //      blocks — the order is already saved.
    if (advanceWaiverCode) {
      try {
        const { data: used, error: useErr } = await supabase.rpc("use_advance_waiver", {
          p_code: advanceWaiverCode, p_order_id: insertedOrder.id,
        });
        if (useErr || !used?.success) console.error("Zero-advance code not marked used:", useErr || used);
      } catch (e) {
        console.error("Zero-advance code not marked used:", e);
      }
    }

    // 4.7 SBFREESHIP log (Release 18) — never throws, never blocks.
    if (shippingWaiver) {
      await logShippingWaiver(insertedOrder, shippingWaiver, normalizedOrder.salesperson_email || null);
    }

    // The order exists now: its draft goes, and the next order reads the
    // customer's history again.
    await removeOrderDraft();
    forgetCustomerInsights();

    setLoadingMessage("Sending confirmation...");

    // 5️⃣.0 GENERATE PDFs & SEND WHATSAPP
    const orderWithItems = {
      ...insertedOrder,
      items: normalizedOrder.items || order.items || [],
    };

    // generateAllPdfs writes customer_url/warehouse_urls to the row, so the
    // `insertedOrder` snapshot taken before it still has them null. Everything
    // below (notification attachments, the ORDER_PLACED WhatsApp) must read the
    // returned URLs, not the stale snapshot.
    let pdfUrls = null;
    try {
      pdfUrls = await generateAllPdfs(orderWithItems);
    } catch (pdfError) {
      console.error("❌ PDF generation failed:", pdfError);
    }

    // 5️⃣.05 SEND NOTIFICATION — Order Placed (#13)
    try {
      const items = normalizedOrder.items || order.items || [];
      const source = items.some(i => i.sync_enabled) ? "Shopify" :
        order.is_b2b ? "B2B" : "Offline";

      // PDF attachments come from the generateAllPdfs return value (see above).
      const notifAttachments = [];
      if (pdfUrls?.customer_url) {
        notifAttachments.push({ type: "order_pdf", url: pdfUrls.customer_url });
      }
      pdfUrls?.warehouse_urls?.forEach(url => {
        notifAttachments.push({ type: "order_pdf", url });
      });

      await sendNotification(NOTIFICATION_TYPES.ORDER_PLACED, {
        orderId: insertedOrder.id,
        orderNo: insertedOrder.order_no,
        metadata: {
          client_name: normalizedOrder.delivery_name,
          is_urgent: normalizedOrder.is_urgent || false,
          source,
          store: storeNameOf(normalizedOrder.salesperson_store),
          // Pass the flag rather than leaving the template to infer stock from
          // the order number — the flag is authoritative (a stock order can
          // carry a store prefix; see migration 42).
          is_stock_order: insertedOrder.is_stock_order === true,
        },
        attachments: notifAttachments,
      });

      // Notify Private SA — if Private store order
      if (normalizedOrder.salesperson_store === "Private") {
        sendNotification(NOTIFICATION_TYPES.PVT_ORDER_PLACED, {
          orderId: insertedOrder.id,
          orderNo: insertedOrder.order_no,
          metadata: {
            client_name: normalizedOrder.delivery_name,
            is_urgent: normalizedOrder.is_urgent || false,
            store: "Private",
          },
        }).catch(err => console.error("PVT notification error:", err));
      }

      // WhatsApp to client — Order Placed. Skipped when the SA chose not to send
      // the PDF, and when the PDF failed to generate: the template's only button
      // is the PDF link, so sending without a URL delivers a dead button.
      // No invoice on WhatsApp above ₹1,99,999 (client, temporary).
      if (sendPdfRef.current && pdfUrls?.customer_url && canSendInvoiceOnWhatsApp(insertedOrder)) {
        sendWhatsApp({
          customerName: normalizedOrder.delivery_name,
          customerPhone: normalizedOrder.delivery_phone,
          customerCountry: normalizedOrder.delivery_country,
          template: WA_TEMPLATES.ORDER_PLACED,
          pdfUrl: pdfUrls.customer_url,
        }).catch(err => console.error("WA order placed error:", err));
      }
    } catch (notifErr) {
      console.error("❌ Notification error (non-blocking):", notifErr);
    }

    // 5️⃣.1 SAVE CUSTOMER MEASUREMENTS
    if (order.save_measurements && order.measurements_to_save) {
      try {
        const { error: measurementError } = await supabase
          .from("customer_measurements")
          .insert({
            customer_id: order.user_id,
            measurements: order.measurements_to_save,
            order_id: insertedOrder.id,
            created_at: new Date().toISOString(),
          });

        if (measurementError) {
          console.error("❌ Measurement save error:", measurementError);
        }
      } catch (err) {
        console.error("❌ Measurement save exception:", err);
      }
    } else {
    }

    // 5️⃣.3 LOYALTY POINTS: Award + Deduct
    // try {
    //   // Calculate points earned: 5 pts per ₹10 spent = 0.5 per ₹1
    //   // Base it on net amount actually paid (after all discounts, credits, loyalty discount)
    //   const amountForPoints = Math.max(0, (Number(order.net_total) || 0) - loyaltyDiscount);
    //   const pointsEarned = Math.floor(amountForPoints * 0.5);

    //   // Get current loyalty points
    //   const { data: currentProfile } = await supabase
    //     .from("profiles")
    //     .select("loyalty_points")
    //     .eq("id", order.user_id)
    //     .single();

    //   const currentPoints = Number(currentProfile?.loyalty_points) || 0;
    //   const pointsAfterRedeem = currentPoints - loyaltyPointsRedeemed;
    //   const newPoints = Math.max(0, pointsAfterRedeem) + pointsEarned;

    //   // Update profile with new points
    //   await supabase
    //     .from("profiles")
    //     .update({ loyalty_points: newPoints })
    //     .eq("id", order.user_id);

    //   // Update order with points earned
    //   await supabase
    //     .from("orders")
    //     .update({ loyalty_points_earned: pointsEarned })
    //     .eq("id", insertedOrder.id);

    //   console.log(`✅ Loyalty: Earned ${pointsEarned} pts, Redeemed ${loyaltyPointsRedeemed} pts, New balance: ${newPoints} pts`);
    // } catch (loyaltyErr) {
    //   console.error("❌ Loyalty points error:", loyaltyErr);
    //   // Non-blocking — order is already placed
    // }

    // 6️⃣ REDUCE INVENTORY
    try {
      // Stock orders are PROCUREMENT — they buy pieces INTO inventory, so
      // placement must not reserve or subtract anything. Without this guard a
      // stock order for 10 pieces REMOVED 10, the exact opposite of intent, and
      // nothing ever added them back: restoreOrderInventory.js:22-25 skips stock
      // orders on the stated assumption that placement never decremented — an
      // assumption this line is what makes true.
      //
      // The credit happens once, on completion, via the stock_receipts ledger in
      // db/barcode_system/v2/71_stock_order_receipts.sql.
      const items = (isStockOrder ? [] : normalizedOrder.items || order.items || []);

      // Release 40: custom pieces from stock are sold (they were held above).
      if (customIds.length) {
        try {
          const sold = await sellCustomPieces(customIds, insertedOrder?.order_no);
          const notSold = (sold || []).filter((r) => r.result !== "sold");
          if (notSold.length) console.warn("Custom pieces not marked sold:", notSold);
        } catch (e) {
          console.warn("Custom pieces not marked sold:", e.message);
        }
        writeCustomHolds([]);
      }

      // Release 35: scanned pieces become sold. A piece whose hold already
      // lowered the stock (Shopify for LXRTS, products.inventory for a custom
      // piece) is skipped below so the same garment is never taken off twice.
      // Any failure here returns {} and the order lowers stock the old way.
      const pieceCodes = items.map((it) => it.stock_piece_code).filter(Boolean);
      const soldPieces = await sellStockPieces(pieceCodes, insertedOrder?.order_no);
      writeHeldCodes([]);

      for (const item of items) {
        if (!item.product_id) {
          continue;
        }
        if (item.stock_piece_code && soldPieces[String(item.stock_piece_code).toUpperCase()]?.stock_done) {
          continue;
        }

        const quantityOrdered = item.quantity || 1;

        // Release 40: a new-style design line lowers only a ready piece (its
        // exact combination and size); made to order lowers nothing.
        const action = stockActionFor(item);
        if (action.kind === "none") continue;
        if (action.kind === "design-ready") {
          await moveDesignReadyStock(item, -1, { source: "order-placed", orderNo: insertedOrder?.order_no });
          continue;
        }

        if (item.sync_enabled) {
          // Sync product logic
          const { data: variants, error: fetchError } = await supabase
            .from("product_variants")
            .select("id, inventory, size")
            .eq("product_id", item.product_id)
            .eq("size", item.size)
            .gt("inventory", 0)
            .order("inventory", { ascending: false })
            .limit(1);

          if (fetchError) {
            console.error(`   ❌ Variant fetch error:`, fetchError);
            continue;
          }

          if (variants && variants.length > 0) {
            const variant = variants[0];
            const newInventory = Math.max(0, variant.inventory - quantityOrdered);

            const { error: updateError } = await supabase
              .from("product_variants")
              .update({ inventory: newInventory })
              .eq("id", variant.id);

            if (updateError) {
              console.error(`   ❌ Variant update error:`, updateError);
            }
          } else {
          }

          // Shopify sync: lower the same size on Shopify. The function reads
          // Shopify's current number, applies -qty, writes the result back to
          // product_variants and logs it; a failure is recorded for retry and
          // never blocks the order.
          try {
            const sync = await changeShopifyStock(item.product_id, item.size, -quantityOrdered, {
              source: "order-placed", orderNo: insertedOrder?.order_no,
            });
            if (!sync.ok) console.error("   ❌ Shopify reduce failed:", sync.error);
          } catch (shopifyErr) {
            console.error("   ❌ Shopify sync error:", shopifyErr);
          }
        } else {
          // Regular product logic
          const { data: productData, error: fetchError } = await supabase
            .from("products")
            .select("inventory, name")
            .eq("id", item.product_id)
            .single();

          if (!fetchError && productData) {
            const currentInventory = productData.inventory || 0;
            const newInventory = Math.max(0, currentInventory - quantityOrdered);

            const { error: updateError } = await supabase
              .from("products")
              .update({ inventory: newInventory })
              .eq("id", item.product_id);

            if (updateError) {
              console.error(`   ❌ Product update error:`, updateError);
            }
          } else {
            console.error("   ❌ Product fetch error:", fetchError);
          }
        }
      }
    } catch (inventoryError) {
      console.error("❌ Inventory update exception:", inventoryError);
    }

    // 7️⃣ CLEAR SESSION & NAVIGATE
    // Clear every order-mode flag and draft, not just the stock one, so the
    // next order raised in this tab starts from a clean slate.
    clearOrderMode();
    clearExchangeContext();

    navigate("/order-placed", {
      state: { order: { ...insertedOrder, items: insertedOrder.items || [] }, advanceProof, exhibition: exhibitionBlob, wasExchange: !!exchangeCtx },
      replace: true,
    });
    } finally {
      // Release the lock ONLY if the order was not yet inserted. If insert
      // succeeded, keep the lock held forever (for this component instance) so
      // post-insert side-effects (PDFs, popup callbacks) cannot trigger a
      // duplicate insert.
      if (!orderInsertSucceeded) {
        isSubmitting.current = false;
      }
    }
  };

  // ============================================================
  // CANVAS SIGNATURE: Upload signature and process order
  // ============================================================
  const saveSignatureAndContinue = async () => {
    try {
      setLoading(true);
      setLoadingMessage("Uploading signature...");

      const blob = await compressSignature(sigRef.current);
      const path = `${user.id}/signature_${Date.now()}.jpg`;

      const { error: sigError } = await supabase.storage
        .from("signature")
        .upload(path, blob, { upsert: true, contentType: "image/jpeg" });

      if (sigError) {
        console.error("❌ Signature upload error:", sigError);
        throw sigError;
      }

      const { data: sigData } = supabase.storage.from("signature").getPublicUrl(path);

      // Process order with uploaded signature URL
      await processOrderWithSignature(sigData.publicUrl);

    } catch (e) {
      console.error("❌ Error message:", e.message);
      console.error("❌ Error stack:", e.stack);
      console.error("❌ Full error:", e);
      showPopup({
        // Deliberate, user-actionable errors (e.g. stock-order permission
        // revoked) carry their own message; everything else stays generic.
        title: e?.userFacing ? "Order Not Placed" : "Failed",
        message: e?.userFacing ? e.message : "Failed to place order.",
        type: "error",
        confirmText: "Ok",
      })
      // alert(e.message || "Failed to place order");
      setLoading(false);
    }
  };

  // ============================================================
  // AUTO SIGNATURE: Use logo image instead of canvas signature
  // ============================================================
  const handleAutoSignature = async () => {
    try {
      setLoading(true);
      setLoadingMessage("Processing...");

      // Use the logo URL directly as signature
      await processOrderWithSignature(AUTO_SIGNATURE_URL);

    } catch (e) {
      console.error("❌ Auto signature error:", e.message);
      showPopup({
        // Deliberate, user-actionable errors (e.g. stock-order permission
        // revoked) carry their own message; everything else stays generic.
        title: e?.userFacing ? "Order Not Placed" : "Failed",
        message: e?.userFacing ? e.message : "Failed to place order.",
        type: "error",
        confirmText: "Ok",
      })
      // alert(e.message || "Failed to place order");
      setLoading(false);
    }
  };

  if (!order) {
    return (
      <div className="of">
        {leaveDialog}<FlowTop title="Review" onLogo={askLeave} />
        <div className="of-body"><main className="of-main">
          <Section title="No order to review" hint="Start again from the dashboard, or open it from your drafts.">
            <button type="button" className="of-btn is-primary" onClick={askLeave}>Back to dashboard</button>
          </Section>
        </main></div>
      </div>
    );
  }

  // ==================== SCREEN (Release 46) ====================
  // Layout only: amounts, checks and placing the order come from the functions above.
  const homeDelivery = order.mode_of_delivery === "Home Delivery" || (order.items || []).some((it) => it.mode_of_delivery === "Home Delivery");
  const toPay = pricing.netPayable; // already after exchange credit and store credit
  const leftOver = exchangeCtx ? Number(exchangeCtx.returnedValue) - exchangeCreditUsed : 0;
  const payLabel = (m) => (m === "COD" ? "Cash" : m);

  return (
    <div className="of">
      {/* Popup Component */}
      {PopupComponent}
      {loading && (
        <div className="global-loader">
          <img src={Logo} alt="Loading" className="loader-logo" />
          <p>{loadingMessage}</p>
        </div>
      )}

      {leaveDialog}
      <FlowTop title="Review" step={isStockOrder ? undefined : 5} onBack={() => navigate(-1)} onLogo={askLeave} />

      <div className="of-body">
        <div className="of-head">
          {order.is_gifting && (
            <div className="of-note"><span><b>Gifting order</b>{order.gift_recipient_name ? ` for ${order.gift_recipient_name}` : ""}</span></div>
          )}
        </div>
        <main className="of-main">
          <Section title={`Products (${order.items?.length || 0})`}>
            <PreviewItems items={order.items} showPrices={!isStockOrder} />
          </Section>

          <Section title="Delivery">
            <dl className="of-facts">
              <Fact label="Deliver to">{storeNameOf(order.mode_of_delivery)}</Fact>
              {homeDelivery && (
                <>
                  <Fact label="Name">{order.delivery_name}</Fact>
                  <Fact label="Phone">{order.delivery_phone ? formatPhoneNumber(order.delivery_phone) : null}</Fact>
                  <Fact label="Email">{order.delivery_email}</Fact>
                  <Fact label="Address">{[order.delivery_address, order.delivery_city, order.delivery_state, order.delivery_pincode, order.delivery_country !== "India" && order.delivery_country].filter(Boolean).join(", ")}</Fact>
                </>
              )}
              <Fact label="Delivery notes">{order.delivery_notes}</Fact>
              {order.is_gifting && <Fact label="Gift contact">{order.gift_recipient_contact}</Fact>}
              <Fact label="Order notes">{order.comments}</Fact>
              {!isStockOrder && (
                <Fact label="Bill to">
                  {order.billing_same ? (homeDelivery ? "Same as the delivery address" : null)
                    : [order.billing_company, order.billing_gstin && `GSTIN ${order.billing_gstin}`, order.billing_address, order.billing_city, order.billing_state, order.billing_pincode].filter(Boolean).join(", ")}
                </Fact>
              )}
            </dl>
          </Section>

          {/* Exhibition orders only: EXB Name + SA Name are mandatory, saved to
              orders.exb_name and orders.sb_representative_name. */}
          {isExhibition && (
            <Section title="Exhibition">
              <div className="of-grid is-pairs">
                <Field label="Exhibition name" required>
                  <input id="exbName" type="text" className="of-input" aria-label="Exhibition name" value={exbName} onChange={(e) => setExbName(e.target.value)} />
                </Field>
                <Field label="SA name" required>
                  <input id="sbRepName" type="text" className="of-input" aria-label="SA name" value={sbRepName} onChange={(e) => setSbRepName(e.target.value)} />
                </Field>
              </div>
            </Section>
          )}

          {advanceParts.length > 0 && (
            <section className="of-card"><AdvanceProofPicker parts={advanceParts} /></section>
          )}

          {/* Signed on the page itself: one tap less, and the client sees what they sign for. */}
          {!isStockOrder && (
            <Section title="Signature" hint={autoSigned ? "Signed with the Sheetal Batra logo." : "Sign with a finger or a pen, or use auto sign."}
              action={autoSigned || signed
                ? <button type="button" className="of-btn" onClick={clearSignature} disabled={loading}>Clear</button>
                : <button type="button" className="of-btn is-strong" onClick={() => setAutoSigned(true)} disabled={loading}>Auto sign</button>}>
              <div className="of-sign-box" ref={(el) => { padBoxRef.current = el; if (el && !padWidth) padBox(el); }}>
                {autoSigned
                  ? <div className="of-sign-auto"><img src={Logo} alt="Sheetal Batra logo" /></div>
                  : padWidth > 0 && (
                    <SignatureCanvas key={padWidth} penColor="black" ref={sigRef} clearOnResize={false} onEnd={() => setSigned(true)}
                      canvasProps={{ width: padWidth, height: 200, className: "of-sign-pad", "aria-label": "Signature" }} />
                  )}
                {!signed && !autoSigned && <span aria-hidden="true">Sign here</span>}
              </div>
            </Section>
          )}
        </main>

        <aside className="of-side">
          {!isStockOrder && (
            <section className="of-card of-summary">
              <div className="of-card-head"><div><h2>Payment</h2></div></div>
              <dl className="of-totals">
                <div><dt>Order total</dt><dd>₹{formatIndianNumber(totalAmount)}</dd></div>
                {pricing.discountAmount > 0 && <div><dt>Collector code</dt><dd>− ₹{formatIndianNumber(pricing.discountAmount)}</dd></div>}
                {(shippingCharge > 0 || shippingWaiver) && (
                  <div><dt>Shipping</dt><dd>{shippingWaiver ? <><s>₹{formatIndianNumber(shippingWaiver.amount)}</s> waived</> : `+ ₹${formatIndianNumber(shippingCharge)}`}</dd></div>
                )}
                {exchangeCtx && <div><dt>Exchange credit ({exchangeCtx.originalNo})</dt><dd>− ₹{formatIndianNumber(exchangeCreditUsed)}</dd></div>}
                {pricing.storeCreditUsed > 0 && <div><dt>Store credit</dt><dd>− ₹{formatIndianNumber(pricing.storeCreditUsed)}</dd></div>}
                <div className="is-total"><dt>To pay</dt><dd>₹{formatIndianNumber(toPay)}</dd></div>
                <div><dt>Advance</dt><dd>− ₹{formatIndianNumber(advancePayment)}</dd></div>
                {(order.is_split_payment ? JSON.parse(order.payment_mode) : [{ mode: order.payment_mode, amount: advancePayment }])
                  .filter((sp) => sp.mode && Number(sp.amount) > 0)
                  .map((sp, idx) => <div key={idx} className="is-sub"><dt>Paid by {payLabel(sp.mode)}</dt><dd>₹{formatIndianNumber(sp.amount)}</dd></div>)}
                <div><dt>Balance later</dt><dd><b>₹{formatIndianNumber(pricing.remaining)}</b></dd></div>
                {leftOver > 0.5 && <div><dt>Left over, to store credit</dt><dd>₹{formatIndianNumber(leftOver)}</dd></div>}
              </dl>
            </section>
          )}
          <div className="of-actions">
            <p className="of-actions-total">{!isStockOrder && <><small>To pay</small><b>₹{formatIndianNumber(Math.round(toPay))}</b></>}</p>
            <button type="button" className="of-btn is-primary" disabled={loading} onClick={handlePlaceOrder}>
              {loading ? "Placing the order" : "Place order"}
            </button>
            <button type="button" className="of-btn" disabled={loading} onClick={() => navigate(-1)}>Go back and change</button>
          </div>
        </aside>
      </div>

    </div>
  );
}
