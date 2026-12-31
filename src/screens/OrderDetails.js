import React, { useCallback, useEffect, useMemo, useState } from "react";
import "./Screen6.css";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "../context/AuthContext";
import { Section, Field, Seg, FlowTop, FlowItems } from "./OrderForm/OrderFormUi";
import { birthdayText, useCustomerInsights } from "./OrderForm/CustomerStrip";
import OrderPreview from "./OrderForm/OrderPreview";
import useLeaveOrder from "./OrderForm/useLeaveOrder";
import useAutoDraft from "../hooks/useAutoDraft";
import { currentDraftId, isCustomerLogin } from "../utils/orderDraft";
import { SHOPMORE_CODES, discountExempt, spendOffers } from "../utils/orderOffers";
import { retailCodeSplit, withCodeLines, codeReach, codeLines, tidySkip } from "../utils/codeScope";
import CodeProducts, { codesProblem, noLines, shareNote } from "./OrderForm/CodeProducts";
import "./OrderForm/orderForm.css";
import formatIndianNumber from "../utils/formatIndianNumber";
import formatPhoneNumber from "../utils/formatPhoneNumber";
import formatDate from "../utils/formatDate";
import { SearchableSelect } from "../components/SearchableSelect";
import Popup from "../components/Popup";
import SplitPaymentModal from "../components/SplitPaymentModal";
import { STORE_ADDRESSES } from "../utils/shippingAddress";
import AdvanceProofPicker from "../components/AdvanceProofPicker";
import { advanceProofParts } from "../utils/paymentProofs";
import { isOrderMode } from "../utils/orderMode";
import useStockHoldKeepAlive from "../hooks/useStockHoldKeepAlive";
import { loadCatalogueSettings } from "../utils/catalogue/catalogueSettings";
import { minAdvancePctForOrder } from "../utils/catalogue/designPrice";
import { readExchangeContext } from "../utils/exchange";
import useOrderStep from "../hooks/useOrderStep";
import { storeNameOf } from "../utils/stores";
import { birthdayCodeProblem, isBirthdayMonth } from "../utils/birthdays";
import { loadCustomerInsights } from "../utils/customerInsights";

const COUNTRIES = [
  "India", "United States", "United Kingdom", "Canada", "Australia", "United Arab Emirates", "Singapore",
  "Bahrain", "Belgium", "Brazil", "China", "France", "Germany", "Hong Kong", "Indonesia", "Ireland", "Italy", "Japan",
  "Kenya", "Kuwait", "Malaysia", "Mauritius", "Nepal", "Netherlands", "New Zealand", "Oman", "Portugal", "Qatar",
  "Saudi Arabia", "South Africa", "South Korea", "Spain", "Sri Lanka", "Sweden", "Switzerland", "Thailand",
];
const countryOptions = COUNTRIES.map((c) => ({ label: c, value: c }));

// India: exactly 6 digits. Elsewhere postcodes have letters and other lengths
// ("SW1A 1AA", "90210"), and a few places have none.
const NO_POSTCODE = ["United Arab Emirates", "Hong Kong", "Qatar"];
const cleanPostcode = (country, v) => (country === "India" ? v.replace(/\D/g, "").slice(0, 6) : v.replace(/[^A-Za-z0-9 -]/g, "").toUpperCase().slice(0, 10));
const postcodeOk = (country, v) => {
  const t = String(v || "").trim();
  if (country === "India") return /^\d{6}$/.test(t);
  return t ? t.length >= 3 : NO_POSTCODE.includes(country);
};

const fetchIndiaAddressByPincode = async (pincode) => {
  try {
    const res = await fetch(
      `https://api.postalpincode.in/pincode/${pincode}`
    );
    const data = await res.json();

    if (
      data?.[0]?.Status === "Success" &&
      data[0].PostOffice?.length
    ) {
      return {
        state: data[0].PostOffice[0].State,
        city: data[0].PostOffice[0].District,
      };
    }
    return null;
  } catch (err) {
    console.error("Pincode lookup failed", err);
    return null;
  }
};


export default function OrderDetails() {
  useStockHoldKeepAlive(); // Release 35: scanned pieces stay held while the order is open
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const orderStep = useOrderStep("store", 2);
  const order = orderStep.stale ? undefined : location.state?.orderPayload;
  // Exchange (r42): the value given back is a credit on this order.
  const [exchangeCtx] = useState(() => readExchangeContext());
  const draftId = currentDraftId() || location.state?.draftId;

  const canDraft = !exchangeCtx && !isOrderMode("stock") && !isOrderMode("comms") && isCustomerLogin(user);
  const autoDraft = useAutoDraft({ customerId: user?.id, enabled: canDraft });
  const { askLeave, leaveDialog } = useLeaveOrder({ customerId: user?.id, canDraft, onDiscard: autoDraft.stop });
  const customerInfo = useCustomerInsights(isCustomerLogin(user) ? user?.id : null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const closePreview = useCallback(() => setPreviewOpen(false), []);

  const [profile, setProfile] = useState(null);
  const [selectedSP, setSelectedSP] = useState(null);

  // Popup state
  const [popup, setPopup] = useState({
    show: false,
    title: "",
    message: "",
    type: "info",
    confirmText: "OK",
    cancelText: "Cancel",
  });


  // Separate ref for pending confirm action (to avoid stale closure issues)
  const pendingActionRef = React.useRef(null);

  // Payment
  const [advancePayment, setAdvancePayment] = useState();
  const [discountPercent, setDiscountPercent] = useState(0);
  const [birthdayDiscount, setBirthdayDiscount] = useState(0);
  const [discountApplied, setDiscountApplied] = useState(false);
  const [birthdayApplied, setBirthdayApplied] = useState(false);
  const [appliedCode, setAppliedCode] = useState("");
  // Second regular-% discount slot — lets an SA stack two regular codes
  // (e.g. 10% + 20% = 30% off, additive). Mirrors the first slot.
  const [discountPercent2, setDiscountPercent2] = useState(0);
  const [discountApplied2, setDiscountApplied2] = useState(false);
  const [appliedCode2, setAppliedCode2] = useState("");
  // SHOPMORE flat-rupee discounts. Hardcoded (not in the discount table)
  // because they have a different math shape — flat amount + min-spend gate —
  // and don't fit the table's `percent`-only schema.
  const [flatDiscountAmount, setFlatDiscountAmount] = useState(0);
  const [flatDiscountCode, setFlatDiscountCode] = useState("");
  // Which products each code is on (utils/codeScope.js): { CODE: [unticked line indexes] }.
  // A code just added is on no product until staff choose them in the Codes window.
  const [codeSkip, setCodeSkip] = useState({});
  const [codeDrawer, setCodeDrawer] = useState(false);

  // SBFREESHIP (Release 18) — waives the international shipping charge. Not a
  // discount: it does not count toward the 2-code limit, so it clubs with any
  // discount codes. A reason is mandatory. The waiver is NOT part of the order
  // payload (orders gets shipping_charge = 0 as before); its log row is written
  // after the order is saved and can never block placement.
  const [shippingWaived, setShippingWaived] = useState(false);
  // One-time zero-advance code (db/meeting_points/zero_advance_code.sql).
  // Lets this order go through with ₹0 advance; NOT a discount. Validated by
  // check_advance_waiver, marked used after the order is saved.
  const [advanceWaiverCode, setAdvanceWaiverCode] = useState("");
  const [shippingWaiverReason, setShippingWaiverReason] = useState("");
  const [waiverModal, setWaiverModal] = useState(false);
  const [waiverReasonInput, setWaiverReasonInput] = useState("");

  const [profileMissing, setProfileMissing] = useState(false); // signed-in person has no customer profile
  // Store Credit
  const [storeCreditApplied, setStoreCreditApplied] = useState(false);
  const [availableStoreCredit, setAvailableStoreCredit] = useState(0);
  const [storeCreditExpiry, setStoreCreditExpiry] = useState(null);

  // Loyalty Points
  // const [availableLoyaltyPoints, setAvailableLoyaltyPoints] = useState(0);
  // const [loyaltyPointsApplied, setLoyaltyPointsApplied] = useState(false);
  // const [loyaltyPointsToRedeem, setLoyaltyPointsToRedeem] = useState(0);

  // Split Payment
  const [isSplitPayment, setIsSplitPayment] = useState(false);
  const [splitPayments, setSplitPayments] = useState([]);
  const [showSplitModal, setShowSplitModal] = useState(false);

  // Billing
  const [billingSame, setBillingSame] = useState(true);
  const [billingAddress, setBillingAddress] = useState("");
  const [billingCountry, setBillingCountry] = useState("India");
  const [billingCity, setBillingCity] = useState("");
  const [billingState, setBillingState] = useState("");
  const [billingPincode, setBillingPincode] = useState("");
  const [billingCompany, setBillingCompany] = useState("");
  const [billingGST, setBillingGST] = useState("");

  // Delivery
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryCountry, setDeliveryCountry] = useState("India");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryState, setDeliveryState] = useState("");
  const [deliveryPincode, setDeliveryPincode] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [paymentMode, setPaymentMode] = useState("UPI");
  // The non-cash parts of the advance being taken — each can carry a proof,
  // held until Place Order (Release 12, components/AdvanceProofPicker).
  const advanceParts = useMemo(() => advanceProofParts({
    advance_payment: advancePayment,
    payment_mode: isSplitPayment ? JSON.stringify(splitPayments) : paymentMode,
    is_split_payment: isSplitPayment,
    is_stock_order: isOrderMode("stock"),
  }), [advancePayment, paymentMode, isSplitPayment, splitPayments]);

  // Gifting recipient details
  const [giftRecipientName, setGiftRecipientName] = useState("");
  const [giftRecipientContact, setGiftRecipientContact] = useState("");

  // COD_CHARGE removed from placement — the ₹250 COD/delivery handling charge
  // is now applied at delivery time only (src/utils/deliveryCharge.js).
  const SHIPPING_CHARGE_AMOUNT = 2500;
  const SHIPPING_THRESHOLD = 30000;
  const SHIPPING_WAIVER_CODE = "SBFREESHIP";

  const [shippingCharge, setShippingCharge] = useState(0);

  // Helper to show popup
  const showPopup = (options) => {
    // Store the callback in ref to avoid stale closure
    pendingActionRef.current = options.onConfirm || null;
    setPopup({
      show: true,
      title: options.title || "",
      message: options.message || "",
      type: options.type || "info",
      confirmText: options.confirmText || "OK",
      cancelText: options.cancelText || "Cancel",
    });
  };

  const showPopupBase = showPopup;
  const codeFailedRef = React.useRef(false);

  // Helper to close popup
  const closePopup = () => {
    setPopup((prev) => ({ ...prev, show: false }));
    pendingActionRef.current = null;
  };

  // Handle confirm button click in popup
  const handlePopupConfirm = () => {
    if (pendingActionRef.current) {
      pendingActionRef.current();
    }
    closePopup();
  };

  const norm = (v) => (v || "").trim();

  const totalAmount = useMemo(
    () => Number(order?.grand_total) || 0,
    [order?.grand_total]
  );

  // Amount that takes no % discount: every item's extras, plus the part of a
  // "with dupatta / potli" design's price that is the dupatta / potli charge
  // (item.discount_exempt, per unit; client, 26 Nov 2026). Never shown; it only
  // lowers the base the % codes (and SHOPMORE minimums) are worked out on.
  const extrasTotal = useMemo(() => discountExempt(order?.items), [order?.items]);

  // Check if order is Custom (50% advance) or Standard (25% advance)
  const isCustomOrder = order?.payment_order_type === "Custom";
  // Release 40: the 25% / 50% are a setting (catalogue_settings, default 25 / 50)
  // and a new-style design line carries its own % (its design may override the
  // setting). The order needs the highest of its lines, as before: any Custom
  // line makes the whole order Custom.
  const [catalogueSettings, setCatalogueSettings] = useState(null);
  useEffect(() => {
    let alive = true;
    loadCatalogueSettings().then((s) => { if (alive) setCatalogueSettings(s); });
    return () => { alive = false; };
  }, []);
  const minAdvancePct = useMemo(
    () => minAdvancePctForOrder(order?.items, order?.payment_order_type, catalogueSettings),
    [order?.items, order?.payment_order_type, catalogueSettings]
  );
  const minAdvancePercent = minAdvancePct / 100;

  // The 25% / 50% minimum applies to EVERY login, including sa_services
  // (Sheetal Batra Service). Its old exemption — no advance on carts up to
  // ₹30,000 — was removed (meeting point 30, 2026-10-11): orders were being
  // placed with no amount at all.

  // Allow any advance amount (don't force minimum)
  const sanitizedAdvance = useMemo(() => {
    if (advanceWaiverCode) return 0; // zero-advance code: advance is always ₹0
    const amount = parseFloat(advancePayment);
    if (isNaN(amount) || amount < 0) return 0;
    return amount; // Don't cap here - let pricing.netAfterStoreCredit handle it
  }, [advancePayment, advanceWaiverCode]);

  const remainingAmount = useMemo(
    () => Math.max(0, totalAmount - sanitizedAdvance),
    [totalAmount, sanitizedAdvance]
  );

  // The codes on the order, and what each takes off which product.
  const appliedCodes = useMemo(() => ({
    percents: [
      discountApplied && { code: appliedCode, pct: Number(discountPercent) || 0 },
      discountApplied2 && { code: appliedCode2, pct: Number(discountPercent2) || 0 },
      birthdayApplied && { code: "SBBIRTHDAY", pct: Number(birthdayDiscount) || 0 },
    ].filter(Boolean),
    flat: flatDiscountAmount > 0 && flatDiscountCode
      ? { code: flatDiscountCode, amount: Number(flatDiscountAmount) || 0, minSpend: SHOPMORE_CODES[flatDiscountCode]?.minSpend || 0 }
      : null,
  }), [discountApplied, appliedCode, discountPercent, discountApplied2, appliedCode2, discountPercent2, birthdayApplied, birthdayDiscount, flatDiscountAmount, flatDiscountCode]);
  const appliedCodeNames = useMemo(
    () => [...appliedCodes.percents.map((p) => p.code), appliedCodes.flat?.code].filter(Boolean),
    [appliedCodes]
  );
  const codeSplit = useMemo(
    () => retailCodeSplit(order?.items, { ...appliedCodes, skip: tidySkip(codeSkip, order?.items, appliedCodeNames) }),
    [order?.items, appliedCodes, codeSkip, appliedCodeNames]
  );

  // Calculate totalDiscount BEFORE pricing useMemo
  const totalDiscount = useMemo(() => {
    return (Number(discountPercent) || 0) + (Number(discountPercent2) || 0) + (Number(birthdayDiscount) || 0);
  }, [discountPercent, discountPercent2, birthdayDiscount]);
  // A draft from last month can still hold the birthday code: it goes once the month is over.
  useEffect(() => {
    if (!birthdayApplied || !customerInfo) return;
    const problem = birthdayCodeProblem(customerInfo);
    if (!problem) return;
    setBirthdayDiscount(0);
    setBirthdayApplied(false);
    showPopup({ title: "Birthday Code Removed", message: problem, type: "warning" });
  }, [birthdayApplied, customerInfo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Check if store credit is valid (not expired)
  const isStoreCreditValid = useMemo(() => {
    if (!storeCreditExpiry) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiryDate = new Date(storeCreditExpiry);
    return expiryDate >= today && availableStoreCredit > 0;
  }, [storeCreditExpiry, availableStoreCredit]);

  const pricing = useMemo(() => {
    const pct = Math.min(100, Math.max(0, Number(totalDiscount) || 0));

    // Each code comes off only the products it is ticked for, extras and the
    // dupatta / potli part of a price excluded (utils/codeScope.js). With every
    // product ticked this is the whole order, as before. The flat code comes
    // after the % codes and never takes a product below zero.
    const percentDiscountAmount = codeSplit.percentAmount;
    const cappedFlat = codeSplit.flatAmount;
    // Combined ₹ discount, persisted to orders.discount_amount.
    const discountAmount = percentDiscountAmount + cappedFlat;

    const hasDiscount = discountApplied || discountApplied2 || birthdayApplied || cappedFlat > 0;

    let netPayable = Math.max(0, totalAmount - discountAmount);
    let currentShippingCharge = 0;

    // The threshold is on the order total BEFORE discount, so a discount never
    // changes the charge. SBFREESHIP sets it to 0.
    const shippingApplies = order?.mode_of_delivery === "Home Delivery" && deliveryCountry !== "India" && totalAmount < SHIPPING_THRESHOLD;
    if (shippingApplies && !shippingWaived) {
      netPayable += SHIPPING_CHARGE_AMOUNT;
      currentShippingCharge = SHIPPING_CHARGE_AMOUNT;
    }
    setShippingCharge(currentShippingCharge);

    // COD / delivery handling charge is NO LONGER applied at order placement.
    // It is a delivery-time charge: it depends on the FINAL delivery method and
    // whether a balance is actually being collected at handover, so it is
    // decided once, on "Order Delivered" (see src/utils/deliveryCharge.js and
    // the delivery flow in AssociateDashboard). At placement it is always 0, so
    // net_total here is the pure goods total and nothing is double-counted when
    // the charge is added at delivery.
    const appliedCodCharge = 0;

    // Exchange credit (r42): the value of the items given back, taken off after
    // discounts and shipping. Whatever the new order doesn't use becomes store
    // credit when it is placed.
    const exchangeCredit = exchangeCtx ? Math.max(0, Number(exchangeCtx.returnedValue) || 0) : 0;
    const exchangeCreditUsed = Math.min(exchangeCredit, netPayable);
    const netAfterExchange = Math.max(0, netPayable - exchangeCreditUsed);

    // Calculate store credit to be used
    // Store credit is applied AFTER discounts, COD charge, shipping and exchange credit
    let storeCreditUsed = 0;
    let netAfterStoreCredit = netAfterExchange;

    if (storeCreditApplied && isStoreCreditValid) {
      // Use full store credit or order value, whichever is less
      storeCreditUsed = Math.min(availableStoreCredit, netAfterExchange);
      netAfterStoreCredit = Math.max(0, netAfterExchange - storeCreditUsed);
    }

    // Loyalty points discount (applied after store credit)
    // let loyaltyDiscount = 0;
    // if (loyaltyPointsApplied && loyaltyPointsToRedeem > 0) {
    //   loyaltyDiscount = Math.min(loyaltyPointsToRedeem * 0.10, netAfterStoreCredit); // 100 pts = ₹10
    //   netAfterStoreCredit = Math.max(0, netAfterStoreCredit - loyaltyDiscount);
    // }
    // Calculate min advance: on netAfterStoreCredit if store credit applied, 
    // on netPayable if discount applied, otherwise on totalAmount
    const minAdvanceBase = (storeCreditApplied || exchangeCreditUsed > 0) ? netAfterStoreCredit : (hasDiscount ? netPayable : totalAmount);
    const minAdvanceAmount = advanceWaiverCode ? 0 : minAdvanceBase * minAdvancePercent;

    const remaining = Math.max(0, netAfterStoreCredit - sanitizedAdvance);

    return {
      discountPercent: pct,
      discountAmount,
      // Percent-only discount in ₹ (excludes flat). Useful when downstream
      // code needs the percent vs flat split.
      percentDiscountAmount,
      flatDiscountAmount: cappedFlat,
      flatDiscountCode,
      netPayable,
      netAfterStoreCredit,
      remaining,
      shippingCharge: currentShippingCharge,
      shippingApplies,
      shippingWaived: shippingApplies && shippingWaived,
      regularDiscount: (Number(discountPercent) || 0) + (Number(discountPercent2) || 0),
      birthdayDiscount: Number(birthdayDiscount) || 0,
      minAdvanceAmount,
      hasDiscount,
      codCharge: appliedCodCharge,
      storeCreditUsed,
      remainingStoreCredit: availableStoreCredit - storeCreditUsed,
      exchangeCredit,
      exchangeCreditUsed,
      exchangeLeftOver: Math.max(0, exchangeCredit - exchangeCreditUsed),
      netAfterExchange,
      // loyaltyDiscount,
      // loyaltyPointsUsed: loyaltyDiscount > 0 ? Math.ceil(loyaltyDiscount / 0.10) : 0,
    };
  }, [
    codeSplit,
    totalDiscount,
    discountPercent,
    discountPercent2,
    birthdayDiscount,
    flatDiscountCode,
    totalAmount,
    sanitizedAdvance,
    paymentMode,
    deliveryCountry,
    order?.mode_of_delivery,
    shippingWaived,
    advanceWaiverCode,
    discountApplied,
    discountApplied2,
    birthdayApplied,
    minAdvancePercent,
    isSplitPayment,
    splitPayments,
    storeCreditApplied,
    exchangeCtx,
    // loyaltyPointsApplied,
    // loyaltyPointsToRedeem,
    availableStoreCredit,
    isStoreCreditValid
  ]);


  // Check if advance is below minimum
  const isAdvanceBelowMinimum = sanitizedAdvance < pricing.minAdvanceAmount;

  // Auto fill delivery state and city
  useEffect(() => {
    if (deliveryCountry !== "India") return;
    if (deliveryPincode.length !== 6) return;

    (async () => {
      const result = await fetchIndiaAddressByPincode(deliveryPincode);
      if (result) {
        setDeliveryState(result.state);
        setDeliveryCity(result.city);
      }
    })();
  }, [deliveryPincode, deliveryCountry]);

  // Auto fill billing state and city
  useEffect(() => {
    if (billingCountry !== "India") return;
    if (billingPincode.length !== 6) return;

    (async () => {
      const result = await fetchIndiaAddressByPincode(billingPincode);
      if (result) {
        setBillingState(result.state);
        setBillingCity(result.city);
      }
    })();
  }, [billingPincode, billingCountry]);

  // Load user profile + salesperson
  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (user?.id) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("*")
          .eq("id", user.id)
          .single();

        if (!cancelled) {
          setProfile(prof || null);
          setProfileMissing(!prof);

          // Set store credit info from profile
          if (prof) {
            setAvailableStoreCredit(Number(prof.store_credit) || 0);
            setStoreCreditExpiry(prof.store_credit_expiry || null);
            // setAvailableLoyaltyPoints(Number(prof.loyalty_points) || 0);
          }
        }
      }

      // ✅ Get salesperson from sessionStorage (set by AssociateDashboard)
      const savedSP = sessionStorage.getItem("currentSalesperson");
      const associateSession = sessionStorage.getItem("associateSession");

      // ✅ BLOCK if no salesperson data in session
      if (!savedSP) {
        showPopup({
          title: "Session Expired",
          message: "Salesperson data not found. Please start over from Associate Dashboard.",
          type: "error",
          confirmText: "Ok",
        });
        navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard", { replace: true });
        return;
      }

      if (savedSP && !cancelled) {
        try {
          const spData = JSON.parse(savedSP);

          // ✅ Validate: Ensure salesperson matches the associate who started the order
          if (associateSession) {
            const session = JSON.parse(associateSession);
            const associateEmail = session?.user?.email;

            // If emails don't match, the salesperson data is stale (different associate).
            // Bail out completely — without an SA context, the order would be written
            // with a null salesperson_store and pollute store-wise dashboards.
            if (associateEmail && spData.email && associateEmail.toLowerCase() !== spData.email.toLowerCase()) {
              sessionStorage.removeItem("currentSalesperson");
              showPopup({
                title: "Session Mismatch",
                message: "Salesperson data does not match the logged-in associate. Please start over from your dashboard.",
                type: "error",
                confirmText: "Ok",
              });
              navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard", { replace: true });
              return;
            }
          }

          // Hard requirement: the cached SA must have a store_name. Without it,
          // we'd write an order with a null salesperson_store. Bail out instead.
          if (!spData.store) {
            console.error("Salesperson data missing store_name:", spData);
            showPopup({
              title: "Missing Store",
              message: "Salesperson record has no store assigned. Please contact admin to fix the salesperson profile.",
              type: "error",
              confirmText: "Ok",
            });
            navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard", { replace: true });
            return;
          }

          setSelectedSP({
            saleperson: spData.name,
            email: spData.email,
            phone: spData.phone,
            store_name: spData.store,
          });
        } catch (e) {
          console.error("Failed to parse salesperson data:", e);
          // Malformed sessionStorage payload — treat the same as missing data.
          showPopup({
            title: "Session Error",
            message: "Salesperson data is corrupted. Please start over from your dashboard.",
            type: "error",
            confirmText: "Ok",
          });
          navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard", { replace: true });
          return;
        }
      }
    })();

    return () => (cancelled = true);
  }, [user?.id]);

  const [restored, setRestored] = useState(false);
  const touchDraft = autoDraft.touch;

  // SESSION STORAGE RESTORE
  useEffect(() => {
    const saved = sessionStorage.getItem("screen6FormData");
    if (saved) {
      try {
        const data = JSON.parse(saved);

        if (data.advancePayment !== undefined) setAdvancePayment(data.advancePayment);
        if (data.discountPercent !== undefined) setDiscountPercent(data.discountPercent);
        if (data.birthdayDiscount !== undefined) setBirthdayDiscount(data.birthdayDiscount);
        if (data.discountApplied !== undefined) setDiscountApplied(data.discountApplied);
        if (data.birthdayApplied !== undefined) setBirthdayApplied(data.birthdayApplied);
        if (data.appliedCode) setAppliedCode(data.appliedCode);
        if (data.discountPercent2 !== undefined) setDiscountPercent2(data.discountPercent2);
        if (data.discountApplied2 !== undefined) setDiscountApplied2(data.discountApplied2);
        if (data.appliedCode2) setAppliedCode2(data.appliedCode2);
        if (data.flatDiscountAmount !== undefined) setFlatDiscountAmount(Number(data.flatDiscountAmount) || 0);
        if (data.flatDiscountCode) setFlatDiscountCode(data.flatDiscountCode);
        if (data.codeSkip && typeof data.codeSkip === "object") setCodeSkip(data.codeSkip);
        if (data.shippingWaived !== undefined) setShippingWaived(!!data.shippingWaived);
        if (data.shippingWaiverReason) setShippingWaiverReason(data.shippingWaiverReason);
        if (data.advanceWaiverCode) setAdvanceWaiverCode(data.advanceWaiverCode);
        if (data.paymentMode) setPaymentMode(data.paymentMode);
        if (data.storeCreditApplied !== undefined) setStoreCreditApplied(data.storeCreditApplied);

        // if (data.loyaltyPointsApplied !== undefined) setLoyaltyPointsApplied(data.loyaltyPointsApplied);
        // if (data.loyaltyPointsToRedeem) setLoyaltyPointsToRedeem(Number(data.loyaltyPointsToRedeem) || 0);

        if (data.isSplitPayment !== undefined) setIsSplitPayment(data.isSplitPayment);
        if (data.splitPayments) setSplitPayments(data.splitPayments);

        if (data.billingSame !== undefined) setBillingSame(data.billingSame);
        if (data.billingAddress) setBillingAddress(data.billingAddress);
        if (data.billingCountry) setBillingCountry(data.billingCountry);
        if (data.billingCity) setBillingCity(data.billingCity);
        if (data.billingState) setBillingState(data.billingState);
        if (data.billingPincode) setBillingPincode(data.billingPincode);
        if (data.billingCompany) setBillingCompany(data.billingCompany);
        if (data.billingGST) setBillingGST(data.billingGST);
        // Gifting recipient
        if (data.giftRecipientName) setGiftRecipientName(data.giftRecipientName);
        if (data.giftRecipientContact) setGiftRecipientContact(data.giftRecipientContact);

        if (data.deliveryAddress) setDeliveryAddress(data.deliveryAddress);
        if (data.deliveryCountry) setDeliveryCountry(data.deliveryCountry);
        if (data.deliveryCity) setDeliveryCity(data.deliveryCity);
        if (data.deliveryState) setDeliveryState(data.deliveryState);
        if (data.deliveryPincode) setDeliveryPincode(data.deliveryPincode);
        if (data.deliveryNotes) setDeliveryNotes(data.deliveryNotes);

      } catch (e) {
        console.error("Error restoring Screen6 form data:", e);
      }
    }
    setRestored(true);
  }, []);

  // The products may have changed since these details were entered (Back, or a
  // draft opened later), or a code may have lowered the total. Anything that no
  // longer holds is put right, and said so: never carried on silently.
  const [changes, setChanges] = useState([]);
  const note = (text) => setChanges((prev) => (prev.includes(text) ? prev : [...prev, text]));
  const mostAdvance = exchangeCtx ? pricing.netAfterStoreCredit : (pricing.netAfterStoreCredit || pricing.netPayable || totalAmount);
  useEffect(() => {
    if (!restored || !order || !profile) return;
    const flat = SHOPMORE_CODES[flatDiscountCode];
    // The whole order no longer reaches it (the products it is on are checked in the Codes window).
    if (flatDiscountAmount > 0 && flat && totalAmount - extrasTotal < flat.minSpend) {
      setFlatDiscountAmount(0);
      setFlatDiscountCode("");
      note(`${flatDiscountCode} was taken off: it needs ₹${formatIndianNumber(flat.minSpend)} of products.`);
      return; // the total moves first, the advance is checked after
    }
    if (advanceWaiverCode) return;
    if (isSplitPayment) {
      const paid = splitPayments.reduce((n, p) => n + Number(p.amount || 0), 0);
      if (paid > mostAdvance + 0.5) {
        setIsSplitPayment(false);
        setSplitPayments([]);
        setAdvancePayment("");
        note("The split payment was more than the new total, so it was cleared. Please enter the advance again.");
      }
    } else if (parseFloat(advancePayment) > mostAdvance + 0.5) {
      setAdvancePayment(Math.round(mostAdvance));
      note("The advance was more than the new total, so it was lowered to the full amount.");
    }
  }, [restored, order, profile, totalAmount, extrasTotal, flatDiscountAmount, flatDiscountCode, advanceWaiverCode, isSplitPayment, splitPayments, advancePayment, mostAdvance]);

  // Codes taken off the order lose their ticks. A code just added starts on no
  // product (an order of one product: on it) and opens the Codes window, so
  // staff always choose the products themselves (owner, 17 Dec 2026).
  const seenCodesRef = React.useRef(null);
  useEffect(() => {
    if (!restored || !order) return;
    const seen = seenCodesRef.current;
    seenCodesRef.current = appliedCodeNames;
    const added = seen ? appliedCodeNames.filter((c) => !seen.includes(c)) : [];
    const many = codeLines(order.items).length > 1;
    setCodeSkip((prev) => {
      const next = tidySkip(prev, order.items, appliedCodeNames);
      if (many) added.forEach((c) => { next[c] = noLines(order.items); });
      return JSON.stringify(next) === JSON.stringify(prev) ? prev : next;
    });
    if (added.length && many) setCodeDrawer(true);
  }, [restored, order, appliedCodeNames]);

  // Put a code on a product, or take it off.
  const toggleCode = (code, index) => setCodeSkip((prev) => {
    const off = prev[code] || [];
    return { ...prev, [code]: off.includes(index) ? off.filter((i) => i !== index) : [...off, index] };
  });
  // A code on no product, or a flat code below its minimum: the window stays open.
  const codesBlock = codesProblem(order?.items, appliedCodeNames.map((code) => ({ code })),
    tidySkip(codeSkip, order?.items, appliedCodeNames), appliedCodes.flat, codeSplit.flatBase);

  // SESSION STORAGE SAVE
  useEffect(() => {
    if (!restored) return; // never write the empty form over what was entered before
    const formData = {
      advancePayment,
      discountPercent,
      birthdayDiscount,
      discountApplied,
      birthdayApplied,
      appliedCode,
      discountPercent2,
      discountApplied2,
      appliedCode2,
      flatDiscountAmount,
      flatDiscountCode,
      codeSkip,
      shippingWaived,
      shippingWaiverReason,
      advanceWaiverCode,
      paymentMode,
      billingSame,
      billingAddress,
      billingCountry,
      billingCity,
      billingState,
      billingPincode,
      billingCompany,
      billingGST,
      deliveryAddress,
      deliveryCountry,
      deliveryCity,
      deliveryState,
      deliveryPincode,
      deliveryNotes,
      storeCreditApplied,
      giftRecipientName,
      giftRecipientContact,
      // loyaltyPointsApplied,
      // loyaltyPointsToRedeem,
      isSplitPayment,
      splitPayments,
    };
    sessionStorage.setItem("screen6FormData", JSON.stringify(formData));
    touchDraft();
  }, [
    restored,
    touchDraft,
    advancePayment,
    discountPercent,
    birthdayDiscount,
    discountApplied,
    birthdayApplied,
    appliedCode,
    discountPercent2,
    discountApplied2,
    appliedCode2,
    flatDiscountAmount,
    flatDiscountCode,
    codeSkip,
    shippingWaived,
    shippingWaiverReason,
    advanceWaiverCode,
    paymentMode,
    billingSame,
    billingAddress,
    billingCountry,
    billingCity,
    billingState,
    billingPincode,
    billingCompany,
    billingGST,
    deliveryAddress,
    deliveryCountry,
    deliveryCity,
    deliveryState,
    deliveryPincode,
    deliveryNotes,
    storeCreditApplied,
    giftRecipientName,
    giftRecipientContact,
    // loyaltyPointsApplied,
    // loyaltyPointsToRedeem,
    isSplitPayment,
    splitPayments,
  ]);

  if (!profile || !order) {
    if (order && !profileMissing) return <div className="of"><p className="of-loading" role="status">Loading the order</p></div>;
    return (
      <div className="of">
        {leaveDialog}<FlowTop title="Payment" onBack={() => navigate(-1)} onLogo={askLeave} />
        <div className="of-body"><main className="of-main">
          <Section title={order ? "Customer not found" : "No order to show"} hint={order ? "The customer is not signed in. Go back to the dashboard and start the order again with their mobile number." : "Start again from the dashboard, or open it from your drafts."}>
            <button type="button" className="of-btn is-primary" onClick={askLeave}>Back to dashboard</button>
          </Section>
        </main></div>
      </div>
    );
  }

  // Proceed with order (called after confirmation)
  // One product going to the customer's home is enough to need the address.
  const homeDelivery = order.mode_of_delivery === "Home Delivery" || (order.items || []).some((it) => it.mode_of_delivery === "Home Delivery");

  const proceedWithOrder = () => {
    const finalBillingAddress = billingSame
      ? `${deliveryAddress}, ${deliveryCountry}, ${deliveryCity}, ${deliveryState} - ${deliveryPincode}`
      : `${billingAddress}, ${billingCountry}, ${billingCity}, ${billingState} - ${billingPincode}`;

    // Payment mode storage
    let paymentModeValue;
    if (isSplitPayment) {
      paymentModeValue = JSON.stringify(splitPayments); // Store as JSON string
    } else {
      paymentModeValue = paymentMode === "COD" ? "Cash" : paymentMode;
    }

    // Fallback: read salesperson from sessionStorage if selectedSP is missing data
    let spFallback = null;
    if (!selectedSP?.store_name || !selectedSP?.email) {
      try {
        const savedSP = sessionStorage.getItem("currentSalesperson");
        if (savedSP) spFallback = JSON.parse(savedSP);
      } catch (e) {
      }
    }

    // Hard guard: refuse to build an order payload without a resolved store.
    // The screen-load effects already bail out when SA context is missing/stale,
    // but this is the last line of defence — better to halt the order here than
    // write a row with null salesperson_store and pollute dashboards.
    const resolvedStore = selectedSP?.store_name || spFallback?.store || "";
    if (!resolvedStore.trim()) {
      showPopup({
        title: "Salesperson Missing",
        message: "Cannot place this order — no salesperson/store could be resolved. Please return to the dashboard and start over.",
        type: "error",
        confirmText: "Ok",
      });
      return;
    }

    const payload = {
      ...order,
      user_id: user.id,
      advance_payment: sanitizedAdvance,
      // Seed total_paid at placement. The trigger that maintains it fires on
      // order_payments rows, and placement writes none — without this the order
      // would read as ₹0 received until its first collection.
      total_paid: sanitizedAdvance,
      remaining_payment: pricing.remaining,
      // Each product carries what its codes took off (code_discount, codes).
      items: withCodeLines(order.items, codeSplit),
      discount_percent: pricing.discountPercent,
      discount_amount: pricing.discountAmount,
      grand_total_after_discount: pricing.netAfterStoreCredit,
      net_total: pricing.netAfterStoreCredit,

      // Store credit info
      store_credit_used: pricing.storeCreditUsed,
      store_credit_remaining: pricing.remainingStoreCredit,

      // Exchange (r42): how much of the value given back this order uses
      ...(exchangeCtx ? { exchange_credit: pricing.exchangeCreditUsed } : {}),

      // Loyalty points info
      // loyalty_points_redeemed: pricing.loyaltyPointsUsed,
      // loyalty_discount: pricing.loyaltyDiscount,

      delivery_name: profile.full_name,
      delivery_email: profile.email,
      delivery_phone: profile.phone,
      delivery_address: deliveryAddress,
      delivery_country: deliveryCountry,
      delivery_city: deliveryCity,
      delivery_state: deliveryState,
      delivery_pincode: deliveryPincode,
      delivery_notes: deliveryNotes,

      billing_same: billingSame,
      billing_address: finalBillingAddress,
      billing_country: billingSame ? "" : billingCountry,
      billing_company: billingCompany || null,
      billing_gstin: billingGST || null,
      payment_mode: paymentModeValue,
      is_split_payment: isSplitPayment,
      cod_charge: pricing.codCharge,
      shipping_charge: pricing.shippingCharge,

      salesperson: selectedSP?.saleperson || spFallback?.name || null,
      salesperson_phone: selectedSP?.phone ? formatPhoneNumber(selectedSP.phone) : (spFallback?.phone ? formatPhoneNumber(spFallback.phone) : null),
      salesperson_email: (selectedSP?.email || spFallback?.email || '').toLowerCase() || null,
      // Guaranteed non-empty by the resolvedStore guard above — no fallback needed.
      salesperson_store: resolvedStore,

      // Gifting recipient details
      gift_recipient_name: order.is_gifting ? giftRecipientName || null : null,
      gift_recipient_contact: order.is_gifting ? giftRecipientContact || null : null,
    };

    const shippingWaiver = pricing.shippingWaived
      ? { code: SHIPPING_WAIVER_CODE, amount: SHIPPING_CHARGE_AMOUNT, reason: shippingWaiverReason }
      : null;
    orderStep.finish();
    navigate("/orderDetail", { state: { orderPayload: payload, draftId, shippingWaiver, advanceWaiverCode: advanceWaiverCode || null } });
  };

  // CONTINUE TO NEXT SCREEN
  const confirmOrder = () => {
    // Every code must be on its products first.
    if (codesBlock) { setCodeDrawer(true); return; }
    // Validate delivery address when Home Delivery is selected
    if (homeDelivery) {
      if (!deliveryAddress.trim() || !deliveryCity.trim() || !deliveryState.trim() || !deliveryCountry.trim()) {
        showPopup({
          title: "Delivery Address Required",
          message: "Please fill all delivery address fields (address, city, state, pincode, country).",
          type: "warning",
        });
        return;
      }
      if (!postcodeOk(deliveryCountry, deliveryPincode)) {
        showPopup({
          title: deliveryCountry === "India" ? "Invalid Pincode" : "Postcode Required",
          message: deliveryCountry === "India" ? "Pincode must be 6 digits." : `Please enter the postcode for ${deliveryCountry}.`,
          type: "warning",
        });
        return;
      }
    }

    if (!billingSame) {
      if (!billingAddress.trim() || !billingCity.trim() || !billingState.trim() || !postcodeOk(billingCountry || "India", billingPincode)) {
        showPopup({
          title: "Billing Address Required",
          message: "Please fill the full billing address, with a correct pincode.",
          type: "warning",
        });
        return;
      }
    }

    // Check if advance payment is below minimum and show warning. No login is
    // exempt (see the minimum-advance note above).
    if (isAdvanceBelowMinimum) {
      const minPercentLabel = `${minAdvancePct}%`;
      showPopup({
        title: "Minimum Advance Required",
        message: `Cannot proceed — advance payment must be at least ₹${formatIndianNumber(pricing.minAdvanceAmount)} (${minPercentLabel} of net payable). Please collect the minimum advance before continuing.`,
        type: "warning",
        confirmText: "OK",
      });
      return;
    }

    proceedWithOrder();
  };

  // "+ Add code" opens the Codes window: type codes and choose their products there.
  const handleDiscount = () => setCodeDrawer(true);
  // A code typed in the Codes window. true = applied (the box is cleared).
  const applyFromPanel = async (raw) => {
    codeFailedRef.current = false;
    await applyCollectorCode(raw, { fromPanel: true });
    return !codeFailedRef.current;
  };

  // From the Codes window: success needs no pop-up (the code shows up there),
  // and a warning keeps the typed code in the box (codeFailedRef).
  const applyCollectorCode = async (rawInput, { fromPanel = false } = {}) => {
    const showPopup = (p) => {
      if (p.type === "warning" || p.type === "error") codeFailedRef.current = true;
      if (fromPanel && p.type === "success") return;
      showPopupBase(p);
    };
    if (rawInput == null) return;
    const code = rawInput.trim().toUpperCase();
    if (!code) {
      showPopup({
        title: "Invalid Code",
        message: "Please enter a valid collector code.",
        type: "warning",
      });
      return;
    }

    // SBFREESHIP — shipping waiver. Checked first and kept out of the
    // 2-code count: it is not a discount and clubs with any of them.
    if (code === SHIPPING_WAIVER_CODE) {
      if (!pricing.shippingApplies) {
        showPopup({
          title: "No Shipping Charge",
          message: "This order has no shipping charge to waive (it applies only to Home Delivery outside India below ₹30,000).",
          type: "warning",
        });
        return;
      }
      if (shippingWaived) {
        showPopup({ title: "Already Applied", message: `${code} is already applied to this order.`, type: "warning" });
        return;
      }
      setWaiverReasonInput("");
      setWaiverModal(true);
      return;
    }

    // One-time zero-advance code. Checked with the database (any failure,
    // e.g. before its SQL exists, simply falls through to the usual codes).
    // Not a discount and not counted toward the 2-code limit.
    if (!SHOPMORE_CODES[code]) {
      try {
        const { data: isWaiver, error: waiverErr } = await supabase.rpc("check_advance_waiver", { p_code: code });
        if (!waiverErr && isWaiver === true) {
          if (advanceWaiverCode) {
            showPopup({ title: "Already Applied", message: "This code is already applied to this order.", type: "warning" });
            return;
          }
          setAdvanceWaiverCode(code);
          setIsSplitPayment(false);
          setSplitPayments([]);
          setAdvancePayment(0);
          showPopup({ title: "Code Applied ✅", message: "Advance for this order is ₹0.", type: "success" });
          return;
        }
      } catch { /* not a zero-advance code — continue */ }
    }

    // Count currently applied codes (regular % + birthday % + COD waiver + flat).
    // All four count toward the per-order maximum of 2 collector codes.
    const flatApplied = flatDiscountAmount > 0;
    const appliedCodesCount = [discountApplied, discountApplied2, birthdayApplied, flatApplied].filter(Boolean).length;

    // Hardcoded flat-amount codes (SHOPMORE28K / SHOPMORE45K). Different math
    // shape from the percent codes — flat ₹ off above a minimum spend — so
    // they live in JS rather than the discount table.
    if (SHOPMORE_CODES[code]) {
      const { amount, minSpend } = SHOPMORE_CODES[code];

      if (flatApplied) {
        if (flatDiscountCode === code) {
          showPopup({
            title: "Already Applied",
            message: `${code} is already applied to this order.`,
            type: "warning",
          });
          return;
        }
        // Different flat code — offer to replace (doesn't change applied count).
        showPopup({
          title: "Replace Flat Discount?",
          message: `You already have "${flatDiscountCode}" (₹${formatIndianNumber(flatDiscountAmount)} off) applied.\n\nReplace with "${code}" (₹${formatIndianNumber(amount)} off)?`,
          type: "confirm",
          confirmText: "Replace",
          cancelText: "Keep Current",
          onConfirm: () => {
            // Threshold check on the bare product subtotal, same base as % codes.
            const baseAmountForDiscount = totalAmount - extrasTotal;
            if (baseAmountForDiscount < minSpend) {
              const shortBy = minSpend - baseAmountForDiscount;
              showPopup({
                title: "Below Minimum Spend",
                message: `${code} requires a minimum order of ₹${formatIndianNumber(minSpend)}. This order is ₹${formatIndianNumber(baseAmountForDiscount)} — add ₹${formatIndianNumber(shortBy)} more to qualify.`,
                type: "warning",
              });
              return;
            }
            setFlatDiscountAmount(amount);
            setFlatDiscountCode(code);
            setTimeout(() => {
              showPopup({
                title: "Discount Applied! ✅",
                message: `${code} replaced — flat ₹${formatIndianNumber(amount)} off this order.`,
                type: "success",
              });
            }, 300);
          },
        });
        return;
      }

      // No flat code applied yet — enforce max-2 cap, then threshold.
      if (appliedCodesCount >= 2) {
        showPopup({
          title: "Maximum Codes Reached",
          message: "You can only apply up to 2 collector codes per order.",
          type: "warning",
        });
        return;
      }

      const baseAmountForDiscount = totalAmount - extrasTotal;
      if (baseAmountForDiscount < minSpend) {
        const shortBy = minSpend - baseAmountForDiscount;
        showPopup({
          title: "Below Minimum Spend",
          message: `${code} requires a minimum order of ₹${formatIndianNumber(minSpend)}. This order is ₹${formatIndianNumber(baseAmountForDiscount)} — add ₹${formatIndianNumber(shortBy)} more to qualify.`,
          type: "warning",
        });
        return;
      }

      setFlatDiscountAmount(amount);
      setFlatDiscountCode(code);
      showPopup({
        title: "Discount Applied! ✅",
        message: `${code} applied — flat ₹${formatIndianNumber(amount)} off this order.`,
        type: "success",
      });
      return;
    }

    // NOTE: The SB250 "free COD" code was removed. The COD/delivery charge is
    // now a delivery-time concept (see src/utils/deliveryCharge.js): it is only
    // charged on Home Delivery with a balance due, and the SA can waive it
    // directly in the "Order Delivered" modal. There is no longer a
    // placement-time code to waive a charge that placement no longer adds.

    try {
      const { data, error } = await supabase
        .from("discount")
        .select("code, percent")
        .ilike("code", code)
        .limit(1)
        .maybeSingle();

      if (error || !data) {
        showPopup({
          title: "Invalid Code",
          message: "Invalid or expired discount code.",
          type: "error",
        });
        return;
      }

      const pct = Number(data.percent) || 0;
      const actualCode = data.code.toUpperCase();

      if (actualCode === "SBBIRTHDAY") {
        if (birthdayApplied) {
          showPopup({
            title: "Already Applied",
            message: "Birthday discount already applied!",
            type: "warning",
          });
          return;
        }

        // Check max 2 codes limit
        if (appliedCodesCount >= 2) {
          showPopup({
            title: "Maximum Codes Reached",
            message: "You can only apply up to 2 collector codes per order.",
            type: "warning",
          });
          return;
        }

        const problem = birthdayCodeProblem(isCustomerLogin(user) ? await loadCustomerInsights(user.id) : null);
        if (problem) {
          showPopup({ title: "Birthday Code Not Applied", message: problem, type: "warning" });
          return;
        }

        setBirthdayDiscount(pct);
        setBirthdayApplied(true);
        showPopup({
          title: "Birthday Discount Applied! 🎂",
          message: `${pct}% birthday discount applied!${discountApplied ? ` Combined with ${appliedCode}: Total ${discountPercent + pct}% off!` : ""}`,
          type: "success",
        });
      } else {
        // Regular discount code. Two regular slots can stack additively
        // (e.g. 10% + 20% = 30% off), still within the overall 2-code cap.

        // Block re-applying the exact same regular code.
        if ((discountApplied && appliedCode === actualCode) || (discountApplied2 && appliedCode2 === actualCode)) {
          showPopup({
            title: "Already Applied",
            message: `${actualCode} is already applied to this order.`,
            type: "warning",
          });
          return;
        }

        // Both regular slots full — offer to replace the second one.
        if (discountApplied && discountApplied2) {
          showPopup({
            title: "Replace 2nd Discount?",
            message: `You already have "${appliedCode}" (${discountPercent}%) and "${appliedCode2}" (${discountPercent2}%) applied.\n\nReplace the 2nd code "${appliedCode2}" with "${actualCode}" (${pct}%)?`,
            type: "confirm",
            confirmText: "Replace",
            cancelText: "Keep Current",
            onConfirm: () => {
              setDiscountPercent2(pct);
              setDiscountApplied2(true);
              setAppliedCode2(actualCode);
              setTimeout(() => {
                showPopup({
                  title: "Discount Applied! ✅",
                  message: `Discount code "${actualCode}" (${pct}%) applied! Total ${discountPercent + pct + (birthdayApplied ? birthdayDiscount : 0)}% off.`,
                  type: "success",
                });
              }, 300);
            },
          });
          return;
        }

        // Adding a NEW regular code (into slot 1 or slot 2) — enforce the cap.
        if (appliedCodesCount >= 2) {
          showPopup({
            title: "Maximum Codes Reached",
            message: "You can only apply up to 2 collector codes per order.",
            type: "warning",
          });
          return;
        }

        if (!discountApplied) {
          // Fill slot 1.
          setDiscountPercent(pct);
          setDiscountApplied(true);
          setAppliedCode(actualCode);
          showPopup({
            title: "Discount Applied! ✅",
            message: `Discount code "${actualCode}" (${pct}%) applied!${birthdayApplied ? ` Combined with Birthday: Total ${pct + birthdayDiscount}% off!` : ""}`,
            type: "success",
          });
        } else {
          // Slot 1 full — stack into slot 2 (additive).
          setDiscountPercent2(pct);
          setDiscountApplied2(true);
          setAppliedCode2(actualCode);
          showPopup({
            title: "Discount Applied! ✅",
            message: `Discount code "${actualCode}" (${pct}%) stacked! Total ${discountPercent + pct + (birthdayApplied ? birthdayDiscount : 0)}% off.`,
            type: "success",
          });
        }
      }

    } catch (e) {
      console.error("Discount lookup failed", e);
      showPopup({
        title: "Error",
        message: "Could not validate discount code. Please try again.",
        type: "error",
      });
    }
  };

  const handleApplyStoreCredit = () => {
    if (!isStoreCreditValid) {
      showPopup({
        title: "Store Credit Unavailable",
        message: availableStoreCredit > 0
          ? "Your store credit has expired."
          : "You don't have any store credits available.",
        type: "warning",
        confirmText: "OK",
      });
      return;
    }

    if (storeCreditApplied) {
      showPopup({
        title: "Already Applied",
        message: "Store credit is already applied to this order.",
        type: "warning",
        confirmText: "OK",
      });
      return;
    }

    const creditToUse = Math.min(availableStoreCredit, pricing.netAfterExchange);
    const remainingCredit = availableStoreCredit - creditToUse;

    showPopup({
      title: "Apply Store Credit?",
      message: `Available: ₹${formatIndianNumber(availableStoreCredit)} • Will use: ₹${formatIndianNumber(creditToUse)}${remainingCredit > 0 ? ` • Remaining: ₹${formatIndianNumber(remainingCredit)}` : ""}`,
      type: "confirm",
      confirmText: "Apply",
      cancelText: "Cancel",
      onConfirm: () => {
        setStoreCreditApplied(true);
        showPopup({
          title: "Store Credit Applied!",
          message: `₹${formatIndianNumber(creditToUse)} store credit applied to your order!`,
          type: "success",
          confirmText: "OK",
        });
      },
    });
  };

  const removeStoreCredit = () => {
    setStoreCreditApplied(false);
  };

  // Loyalty Points handlers
  // const handleApplyLoyaltyPoints = () => {
  //   if (availableLoyaltyPoints < 100) {
  //     showPopup({
  //       title: "Not Enough Points",
  //       message: `You need at least 100 points to redeem. Current balance: ${availableLoyaltyPoints} pts`,
  //       type: "warning",
  //       confirmText: "OK",
  //     });
  //     return;
  //   }

  //   if (loyaltyPointsApplied) {
  //     showPopup({
  //       title: "Already Applied",
  //       message: "Loyalty points are already applied to this order.",
  //       type: "warning",
  //       confirmText: "OK",
  //     });
  //     return;
  //   }

  //   // Calculate max redeemable: cap at available points AND order value
  //   const maxDiscount = pricing.netAfterStoreCredit || pricing.netPayable;
  //   const maxPointsByValue = Math.ceil(maxDiscount / 0.10); // How many points to cover full order
  //   const pointsToUse = Math.min(availableLoyaltyPoints, maxPointsByValue);
  //   const discountValue = pointsToUse * 0.10;

  //   showPopup({
  //     title: "Redeem Loyalty Points?",
  //     message: `Available: ${availableLoyaltyPoints} pts\nRedeeming: ${pointsToUse} pts = ₹${formatIndianNumber(discountValue)} off`,
  //     type: "confirm",
  //     confirmText: "Redeem",
  //     cancelText: "Cancel",
  //     onConfirm: () => {
  //       setLoyaltyPointsToRedeem(pointsToUse);
  //       setLoyaltyPointsApplied(true);
  //       showPopup({
  //         title: "Points Redeemed!",
  //         message: `${pointsToUse} points applied — ₹${formatIndianNumber(discountValue)} off!`,
  //         type: "success",
  //         confirmText: "OK",
  //       });
  //     },
  //   });
  // };

  // const removeLoyaltyPoints = () => {
  //   setLoyaltyPointsApplied(false);
  //   setLoyaltyPointsToRedeem(0);
  // };

  const handleSplitPaymentSave = (payments, totalAmount) => {
    setSplitPayments(payments);
    setIsSplitPayment(true);
    setAdvancePayment(totalAmount);
  };

  const removeSplitPayment = () => {
    setIsSplitPayment(false);
    setSplitPayments([]);
    setAdvancePayment("");
  };

  const removeRegularDiscount = () => {
    // If a 2nd code is stacked, promote it into slot 1 so we never leave an
    // empty slot 1 with a full slot 2 (keeps the slots gap-free).
    if (discountApplied2) {
      setDiscountPercent(discountPercent2);
      setAppliedCode(appliedCode2);
      setDiscountApplied(true);
      setDiscountPercent2(0);
      setAppliedCode2("");
      setDiscountApplied2(false);
      return;
    }
    setDiscountPercent(0);
    setDiscountApplied(false);
    setAppliedCode("");
  };

  const removeRegularDiscount2 = () => {
    setDiscountPercent2(0);
    setDiscountApplied2(false);
    setAppliedCode2("");
  };

  const removeBirthdayDiscount = () => {
    setBirthdayDiscount(0);
    setBirthdayApplied(false);
  };

  const removeFlatDiscount = () => {
    setFlatDiscountAmount(0);
    setFlatDiscountCode("");
  };

  const removeAdvanceWaiver = () => {
    setAdvanceWaiverCode("");
    setAdvancePayment("");
  };

  const removeShippingWaiver = () => {
    setShippingWaived(false);
    setShippingWaiverReason("");
  };

  const confirmShippingWaiver = () => {
    const reason = waiverReasonInput.trim();
    setWaiverModal(false);
    if (!reason) {
      setTimeout(() => {
        showPopup({
          title: "Reason Required",
          message: `${SHIPPING_WAIVER_CODE} was not applied — a reason is required to waive the shipping charge.`,
          type: "warning",
        });
      }, 0);
      return;
    }
    setShippingWaived(true);
    setShippingWaiverReason(reason);
    setTimeout(() => {
      showPopup({
        title: "Shipping Waived ✅",
        message: `${SHIPPING_WAIVER_CODE} applied — the ₹${formatIndianNumber(SHIPPING_CHARGE_AMOUNT)} shipping charge is waived.`,
        type: "success",
      });
    }, 0);
  };


  // ==================== SCREEN (Release 46) ====================
  // Layout only: amounts, codes and checks come from the functions above.
  const maxAdvance = mostAdvance;
  const changeAdvance = (raw) => {
    if (advanceWaiverCode) return;
    setAdvancePayment((parseFloat(raw) || 0) > maxAdvance ? maxAdvance : raw);
  };
  const minAdvanceRounded = Math.min(maxAdvance, Math.ceil(pricing.minAdvanceAmount));
  const toPay = (storeCreditApplied || exchangeCtx) ? pricing.netAfterStoreCredit : pricing.netPayable;
  // Which products a code is on: the chip says it, and opens the side panel.
  const manyProducts = codeLines(order.items).length > 1;
  const reachOf = (code) => {
    if (!manyProducts) return null;
    const { on, of } = codeReach(order.items, codeSkip, code);
    return { code, text: on === of ? "all products" : on === 0 ? "choose products" : `${on} of ${of} products` };
  };
  const chips = [
    discountApplied && { key: "c1", code: appliedCode, text: `${appliedCode} · ${discountPercent}% off`, remove: removeRegularDiscount, reach: reachOf(appliedCode) },
    discountApplied2 && { key: "c2", code: appliedCode2, text: `${appliedCode2} · ${discountPercent2}% off`, remove: removeRegularDiscount2, reach: reachOf(appliedCode2) },
    birthdayApplied && { key: "bd", code: "SBBIRTHDAY", text: `SBBIRTHDAY · ${birthdayDiscount}% off`, remove: removeBirthdayDiscount, reach: reachOf("SBBIRTHDAY") },
    flatDiscountAmount > 0 && { key: "flat", code: flatDiscountCode, text: `${flatDiscountCode} · ₹${formatIndianNumber(flatDiscountAmount)} off`, remove: removeFlatDiscount, reach: reachOf(flatDiscountCode) },
    advanceWaiverCode && { key: "adv", text: "Zero advance code", remove: removeAdvanceWaiver },
    pricing.shippingWaived && { key: "ship", text: `${SHIPPING_WAIVER_CODE} · shipping waived`, remove: removeShippingWaiver },
    storeCreditApplied && pricing.storeCreditUsed > 0 && { key: "sc", text: `Store credit · ₹${formatIndianNumber(pricing.storeCreditUsed)}`, remove: removeStoreCredit },
  ].filter(Boolean);
  const missing = [
    homeDelivery && [deliveryAddress, deliveryCity, deliveryState, deliveryCountry].some((v) => !String(v || "").trim()) && "delivery address",
    homeDelivery && !postcodeOk(deliveryCountry, deliveryPincode) && (deliveryCountry === "India" ? "6-digit pincode" : "postcode"),
    !billingSame && ([billingAddress, billingCity, billingState].some((v) => !v.trim()) || !postcodeOk(billingCountry || "India", billingPincode)) && "billing address",
    isAdvanceBelowMinimum && `advance of at least ₹${formatIndianNumber(pricing.minAdvanceAmount)}`,
    codesBlock && "products for the codes",
  ].filter(Boolean);
  const textInput = (value, onChange, extra = {}) => (
    <input type="text" className="of-input" value={value} onChange={(e) => onChange(e.target.value)} {...extra} />
  );
  const pickCountry = (setCountry, setPin, pin) => (c) => { setCountry(c); setPin(cleanPostcode(c, pin)); };
  const pinLabel = (c) => (c === "India" ? "Pincode" : "Postcode / ZIP");
  const pinProps = (c, label) => ({ maxLength: c === "India" ? 6 : 10, inputMode: c === "India" ? "numeric" : "text", autoCapitalize: "characters", "aria-label": label });

  // What this order can use, ready to apply with one tap (at most two codes per order).
  const codesUsed = [discountApplied, discountApplied2, birthdayApplied, flatDiscountAmount > 0].filter(Boolean).length;
  const { best, next } = spendOffers(totalAmount - extrasTotal);
  const firstOrder = customerInfo?.orderCount === 0;
  const suggestions = codesUsed >= 2 || exchangeCtx ? [] : [
    best && !(flatDiscountAmount > 0) && { code: best.code, text: `₹${formatIndianNumber(best.amount)} off`, why: `orders above ₹${formatIndianNumber(best.minSpend)}` },
    !best && firstOrder && !(flatDiscountAmount > 0) && { code: "SBFIRST", text: `₹${formatIndianNumber(SHOPMORE_CODES.SBFIRST.amount)} off`, why: "first order" },
    isBirthdayMonth(customerInfo?.dob) && !birthdayApplied && { code: "SBBIRTHDAY", text: "Birthday offer", why: customerInfo.birthday != null ? birthdayText(customerInfo.birthday).toLowerCase() : "birthday month" },
  ].filter(Boolean);
  const nextOffer = next && next.short <= totalAmount / 4 ? next : null;

  const last = homeDelivery ? customerInfo?.lastAddress : null;
  const addressEmpty = ![deliveryAddress, deliveryCity, deliveryState, deliveryPincode].some((v) => String(v || "").trim());
  const useLastAddress = () => {
    setDeliveryAddress(last.address); setDeliveryCity(last.city); setDeliveryState(last.state);
    setDeliveryCountry(last.country); setDeliveryPincode(cleanPostcode(last.country, String(last.pincode)));
  };
  const draftNote = !canDraft ? "" : { saving: "Saving draft", saved: "Draft saved", failed: "Draft not saved yet, trying again" }[autoDraft.status] || "";

  return (
    <div className="of">
      {leaveDialog}
      {previewOpen && (
        <OrderPreview
          customer={String(profile.full_name || "").split(" ")[0]}
          items={order.items}
          details={[
            { label: "Name", value: profile.full_name },
            { label: "Phone", value: formatPhoneNumber(profile.phone) },
            { label: "Delivery address", value: homeDelivery ? [deliveryAddress, deliveryCity, deliveryState, deliveryPincode, deliveryCountry].filter((v) => String(v || "").trim()).join(", ") : "" },
            { label: "Collect from", value: homeDelivery ? "" : STORE_ADDRESSES[order.mode_of_delivery] || storeNameOf(order.mode_of_delivery) },
            { label: "Gift for", value: order.is_gifting ? [giftRecipientName, giftRecipientContact].filter(Boolean).join(", ") : "" },
            { label: "GST invoice", value: billingSame ? "" : [billingCompany, billingGST && `GSTIN ${billingGST}`].filter(Boolean).join(", ") },
            { label: "Delivery notes", value: deliveryNotes },
          ]}
          totals={[
            { label: "Order total", value: `₹${formatIndianNumber(totalAmount)}` },
            pricing.discountAmount > 0 && { label: "Discount", value: `− ₹${formatIndianNumber(pricing.discountAmount)}` },
            pricing.shippingCharge > 0 && { label: "Shipping", value: `+ ₹${formatIndianNumber(pricing.shippingCharge)}` },
            pricing.exchangeCreditUsed > 0 && { label: "Exchange credit", value: `− ₹${formatIndianNumber(pricing.exchangeCreditUsed)}` },
            pricing.storeCreditUsed > 0 && { label: "Store credit", value: `− ₹${formatIndianNumber(pricing.storeCreditUsed)}` },
            { label: "To pay", value: `₹${formatIndianNumber(toPay)}`, total: true },
            { label: "Advance now", value: `₹${formatIndianNumber(sanitizedAdvance)}` },
            { label: "Balance later", value: `₹${formatIndianNumber(pricing.remaining)}` },
          ].filter(Boolean)}
          onClose={closePreview}
          onConfirm={confirmOrder}
        />
      )}
      <FlowTop title="Payment" step={4} onBack={() => navigate(-1)} onLogo={askLeave} />

      <div className="of-body">
        <div className="of-head">
          {changes.length > 0 && (
            <div className="of-note" role="status">
              <span>{changes.map((c) => <React.Fragment key={c}>{c}<br /></React.Fragment>)}</span>
              <button type="button" className="of-btn" onClick={() => setChanges([])}>Ok</button>
            </div>
          )}
        </div>
        <main className="of-main">
          {/* ---------- delivery ---------- */}
          <Section title="Delivery" hint={homeDelivery ? [profile.full_name, formatPhoneNumber(profile.phone), profile.email].filter(Boolean).join(" · ") : STORE_ADDRESSES[order.mode_of_delivery] || storeNameOf(order.mode_of_delivery)}>
            <div className="of-grid is-pairs">
              {last && addressEmpty && (
                <button type="button" className="of-btn is-strong is-wide of-last-address" onClick={useLastAddress}>
                  <b>Same as last time</b><span>{[last.address, last.city, last.pincode].filter(Boolean).join(", ")}</span>
                </button>
              )}
              {homeDelivery && (
                <>
                  <Field label="Address" required wide>{textInput(deliveryAddress, setDeliveryAddress, { placeholder: "House, street, area", "aria-label": "Delivery address" })}</Field>
                  <Field label="Country" required>
                    <SearchableSelect options={countryOptions} value={deliveryCountry} onChange={pickCountry(setDeliveryCountry, setDeliveryPincode, deliveryPincode)} placeholder="Choose country" className="is-fixed" />
                  </Field>
                  <Field label={pinLabel(deliveryCountry)} required={!NO_POSTCODE.includes(deliveryCountry)}>{textInput(deliveryPincode, (v) => setDeliveryPincode(cleanPostcode(deliveryCountry, v)), { ...pinProps(deliveryCountry, "Delivery pincode"), placeholder: deliveryCountry === "India" ? "Fills the city and state" : "" })}</Field>
                  <Field label="City" required>{textInput(deliveryCity, setDeliveryCity, { "aria-label": "Delivery city" })}</Field>
                  <Field label="State" required>{textInput(deliveryState, setDeliveryState, { "aria-label": "Delivery state" })}</Field>
                </>
              )}
              <Field label="Delivery notes" wide>{textInput(deliveryNotes, setDeliveryNotes, { placeholder: "Optional", "aria-label": "Delivery notes" })}</Field>
            </div>
          </Section>

          {/* Gifting orders only */}
          {order.is_gifting && (
            <Section title="Gift for" hint="Optional. The person receiving the gift.">
              <div className="of-grid is-pairs">
                <Field label="Name">{textInput(giftRecipientName, setGiftRecipientName, { "aria-label": "Gift recipient name" })}</Field>
                <Field label="Phone or email">{textInput(giftRecipientContact, setGiftRecipientContact, { "aria-label": "Gift recipient contact" })}</Field>
              </div>
            </Section>
          )}

          {/* ---------- billing ---------- */}
          <Section
            title="GST invoice"
            hint={billingSame ? "Not needed for this order." : ""}
            action={<Seg label="GST invoice needed" value={billingSame ? "no" : "yes"} onChange={(v) => setBillingSame(v === "no")} options={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} />}
          >
            {!billingSame && (
              <div className="of-grid is-pairs">
                <Field label="Company">{textInput(billingCompany, setBillingCompany, { "aria-label": "Company" })}</Field>
                <Field label="GSTIN">{textInput(billingGST, setBillingGST, { "aria-label": "GSTIN" })}</Field>
                <Field label="Billing address" required wide>{textInput(billingAddress, setBillingAddress, { "aria-label": "Billing address" })}</Field>
                <Field label="Country">
                  <SearchableSelect options={countryOptions} value={billingCountry} onChange={pickCountry(setBillingCountry, setBillingPincode, billingPincode)} placeholder="Choose country" className="is-fixed" />
                </Field>
                <Field label={pinLabel(billingCountry)} required>{textInput(billingPincode, (v) => setBillingPincode(cleanPostcode(billingCountry, v)), pinProps(billingCountry, "Billing pincode"))}</Field>
                <Field label="City" required>{textInput(billingCity, setBillingCity, { "aria-label": "Billing city" })}</Field>
                <Field label="State" required>{textInput(billingState, setBillingState, { "aria-label": "Billing state" })}</Field>
              </div>
            )}
          </Section>

          {/* ---------- codes and credit ---------- */}
          <Section title="Codes and credit" hint={chips.length ? "" : "Add a collector code, if the client has one."}
            action={<button type="button" className="of-btn" onClick={handleDiscount}>+ Add code</button>}>
            {chips.length > 0 && (
              <div className="of-extras">
                {chips.map((c) => (
                  <span className="of-chip" key={c.key} title={c.key === "ship" ? `Reason: ${shippingWaiverReason}` : undefined}>
                    {c.text}
                    {c.reach && <button type="button" className="of-chip-reach" aria-label={`Products for ${c.reach.code}: ${c.reach.text}`} onClick={() => setCodeDrawer(c.reach.code)}>{c.reach.text}</button>}
                    <button type="button" aria-label={`Remove ${c.text}`} onClick={c.remove}>×</button>
                  </span>
                ))}
                {[discountApplied, discountApplied2, birthdayApplied].filter(Boolean).length >= 2 && <b>{totalDiscount}% off in all</b>}
              </div>
            )}
            {(suggestions.length > 0 || nextOffer) && (
              <div className="of-offers">
                {suggestions.map((o) => (
                  <button key={o.code} type="button" onClick={() => applyCollectorCode(o.code)}>
                    <span><b>{o.text}</b><small>{o.code}, {o.why}</small></span><i>Apply</i>
                  </button>
                ))}
                {nextOffer && <p className="of-offer">₹{formatIndianNumber(nextOffer.short)} more in products gets <b>₹{formatIndianNumber(nextOffer.amount)} off</b> ({nextOffer.code}).</p>}
              </div>
            )}
            {/* Store credit — only when the client has some */}
            {availableStoreCredit > 0 && !storeCreditApplied && (
              <div className="of-note">
                <span>
                  <b>Store credit ₹{formatIndianNumber(availableStoreCredit)}</b><br />
                  {isStoreCreditValid ? `Valid till ${formatDate(storeCreditExpiry)}` : `Expired on ${formatDate(storeCreditExpiry)}`}
                </span>
                {isStoreCreditValid && <button type="button" className="of-btn is-strong" onClick={handleApplyStoreCredit}>Use it</button>}
              </div>
            )}
          </Section>

          {/* ---------- advance ---------- */}
          <Section
            title="Advance payment"
            hint={advanceWaiverCode ? "No advance is needed: a zero advance code is applied."
              : `${isCustomOrder ? "Custom" : "Standard"} order: at least ${minAdvancePct}%, ₹${formatIndianNumber(pricing.minAdvanceAmount)}.`}
          >
            {isSplitPayment ? (
              <div className="of-extras">
                {splitPayments.map((sp, idx) => <span key={idx} className="of-chip is-plain">{sp.mode} · ₹{formatIndianNumber(sp.amount)}</span>)}
                <button type="button" className="of-btn" onClick={() => setShowSplitModal(true)}>Change split</button>
                <button type="button" className="of-btn" onClick={removeSplitPayment}>Remove split</button>
              </div>
            ) : (
              <>
                <Field label="Paid by">
                  <div className="of-sizes is-words">
                    {[["UPI", "UPI"], ["COD", "Cash"], ["Credit Card", "Credit card"], ["Debit Card", "Debit card"], ["Net Banking", "Net banking"]].map(([v, l]) => (
                      <button key={v} type="button" aria-pressed={paymentMode === v} onClick={() => setPaymentMode(v)}>{l}</button>
                    ))}
                  </div>
                </Field>
                <div className="of-advance">
                  <Field label="Amount received (₹)" required={!advanceWaiverCode}>
                    <input type="number" inputMode="decimal" min="0" className="of-input" aria-label="Advance amount" value={advanceWaiverCode ? 0 : advancePayment ?? ""}
                      onChange={(e) => changeAdvance(e.target.value)} max={maxAdvance} disabled={!!advanceWaiverCode} />
                  </Field>
                  {!advanceWaiverCode && (
                    <div className="of-btns">
                      <button type="button" className="of-btn" onClick={() => changeAdvance(minAdvanceRounded)}>Minimum ₹{formatIndianNumber(minAdvanceRounded)}</button>
                      <button type="button" className="of-btn" onClick={() => changeAdvance(maxAdvance)}>Full amount</button>
                      <button type="button" className="of-btn" onClick={() => setShowSplitModal(true)}>Split payment</button>
                    </div>
                  )}
                </div>
              </>
            )}
            {sanitizedAdvance > 0 && <p className="of-balance">{pricing.remaining > 0 ? <>Balance of <b>₹{formatIndianNumber(pricing.remaining)}</b> to collect by delivery.</> : "Paid in full. Nothing to collect later."}</p>}
            <AdvanceProofPicker parts={advanceParts} />
          </Section>
        </main>

        {/* ---------- what the client pays ---------- */}
        <aside className="of-side">
          <section className="of-card of-summary">
            <div className="of-card-head"><div><h2>Order summary</h2></div>{draftNote && <small className="of-saved" role="status">{draftNote}</small>}</div>
            <FlowItems items={order.items} />
            <dl className="of-totals">
              <div><dt>Order total</dt><dd>₹{formatIndianNumber(totalAmount)}</dd></div>
              {pricing.percentDiscountAmount > 0 && <div><dt>Collector code</dt><dd>− ₹{formatIndianNumber(pricing.percentDiscountAmount)}</dd></div>}
              {pricing.flatDiscountAmount > 0 && <div><dt>{pricing.flatDiscountCode}</dt><dd>− ₹{formatIndianNumber(pricing.flatDiscountAmount)}</dd></div>}
              {pricing.shippingApplies && (
                <div><dt>Shipping</dt><dd>{pricing.shippingWaived ? <><s>₹{formatIndianNumber(SHIPPING_CHARGE_AMOUNT)}</s> waived</> : `+ ₹${formatIndianNumber(pricing.shippingCharge)}`}</dd></div>
              )}
              {exchangeCtx && <div><dt>Exchange credit ({exchangeCtx.originalNo})</dt><dd>− ₹{formatIndianNumber(pricing.exchangeCreditUsed)}</dd></div>}
              {storeCreditApplied && pricing.storeCreditUsed > 0 && <div><dt>Store credit</dt><dd>− ₹{formatIndianNumber(pricing.storeCreditUsed)}</dd></div>}
              {pricing.codCharge > 0 && <div><dt>Cash charge</dt><dd>₹{formatIndianNumber(pricing.codCharge)}</dd></div>}
              <div className="is-total"><dt>To pay</dt><dd>₹{formatIndianNumber(toPay)}</dd></div>
              <div><dt>Advance</dt><dd>− ₹{formatIndianNumber(sanitizedAdvance)}</dd></div>
              <div><dt>Balance later</dt><dd><b>₹{formatIndianNumber(pricing.remaining)}</b></dd></div>
              {exchangeCtx && pricing.exchangeLeftOver > 0 && <div><dt>Left over, to store credit</dt><dd>₹{formatIndianNumber(pricing.exchangeLeftOver)}</dd></div>}
              {storeCreditApplied && pricing.remainingStoreCredit > 0 && <div><dt>Store credit left</dt><dd>₹{formatIndianNumber(pricing.remainingStoreCredit)}</dd></div>}
            </dl>
          </section>
          <div className="of-actions">
            {missing.length > 0 && <p className="of-missing" role="status">Still needed: {missing.join(", ")}</p>}
            <p className="of-actions-total"><small>To pay</small><b>₹{formatIndianNumber(Math.round(toPay))}</b></p>
            <button type="button" className="of-btn is-primary" onClick={confirmOrder}>Continue</button>
            <div className="of-actions-more"><button type="button" className="of-btn" onClick={() => setPreviewOpen(true)}>Preview</button></div>
          </div>
        </aside>
      </div>

      {/* Popup Component */}
      <Popup
        isOpen={popup.show}
        onClose={closePopup}
        title={popup.title}
        message={popup.message}
        type={popup.type}
        onConfirm={handlePopupConfirm}
        confirmText={popup.confirmText}
        cancelText={popup.cancelText}
        showCancel={popup.type === "confirm"}
      />

      {/* SBFREESHIP reason — mandatory (Release 18). */}
      <Popup
        isOpen={waiverModal}
        onClose={() => setWaiverModal(false)}
        title={`Waive Shipping Charge (${SHIPPING_WAIVER_CODE})`}
        message={`The ₹${formatIndianNumber(SHIPPING_CHARGE_AMOUNT)} international shipping charge will be removed from this order. Reason (required):`}
        type="info"
        showCancel={true}
        confirmText="Waive"
        cancelText="Cancel"
        onConfirm={confirmShippingWaiver}
        onCancel={() => setWaiverModal(false)}
      >
        <input
          type="text"
          autoFocus
          maxLength={200}
          value={waiverReasonInput}
          onChange={(e) => setWaiverReasonInput(e.target.value)}
          placeholder="e.g. Approved by store manager for a repeat client"
          style={{
            width: "100%",
            padding: "10px 14px",
            border: "1px solid #d5b85a",
            borderRadius: "8px",
            fontSize: "14px",
            outline: "none",
            marginTop: "4px",
          }}
        />
      </Popup>

      <CodeProducts
        open={!!codeDrawer}
        startCode={codeDrawer}
        codes={chips.filter((c) => ["c1", "c2", "bd", "flat"].includes(c.key)).map((c) => ({ code: c.code, label: c.text }))}
        items={order.items}
        skip={tidySkip(codeSkip, order.items, appliedCodeNames)}
        onToggle={toggleCode}
        onAll={(code, on) => setCodeSkip((prev) => ({ ...prev, [code]: on ? [] : noLines(order.items) }))}
        onRemove={(code) => chips.find((c) => c.code === code)?.remove()}
        onApply={applyFromPanel}
        onClose={() => { if (!codesBlock) setCodeDrawer(false); }}
        split={codeSplit.lines}
        figures={[
          { label: "Order total", amount: totalAmount },
          { label: "Discount", amount: pricing.discountAmount, note: shareNote(pricing.discountAmount, totalAmount) },
          pricing.shippingCharge > 0 && { label: "Shipping", amount: pricing.shippingCharge },
          pricing.exchangeCreditUsed > 0 && { label: "Exchange credit", amount: pricing.exchangeCreditUsed },
          pricing.storeCreditUsed > 0 && { label: "Store credit", amount: pricing.storeCreditUsed },
          { label: "To pay", amount: toPay, main: true },
          { label: "Minimum advance", amount: minAdvanceRounded, note: advanceWaiverCode ? "Zero advance code" : `${minAdvancePct}% of to pay` },
        ].filter(Boolean)}
        notes={[codesUsed >= 2 ? "This order has 2 codes, the most allowed. Remove one to add another." : ""]}
        problem={codesBlock}
      >
        {suggestions.length > 0 && (
          <div className="of-offers">
            {suggestions.map((o) => (
              <button key={o.code} type="button" onClick={() => applyFromPanel(o.code)}>
                <span><b>{o.text}</b><small>{o.code}, {o.why}</small></span><i>Apply</i>
              </button>
            ))}
          </div>
        )}
      </CodeProducts>

      {/* Split Payment Modal */}
      <SplitPaymentModal
        isOpen={showSplitModal}
        onClose={() => setShowSplitModal(false)}
        onSave={handleSplitPaymentSave}
        maxAmount={(storeCreditApplied || exchangeCtx) ? pricing.netAfterStoreCredit : pricing.netPayable}
        minAdvance={pricing.minAdvanceAmount}
      />
    </div>
  );
}