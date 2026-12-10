import React, { useEffect, useMemo, useState } from "react";
import "./Screen6.css";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { useAuth } from "../context/AuthContext";
import Logo from "../images/logo.png";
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

const countryOptions = [
  { label: "India", value: "India" },
  { label: "United States", value: "United States" },
  { label: "Canada", value: "Canada" },
  { label: "United Kingdom", value: "United Kingdom" },
  { label: "Australia", value: "Australia" },
  { label: "Germany", value: "Germany" },
  { label: "France", value: "France" },
  { label: "Portugal", value: "Portugal" },
  { label: "Japan", value: "Japan" },
  { label: "China", value: "China" },
  { label: "Brazil", value: "Brazil" },
];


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

  const order = location.state?.orderPayload;
  // Exchange (r42): the value given back is a credit on this order.
  const [exchangeCtx] = useState(() => readExchangeContext());
  const draftId = location.state?.draftId;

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

  // Collector-code input modal. Replaces window.prompt so the entry UX
  // matches the rest of the app instead of using the native browser alert.
  const [codeInputModal, setCodeInputModal] = useState({ show: false });
  const [codeInputValue, setCodeInputValue] = useState("");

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
  const [billingCountry, setBillingCountry] = useState("");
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

  // Hardcoded flat-discount codes. minSpend is checked against the bare
  // product subtotal (totalAmount minus extras) — same base the % codes use.
  // To add a new code: append here. To deactivate: delete the entry.
  const SHOPMORE_CODES = {
    SHOPMORE28K: { amount: 2200, minSpend: 28000 },
    // Client 2026-11-19: ₹3,200 off the total on ₹35,000 or more.
    SHOPMORE35K: { amount: 3200, minSpend: 35000 },
    SHOPMORE45K: { amount: 4200, minSpend: 45000 },
    // Client 2026-11-14: stackable like the other SHOPMORE codes (with one % / birthday code).
    SHOPMORE120K: { amount: 10000, minSpend: 120000 },
    SHOPMORE175K: { amount: 12000, minSpend: 175000 },
    // ₹1,000 off the order total, no minimum spend.
    SBFIRST: { amount: 1000, minSpend: 0 },
  };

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
  const extrasTotal = useMemo(() => {
    const items = order?.items || [];
    return items.reduce((total, item) => {
      const itemExtras = item.extras || [];
      const itemExtrasTotal = itemExtras.reduce((sum, extra) => sum + (Number(extra.price) || 0), 0);
      const qty = Number(item.quantity) || 1;
      const exempt = Math.min(Math.max(0, Number(item.discount_exempt) || 0), Number(item.price) || 0) * qty;
      return total + itemExtrasTotal + exempt;
    }, 0);
  }, [order?.items]);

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

  // Calculate totalDiscount BEFORE pricing useMemo
  const totalDiscount = useMemo(() => {
    return (Number(discountPercent) || 0) + (Number(discountPercent2) || 0) + (Number(birthdayDiscount) || 0);
  }, [discountPercent, discountPercent2, birthdayDiscount]);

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

    // Calculate base amount for discount (excluding extras)
    const baseAmountForDiscount = totalAmount - extrasTotal;
    const percentDiscountAmount = (baseAmountForDiscount * pct) / 100;
    // Flat-rupee SHOPMORE discount, applied after the % discount. Capped so
    // it can never push the order below zero (defence — UI also enforces the
    // min-spend threshold before applying).
    const flatDiscount = Math.max(0, Number(flatDiscountAmount) || 0);
    const cappedFlat = Math.min(flatDiscount, Math.max(0, totalAmount - percentDiscountAmount));
    // Combined ₹ discount, persisted to orders.discount_amount.
    const discountAmount = percentDiscountAmount + cappedFlat;

    const hasDiscount = discountApplied || discountApplied2 || birthdayApplied || cappedFlat > 0;

    let netPayable = Math.max(0, totalAmount - discountAmount);
    let currentShippingCharge = 0;

    // The threshold is on the order total BEFORE discount, so a discount never
    // changes the charge. SBFREESHIP sets it to 0.
    const shippingApplies = order.mode_of_delivery === "Home Delivery" && deliveryCountry !== "India" && totalAmount < SHIPPING_THRESHOLD;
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
    totalDiscount,
    discountPercent,
    discountPercent2,
    birthdayDiscount,
    flatDiscountAmount,
    flatDiscountCode,
    totalAmount,
    extrasTotal,
    sanitizedAdvance,
    paymentMode,
    deliveryCountry,
    order.mode_of_delivery,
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
  }, []);

  // SESSION STORAGE SAVE
  useEffect(() => {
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
  }, [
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

  if (!profile || !order) return <p>Loading...</p>;

  // Proceed with order (called after confirmation)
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
      billing_country: billingCountry,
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
    navigate("/orderDetail", { state: { orderPayload: payload, draftId, shippingWaiver, advanceWaiverCode: advanceWaiverCode || null } });
  };

  // CONTINUE TO NEXT SCREEN
  const confirmOrder = () => {
    // Validate delivery address when Home Delivery is selected
    if (order.mode_of_delivery === "Home Delivery") {
      if (!deliveryAddress.trim() || !deliveryCity.trim() || !deliveryState.trim() || !deliveryPincode.trim() || !deliveryCountry.trim()) {
        showPopup({
          title: "Delivery Address Required",
          message: "Please fill all delivery address fields (address, city, state, pincode, country).",
          type: "warning",
        });
        return;
      }
      if (deliveryPincode.length !== 6) {
        showPopup({
          title: "Invalid Pincode",
          message: "Pincode must be 6 digits.",
          type: "warning",
        });
        return;
      }
    }

    if (!billingSame) {
      if (!billingAddress || !billingCity || !billingState || !billingPincode) {
        showPopup({
          title: "Billing Address Required",
          message: "Please fill full billing address.",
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

  // Entry point — opens the styled input modal. The submit handler on the
  // modal calls applyCollectorCode() with the raw value.
  const handleDiscount = () => {
    setCodeInputValue("");
    setCodeInputModal({ show: true });
  };

  const applyCollectorCode = async (rawInput) => {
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

  const handleLogout = async () => {
    try {
      // Clear form data
      sessionStorage.removeItem("screen4FormData");
      sessionStorage.removeItem("screen6FormData");

      // ✅ Check if we have a saved associate session
      const savedSession = sessionStorage.getItem("associateSession");

      if (savedSession) {
        // Restore the salesperson's session
        const session = JSON.parse(savedSession);

        // Set the session back in Supabase
        const { error } = await supabase.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token
        });

        if (error) {
          console.error("Failed to restore session:", error);
          navigate("/login", { replace: true });
          return;
        }


        // Clean up and navigate
        sessionStorage.removeItem("associateSession");
        sessionStorage.removeItem("returnToAssociate");
        sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");
        navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard", { replace: true });
      } else {
        // No saved session - just navigate back
        sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");
        navigate(sessionStorage.getItem("returnDashboard") || "/AssociateDashboard", { replace: true });
      }
    } catch (e) {
      console.error("Logout error", e);
      navigate("/login", { replace: true });
    }
  };

  return (
    <div className="screen6">
      {/* HEADER */}
      <header className="pf-header">
        <img src={Logo} alt="logo" className="pf-header-logo" onClick={handleLogout} />
        <h1 className="pf-header-title">Order Detail</h1>
      </header>

      <div className="screen6-container">
        {/* DELIVERY DETAILS */}
        {order.mode_of_delivery === "Home Delivery" && (
          <div className="section-box">
            <h3>Delivery Details</h3>

            <div className="row3">
              <div className="field">
                <label>Name:</label>
                <span>{profile.full_name}</span>
              </div>

              <div className="field">
                <label>Email:</label>
                <span>{profile.email}</span>
              </div>

              <div className="field">
                <label>Phone:</label>
                <span>{formatPhoneNumber(profile.phone)}</span>
              </div>
            </div>

            <div className="row3">
              <div className="field">
                <label>Country:</label>
                <SearchableSelect
                  options={countryOptions}
                  value={deliveryCountry}
                  onChange={setDeliveryCountry}
                  placeholder="Select Country"
                />
              </div>

              <div className="field">
                <label>Pincode:</label>
                <input
                  className="input-line"
                  maxLength={6}
                  value={deliveryPincode}
                  onChange={(e) =>
                    setDeliveryPincode(e.target.value.replace(/\D/g, ""))
                  }
                />
              </div>

              <div className="field">
                <label>State:</label>
                <input
                  className="input-line"
                  value={deliveryState}
                  onChange={(e) => setDeliveryState(e.target.value)}
                />
              </div>

              <div className="field">
                <label>City:</label>
                <input
                  className="input-line"
                  value={deliveryCity}
                  onChange={(e) => setDeliveryCity(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Delivery Address:</label>
                <input
                  className="input-line"
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                />
              </div>
            </div>

            <div className="row3">
              <div className="field">
                <label>Delivery Date:</label>
                <span>{order.delivery_date}</span>
              </div>

              <div className="field">
                <label>Delivery Notes:</label>
                <input
                  className="input-line"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {STORE_ADDRESSES[order.mode_of_delivery] && (
          <div className="section-box">
            <h3>Delivery Details</h3>
            <div className="row3">
              <div className="field full-width-field">
                <label>Store Address:</label>
                <span>{STORE_ADDRESSES[order.mode_of_delivery]}</span>
              </div>
            </div>
            <div className="row3">
              <div className="field">
                <label>Delivery Date:</label>
                <span>{order.delivery_date}</span>
              </div>

              <div className="field">
                <label>Delivery Notes:</label>
                <input
                  className="input-line"
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                />
              </div>
            </div>
          </div>
        )}

        {/* GIFT RECIPIENT DETAILS - Only show for gifting orders */}
        {order.is_gifting && (
          <div className="section-box">
            <h3>Gift Recipient Details</h3>
            <p style={{ fontSize: '12px', color: '#888', marginBottom: '12px' }}>
              Optional — Provide details of the person receiving the gift
            </p>
            <div className="row3">
              <div className="field">
                <label>Recipient Name:</label>
                <input
                  className="input-line"
                  value={giftRecipientName}
                  onChange={(e) => setGiftRecipientName(e.target.value)}
                  placeholder="Gift recipient's name"
                />
              </div>
              <div className="field">
                <label>Recipient Contact:</label>
                <input
                  className="input-line"
                  value={giftRecipientContact}
                  onChange={(e) => setGiftRecipientContact(e.target.value)}
                  placeholder="Phone number or email"
                />
              </div>
            </div>
          </div>
        )}

        {/* BILLING DETAILS */}
        <div className="section-box">
          <h3>Billing Details</h3>

          <div className="row3">
            <div className="field">
              <label>Required GST Invoice?</label>
              <select
                className="input-select"
                value={billingSame ? "no" : "yes"}
                onChange={(e) => setBillingSame(e.target.value === "no")}
              >
                <option value="no">No</option>
                <option value="yes">Yes</option>
              </select>
            </div>
          </div>

          {!billingSame && (
            <div className="row3">
              <div className="field">
                <label>Company Name:</label>
                <input
                  className="input-line"
                  value={billingCompany}
                  onChange={(e) => setBillingCompany(e.target.value)}
                />
              </div>
              <div className="field">
                <label>GSTIN:</label>
                <input
                  className="input-line"
                  value={billingGST}
                  onChange={(e) => setBillingGST(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Billing Address:</label>
                <input
                  className="input-line"
                  value={billingAddress}
                  onChange={(e) => setBillingAddress(e.target.value)}
                />
              </div>

              <div className="field">
                <label>Country:</label>
                <SearchableSelect
                  options={countryOptions}
                  value={billingCountry}
                  onChange={setBillingCountry}
                  placeholder="Select Country"
                />
              </div>
              <div className="field">
                <label>Pincode:</label>
                <input
                  className="input-line"
                  maxLength={6}
                  value={billingPincode}
                  onChange={(e) =>
                    setBillingPincode(e.target.value.replace(/\D/g, ""))
                  }
                />
              </div>

              <div className="field">
                <label>State:</label>
                <input
                  className="input-line"
                  value={billingState}
                  onChange={(e) => setBillingState(e.target.value)}
                />
              </div>
              <div className="field">
                <label>City:</label>
                <input
                  className="input-line"
                  value={billingCity}
                  onChange={(e) => setBillingCity(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        {/* PAYMENT DETAILS */}
        <div className="section-box payment-section">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Payment Details</h3>
            <div style={{ display: "flex", gap: "10px", alignItems: "center" }}>
              <span
                style={{
                  background: isCustomOrder ? "#fff3e0" : "#e8f5e9",
                  color: isCustomOrder ? "#e65100" : "#2e7d32",
                  padding: "6px 12px",
                  borderRadius: "20px",
                  fontSize: "13px",
                  fontWeight: "600",
                }}
              >
                {isCustomOrder ? "Custom Order" : "Standard Order"}
              </span>
              <button onClick={handleDiscount} className="apply-discount-btn" style={{ background: '#d5b85a', border: "none", color: 'white', borderRadius: 5, }}>
                Collector Code
              </button>
              <button
                onClick={() => setShowSplitModal(true)}
                className="apply-discount-btn"
                style={{ background: '#1565c0', border: "none", color: 'white', borderRadius: 5, }}
              >
                Split Payment
              </button>
              {/* Store Credit Button - Only show if user has store credits */}
              {availableStoreCredit > 0 && (
                <button
                  onClick={handleApplyStoreCredit}
                  className="apply-discount-btn"
                  style={{
                    background: storeCreditApplied ? '#4caf50' : '#9c27b0',
                    border: "none",
                    height: "30px",
                    color: 'white',
                    borderRadius: 5,
                    opacity: !isStoreCreditValid ? 0.6 : 1,
                  }}
                  disabled={!isStoreCreditValid}
                >
                  Store Credit
                </button>
              )}

              {/* Loyalty Points Button - Only show if user has 100+ points */}
              {/* {availableLoyaltyPoints >= 100 && (
                <button
                  onClick={handleApplyLoyaltyPoints}
                  style={{
                    background: loyaltyPointsApplied ? '#4caf50' : '#ff9800',
                    border: "none",
                    height: "30px",
                    color: 'white',
                    borderRadius: 5,
                    padding: '0 12px',
                    cursor: 'pointer',
                    fontSize: '13px',
                  }}
                >
                  Loyalty Points ({availableLoyaltyPoints})
                </button>
              )} */}
            </div>
          </div>

          {/* Store Credit Info Banner */}
          {availableStoreCredit > 0 && (
            <div
              style={{
                background: isStoreCreditValid ? "#f3e5f5" : "#ffebee",
                border: `1px solid ${isStoreCreditValid ? "#ce93d8" : "#ef9a9a"}`,
                borderRadius: "8px",
                padding: "12px 16px",
                marginBottom: "16px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <span style={{ fontWeight: "600", color: isStoreCreditValid ? "#7b1fa2" : "#c62828" }}>
                  Store Credit Available: ₹{formatIndianNumber(availableStoreCredit)}
                </span>
                <span style={{
                  fontSize: "12px",
                  color: isStoreCreditValid ? "#666" : "#c62828",
                  marginLeft: "12px"
                }}>
                  {isStoreCreditValid
                    ? `Valid till: ${formatDate(storeCreditExpiry)}`
                    : `Expired on: ${formatDate(storeCreditExpiry)}`}
                </span>
              </div>
              {!storeCreditApplied && isStoreCreditValid && (
                <button
                  onClick={handleApplyStoreCredit}
                  style={{
                    background: "#9c27b0",
                    color: "white",
                    border: "none",
                    padding: "6px 16px",
                    borderRadius: "4px",
                    cursor: "pointer",
                    fontWeight: "500",
                  }}
                >
                  Apply
                </button>
              )}
            </div>
          )}

          {/* Loyalty Points Info Banner */}
          {/* {availableLoyaltyPoints > 0 && (
            <div
              style={{
                background: "#fff3e0",
                border: "1px solid #ffcc80",
                borderRadius: "8px",
                padding: "12px 16px",
                marginBottom: "16px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <span style={{ fontWeight: "600", color: "#e65100" }}>
                  Loyalty Points: {availableLoyaltyPoints} pts
                </span>
                <span style={{ fontSize: "12px", color: "#666", marginLeft: "12px" }}>
                  (Worth ₹{formatIndianNumber(availableLoyaltyPoints * 0.10)} • Min 100 pts to redeem)
                </span>
              </div>
              {!loyaltyPointsApplied && availableLoyaltyPoints >= 100 && (
                <button
                  onClick={handleApplyLoyaltyPoints}
                  style={{
                    background: "#ff9800",
                    color: "white",
                    border: "none",
                    padding: "6px 16px",
                    borderRadius: "20px",
                    cursor: "pointer",
                    fontSize: "13px",
                  }}
                >
                  Redeem Points
                </button>
              )}
            </div>
          )} */}

          {/* Applied Discounts Display */}
          {(discountApplied || discountApplied2 || birthdayApplied || storeCreditApplied || flatDiscountAmount > 0 || pricing.shippingWaived || !!advanceWaiverCode) && (
            <div
              className="applied-discounts"
              style={{
                display: "flex",
                gap: "10px",
                flexWrap: "wrap",
                marginBottom: "16px",
                paddingBottom: "16px",
                borderBottom: "1px solid #eee",
              }}
            >
              {discountApplied && (
                <div
                  className="discount-tag"
                  style={{
                    background: "#e8f5e9",
                    color: "#2e7d32",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>🏷️ {appliedCode} ({discountPercent}%)</span>
                  <button
                    onClick={removeRegularDiscount}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )}
              {discountApplied2 && (
                <div
                  className="discount-tag"
                  style={{
                    background: "#e8f5e9",
                    color: "#2e7d32",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>🏷️ {appliedCode2} ({discountPercent2}%)</span>
                  <button
                    onClick={removeRegularDiscount2}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )}
              {birthdayApplied && (
                <div
                  className="discount-tag birthday"
                  style={{
                    background: "#fff3e0",
                    color: "#e65100",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>🎂 SBBIRTHDAY ({birthdayDiscount}%)</span>
                  <button
                    onClick={removeBirthdayDiscount}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )}
              {/* Combined-total badge — shown whenever 2+ percent discounts stack
                  (two regular codes, or a regular code + birthday). */}
              {([discountApplied, discountApplied2, birthdayApplied].filter(Boolean).length >= 2) && (
                <div
                  style={{
                    background: "#d5b85a",
                    color: "white",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    fontSize: "14px",
                    fontWeight: "600",
                  }}
                >
                  Total: {totalDiscount}% OFF
                </div>
              )}
              {flatDiscountAmount > 0 && (
                <div
                  className="discount-tag flat-discount"
                  style={{
                    background: "#f5ecd0",
                    color: "#8B7355",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>🛍️ {flatDiscountCode} (₹{formatIndianNumber(flatDiscountAmount)} off)</span>
                  <button
                    onClick={removeFlatDiscount}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )}
              {advanceWaiverCode && (
                <div
                  className="discount-tag advance-waiver"
                  style={{
                    background: "#e8f5e9",
                    color: "#2e7d32",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>✓ Code applied</span>
                  <button
                    onClick={removeAdvanceWaiver}
                    style={{ background: "none", border: "none", cursor: "pointer", fontSize: "16px", color: "#666" }}
                  >×</button>
                </div>
              )}
              {pricing.shippingWaived && (
                <div
                  className="discount-tag shipping-waiver"
                  title={`Reason: ${shippingWaiverReason}`}
                  style={{
                    background: "#e3f2fd",
                    color: "#1565c0",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>🚚 {SHIPPING_WAIVER_CODE} (shipping waived)</span>
                  <button
                    onClick={removeShippingWaiver}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )}
              {storeCreditApplied && (
                <div
                  className="discount-tag store-credit"
                  style={{
                    background: "#f3e5f5",
                    color: "#7b1fa2",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>Store Credit (₹{formatIndianNumber(pricing.storeCreditUsed)})</span>
                  <button
                    onClick={removeStoreCredit}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )}
              {/* {loyaltyPointsApplied && (
                <div
                  style={{
                    background: "#fff3e0",
                    color: "#e65100",
                    padding: "6px 12px",
                    borderRadius: "20px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontSize: "14px",
                  }}
                >
                  <span>Loyalty Points ({pricing.loyaltyPointsUsed} pts = ₹{formatIndianNumber(pricing.loyaltyDiscount)})</span>
                  <button
                    onClick={removeLoyaltyPoints}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#666",
                    }}
                  >×</button>
                </div>
              )} */}
            </div>
          )}

          <div className="row3">
            <div className="field">
              <label>Mode of Payment:</label>
              {isSplitPayment ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                  {splitPayments.map((sp, idx) => (
                    <span key={idx} style={{
                      background: "#e3f2fd",
                      padding: "4px 10px",
                      borderRadius: "12px",
                      fontSize: "13px",
                    }}>
                      {sp.mode} (₹{formatIndianNumber(sp.amount)})
                    </span>
                  ))}
                  <button
                    onClick={removeSplitPayment}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      fontSize: "16px",
                      color: "#c62828",
                    }}
                  >×</button>
                </div>
              ) : (
                <select
                  className="input-select"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                >
                  <option value="UPI">UPI</option>
                  <option value="COD">Cash</option>
                  <option value="Credit Card">Credit Card</option>
                  <option value="Debit Card">Debit Card</option>
                  <option value="Net Banking">Net Banking</option>
                </select>
              )}
            </div>

            <div className="field">
              <label>Total Amount:</label>
              <span>₹{formatIndianNumber(totalAmount)}</span>
            </div>
            <div className="field flex-wrap">
              <label>
                Min. Advance
                {!advanceWaiverCode && isCustomOrder && <span style={{ color: "#e65100", marginLeft: 4 }}>(Custom - {minAdvancePct}%)</span>}
                {!advanceWaiverCode && !isCustomOrder && <span style={{ color: "#2e7d32", marginLeft: 4 }}>(Standard - {minAdvancePct}%)</span>}
              </label>
              <span>₹{formatIndianNumber(pricing.minAdvanceAmount)}</span>
            </div>
          </div>

          {(discountApplied || discountApplied2 || birthdayApplied) && (
            <div className="row3">
              <div className="field">
                <label>Collector Code:</label>
                <span>- ₹{formatIndianNumber(pricing.percentDiscountAmount)}</span>
              </div>
              <div className="field">
                <label>Subtotal:</label>
                <span>₹{formatIndianNumber(Math.max(0, totalAmount - pricing.percentDiscountAmount))}</span>
              </div>
            </div>
          )}

          {pricing.flatDiscountAmount > 0 && (
            <div className="row3">
              <div className="field">
                <label>{pricing.flatDiscountCode}:</label>
                <span>- ₹{formatIndianNumber(pricing.flatDiscountAmount)}</span>
              </div>
              <div className="field">
                <label>Subtotal:</label>
                <span>₹{formatIndianNumber(Math.max(0, totalAmount - pricing.percentDiscountAmount - pricing.flatDiscountAmount))}</span>
              </div>
            </div>
          )}

          {pricing.shippingApplies && (
            <div className="row3">
              <div className="field">
                <label>Shipping Charges:</label>
                {pricing.shippingWaived ? (
                  <span style={{ color: "#1565c0" }}>
                    <s>₹{formatIndianNumber(SHIPPING_CHARGE_AMOUNT)}</s> Waived ({SHIPPING_WAIVER_CODE})
                  </span>
                ) : (
                  <span>+ ₹{formatIndianNumber(pricing.shippingCharge)}</span>
                )}
              </div>
              <div className="field">
                <label>Net Payable:</label>
                <span>₹{formatIndianNumber(pricing.netPayable)}</span>
              </div>
            </div>
          )}

          {/* Exchange credit (r42) */}
          {exchangeCtx && (
            <div className="row3">
              <div className="field">
                <label>Exchange credit ({exchangeCtx.originalNo}):</label>
                <span style={{ color: "#8a6d1a", fontWeight: "600" }}>- ₹{formatIndianNumber(pricing.exchangeCreditUsed)}</span>
              </div>
              <div className="field">
                <label>{pricing.exchangeLeftOver > 0 ? "Left over, to store credit:" : "Client pays the difference:"}</label>
                <span style={{ fontWeight: "700", color: "#2e7d32" }}>₹{formatIndianNumber(pricing.exchangeLeftOver > 0 ? pricing.exchangeLeftOver : pricing.netAfterExchange)}</span>
              </div>
            </div>
          )}

          {/* Store Credit Applied Row */}
          {storeCreditApplied && pricing.storeCreditUsed > 0 && (
            <div className="row3">
              <div className="field">
                <label>Store Credit Applied:</label>
                <span style={{ color: "#7b1fa2", fontWeight: "600" }}>- ₹{formatIndianNumber(pricing.storeCreditUsed)}</span>
              </div>
              <div className="field">
                <label>Net Payable:</label>
                <span style={{ fontWeight: "700", color: "#2e7d32" }}>₹{formatIndianNumber(pricing.netAfterStoreCredit)}</span>
              </div>
              {pricing.remainingStoreCredit > 0 && (
                <div className="field">
                  <label>Remaining Store Credit:</label>
                  <span style={{ color: "#666" }}>₹{formatIndianNumber(pricing.remainingStoreCredit)}</span>
                </div>
              )}
            </div>
          )}

          {/* Loyalty Points Applied Row */}
          {/* {loyaltyPointsApplied && pricing.loyaltyDiscount > 0 && (
            <div className="row3">
              <div className="field">
                <label>Loyalty Points Redeemed:</label>
                <span style={{ color: "#e65100", fontWeight: "600" }}>
                  {pricing.loyaltyPointsUsed} pts = - ₹{formatIndianNumber(pricing.loyaltyDiscount)}
                </span>
              </div>
              <div className="field">
                <label>Remaining Points:</label>
                <span style={{ color: "#666" }}>{availableLoyaltyPoints - pricing.loyaltyPointsUsed} pts</span>
              </div>
            </div>
          )} */}

          <div className="row3">
            <div className="field">
              <label>Advance Payment (Amount):</label>
              <input
                className="input-line"
                type="number"
                value={advanceWaiverCode ? 0 : advancePayment}
                onChange={(e) => {
                  if (advanceWaiverCode) return;
                  const val = parseFloat(e.target.value) || 0;
                  const maxAmount = exchangeCtx ? pricing.netAfterStoreCredit : (pricing.netAfterStoreCredit || pricing.netPayable || totalAmount);
                  if (val > maxAmount) {
                    setAdvancePayment(maxAmount);
                  } else {
                    setAdvancePayment(e.target.value);
                  }
                }}
                max={(storeCreditApplied || exchangeCtx) ? pricing.netAfterStoreCredit : totalAmount}
                disabled={isSplitPayment || !!advanceWaiverCode}
                style={isSplitPayment || advanceWaiverCode ? { background: "#f5f5f5" } : {}}
              />
            </div>
            <div className="field">
              <label>Balance:</label>
              <span style={{ fontWeight: "600", color: pricing.remaining > 0 ? "#333" : "#2e7d32" }}>
                ₹{formatIndianNumber(pricing.remaining)}
              </span>
            </div>
          </div>

          <AdvanceProofPicker parts={advanceParts} />

          {pricing.codCharge > 0 && (
            <div className="row3">
              <div className="field">
                <label>Cash Charge:</label>
                <span>₹{formatIndianNumber(pricing.codCharge)}</span>
              </div>
            </div>
          )}
        </div>

        {/* CONFIRM BUTTON */}
        <button className="confirm-btn" onClick={confirmOrder}>
          Continue
        </button>
        <button className="back-btn" onClick={() => navigate(-1)}>←</button>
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

      {/* Collector code input modal — replaces the native browser prompt. */}
      <Popup
        isOpen={codeInputModal.show}
        onClose={() => setCodeInputModal({ show: false })}
        title="Enter Collector Code"
        message=""
        type="info"
        showCancel={true}
        confirmText="Apply"
        cancelText="Cancel"
        onConfirm={() => {
          const value = codeInputValue;
          setCodeInputModal({ show: false });
          // Defer the validation popup so the input modal fully closes first
          // (avoids two popups stacking).
          setTimeout(() => applyCollectorCode(value), 0);
        }}
        onCancel={() => setCodeInputModal({ show: false })}
      >
        <input
          type="text"
          autoFocus
          value={codeInputValue}
          onChange={(e) => setCodeInputValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const value = codeInputValue;
              setCodeInputModal({ show: false });
              setTimeout(() => applyCollectorCode(value), 0);
            }
          }}
          placeholder="e.g. SBBIRTHDAY, SHOPMORE28K, SBFREESHIP"
          style={{
            width: "100%",
            padding: "10px 14px",
            border: "1px solid #d5b85a",
            borderRadius: "8px",
            fontSize: "14px",
            textTransform: "uppercase",
            letterSpacing: "0.5px",
            outline: "none",
            marginTop: "4px",
          }}
        />
      </Popup>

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