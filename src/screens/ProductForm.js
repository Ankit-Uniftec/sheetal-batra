import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { extrasQty, withExtrasRule } from "../utils/orderLine";
import { getItemCategory, KIDS_SIZE_OPTIONS, isCustomMensProduct } from "../utils/itemCategory";
import { listedFor } from "../utils/catalogue/productTags";
import { accessoriesOf, accessoryStyles, addLine, alreadyHas, isAccessory, onlySize, settleLinks, sizeText, styleOf } from "../utils/catalogue/accessories";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabaseClient";
import "./Screen4.css";
import "./productFormLayout.css";
import {
  Section, Fold, Field, Seg, Qty, SizeChips, MeasureGrid, MeasureTabs, ExtraWork, countMeasurements, dateIn,
  FlowTop, lineTotal,
} from "./OrderForm/OrderFormUi";
import { SearchableSelect } from "./OrderForm/OrderSelect";
import ExtrasPicker, { extraWithoutColour } from "./OrderForm/ExtrasPicker";
import CustomerStrip, { useCustomerInsights } from "./OrderForm/CustomerStrip";
import OrderPreview from "./OrderForm/OrderPreview";
import AccessoryWindow from "./OrderForm/AccessoryWindow";
import { accessoryChoice, accessoryLine } from "../utils/catalogue/accessoryLine";
import useLeaveOrder from "./OrderForm/useLeaveOrder";
import useAutoDraft from "../hooks/useAutoDraft";
import { currentDraftId, isCustomerLogin } from "../utils/orderDraft";
import { discountExempt, spendOffers } from "../utils/orderOffers";
import "./OrderForm/orderForm.css";
import formatIndianNumber from "../utils/formatIndianNumber";
import formatDate from "../utils/formatDate";
import { normalizeStore, isProductVisibleForStore } from "../utils/storeCategory";
import { fetchAllRows } from "../utils/fetchAllRows";
import { usePopup } from "../components/Popup"; // Import Popup component
import { fetchShopifyInventory } from "../utils/shopifyInventory";
import { isOrderMode } from "../utils/orderMode";
import { STOCK_HEAD_OPTIONS, isValidStockHeadDesignation } from "../utils/stockProductionHead";
import { chartValueSet, measurementsForSize } from "../utils/b2bSizeChart";
import useLabelGun from "../hooks/useLabelGun";
import useStockHoldKeepAlive from "../hooks/useStockHoldKeepAlive";
import { holdStockPiece, releaseStockPiece } from "../utils/shopifyInventory";
import { scanProblem, writeHeldCodes, isCustomPieceCode } from "../utils/stockPieces";
import { canonicalSize } from "./StockRoom/stockRoomModel";
import ScanLabelWindow from "../components/ScanLabelWindow";
import { GARMENT_GROUP, GROUP_DISPLAY_NAMES, ALL_GROUP_DISPLAY_NAMES, MEASUREMENT_FIELDS, CLIENT_TOPS, CLIENT_BOTTOMS, mergeOptions } from "../utils/measurementChart";
import { DELIVERY_CHOICES, storeByName, storeNameOf } from "../utils/stores";
import { DesignSummary, DesignLineEditor, designColourOptions, designDupattaOptions } from "../components/DesignPicker";
import DesignStockPopup from "../components/DesignStockPopup";
import { LinePlace, PlaceKey, PlacePicker } from "../components/StockPlace/StockPlace";
import { loadLocations, loadPlaces, placeField, placeName, placesFor } from "../utils/stockPlaces";
import { loadDesignStockNow, findCustomPieceByCode } from "../utils/catalogue/designData";
import { advancePctFor } from "../utils/catalogue/designPrice";
import {
  customPieceLineFields, holdCustomPiece, releaseCustomPiece, readCustomHolds, writeCustomHolds, pieceChoiceText, measurementsText,
} from "../utils/catalogue/customPieces";
import { loadSellableDesigns, loadOneSellableDesign, designLoadProblem } from "../utils/catalogue/designData";
import { readExchangeContext, clearExchangeContext } from "../utils/exchange";
import { loadCatalogueSettings } from "../utils/catalogue/catalogueSettings";
import { designLineFields, isDesignLine, repriceDesignLine, readyCount, designColour, designChoiceLists, defaultDesignColour, designPhoto, variationFor, choiceOfLine } from "../utils/catalogue/designOrderLine";
import { hasDupatta } from "../utils/catalogue/designPrice";
import { combinationExtra, extraStillNeeded, extrasOnOffer, startingExtras } from "../utils/catalogue/productExtras";
import { isPausedChoice, pausedProductIds, PAUSED_MESSAGE } from "../utils/catalogue/salePause";
import { allCelebs, wornByText } from "../utils/catalogue/celebrities";
import { NO_DUPATTA } from "../utils/catalogue/designModel";
import useOrderStep from "../hooks/useOrderStep";

// Release 40: add design products not already in the list (by id), sorted by name.
const withDesignProducts = (list, extra) => {
  const ids = new Set(list.map((p) => String(p.id)));
  const add = (extra || []).filter((p) => !ids.has(String(p.id)));
  if (!add.length) return list;
  return [...list, ...add].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
};

const KIDS_SIZE_CHART = {
  "1-2 yrs": { Bust: 20, Waist: 19, Hip: 21, Length: 18 },
  "2-3 yrs": { Bust: 21, Waist: 20, Hip: 22, Length: 20 },
  "3-4 yrs": { Bust: 22, Waist: 21, Hip: 23, Length: 22 },
  "4-5 yrs": { Bust: 23, Waist: 21.5, Hip: 24, Length: 24 },
  "5-6 yrs": { Bust: 24, Waist: 22, Hip: 25, Length: 26 },
  "6-7 yrs": { Bust: 25, Waist: 22.5, Hip: 26, Length: 28 },
  "7-8 yrs": { Bust: 26, Waist: 23, Hip: 27, Length: 30 },
  "8-9 yrs": { Bust: 27, Waist: 23.5, Hip: 28, Length: 32 },
  "9-10 yrs": { Bust: 28, Waist: 24, Hip: 29, Length: 34 },
  "10-11 yrs": { Bust: 29, Waist: 24.5, Hip: 30, Length: 36 },
  "11-12 yrs": { Bust: 30, Waist: 25, Hip: 31, Length: 38 },
  "12-13 yrs": { Bust: 31, Waist: 25.5, Hip: 32, Length: 40 },
  "13-14 yrs": { Bust: 32, Waist: 26, Hip: 33, Length: 42 },
  "14-15 yrs": { Bust: 33, Waist: 26.5, Hip: 34, Length: 44 },
  "15-16 yrs": { Bust: 34, Waist: 27, Hip: 35, Length: 46 },
};

const KIDS_DISCOUNT_PERCENT = {
  "1-2 yrs": 65,
  "2-3 yrs": 60,
  "3-4 yrs": 60,
  "4-5 yrs": 55,
  "5-6 yrs": 55,
  "6-7 yrs": 50,
  "7-8 yrs": 42,
  "8-9 yrs": 42,
  "9-10 yrs": 34,
  "10-11 yrs": 34,
  "11-12 yrs": 34,
  "12-13 yrs": 20,
  "13-14 yrs": 20,
  "14-15 yrs": 20,
  "15-16 yrs": 8,
};

const KIDS_MEASUREMENT_FIELDS = {
  Height: [
    "Height",
  ],
  KurtaChogaKaftan: [
    "Shoulder",
    "Neck",
    "Upper Bust",
    "Bust",
    "Dart Point",
    "Sleeves",
    "Mori",
    "Bicep",
    "Arm Hole",
    "Waist",
    "Hip",
    "Length",
    "Front Cross",
    "Back Cross",
    "Front Neck",
    "Back Neck",
  ],
  Blouse: [
    "Shoulder",
    "Upper Bust",
    "Bust",
    "Dart Point",
    "Sleeves",
    "Mori",
    "Arm Hole",
    "Waist",
    "Length",
    "Front Cross",
    "Back Cross",
    "Front Neck",
    "Back Neck",
  ],
  Anarkali: [
    "Shoulder",
    "Upper Bust",
    "Bust",
    "Dart Point",
    "Sleeves",
    "Mori",
    "Bicep",
    "Arm Hole",
    "Length",
    "Front Neck",
    "Back Neck",
  ],
  SalwarDhoti: [
    "Waist",
    "Hip",
    "Length",
  ],
  ChuridaarTrouserPantsPlazo: [
    "Waist",
    "Hip",
    "Length",
    "Thigh",
    "Calf",
    "Ankle",
    "Knee",
    "Yoke Length",
  ],
  ShararaGharara: [
    "Waist",
    "Hip",
    "Length",
  ],
  Lehenga: [
    "Waist",
    "Hip",
    "Length",
  ],
};
// Release 38: the two new adult groups, for kids, use the nearest kids lists.
KIDS_MEASUREMENT_FIELDS.SeparateTop = KIDS_MEASUREMENT_FIELDS.KurtaChogaKaftan;
KIDS_MEASUREMENT_FIELDS.SeparateBottom = KIDS_MEASUREMENT_FIELDS.ChuridaarTrouserPantsPlazo;

const SIZE_CHART_US = {
  XXS: { Bust: 30, Waist: 24, Hip: 34 },
  XS: { Bust: 32, Waist: 26, Hip: 36 },
  S: { Bust: 34, Waist: 28, Hip: 38 },
  M: { Bust: 36, Waist: 30, Hip: 40 },
  L: { Bust: 38, Waist: 32, Hip: 42 },
  XL: { Bust: 40, Waist: 34, Hip: 44 },
  "2XL": { Bust: 42, Waist: 36, Hip: 46 },
  "3XL": { Bust: 44, Waist: 38, Hip: 48 },
  "4XL": { Bust: 46, Waist: 40, Hip: 50 },
  "5XL": { Bust: 48, Waist: 42, Hip: 52 },
  "6XL": { Bust: 50, Waist: 44, Hip: 54 },
  "7XL": { Bust: 52, Waist: 46, Hip: 56 },
  "8XL": { Bust: 54, Waist: 48, Hip: 58 },
};

// CUSTOM size — a deliberate "no standard size" choice. It is NOT in any size
// chart, so the auto-fill effect naturally skips it (no chart values), and the
// measurement fields stay empty for manual entry.
// Store pickup preselected on a new order: the SA's own store, else GK Delhi
// (the earlier fixed default).
const defaultPickupForSa = () => {
  try {
    const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
    return storeByName(sp.store)?.pickup || DELIVERY_CHOICES[1];
  } catch { return DELIVERY_CHOICES[1]; }
};

const CUSTOM_SIZE = "Custom";
/** The size chart row of a standard size (null for Custom or unknown sizes). */
const sizeChartRow = (size, kids) => (kids ? KIDS_SIZE_CHART : SIZE_CHART_US)[size] || null;

// Set of every numeric value that appears anywhere in the adult or kids size chart —
// used to recognise (and clear) chart-derived measurement values when the user
// switches to Custom, while preserving values they typed themselves.
const SIZE_CHART_VALUE_SET = (() => {
  const set = new Set();
  [...Object.values(SIZE_CHART_US), ...Object.values(KIDS_SIZE_CHART)].forEach((d) =>
    Object.values(d).forEach((v) => { if (v != null) set.add(Number(v)); })
  );
  return set;
})();

// 🔑 UI label → internal key mapping
// Release 38: garment → measurement group, group names and fields all come
// from the client's chart in utils/measurementChart.js (shared with the edit /
// alteration windows). CATEGORY_KEY_MAP[name] still works: it now matches any
// spelling of the garment (case, spaces, dashes).
const CATEGORY_KEY_MAP = GARMENT_GROUP;
const CATEGORY_DISPLAY_NAMES = GROUP_DISPLAY_NAMES;
const ALL_MEASUREMENT_CATEGORIES = ALL_GROUP_DISPLAY_NAMES;
const measurementFields = MEASUREMENT_FIELDS;

// The designs as last loaded, so coming back to this page is instant; they are
// read again in the background every time.
let lastDesigns = null;

const makeId = () => `${Date.now()}_${Math.random().toString(16).slice(2)}`;

export default function ProductForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  // Initialize Popup hook
  const { showPopup, PopupComponent } = usePopup();

  // Stock-order flag: when true, this order is for internal inventory
  // (skips OTP/customer flow, forces WH Delhi delivery, zeroes all prices,
  // and routes through a different ReviewDetail/Inventory Dashboard path).
  const isStockOrder = isOrderMode("stock", location.state);

  // Comms-order flag: when true, this is a Comms (PR/celebrity/agency) order
  // placed by Nazreen. Skips OTP/customer flow, routes through CommsReviewOrder
  // instead of OrderDetails. Pricing depends on engagement type: Personal order
  // keeps real prices; Barter/Gifting/Sourcing have grand_total=0 but item
  // prices stay (for PR Performance reporting).
  const isCommsOrder = isOrderMode("comms", location.state);

  // Exchange (r42): opened from an order's Exchange button for a different
  // product. Any other way into the form drops a leftover exchange, so a normal
  // order can never become an exchange order by accident.
  const orderStep = useOrderStep("store", 1);
  const [exchangeCtx] = useState(() => (location.state?.exchange ? readExchangeContext() : (clearExchangeContext(), null)));

  // Read comms engagement type from sessionStorage (set by CommsOrderForm).
  // Determines whether grand_total should be zeroed.
  const commsEngagementType = (() => {
    if (!isCommsOrder) return null;
    try {
      const raw = sessionStorage.getItem("commsOrderPayload");
      return raw ? (JSON.parse(raw).comms_engagement_type || null) : null;
    } catch { return null; }
  })();
  // True for Barter/Gifting/Sourcing (free), false for Personal order (paid).
  const isCommsFreeOrder = isCommsOrder &&
    commsEngagementType && commsEngagementType !== "Personal order";

  // Comms orders capture a single Delivery Date on CommsOrderForm, which is the
  // one stored on the order (CommsReviewOrder overrides the order-level date
  // with it). So the per-item Delivery Date field here is redundant for comms:
  // we hide it and auto-stamp every item's delivery_date from this comms date,
  // instead of asking the SA for the same date twice. Regular orders are
  // unaffected and still capture a per-item delivery date below.
  const commsDeliveryDate = (() => {
    if (!isCommsOrder) return "";
    try {
      const raw = sessionStorage.getItem("commsOrderPayload");
      return raw ? (JSON.parse(raw).delivery_date || "") : "";
    } catch { return ""; }
  })();

  // Delivery options — restricted to "WH Delhi" for stock orders. Comms orders
  // use the standard retail options (Nazreen ships from the same stores).
  const DELIVERY_OPTIONS = isStockOrder
    ? [{ label: "WH Delhi", value: "WH Delhi" }]
    : [
      ...DELIVERY_CHOICES.map((v) => ({ label: v, value: v })),
    ];

  // Only a customer's own order is saved as a draft (not stock, Comms or
  // exchange orders: those start from their own screens).
  const canDraft = !isStockOrder && !isCommsOrder && !exchangeCtx && isCustomerLogin(user);
  const autoDraft = useAutoDraft({ customerId: user?.id, enabled: canDraft });
  const { askLeave, keepAndLeave, leaving, leaveDialog } = useLeaveOrder({
    customerId: user?.id, canDraft, guardBack: true, onDiscard: autoDraft.stop,
  });
  const customerInfo = useCustomerInsights(!isStockOrder && !isCommsOrder && isCustomerLogin(user) ? user?.id : null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // PRODUCT STATES
  const [products, setProducts] = useState([]);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [comments, setComments] = useState(""); // General order comments
  const [deliveryNotes, setDeliveryNotes] = useState(""); // Order-wide delivery notes
  const [attachments, setAttachments] = useState([]);

  const [colors, setColors] = useState([]);
  // Dupatta colours are their own list (separate from the top/bottom colors
  // table) — includes values not in `colors` and compound multi-colours.
  const [dupattaColors, setDupattaColors] = useState([]);
  const [tops, setTops] = useState([]);
  const [bottoms, setBottoms] = useState([]);
  // Release 38: every product offers every top / bottom (client decision); the
  // product only sets the default. = every value any catalogue product uses +
  // the client's drop-down lists + Separate Top / Separate Bottom.
  const allTopOptions = useMemo(() => mergeOptions(products.filter((p) => !isAccessory(p)).flatMap((p) => [...(p.top_options || []), p.default_top]), CLIENT_TOPS), [products]);
  const allBottomOptions = useMemo(() => mergeOptions(products.flatMap((p) => [...(p.bottom_options || []), p.default_bottom]), CLIENT_BOTTOMS), [products]);
  const [globalExtras, setGlobalExtras] = useState([]);

  const [selectedColor, setSelectedColor] = useState({ name: "", hex: "" });
  const [selectedTopColor, setSelectedTopColor] = useState({
    name: "",
    hex: "",
  });
  const [selectedBottomColor, setSelectedBottomColor] = useState({
    name: "",
    hex: "",
  });
  const [selectedTop, setSelectedTop] = useState("");
  const [selectedBottom, setSelectedBottom] = useState("");
  const [selectedExtrasWithColors, setSelectedExtrasWithColors] = useState([]); // Array to hold multiple selected extras with their colors

  const [selectedSize, setSelectedSize] = useState("");
  const [quantity, setQuantity] = useState(1);

  // Whether the selected product is sold with a dupatta. Pre-filled from the
  // product's `has_dupatta` flag when a product is chosen; staff can override
  // per item. Captured onto the order item as `includes_dupatta` so the
  // warehouse generates a separate dupatta component + barcode.
  const [includesDupatta, setIncludesDupatta] = useState(false);
  // Selected dupatta colour name (string; no hex). Pre-filled from the
  // product's default_dupatta_color when a product is chosen.
  const [selectedDupattaColor, setSelectedDupattaColor] = useState("");

  // Release 40 (catalogue step 4): new-style designs sold by the form, keyed by
  // product id (loadSellableDesigns). Old products are not in this map and
  // keep the old flow. designChoice holds what a design adds to the form
  // (colour, fabric, dupatta type, extra) and the product it belongs to.
  const [designs, setDesigns] = useState(lastDesigns?.designs || {});
  const [catalogueSettings, setCatalogueSettings] = useState(lastDesigns?.settings || null);
  const [designChoice, setDesignChoice] = useState({ productId: null, colour: "", fabric: "", dupatta: "", extra: "" });
  const [designReady, setDesignReady] = useState(false);
  // Release 40 (plan 14.4): what the picked design has in stock right now, and
  // the custom piece chosen from it (held for this order; sold as-is).
  const [stockPopup, setStockPopup] = useState(null); // { productId, stock, pieces, lineId } (lineId: opened from a product already in the order)
  // Release 40: a scanned label chooses the stock itself (no popup):
  // { productId, variationId, size } for a design piece, { productId, piece } for a custom piece.
  const pendingStockScanRef = useRef(null);
  const [customPiece, setCustomPiece] = useState(null);
  const [stockBusy, setStockBusy] = useState(false);
  // Release 59: where ready pieces are. Locations stay null until (and unless) the database has them.
  const [locations, setLocations] = useState(null);
  const [stockPlaces, setStockPlaces] = useState({}); // product id -> loadPlaces()
  const [pickedPlace, setPickedPlace] = useState(null); // { key: product|combination|size, id }
  const selectedDesign = selectedProduct ? designs[selectedProduct.id] || null : null;

  const [modeOfDelivery, setModeOfDelivery] = useState(isStockOrder ? "WH Delhi" : defaultPickupForSa());

  // Stock orders only: the Production Head this order is assigned to,
  // independent of the channel it is raised in. Optional — blank keeps the
  // legacy behaviour (the channel decides the head). Picking one ADDS the
  // order to that head's dashboard; it never removes it from anyone else's.
  // See utils/stockProductionHead.js.
  const [productionHead, setProductionHead] = useState("");
  const [orderFlag, setOrderFlag] = useState("Normal");
  // Comms orders prefill from the single CommsOrderForm delivery date (the
  // per-item field is hidden for them); regular orders start blank.
  const [deliveryDate, setDeliveryDate] = useState(commsDeliveryDate || "");

  // MEASUREMENTS
  const [measurements, setMeasurements] = useState({});
  const [customerSavedMeasurements, setCustomerSavedMeasurements] = useState(null); // Latest saved measurements from DB
  const [measurementsLoaded, setMeasurementsLoaded] = useState(false);

  // ADDITIONALS STATE - Default open with one empty row
  const [selectedAdditionals, setSelectedAdditionals] = useState([{ name: "", price: "" }]);
  const [workOpen, setWorkOpen] = useState(false);

  // CART
  const [orderItems, setOrderItems] = useState([]);

  // SYNC PRODUCT STATES (LXRTS)
  const [productVariants, setProductVariants] = useState([]);
  const [localInventory, setLocalInventory] = useState({}); // { "M": 4, "L": 2, ... }
  const [isSyncProduct, setIsSyncProduct] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);

  // MEASUREMENT DROPDOWN
  const [showMeasurements, setShowMeasurements] = useState(false);
  const [activeCategory, setActiveCategory] = useState(GROUP_DISPLAY_NAMES.KurtaChogaKaftan);
  const [expandedRowIds, setExpandedRowIds] = useState({}); // {[_id]: true/false}
  const [availableSizes, setAvailableSizes] = useState([]);
  const [isKidsProduct, setIsKidsProduct] = useState(false); // New state for Kids checkbox
  // Men: for now a label only — men's pieces use the women's sizes, chart and
  // measurements (no kids discount). Men's own sizes/chart come later.
  const [isMenProduct, setIsMenProduct] = useState(false);
  // Accessories (r62_01) are added with a product. The line of the product still
  // in the form gets this id, so its accessories can already point at it.
  const [formLineId, setFormLineId] = useState(() => makeId());
  const [accessoryFor, setAccessoryFor] = useState(null); // the open window: { id, name } of the product, or { id: null } = on its own
  // Custom Men's Product (no men's catalogue yet): price typed per order.
  const [customMensPrice, setCustomMensPrice] = useState("");
  const isCustomMens = isCustomMensProduct(selectedProduct);
  const accessoryPicked = isAccessory(selectedProduct);
  const [isGiftingOrder, setIsGiftingOrder] = useState(false); // Gifting order toggle
  // A one-off piece (old "Non-standard SKU" product): read from the product itself.
  // Independent of Gifting (a customer can gift one).
  const isOneOff = selectedProduct?.is_custom_piece === true;

  // URGENT POPUP
  const [showUrgentModal, setShowUrgentModal] = useState(false);
  const [urgentReason, setUrgentReason] = useState(""); // Selected reason from dropdown
  const [otherUrgentReason, setOtherUrgentReason] = useState(""); // Input for 'Others' option

  // Track active measurement category per expanded item
  const [expandedItemCategories, setExpandedItemCategories] = useState({}); // {[_id]: "Kurta/Choga/Kaftan"}

  // Flag to track if data was restored from sessionStorage
  // const [isRestored, setIsRestored] = useState(false);
  const isRestoredRef = useRef(false);
  // The product whose defaults (dupatta) were last applied. The defaults effect
  // also re-runs when colours / extras / saved measurements finish loading; it
  // must not reset the SA's choices for the SAME product (e.g. after Back).
  const defaultsForProductRef = useRef(null);
  const justAddedRef = useRef(false); // set by the Add button, so a restored order does not scroll
  const defaultsDoneRef = useRef({ colours: false, extras: false }); // those defaults were applied once: the SA's changes stay
  const restoredProductRef = useRef(null); // the product came back with its choices (Back, refresh, draft)
  const [designsLoaded, setDesignsLoaded] = useState(!!lastDesigns);
  // A draft opened later: { since } until the SA has seen that prices changed.
  const [resumedDraft, setResumedDraft] = useState(null);

  // ==================== RELEASE 35: SCAN A PIECE LABEL ====================
  // Scanning a label (NAS-RED-ST-L-001) picks the product and fills size and
  // colour. An LXRTS / custom piece is HELD for this SA (no one else can sell
  // it; LXRTS also comes off Shopify) until the order is placed or the line is
  // removed; a made-to-order sample only fills the form.
  useStockHoldKeepAlive();
  const [scannedPiece, setScannedPiece] = useState(null); // { code, productId, size, colour, kind, stockHeld, heldUntil }
  const [scanBusy, setScanBusy] = useState(false);
  const [scanBoxOpen, setScanBoxOpen] = useState(false);
  const [scanIssue, setScanIssue] = useState(null); // shown in the scan window, the camera stays on
  const [variantsReadyFor, setVariantsReadyFor] = useState(null);
  const pendingScanRef = useRef(null);

  // tiny id helper so list keys are stable

  // update helpers
  const toggleExpand = (id) => {
    setExpandedRowIds((e) => ({ ...e, [id]: !e[id] }));
    // Initialize category for this item if not set
    if (!expandedItemCategories[id]) {
      const item = orderItems.find(it => it._id === id);
      let defaultDisplayName = GROUP_DISPLAY_NAMES.KurtaChogaKaftan;

      if (item?.top && CATEGORY_KEY_MAP[item.top]) {
        const categoryKey = CATEGORY_KEY_MAP[item.top];
        defaultDisplayName = CATEGORY_DISPLAY_NAMES[categoryKey];
      } else if (item?.bottom && CATEGORY_KEY_MAP[item.bottom]) {
        const categoryKey = CATEGORY_KEY_MAP[item.bottom];
        defaultDisplayName = CATEGORY_DISPLAY_NAMES[categoryKey];
      }

      setExpandedItemCategories((prev) => ({ ...prev, [id]: defaultDisplayName }));
    }
  };

  const handleDelete = (id) => {
    // Release 35: removing a scanned line puts the piece back on sale.
    const gone = orderItems.find((it) => it._id === id);
    if (gone?.stock_piece_code && gone.stock_piece_kind !== "mto") releaseStockPiece(gone.stock_piece_code).catch(() => null);
    // Release 40: a custom piece from stock goes back on sale.
    if (gone?.custom_piece_id) {
      releaseCustomPiece(gone.custom_piece_id);
      writeCustomHolds(readCustomHolds().filter((x) => x !== gone.custom_piece_id));
    }
    setOrderItems((prev) => prev.filter((it) => it._id !== id));
  };

  // Determine order type for an item (Custom or Standard)
  const getItemOrderType = (item) => {
    if (!item) return "Standard";

    const product = products.find((p) => p.id === item.product_id);
    if (!product) return "Standard";

    // A design line: Custom when it is not a listed combination (worked out
    // with its price); its garments are never compared with one default.
    const designLine = isDesignLine(item);
    if (designLine && item.payment_order_type === "Custom") return "Custom";
    const defaultTop = designLine ? item.top : (product.default_top || product.top_options?.[0] || "");
    const defaultBottom = designLine ? item.bottom : (product.default_bottom || product.bottom_options?.[0] || "");

    // Check if top changed
    if (item.top && item.top !== defaultTop) return "Custom";

    // Check if bottom changed
    if (item.bottom && item.bottom !== defaultBottom) return "Custom";

    // Color changes do NOT make the order Custom (per business rule).

    // ✅ Check if additionals are added
    if (item.additionals && item.additionals.length > 0) {
      const hasValidAdditional = item.additionals.some(
        (add) => add.name && add.name.trim() !== ""
      );
      if (hasValidAdditional) return "Custom";
    }

    // Check for CUSTOM measurements (different from size chart)
    const itemIsKids = item.isKids || false;
    const currentSizeChart = itemIsKids ? KIDS_SIZE_CHART : SIZE_CHART_US;
    const sizeData = currentSizeChart[item.size] || {};
    const sizeChartFields = ["Bust", "Waist", "Hip", "Length"];

    const hasCustomMeasurements = Object.entries(item.measurements || {}).some(([categoryKey, fields]) => {
      if (!fields || typeof fields !== "object") return false;

      return Object.entries(fields).some(([field, value]) => {
        if (value === "" || value === null || value === undefined) return false;

        // For size chart fields, check if matches size chart
        if (sizeChartFields.includes(field)) {
          const sizeChartValue = sizeData[field];
          if (sizeChartValue !== undefined && Number(value) === Number(sizeChartValue)) {
            return false; // Matches size chart = NOT custom
          }
        }

        return true;
      });
    });

    if (hasCustomMeasurements) return "Custom";

    return "Standard";
  };

  // FOR PAYMENT - excludes measurements (used for 25%/50% advance calculation)
  const getItemPaymentOrderType = (item) => {
    if (!item) return "Standard";
    if (isDesignLine(item)) return item.payment_order_type || "Standard";

    const product = products.find((p) => p.id === item.product_id);
    if (!product) return "Standard";

    const defaultTop = product.default_top || product.top_options?.[0] || "";
    const defaultBottom = product.default_bottom || product.bottom_options?.[0] || "";

    if (item.top && item.top !== defaultTop) return "Custom";
    if (item.bottom && item.bottom !== defaultBottom) return "Custom";
    // Color changes do NOT make the order Custom (per business rule) — does not affect 25%/50% advance.

    if (item.additionals && item.additionals.length > 0) {
      const hasValidAdditional = item.additionals.some(
        (add) => add.name && add.name.trim() !== ""
      );
      if (hasValidAdditional) return "Custom";
    }

    // NO measurement check - measurements don't affect payment type
    return "Standard";
  };

  // ============= CHANGE #4: Add helper function (After state declarations in ProductForm) =============
  // ADD this function inside the ProductForm component:

  const getRelevantMeasurementCategories = () => {
    const categoryKeys = new Set(); // Use Set to avoid duplicates

    // Always include Height
    categoryKeys.add("Height");

    // Get category key for selected top
    if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) {
      categoryKeys.add(CATEGORY_KEY_MAP[selectedTop]);
    }

    // Get category key for selected bottom
    if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) {
      categoryKeys.add(CATEGORY_KEY_MAP[selectedBottom]);
    }

    // If no top/bottom selected, show all categories
    if (categoryKeys.size === 1) {
      return ALL_MEASUREMENT_CATEGORIES;
    }

    // Convert keys to display names
    return Array.from(categoryKeys).map(key => CATEGORY_DISPLAY_NAMES[key]);
  };


  const getRelevantMeasurements = () => {
    const relevantKeys = new Set();

    // Always include Height
    relevantKeys.add("Height");

    if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedTop]);
    }
    if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedBottom]);
    }

    // Fallback for custom / separate pieces where top & bottom don't map to a
    // standard category (e.g. "NA"): keep whatever category the SA was actively
    // entering under, so their measurements aren't silently dropped on save.
    // Mirrors the same fallback used when populating saved measurements.
    if (relevantKeys.size === 1) {
      const activeCategoryKey = getCategoryKeyFromDisplayName(activeCategory) || activeCategory;
      if (activeCategoryKey) relevantKeys.add(activeCategoryKey);
    }

    // Safety net: never drop a category the SA actually entered data into.
    // If the form has measurements under keys we didn't anticipate (custom
    // flows), keep them rather than filtering to nothing.
    const filteredMeasurements = {};
    for (const [key, value] of Object.entries(measurements)) {
      const hasData = value && typeof value === "object" && Object.keys(value).length > 0;
      if (relevantKeys.has(key) || hasData) {
        filteredMeasurements[key] = value;
      }
    }

    return filteredMeasurements;
  };

  // ============= CHANGE #5: Add helper to get category key from display name =============
  // ADD this function inside the ProductForm component:

  const getCategoryKeyFromDisplayName = (displayName) => {
    // Find the key that matches this display name
    for (const [key, value] of Object.entries(CATEGORY_DISPLAY_NAMES)) {
      if (value === displayName) {
        return key;
      }
    }
    return null;
  };




  const kidsPctFor = (size) => KIDS_DISCOUNT_PERCENT[size] || 0;

  // Cart change on a design line: a new design colour also fills the garment
  // colours (as in the add flow); they can still be changed one by one.
  const onDesignLineChange = (item, patch) => {
    const d = designs[item.design_id];
    const p = { ...patch };
    const named = (n) => colors.find((c) => String(c.name).toLowerCase() === String(n || "").toLowerCase()) || { name: n || "", hex: "" };
    if (patch.design_colour !== undefined) {
      const row = designColour(d, patch.design_colour);
      p.color = named(patch.design_colour);
      p.design_colour_listed = !!row;
      p.top_color = row?.top_color?.name ? row.top_color : p.color;
      p.bottom_color = row?.bottom_color?.name ? row.bottom_color : p.color;
      if (item.includes_dupatta) p.dupatta_color = row?.dupatta_color?.name || patch.design_colour;
    }
    if (patch.includes_dupatta === true && !item.dupatta_color) {
      const row = designColour(d, item.design_colour);
      p.dupatta_color = row?.dupatta_color?.name || item.design_colour || null;
    }
    if (patch.includes_dupatta === false) p.dupatta_color = null;
    updateItem(item._id, p);
  };

  /**
   * Today's price of an old (not new-style) product line, or null when the
   * product is not in the list. An LXRTS piece is priced per size on its
   * website product, so its own price is kept and only the customisations move.
   */
  const linePriceNow = (line, before = line) => {
    const work = (l) => (l.additionals || []).reduce((n, a) => n + (a.name?.trim() ? Number(a.price || 0) : 0), 0);
    if (line.sync_enabled) return Math.round(Number(before.price || 0) - work(before) + work(line));
    const product = products.find((p) => p.id === line.product_id);
    if (!product) return null;
    let base = isPrivateSA ? 0 : isCustomMensProduct(line) ? Number(line.custom_price || 0) : Number(product.base_price || 0);
    if (line.isKids && KIDS_DISCOUNT_PERCENT[line.size]) base -= (base * KIDS_DISCOUNT_PERCENT[line.size]) / 100;
    return Math.round(base + work(line));
  };

  // A draft keeps the prices of the day it was written. When the catalogue has
  // changed since, the SA is told and updates them with one tap.
  const pricedToday = (saved) => {
    const line = { ...saved, extras_per_piece: true };
    if (line.custom_piece_id || line.stock_piece_code) return line;
    if (isDesignLine(line)) {
      return designs[line.design_id] ? repriceDesignLine(line, designs[line.design_id], catalogueSettings, kidsPctFor, sizeChartRow) : line;
    }
    const price = linePriceNow(line);
    return price === null ? line : { ...line, price };
  };
  // Release 59: another size or combination of a ready piece may be somewhere else:
  // the SA's own store again if it is there, else the next place that has it.
  const movePlace = (line, was, patch) => {
    if (!line.stock_place || patch.stock_place !== undefined || (line.size === was.size && line.variation_id === was.variation_id)) return line;
    return { ...line, stock_place: line.size === CUSTOM_SIZE ? null : placeField(placesAt(line.product_id, line.variation_id, line.size, Infinity, line._id)[0]) };
  };

  const updateItem = (id, patch) =>
    setOrderItems((prev) =>
      prev.map((it) => {
        if (it._id !== id) return it;
        const updated = withExtrasRule({ ...it, ...patch }, it);
        // A design line: name, price, advance and Standard/Custom follow the
        // new choice (catalogue step 4). Old lines keep the code below.
        if (isDesignLine(updated)) {
          const repriced = repriceDesignLine(updated, designs[updated.design_id], catalogueSettings, kidsPctFor, sizeChartRow);
          repriced.order_type = getItemOrderType(repriced);
          return movePlace(repriced, it, patch);
        }
        // Recalculate order_type after update
        updated.order_type = getItemOrderType(updated);
        updated.payment_order_type = getItemPaymentOrderType(updated);

        // The customisations and the (kids) size decide the price.
        if (patch.additionals !== undefined || patch.size !== undefined) {
          const price = linePriceNow(updated, it);
          if (price !== null) updated.price = price;
        }

        return movePlace(updated, it, patch);
      })
    );

  // Edit-mode CUSTOM size: set the item's size to Custom and clear only its
  // chart-derived measurement values (keep anything entered manually), mirroring
  // selectCustomSize() in the add flow.
  const selectCustomSizeForItem = (item) => {
    const clearedMeasurements = {};
    Object.entries(item.measurements || {}).forEach(([categoryKey, fields]) => {
      const newFields = {};
      Object.entries(fields || {}).forEach(([field, value]) => {
        const isChartValue = value !== "" && value != null && SIZE_CHART_VALUE_SET.has(Number(value));
        newFields[field] = isChartValue ? "" : value;
      });
      clearedMeasurements[categoryKey] = newFields;
    });
    updateItem(item._id, { size: CUSTOM_SIZE, measurements: clearedMeasurements });
  };

  // Edit-mode standard size: change the size AND re-fill its chart-derived
  // measurements, as picking the size in the add flow does.
  const selectSizeForItem = (item, size) => {
    const keys = [item.top, item.bottom].map((g) => g && CATEGORY_KEY_MAP[g]).filter(Boolean);
    const chart = item.isKids ? KIDS_SIZE_CHART : SIZE_CHART_US;
    const values = new Set([...SIZE_CHART_VALUE_SET, ...chartValueSet(KIDS_SIZE_CHART)]);
    const fields = item.isKids ? KIDS_MEASUREMENT_FIELDS : measurementFields;
    updateItem(item._id, { size, measurements: measurementsForSize(item.measurements, chart[size], keys, fields, values) });
  };

  // Update measurement for a specific item
  const updateItemMeasurement = (itemId, categoryKey, field, value) => {
    setOrderItems((prev) =>
      prev.map((it) => {
        if (it._id !== itemId) return it;
        const currentMeasurements = it.measurements || {};
        const next = {
          ...it,
          measurements: {
            ...currentMeasurements,
            [categoryKey]: {
              ...(currentMeasurements[categoryKey] || {}),
              [field]: value,
            },
          },
        };
        // A design line: re-worked with the new measurements; changed measurements make the
        // order type Custom, not the advance (10 Dec 2026, as old products).
        if (isDesignLine(next)) {
          const repriced = repriceDesignLine(next, designs[next.design_id], catalogueSettings, kidsPctFor, sizeChartRow);
          repriced.order_type = getItemOrderType(repriced);
          return repriced;
        }
        return next;
      })
    );
  };

  // MANUAL AUTO-POPULATE FUNCTION
  const handleAutoPopulate = () => {
    if (!customerSavedMeasurements || Object.keys(customerSavedMeasurements).length === 0) {
      showPopup({
        title: "No Saved Profile",
        message: "No saved measurements found for this customer.",
        type: "info",
      });
      return;
    }

    // Get ALL relevant category keys (Height + Top + Bottom)
    const relevantKeys = new Set();

    // Always include Height
    relevantKeys.add("Height");

    // Add top category
    if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedTop]);
    }

    // Add bottom category
    if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedBottom]);
    }

    // If no top/bottom selected, use active category as fallback
    if (relevantKeys.size === 1) {
      const activeCategoryKey = getCategoryKeyFromDisplayName(activeCategory) || activeCategory;
      if (activeCategoryKey) {
        relevantKeys.add(activeCategoryKey);
      }
    }

    // Populate ALL relevant categories at once
    let populatedCategories = [];

    setMeasurements((prev) => {
      const updated = { ...prev };

      relevantKeys.forEach(categoryKey => {
        const savedCategoryData = customerSavedMeasurements[categoryKey];

        if (savedCategoryData && Object.keys(savedCategoryData).length > 0) {
          updated[categoryKey] = {
            ...(prev[categoryKey] || {}),
            ...savedCategoryData,
          };
          populatedCategories.push(categoryKey);
        }
      });

      return updated;
    });

    // Show appropriate message
    if (populatedCategories.length > 0) {
      const categoryNames = populatedCategories.map(key => CATEGORY_DISPLAY_NAMES[key] || key).join(", ");
      showPopup({
        title: "Measurements Populated",
        message: `Customer's saved measurements applied for: ${categoryNames}`,
        type: "success",
      });
    } else {
      showPopup({
        title: "No Matching Data",
        message: `No saved measurements found for the selected categories. Available: ${Object.keys(customerSavedMeasurements).join(", ")}`,
        type: "info",
      });
    }
  };
  // Check if auto-populate data is available (only saved profile now)
  const hasAutoPopulateData = () => {
    return customerSavedMeasurements && Object.keys(customerSavedMeasurements).length > 0;
  };

  // ==================== SESSION STORAGE RESTORE ====================
  // The same for Back, a refresh and a draft opened from the dashboard
  // (resumeDraft puts the draft into this tab first).
  useEffect(() => {
    let data = null;
    try { data = JSON.parse(sessionStorage.getItem("screen4FormData") || "null"); } catch (e) { console.error("Error restoring form data:", e); }
    if (!data) return;
    isRestoredRef.current = true;
    const put = (key, set) => { if (data[key] !== undefined && data[key] !== null) set(data[key]); };

    defaultsForProductRef.current = data.selectedProduct?.id ?? null;
    restoredProductRef.current = data.selectedProduct?.id ?? null;
    defaultsDoneRef.current = { colours: true, extras: true };

    put("selectedProduct", setSelectedProduct);
    put("selectedColor", setSelectedColor);
    put("selectedTop", setSelectedTop);
    put("selectedBottom", setSelectedBottom);
    put("selectedTopColor", setSelectedTopColor);
    put("selectedBottomColor", setSelectedBottomColor);
    put("selectedExtrasWithColors", setSelectedExtrasWithColors);
    if (data.selectedAdditionals?.length) setSelectedAdditionals(data.selectedAdditionals);
    put("workOpen", setWorkOpen);
    put("includesDupatta", setIncludesDupatta);
    put("selectedDupattaColor", setSelectedDupattaColor);
    put("designChoice", setDesignChoice);
    put("designReady", (v) => setDesignReady(!!v));
    put("pickedPlace", setPickedPlace);
    put("customPiece", setCustomPiece);
    put("scannedPiece", setScannedPiece);

    put("selectedSize", setSelectedSize);
    if (data.quantity) setQuantity(data.quantity);
    put("availableSizes", setAvailableSizes);
    put("measurements", setMeasurements);
    put("showMeasurements", setShowMeasurements);
    if (data.activeCategory) setActiveCategory(data.activeCategory);

    put("orderItems", setOrderItems);
    put("formLineId", setFormLineId);
    put("expandedItemCategories", setExpandedItemCategories);

    if (data.deliveryDate) setDeliveryDate(data.deliveryDate);
    put("deliveryNotes", setDeliveryNotes);
    if (data.modeOfDelivery) setModeOfDelivery(data.modeOfDelivery);
    put("productionHead", setProductionHead);
    if (data.orderFlag) setOrderFlag(data.orderFlag);
    put("comments", setComments);
    put("attachments", setAttachments);

    put("isKidsProduct", setIsKidsProduct);
    setIsMenProduct(data.isMenProduct === true);
    put("customMensPrice", setCustomMensPrice);
    put("isGiftingOrder", setIsGiftingOrder);
    put("urgentReason", setUrgentReason);
    put("otherUrgentReason", setOtherUrgentReason);
    put("tops", setTops);
    put("bottoms", setBottoms);
    put("isSyncProduct", setIsSyncProduct);
    put("productVariants", setProductVariants);
    put("localInventory", setLocalInventory);

    if (data.resumed) {
      setResumedDraft({ since: data.resumed });
      holdDraftPieces(data);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * A draft opened later: its scanned and custom pieces went back on sale when
   * it was left. Hold them again; one that has gone is taken out, and said so.
   */
  const holdDraftPieces = async (data) => {
    const lines = data.orderItems || [];
    const gone = [];
    const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
    const held = [];
    const holdCustom = async (id, code) => {
      try { await holdCustomPiece(id, sp.name); held.push(id); return true; } catch { gone.push(code || "a custom piece"); return false; }
    };
    const holdScan = async (code) => {
      const r = await holdStockPiece(code).catch(() => ({ ok: false }));
      if (r.ok && !scanProblem({ ...r, code })) return true;
      gone.push(code);
      return false;
    };
    const lost = new Set();
    for (const it of lines) {
      if (it.custom_piece_id && !(await holdCustom(it.custom_piece_id, it.custom_piece_code))) lost.add(it._id);
      if (it.stock_piece_code && it.stock_piece_kind !== "mto" && !(await holdScan(it.stock_piece_code))) lost.add(it._id);
    }
    if (data.customPiece && !(await holdCustom(data.customPiece.id, data.customPiece.code))) setCustomPiece(null);
    if (data.scannedPiece && data.scannedPiece.kind !== "mto" && !(await holdScan(data.scannedPiece.code))) setScannedPiece(null);
    writeCustomHolds([...readCustomHolds(), ...held]);
    if (lost.size) setOrderItems((prev) => prev.filter((it) => !lost.has(it._id)));
    if (gone.length) {
      showPopup({
        title: "A piece is no longer available",
        message: `${gone.join(", ")} was sold or is held by someone else since this draft was saved, so it was taken out of the order.`,
        type: "warning",
      });
    }
  };

  // ==================== SESSION STORAGE SAVE ====================
  // Everything the SA has entered: kept in this tab on every change (Back and
  // refresh), and saved as a draft by itself a moment later.
  const touchDraft = autoDraft.touch;
  const firstSaveRef = useRef(true);
  const totalRef = useRef(0); // the order total on screen, shown in the list of drafts
  useEffect(() => {
    // The first run is the empty form, before the restore above is applied.
    if (firstSaveRef.current) {
      firstSaveRef.current = false;
      if (sessionStorage.getItem("screen4FormData")) return;
    }
    sessionStorage.setItem("screen4FormData", JSON.stringify({
      total: totalRef.current,
      selectedProduct, selectedColor, selectedTop, selectedBottom, selectedTopColor, selectedBottomColor,
      selectedExtrasWithColors, selectedAdditionals, workOpen, includesDupatta, selectedDupattaColor, designChoice,
      designReady, pickedPlace, customPiece, scannedPiece, selectedSize, quantity, measurements, orderItems, formLineId,
      deliveryDate, deliveryNotes, modeOfDelivery, productionHead, orderFlag, comments, attachments, isKidsProduct,
      isMenProduct, customMensPrice, isGiftingOrder, urgentReason, otherUrgentReason, availableSizes, tops, bottoms,
      showMeasurements, activeCategory, expandedItemCategories, isSyncProduct, productVariants, localInventory,
    }));
    touchDraft();
  }, [
    selectedProduct, selectedColor, selectedTop, selectedBottom, selectedTopColor, selectedBottomColor,
    selectedExtrasWithColors, selectedAdditionals, workOpen, includesDupatta, selectedDupattaColor, designChoice,
    designReady, pickedPlace, customPiece, scannedPiece, selectedSize, quantity, measurements, orderItems, formLineId,
    deliveryDate, deliveryNotes, modeOfDelivery, productionHead, orderFlag, comments, attachments, isKidsProduct,
    isMenProduct, customMensPrice, isGiftingOrder, urgentReason, otherUrgentReason, availableSizes, tops, bottoms,
    showMeasurements, activeCategory, expandedItemCategories, isSyncProduct, productVariants, localInventory,
    touchDraft, designsLoaded,
  ]);

  // Fetch products
  useEffect(() => {
    const fetchProducts = async () => {
      // Paginate past Supabase's 1000-row default cap — the catalog exceeds
      // 1000 products, so an un-paged fetch silently dropped late-alphabet
      // products (everything after ~"W" went missing from the dropdown).
      // products_live, not products: excludes reserved-but-unfilled rows minted
      // for pre-printed barcodes (name IS NULL). They would otherwise render as
      // blank, selectable dropdown options that create an order line with no
      // name and no price. See db/…/v2/74_reserve_sku_rows.sql.
      const [{ data: productsData, error }, paused] = await Promise.all([fetchAllRows("products_live", (q) =>
        q.select(`
        *,
        product_extra_prices (*)
      `)
      ), pausedProductIds()]);

      if (error) {
        console.error("Error fetching products:", error);
        return;
      }

      const sorted = (productsData || [])
        .filter((p) => !paused.has(String(p.id)))
        .sort((a, b) =>
          String(a.name || "").localeCompare(String(b.name || ""))
        );

      // Keep any draft designs already merged in (local testing only).
      setProducts((prev) => withDesignProducts(sorted, prev.filter((p) => p.is_design === true)));



    };

    fetchProducts();
  }, []);

  // Release 40: new-style designs and the advance setting. Designs that are
  // not drafts are already in products_live; drafts are added only when
  // REACT_APP_CATALOGUE_DRAFT_DESIGNS=on (local testing).
  // Read again when the associate comes back to this tab (at most once a minute),
  // so a combination or extra just added in the Stock Room shows without a refresh.
  useEffect(() => {
    let alive = true;
    let lastRead = 0;
    const read = () => {
      lastRead = Date.now();
      Promise.all([loadSellableDesigns(), loadCatalogueSettings()]).then(([d, settings]) => {
        if (!alive) return;
        lastDesigns = { designs: d, settings };
        setDesigns(d);
        setDesignsLoaded(true);
        setCatalogueSettings(settings);
        const extra = Object.values(d).map((x) => x.product);
        // fresh design rows replace the old ones (their add-on extras may have changed)
        if (extra.length) setProducts((prev) => withDesignProducts(prev.filter((p) => !d[p.id]), extra));
      }).catch((e) => { console.warn("Designs not loaded:", e.message); if (alive) setDesignsLoaded(true); });
    };
    read();
    const onBack = () => { if (document.visibilityState === "visible" && Date.now() - lastRead > 60000) read(); };
    document.addEventListener("visibilitychange", onBack);
    return () => { alive = false; document.removeEventListener("visibilitychange", onBack); };
  }, []);

  // A design picked (or reopened) before the full list has arrived: read just that
  // design at once (16 Dec 2026: the full list takes several seconds, and until then
  // the design looked like an old product, with no Dupatta field and no extras).
  const pickedDesignId = (selectedProduct?.is_design === true || selectedProduct?.new_catalogue === true) && !designs[selectedProduct.id] ? selectedProduct.id : null;
  useEffect(() => {
    if (!pickedDesignId) return undefined;
    let alive = true;
    loadOneSellableDesign(pickedDesignId).then((d) => {
      if (alive && d[pickedDesignId]) setDesigns((prev) => (prev[pickedDesignId] ? prev : { ...prev, [pickedDesignId]: d[pickedDesignId] }));
    }).catch((e) => console.warn("Design not loaded:", e.message));
    return () => { alive = false; };
  }, [pickedDesignId]);

  // FETCH COLORS (ONE TIME)
  useEffect(() => {
    const fetchColors = async () => {
      const { data, error } = await supabase
        .from("colors")
        .select("name, hex")
        .order("name");

      if (error) {
        console.error(error);
        return;
      }

      setColors(data);
    };

    fetchColors();
  }, []);

  // FETCH DUPATTA COLOURS (ONE TIME) — their own list, names only.
  useEffect(() => {
    const fetchDupattaColors = async () => {
      const { data, error } = await supabase
        .from("dupatta_colors")
        .select("name")
        .order("name");
      if (error) { console.error("dupatta_colors fetch error:", error); return; }
      setDupattaColors((data || []).map((d) => d.name));
    };
    fetchDupattaColors();
  }, []);

  // FETCH CUSTOMER'S LATEST SAVED MEASUREMENTS
  useEffect(() => {
    const fetchCustomerMeasurements = async () => {
      if (!user?.id) return;
      // Stock orders have no customer — skip the lookup (and don't write the
      // SA's auth-id to the customer_measurements table).
      if (isStockOrder) { setMeasurementsLoaded(true); return; }

      try {
        const { data, error } = await supabase
          .from("customer_measurements")
          .select("*")
          .eq("customer_id", user.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .single();

        if (error && error.code !== "PGRST116") {
          console.error("Error fetching customer measurements:", error);
        }

        if (data && data.measurements) {
          setCustomerSavedMeasurements(data.measurements);
        } else {
          setCustomerSavedMeasurements(null);
        }
        setMeasurementsLoaded(true);
      } catch (err) {
        console.error("Error:", err);
        setMeasurementsLoaded(true);
      }
    };

    fetchCustomerMeasurements();
  }, [user?.id]);

  // FETCH GLOBAL EXTRAS (ONE TIME)
  useEffect(() => {
    const fetchExtras = async () => {
      const { data, error } = await supabase
        .from("extras")
        .select("name, price, sort_order")
        .order("sort_order", { ascending: true });

      // console.log("extras:", data);


      if (error) {
        console.error("Error fetching extras:", error);
        return;
      }

      setGlobalExtras(data || []);
    };

    fetchExtras();
  }, []);

  // ==================== FETCH VARIANTS FOR SYNC PRODUCTS ====================
  useEffect(() => {
    let alive = true; // another product picked meanwhile: this answer is not shown
    // Pieces of this product already in the order are not free any more (a
    // scanned one is held, so the website count has already dropped).
    const lessCart = (inventory) => {
      const left = { ...inventory };
      orderItems.forEach((it) => {
        if (it.product_id === selectedProduct?.id && !it.stock_piece_code && left[it.size] !== undefined) left[it.size] = Math.max(0, left[it.size] - (it.quantity || 1));
      });
      return left;
    };
    const fetchVariants = async () => {
      if (!selectedProduct || !selectedProduct.sync_enabled) {
        setIsSyncProduct(false);
        setProductVariants([]);
        setLocalInventory({});
        setVariantsReadyFor(selectedProduct?.id || null);
        return;
      }

      setIsSyncProduct(true);
      setSyncLoading(true);

      // Force Women for sync products
      if (isKidsProduct) {
        setIsKidsProduct(false);
      }
      setIsMenProduct(false);

      try {
        // Fetch latest inventory from Shopify (the function also refreshes
        // product_variants). null = Shopify could not be read → DB fallback below.
        const live = await fetchShopifyInventory(selectedProduct.id);
        if (!alive) return;
        const result = live ? { success: true, inventory: lessCart(live) } : { success: false };

        if (result.success && result.inventory) {
          // Use inventory from Shopify sync
          setLocalInventory(result.inventory);

          // Fetch variant prices from DB
          const { data: variants } = await supabase
            .from("product_variants")
            .select("*")
            .eq("product_id", selectedProduct.id);
          if (!alive) return;
          setProductVariants(variants || []);

          // Set available sizes for sync products
          const syncSizes = Object.keys(result.inventory).filter(size => result.inventory[size] > 0);
          const sizeOrder = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "6XL"];
          syncSizes.sort((a, b) => {
            const aIdx = sizeOrder.indexOf(a);
            const bIdx = sizeOrder.indexOf(b);
            if (aIdx === -1 && bIdx === -1) return a.localeCompare(b);
            if (aIdx === -1) return 1;
            if (bIdx === -1) return -1;
            return aIdx - bIdx;
          });
          setAvailableSizes(syncSizes);

          // The SA picks the size; one that is not in stock is cleared.
          setSelectedSize((cur) => (syncSizes.includes(cur) ? cur : ""));
        } else {
          // Fallback to database if Shopify sync fails

          const { data: variants, error } = await supabase
            .from("product_variants")
            .select("*")
            .eq("product_id", selectedProduct.id);

          if (!alive) return;
          if (!error) {
            setProductVariants(variants || []);

            let inventoryMap = {};
            (variants || []).forEach((v) => {
              if (v.inventory > 0) {
                inventoryMap[v.size] = (inventoryMap[v.size] || 0) + v.inventory;
              }
            });

            inventoryMap = lessCart(inventoryMap);
            setLocalInventory(inventoryMap);

            const syncSizes = Object.keys(inventoryMap).filter(size => inventoryMap[size] > 0);
            const sizeOrder = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "4XL", "5XL", "6XL"];
            syncSizes.sort((a, b) => {
              const aIdx = sizeOrder.indexOf(a);
              const bIdx = sizeOrder.indexOf(b);
              if (aIdx === -1 && bIdx === -1) return a.localeCompare(b);
              if (aIdx === -1) return 1;
              if (bIdx === -1) return -1;
              return aIdx - bIdx;
            });
            setAvailableSizes(syncSizes);

            setSelectedSize((cur) => (syncSizes.includes(cur) ? cur : ""));
          }
        }
      } catch (err) {
        console.error("Error fetching variants:", err);
      } finally {
        if (alive) {
          setSyncLoading(false);
          setVariantsReadyFor(selectedProduct.id);
        }
      }
    };

    if (!isRestoredRef.current) {
      fetchVariants();
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct]);

  // The garment lists grow when the catalogue finishes loading (after Back or
  // a refresh the product is there first).
  useEffect(() => {
    if (!selectedProduct || selectedProduct.sync_enabled) return;
    setTops(mergeOptions(allTopOptions, selectedProduct.top_options || []));
    setBottoms(mergeOptions(allBottomOptions, selectedProduct.bottom_options || []));
  }, [selectedProduct, allTopOptions, allBottomOptions]);

  // When product or isKidsProduct changes, load options
  // Skip if data was just restored from sessionStorage
  useEffect(() => {
    // Skip this effect if we just restored from sessionStorage
    if (isRestoredRef.current) {
      // Reset the flag after a short delay to allow other useEffects to check it
      setTimeout(() => {
        isRestoredRef.current = false;
      }, 100);
      return;
    }

    if (!selectedProduct) {
      setTops([]);
      setBottoms([]);
      setAvailableSizes([]);
      setSelectedSize("");
      setSelectedColor({ name: "", hex: "" });
      setSelectedTop("");
      setSelectedBottom("");
      setSelectedTopColor({ name: "", hex: "" });
      setSelectedBottomColor({ name: "", hex: "" });
      setSelectedExtrasWithColors([]);
      setSelectedAdditionals([{ name: "", price: "" }]);
      setQuantity(1);
      setMeasurements({});
      defaultsForProductRef.current = null;
      setIsSyncProduct(false);
      setProductVariants([]);
      setLocalInventory({});
      return;
    }

    // Defaults belong to a newly picked product. The same product again
    // (colours loaded, Women / Kids switched, Back) keeps the SA's choices.
    const isNew = defaultsForProductRef.current !== selectedProduct.id;
    if (isNew) {
      defaultsDoneRef.current = { colours: false, extras: false };
      restoredProductRef.current = null;
    }

    // Check if sync product
    const syncEnabled = selectedProduct.sync_enabled || false;
    setIsSyncProduct(syncEnabled);

    // Force Women for sync products or custom-piece products
    if ((syncEnabled || selectedProduct.is_custom_piece === true) && isKidsProduct) {
      setIsKidsProduct(false);
    }
    if ((syncEnabled || selectedProduct.is_custom_piece === true) && !listedFor(selectedProduct, "men")) setIsMenProduct(false);
    // The Custom Men's Product is always Men.
    if (isCustomMensProduct(selectedProduct)) {
      setIsMenProduct(true);
      setIsKidsProduct(false);
    }

    // Pre-fill the dupatta toggle from the product. Staff can still override
    // before adding to the cart (e.g. a customer who declines the dupatta).
    // Only when the product itself changes: not on a re-run for the same product.
    if (isNew) {
      defaultsForProductRef.current = selectedProduct.id;
      setQuantity(1);
      // A new-style design sets its dupatta from its first combination (below).
      if (!designs[selectedProduct.id]) {
        setIncludesDupatta(selectedProduct.has_dupatta === true);
        setSelectedDupattaColor(selectedProduct.default_dupatta_color || "");
      }
    }

    // Set product options. Release 38: made-to-order offers ALL tops / bottoms
    // (the product's default is pre-selected below, the SA may change it);
    // an LXRTS piece already exists, so it keeps only its own.
    if (syncEnabled) {
      setTops(selectedProduct.top_options || []);
      setBottoms([...(selectedProduct.bottom_options || [])].sort((a, b) => String(a).localeCompare(String(b))));
    } else {
      setTops(mergeOptions(allTopOptions, selectedProduct.top_options || []));
      setBottoms(mergeOptions(allBottomOptions, selectedProduct.bottom_options || []));
    }

    // Calculate available sizes (skip for sync products - handled in fetch variants)
    let newAvailableSizes;
    if (syncEnabled) {
      // Sizes are set in fetchVariants useEffect, skip size logic but continue for defaults
      newAvailableSizes = null; // Will skip setAvailableSizes below
    } else if (isKidsProduct) {
      newAvailableSizes = KIDS_SIZE_OPTIONS;
    } else {
      newAvailableSizes = selectedProduct.available_size || [];
    }

    // The SA always picks the size: a new product starts with none, and a size
    // the new list does not have is cleared. Custom is never in a product's
    // list but always allowed (client, 23 Nov 2026).
    if (newAvailableSizes !== null) setAvailableSizes(newAvailableSizes);
    setSelectedSize((cur) => {
      if (isNew) return onlySize(selectedProduct);
      if (newAvailableSizes === null || cur === CUSTOM_SIZE || newAvailableSizes.includes(cur)) return cur;
      return "";
    });

    const topOptions = selectedProduct.top_options || [];
    const bottomOptions = selectedProduct.bottom_options || [];

    const defaultTop = selectedProduct.default_top || topOptions[0] || "";
    const defaultBottom = selectedProduct.default_bottom || bottomOptions[0] || "";

    const defaultColorName = selectedProduct.default_color || "";
    const findColour = (name) => colors.find((c) => String(c.name).toLowerCase() === String(name || "").toLowerCase()) || { name: "", hex: "" };
    const defaultColor = findColour(defaultColorName);
    // Release 38: the sheet gives the top and the bottom their own colour
    // (e.g. Deep Red top, Burnt Orange bottom); the product colour is the fallback.
    const defaultTopColor = selectedProduct.default_top_color ? findColour(selectedProduct.default_top_color) : defaultColor;
    const defaultBottomColor = selectedProduct.default_bottom_color ? findColour(selectedProduct.default_bottom_color) : defaultColor;

    // For sync products: always use defaults, no changes allowed
    if (syncEnabled) {
      setSelectedTop(defaultTop);
      setSelectedTopColor(defaultTop ? defaultTopColor : { name: "", hex: "" });
      setSelectedBottom(defaultBottom);
      setSelectedBottomColor(defaultBottom ? defaultBottomColor : { name: "", hex: "" });
      setSelectedExtrasWithColors([]); // No extras for sync products
    } else {
      if (isNew) {
        setSelectedTop(defaultTop);
        setSelectedBottom(defaultBottom);
        setSelectedExtrasWithColors([]);
      }
      const done = defaultsDoneRef.current;
      if (!done.colours) {
        const none = { name: "", hex: "" };
        setSelectedTopColor((cur) => (!isNew && cur?.name ? cur : defaultTop ? defaultTopColor : none));
        setSelectedBottomColor((cur) => (!isNew && cur?.name ? cur : defaultBottom ? defaultBottomColor : none));
        done.colours = colors.length > 0;
      }
      // The product's own extra, once: removing it must not bring it back.
      if (!done.extras && globalExtras.length > 0) {
        const extra = globalExtras.find((e) => e.name === selectedProduct.default_extra);
        if (extra) setSelectedExtrasWithColors((cur) => (cur.length ? cur : [{ name: extra.name, color: defaultColor, price: extra.price || 0 }]));
        done.extras = true;
      }
    }

  }, [selectedProduct, isKidsProduct, colors, globalExtras, customerSavedMeasurements]);

  useEffect(() => {
    if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) {
      const categoryKey = CATEGORY_KEY_MAP[selectedTop];
      const displayName = CATEGORY_DISPLAY_NAMES[categoryKey];
      setActiveCategory(displayName);
    } else if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) {
      const categoryKey = CATEGORY_KEY_MAP[selectedBottom];
      const displayName = CATEGORY_DISPLAY_NAMES[categoryKey];
      setActiveCategory(displayName);
    }
  }, [selectedTop, selectedBottom]);


  // Select the CUSTOM size: no standard size, no auto-filled measurements.
  // We clear only the measurement values that were auto-filled FROM the size
  // chart (so a previously-picked S/M/L doesn't leave its defaults behind);
  // any value the user typed manually (not a chart value) is preserved.
  const selectCustomSize = () => {
    setSelectedSize(CUSTOM_SIZE);
    setMeasurements((prev) => {
      const cleared = {};
      Object.entries(prev || {}).forEach(([categoryKey, fields]) => {
        const newFields = {};
        Object.entries(fields || {}).forEach(([field, value]) => {
          const isChartValue = value !== "" && value != null && SIZE_CHART_VALUE_SET.has(Number(value));
          // Drop chart-derived values; keep anything the user entered.
          newFields[field] = isChartValue ? "" : value;
        });
        cleared[categoryKey] = newFields;
      });
      return cleared;
    });
  };

  // ✅ AUTO-FILL SIZE CHART VALUES FOR ALL RELEVANT CATEGORIES
  useEffect(() => {
    // Skip auto-fill if data was just restored from sessionStorage
    if (isRestoredRef.current) {
      return;
    }
    // CUSTOM size never auto-fills — the user enters every measurement.
    if (selectedSize === CUSTOM_SIZE) return;
    if (!selectedSize || !selectedProduct) return;

    const currentSizeChart = isKidsProduct ? KIDS_SIZE_CHART : SIZE_CHART_US;
    const sizeData = currentSizeChart[selectedSize];

    if (!sizeData) return;

    // Get all relevant categories (top + bottom)
    const relevantKeys = new Set();
    if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedTop]);
    }
    if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedBottom]);
    }

    // If no top/bottom selected, use activeCategory as fallback
    if (relevantKeys.size === 0) {
      const activeCategoryKey = getCategoryKeyFromDisplayName(activeCategory) || activeCategory;
      if (activeCategoryKey) {
        relevantKeys.add(activeCategoryKey);
      }
    }

    // Auto-fill measurements for ALL relevant categories
    const updatedMeasurements = {};

    relevantKeys.forEach(categoryKey => {
      const fieldsForCategory = isKidsProduct
        ? KIDS_MEASUREMENT_FIELDS[categoryKey] || []
        : measurementFields[categoryKey] || [];

      const newValues = {};
      if (fieldsForCategory.includes("Bust") && sizeData.Bust != null) newValues.Bust = sizeData.Bust;
      if (fieldsForCategory.includes("Waist") && sizeData.Waist != null) newValues.Waist = sizeData.Waist;
      if (fieldsForCategory.includes("Hip") && sizeData.Hip != null) newValues.Hip = sizeData.Hip;
      if (fieldsForCategory.includes("Length") && sizeData.Length != null) newValues.Length = sizeData.Length;

      if (Object.keys(newValues).length > 0) {
        updatedMeasurements[categoryKey] = newValues;
      }
    });

    // Update all categories at once
    if (Object.keys(updatedMeasurements).length > 0) {
      setMeasurements((prev) => {
        const updated = { ...prev };

        // Get ALL size chart values to check if current value is from a size chart
        const allSizeChartValues = {};
        Object.entries(currentSizeChart).forEach(([size, data]) => {
          ['Bust', 'Waist', 'Hip', 'Length'].forEach(field => {
            if (data[field] != null) {
              if (!allSizeChartValues[field]) allSizeChartValues[field] = new Set();
              allSizeChartValues[field].add(Number(data[field]));
            }
          });
        });

        Object.entries(updatedMeasurements).forEach(([categoryKey, values]) => {
          const existingCategoryData = prev[categoryKey] || {};
          const newCategoryData = { ...existingCategoryData };

          Object.entries(values).forEach(([field, newSizeValue]) => {
            const existingValue = existingCategoryData[field];

            // Check if existing value is empty OR matches any size chart value
            const isEmpty = existingValue === undefined || existingValue === "" || existingValue === null;
            const isFromSizeChart = allSizeChartValues[field]?.has(Number(existingValue));

            // Update if empty OR if it's a size chart value (not custom)
            if (isEmpty || isFromSizeChart) {
              newCategoryData[field] = newSizeValue;
            }
            // If value exists and is NOT from size chart = custom value, preserve it
          });

          updated[categoryKey] = newCategoryData;
        });
        return updated;
      });
    }
  }, [selectedSize, isKidsProduct, selectedProduct, selectedTop, selectedBottom]);

  // ✅ Clean up measurements when product/top/bottom changes
  useEffect(() => {
    // Skip cleanup if data was just restored from sessionStorage
    if (isRestoredRef.current) {
      return;
    }
    if (!selectedProduct) {
      // Clear all measurements when no product selected
      setMeasurements({});
      return;
    }

    // Get relevant category keys for current selection
    const relevantKeys = new Set();

    // Always keep Height
    relevantKeys.add("Height");

    if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedTop]);
    }
    if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) {
      relevantKeys.add(CATEGORY_KEY_MAP[selectedBottom]);
    }

    // If no top/bottom selected yet, don't clean (user might be in process of selecting)
    if (relevantKeys.size === 1) return;

    // Remove measurements that are no longer relevant
    setMeasurements((prev) => {
      const cleaned = {};
      for (const [key, value] of Object.entries(prev)) {
        if (relevantKeys.has(key)) {
          cleaned[key] = value;
        }
      }
      return cleaned;
    });
  }, [selectedProduct, selectedTop, selectedBottom]);

  // ==================== RELEASE 35: SCAN HANDLING ====================
  const scanAllowed = !isStockOrder && !isCommsOrder;
  const sameSize = (a, b) => canonicalSize(a) === canonicalSize(b);

  // Codes this order holds, for the keep-alive and the review screen.
  useEffect(() => {
    const codes = orderItems.filter((it) => it.stock_piece_code && it.stock_piece_kind !== "mto").map((it) => it.stock_piece_code);
    if (scannedPiece && scannedPiece.kind !== "mto") codes.push(scannedPiece.code);
    writeHeldCodes(codes);
  }, [orderItems, scannedPiece]);

  const dropScannedPiece = (piece = scannedPiece) => {
    if (!piece) return;
    if (piece.kind !== "mto") releaseStockPiece(piece.code).catch(() => null);
    setScannedPiece((cur) => (cur && cur.code === piece.code ? null : cur));
  };

  const openScanBox = () => { setScanIssue(null); setScanBoxOpen(true); };
  const closeScanBox = () => { setScanBoxOpen(false); setScanIssue(null); };
  // A label that cannot be taken: said inside the scan window while it is open
  // (the next label can be held up at once), else as a pop-up.
  const scanSays = (p) => (scanBoxOpen ? setScanIssue(p) : showPopup(p));

  // One-off pieces and other products go in separate orders. Accessories go with either (owner, 28 Dec 2026).
  const firstProduct = orderItems.find((it) => !it.accessory_type);
  const mixesKinds = (p) => !isAccessory(p) && !!firstProduct && !!firstProduct.is_custom_piece !== (p.is_custom_piece === true);
  const mixMessage = (p) => ({
    title: "Please place a separate order", type: "warning",
    message: p.is_custom_piece ? `${p.name} is a one-off piece. It cannot be in the same order as the products already added.`
      : `This order has a one-off piece, so ${p.name} cannot be added to it.`,
  });

  const handlePieceScan = async (rawCode) => {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code || scanBusy) return;
    setScanIssue(null);
    if (!scanAllowed) {
      scanSays({ title: "Scan not available", message: "Piece labels can't be scanned on stock or Comms orders.", type: "warning" });
      return;
    }
    if (orderItems.some((it) => String(it.stock_piece_code || "").toUpperCase() === code) || scannedPiece?.code === code) {
      scanSays({ title: "Already scanned", message: `${code} is already in this order.`, type: "warning" });
      return;
    }
    if (isCustomPieceCode(code)) { await scanCustomPiece(code); return; }
    setScanBusy(true);
    try {
      const r = await holdStockPiece(code);
      if (!r.ok) {
        scanSays({ title: "Scan failed", message: r.error || "The label could not be checked. Try again.", type: "error" });
        return;
      }
      const problem = scanProblem({ ...r, code });
      if (problem) {
        scanSays({ ...problem, type: "warning" });
        return;
      }
      const piece = r.piece;
      let product = products.find((pr) => pr.id === piece.product_id);
      if (!product) {
        const [{ data }, paused] = await Promise.all([
          supabase.from("products_live").select("*, product_extra_prices (*)").eq("id", piece.product_id).maybeSingle(), pausedProductIds(),
        ]);
        product = paused.has(String(piece.product_id)) ? null : data;
      }
      if (!product) {
        if (r.kind !== "mto") releaseStockPiece(code).catch(() => null);
        scanSays({ title: "Product not on the order form", message: `${code} belongs to a design that is not live on the order form.`, type: "warning" });
        return;
      }
      if (mixesKinds(product)) {
        if (r.kind !== "mto") releaseStockPiece(code).catch(() => null);
        scanSays(mixMessage(product));
        return;
      }
      // A different piece scanned before this one and not added yet: put it back.
      if (scannedPiece) dropScannedPiece(scannedPiece);

      const next = {
        code: piece.code, productId: product.id, size: piece.size, colour: piece.colour,
        colourType: piece.colour_type, kind: r.kind, stockHeld: !!piece.stock_held,
        heldUntil: piece.held_until, dryRun: !!r.dry_run,
        shopifyError: r.shopify && !r.shopify.ok ? r.shopify.error : null,
      };
      // Release 40: a design's label fills its combination and size as a ready piece.
      if (r.kind === "design" || product.is_design) {
        pendingStockScanRef.current = { productId: product.id, variationId: piece.variation_id || null, size: piece.size };
      } else {
        pendingScanRef.current = next;
      }
      setScannedPiece(next);
      if (pendingStockScanRef.current && selectedProduct?.id === product.id && selectedDesign) {
        applyScanIfSameDesign(product.id);
        closeScanBox();
        return;
      }
      // Women / Men / Kids follows the garment that was scanned.
      setIsMenProduct(listedFor(product, "men") && !listedFor(product, "women"));
      setIsKidsProduct(!product.sync_enabled && !product.is_custom_piece && KIDS_SIZE_OPTIONS.includes(piece.size));
      // Scanned again for the same product: wait for its fresh stock, not the old count.
      if (selectedProduct?.id === product.id) setVariantsReadyFor(null);
      // Same design scanned again: a fresh object still re-runs the fill below.
      setSelectedProduct(selectedProduct?.id === product.id ? { ...product } : product);
      closeScanBox();
      if (next.shopifyError) {
        showPopup({
          title: "Held, but the website was not updated",
          message: `${code} is held for you. Shopify could not be lowered (${next.shopifyError}); the order will lower it when placed.`,
          type: "warning",
        });
      }
    } finally {
      setScanBusy(false);
    }
  };

  useLabelGun({ onScan: handlePieceScan, enabled: scanAllowed && !scanBusy });
  /** Release 40: a custom piece's own label (RAH-CP-M-001) picks that piece. */
  const scanCustomPiece = async (code) => {
    if (orderItems.some((it) => String(it.custom_piece_code || "").toUpperCase() === code) || customPiece?.code === code) {
      scanSays({ title: "Already scanned", message: `${code} is already in this order.`, type: "warning" });
      return;
    }
    setScanBusy(true);
    try {
      const piece = await findCustomPieceByCode(code);
      if (!piece) { scanSays({ title: "Label not recognised", message: `No piece has the code ${code}. Check the label or scan again.`, type: "warning" }); return; }
      if (piece.status === "sold") { scanSays({ title: "Already sold", message: `${code} was sold on order ${piece.sold_order_no || "—"}.`, type: "warning" }); return; }
      if (piece.status === "void") { scanSays({ title: "Label cancelled", message: `${code} was removed by the Stock Room${piece.void_reason ? ` (${piece.void_reason})` : ""}.`, type: "warning" }); return; }
      let product = products.find((pr) => pr.id === piece.product_id);
      if (!product) {
        const [{ data }, paused] = await Promise.all([
          supabase.from("products_live").select("*, product_extra_prices (*)").eq("id", piece.product_id).maybeSingle(), pausedProductIds(),
        ]);
        product = paused.has(String(piece.product_id)) ? null : data;
      }
      if (!product) { scanSays({ title: "Design not on the order form", message: `${code} belongs to a design that is not live on the order form.`, type: "warning" }); return; }
      if (scannedPiece) dropScannedPiece(scannedPiece);
      pendingStockScanRef.current = { productId: product.id, piece };
      if (selectedProduct?.id === product.id && selectedDesign) applyScanIfSameDesign(product.id);
      else setSelectedProduct(product);
      closeScanBox();
    } catch (e) {
      scanSays({ title: "Scan failed", message: e.message || "The label could not be checked. Try again.", type: "error" });
    } finally {
      setScanBusy(false);
    }
  };


  // Fill size and colour once the product's sizes are known.
  useEffect(() => {
    const pending = pendingScanRef.current;
    if (!pending || !selectedProduct || selectedProduct.id !== pending.productId) return;
    if (selectedProduct.sync_enabled && (syncLoading || variantsReadyFor !== pending.productId)) return;
    pendingScanRef.current = null;

    const match = (availableSizes || []).find((sz) => sameSize(sz, pending.size));
    const size = match || pending.size;
    if (!match) setAvailableSizes((prev) => [...(prev || []), size]);
    // This SA's own hold took the piece off the count the form just read.
    if (selectedProduct.sync_enabled && pending.stockHeld) {
      setLocalInventory((prev) => ({ ...prev, [size]: (prev[size] || 0) + 1 }));
    }
    setSelectedSize(size);
    setQuantity(1);
    const colourObj = colors.find((c) => String(c.name).toLowerCase() === String(pending.colour || "").toLowerCase())
      || { name: pending.colour || "", hex: "" };
    if (colourObj.name) {
      setSelectedColor(colourObj);
      setSelectedTopColor((cur) => (selectedProduct.top_options?.length || cur?.name ? colourObj : cur));
      setSelectedBottomColor((cur) => (selectedProduct.bottom_options?.length || cur?.name ? colourObj : cur));
    }
  }, [selectedProduct, availableSizes, syncLoading, variantsReadyFor, colors]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The scanned piece's fields for a line being added, or an error message. */
  const scannedPieceFields = () => {
    if (!scannedPiece || !selectedProduct || scannedPiece.productId !== selectedProduct.id) return { fields: {} };
    if (!sameSize(scannedPiece.size, selectedSize)) {
      return { error: `The scanned piece ${scannedPiece.code} is size ${scannedPiece.size}. Set the size back to ${scannedPiece.size}, or remove the scan.` };
    }
    if (Number(quantity) !== 1) return { error: "A scanned piece is one garment. Set the quantity to 1 (scan each piece separately)." };
    return { fields: { stock_piece_code: scannedPiece.code, stock_piece_kind: scannedPiece.kind } };
  };


  // ADD PRODUCT
  // ─── new-style design (catalogue step 4) ───────────────────
  const findNamedColour = (n) => colors.find((c) => String(c.name).toLowerCase() === String(n || "").toLowerCase()) || { name: n || "", hex: "" };

  /** The colour an extra starts in: the top's, in a design's own words. */
  const outfitColour = (d, name) => {
    const row = designColour(d, name);
    return row?.top_color?.name ? row.top_color : findNamedColour(name);
  };
  /** A design colour fills the item, top, bottom and dupatta colours. */
  const applyDesignColour = (d, name) => {
    const row = designColour(d, name);
    const named = findNamedColour(name);
    setSelectedColor(named);
    setSelectedTopColor(row?.top_color?.name ? row.top_color : named);
    setSelectedBottomColor(row?.bottom_color?.name ? row.bottom_color : named);
    setSelectedDupattaColor(row?.dupatta_color?.name || name || "");
  };

  // First open of a design: its first colour and first listed combination.
  // Skipped when the choice already belongs to this design (draft restored,
  // or Back from the next page).
  useEffect(() => {
    if (!selectedDesign || isRestoredRef.current) return;
    if (designChoice.productId === selectedProduct.id) return;
    const d = selectedDesign;
    const first = d.variations.find((v) => v.top === selectedProduct.default_top && v.bottom === selectedProduct.default_bottom) || d.variations[0] || {};
    const colour = defaultDesignColour(d);
    setDesignChoice({ productId: selectedProduct.id, colour, fabric: first.fabric || "", dupatta: first.dupatta || "", extra: first.extra || "" });
    setSelectedExtrasWithColors(startingExtras(d, first, extrasOnOffer({ product: selectedProduct, design: d, all: globalExtras, choice: first }), outfitColour(d, colour)));
    setDesignReady(false);
    if (first.top) setSelectedTop(first.top);
    if (first.bottom) setSelectedBottom(first.bottom);
    setIncludesDupatta(hasDupatta(first.dupatta));
    if (colour) applyDesignColour(d, colour);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDesign, selectedProduct?.id, colors]);

  /** The design choice as the price rules read it. "Other colour" = the top colour typed below. */
  /** The design's dupatta: "Without Dupatta" when none is included, else the chosen type (or its first). */
  const designDupatta = () => {
    if (!includesDupatta) return NO_DUPATTA;
    if (hasDupatta(designChoice.dupatta)) return designChoice.dupatta;
    return (selectedDesign && designChoiceLists(selectedDesign).dupattas.find((d) => hasDupatta(d))) || "";
  };
  const currentDesignChoice = () => {
    const choice = {
      colour: designChoice.colour || selectedTopColor?.name || "",
      fabric: designChoice.fabric,
      top: selectedTop,
      bottom: selectedBottom,
      dupatta: designDupatta(),
      extra: "",
      size: selectedSize,
    };
    return { ...choice, extra: combinationExtra(selectedDesign, choice, selectedExtrasWithColors, designReady) };
  };
  // Ready pieces already in this order are not free any more (a scanned one has left the count already).
  const readyInOrder = (variationId, size, exceptId = null) => orderItems
    .filter((it) => it._id !== exceptId && it.fulfilment === "ready" && !it.custom_piece_id && !it.stock_piece_code && it.variation_id === variationId && sameSize(it.size, size))
    .reduce((n, it) => n + (Number(it.quantity) || 1), 0);
  const designReadyHere = selectedDesign
    ? Math.max(0, readyCount(selectedDesign, currentDesignChoice()) - readyInOrder(variationFor(selectedDesign, currentDesignChoice())?.id, selectedSize)) : 0;
  const designReadyLock = selectedDesign && !designColour(selectedDesign, designChoice.colour)
    ? "Ready pieces are only in the design's own colours" : null;
  const designReadyOn = !!selectedDesign && designReady && designReadyHere > 0 && !designReadyLock && selectedSize !== CUSTOM_SIZE;

  /** designLineFields() for the current choice, or null for an old product. */
  const activeCustomPiece = customPiece && selectedProduct && customPiece.product_id === selectedProduct.id ? customPiece : null;
  const currentDesignLine = () => (selectedDesign && activeCustomPiece
    ? customPieceLineFields(activeCustomPiece, selectedDesign, advancePctFor(selectedDesign.product, catalogueSettings, false))
    : selectedDesign
    ? designLineFields(selectedDesign, currentDesignChoice(), catalogueSettings, {
      kidsPct: isKidsProduct ? kidsPctFor(selectedSize) : 0,
      additionals: selectedAdditionals,
      ready: designReadyOn,
      sizeChart: sizeChartRow(selectedSize, isKidsProduct),
      measurements,
      extras: selectedExtrasWithColors,
    })
    : null);

  // A ready piece that is no longer possible (size, garments or colour changed) becomes made to order.
  useEffect(() => {
    // Not while the designs are still loading: a ready piece must not become
    // made to order just because the SA came back to this page.
    if (selectedDesign && designReady && !designReadyOn) setDesignReady(false);
  }, [selectedDesign, designReady, designReadyOn]);

  // ── Release 59: where the ready piece is ──
  const placesOn = !isStockOrder && !isCommsOrder && !!locations;
  const storeOfSA = () => { try { const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}"); return sp.store || sp.store_name; } catch { return ""; } };
  const readPlaces = async (pid) => {
    if (isStockOrder || isCommsOrder || !pid || !(await loadLocations())) return;
    const rows = await loadPlaces(pid);
    if (rows) setStockPlaces((prev) => ({ ...prev, [pid]: rows }));
  };
  const placesAt = (pid, variationId, size, free, exceptId = null) => (placesOn ? placesFor({
    rows: stockPlaces[pid], locations, variationId: variationId || null, size, free, storeName: storeOfSA(), productId: pid,
    lines: orderItems.filter((it) => it._id !== exceptId && !it.custom_piece_id),
  }) : []);
  /** A custom piece carries its own location. */
  const placeOfPiece = (piece) => {
    const l = placesOn && (locations || []).find((x) => x.id === piece?.location_id);
    if (!l) return null;
    const own = placesFor({ rows: [{ location_id: l.id, variation_id: null, size: "", qty: 1 }], locations: [{ ...l, for_orders: true }], size: "", free: 1, storeName: storeOfSA() })[0]?.own;
    return { id: l.id, name: placeName(l), size: piece.size, transfer: !own };
  };
  // The product being added: an LXRTS size, or a design's ready piece.
  const readyNow = !selectedProduct || !selectedSize || activeCustomPiece ? null
    : isSyncProduct ? { variationId: null, free: Number(localInventory[selectedSize]) || 0 }
    : designReadyOn ? { variationId: variationFor(selectedDesign, currentDesignChoice())?.id || null, free: designReadyHere } : null;
  const placeKeyOf = (pid, variationId, size) => [pid, variationId || "", canonicalSize(size)].join("|");
  const formPlaces = readyNow ? placesAt(selectedProduct.id, readyNow.variationId, selectedSize, readyNow.free) : [];
  // The SA's own store unless they chose another. A scanned piece that is not in their store must be chosen.
  const formPlace = (pickedPlace && readyNow && pickedPlace.key === placeKeyOf(selectedProduct.id, readyNow.variationId, selectedSize) && formPlaces.find((p) => p.id === pickedPlace.id))
    || (scannedPiece && formPlaces.length > 1 && !formPlaces[0].own ? undefined : formPlaces[0]);
  const orderPlaceIds = orderItems.filter((it) => it.stock_place && !it.custom_piece_id).map((it) => it.product_id).join(",");
  useEffect(() => {
    // Also after Back or a refresh: the lines already in the order keep their limits.
    const ids = new Set([...(isSyncProduct || selectedDesign ? [selectedProduct?.id] : []), ...orderPlaceIds.split(",")].filter(Boolean));
    ids.forEach((id) => { if (!stockPlaces[id]) readPlaces(id); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct?.id, isSyncProduct, !!selectedDesign, orderPlaceIds]);

  /** What is free of a design right now, read fresh, less the pieces already in this order. */
  const stockNow = async (pid, lineId = null) => {
    const [{ stock, pieces }] = await Promise.all([loadDesignStockNow(pid), readPlaces(pid)]);
    setDesigns((prev) => (prev[pid] ? { ...prev, [pid]: { ...prev[pid], stock } } : prev));
    const mine = new Set(readCustomHolds());
    return {
      productId: pid, lineId,
      stock: stock.map((x) => ({ ...x, inventory: Number(x.inventory) - readyInOrder(x.variation_id, x.size, lineId) })).filter((x) => x.inventory > 0),
      pieces: pieces.filter((x) => !mine.has(x.id) && !orderItems.some((it) => it.custom_piece_id === x.id)),
    };
  };
  /** The stock window again: for the product being added, or for one already in the order. */
  const openStock = async (pid, lineId = null) => {
    if (stockBusy) return;
    setStockBusy(true);
    try {
      const found = await stockNow(pid, lineId);
      if (found.stock.length || found.pieces.length) setStockPopup(found);
      else showPopup({ title: "Nothing in stock", message: "There are no other pieces of this product in stock right now. It can be made to order.", type: "info" });
    } finally {
      setStockBusy(false);
    }
  };

  // ── Release 40 (plan 14.4): "<design> in stock" ──
  // Read fresh each time a design is picked, so stock recorded in the Stock
  // Room shows up straight away. Not on a restored draft (Back / reload).
  useEffect(() => {
    if (!selectedDesign || isRestoredRef.current) return;
    const pid = selectedProduct.id;
    const scanned = pendingStockScanRef.current;
    if (scanned && scanned.productId === pid) {
      pendingStockScanRef.current = null;
      setStockPopup(null);
      // After the design's own setup for the new product has run.
      const t = setTimeout(() => applyScannedStock(scanned), 0);
      return () => clearTimeout(t);
    }
    if (restoredProductRef.current === pid) return; // came back with its choices: do not ask again
    let alive = true;
    stockNow(pid).then((found) => {
      if (alive && (found.stock.length || found.pieces.length)) setStockPopup(found);
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct?.id, !!selectedDesign]);

  // A custom piece chosen but not added goes back on sale when the design changes.
  useEffect(() => {
    if (customPiece && customPiece.product_id !== selectedProduct?.id) {
      releaseCustomPiece(customPiece.id);
      writeCustomHolds(readCustomHolds().filter((x) => x !== customPiece.id));
      setCustomPiece(null);
    }
  }, [customPiece, selectedProduct?.id]);

  useEffect(() => {
    loadLocations().then(setLocations);
  }, []);

  /** Release 40: what a scanned label chose (see pendingStockScanRef). */
  const applyScannedStock = (scanned) => {
    if (scanned.piece) { pickCustomPiece(scanned.piece); return; }
    const v = (selectedDesign?.variations || []).find((x) => x.id === scanned.variationId);
    const colour = (selectedDesign?.colours || []).find((c) => c.id === v?.colour_id)?.colour || "";
    const size = (selectedDesign?.product?.available_size || []).find((sz) => sameSize(sz, scanned.size)) || scanned.size;
    if (v) pickStandardStock({ variation: v, colour }, size);
    else setSelectedSize(size); // a label printed before combinations: only the size is known
  };
  /** The same design scanned again: its effect does not re-run, so apply now. */
  const applyScanIfSameDesign = (productId) => {
    const scanned = pendingStockScanRef.current;
    if (!scanned || !selectedDesign || selectedProduct?.id !== productId) return;
    pendingStockScanRef.current = null;
    applyScannedStock(scanned);
  };

  /** Fill the form with a combination and size from the popup. */
  const applyStockChoice = (choice, size) => {
    const d = selectedDesign;
    const colour = choice.colour || designChoice.colour || d.colours[0]?.colour || "";
    setDesignChoice({ productId: selectedProduct.id, colour, fabric: choice.fabric || "", dupatta: choice.dupatta || "", extra: choice.extra || "" });
    if (choice.top) setSelectedTop(choice.top);
    if (choice.bottom) setSelectedBottom(choice.bottom);
    setIncludesDupatta(hasDupatta(choice.dupatta));
    if (colour) applyDesignColour(d, colour);
    setSelectedExtrasWithColors(startingExtras(d, choice, extrasOnOffer({ product: d.product, design: d, all: globalExtras, choice }), outfitColour(d, colour), true));
    setSelectedSize(size);
  };
  const pickStandardStock = (group, size, place) => {
    dropCustomPiece();
    setPickedPlace(place ? { key: placeKeyOf(selectedProduct.id, group.variation.id, size), id: place.id } : null);
    applyStockChoice({ ...group.variation, colour: group.colour }, size);
    setDesignReady(true);
    setStockPopup(null);
  };
  const pickCustomPiece = async (piece) => {
    setStockBusy(true);
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      const held = await holdCustomPiece(piece.id, sp.name, piece);
      dropCustomPiece(); // one chosen before goes back on sale
      writeCustomHolds([...readCustomHolds(), piece.id]);
      setCustomPiece({ ...piece, ...held });
      applyStockChoice(piece, piece.size);
      setDesignReady(false);
      setSelectedAdditionals([{ name: "", price: "" }]);
      setSelectedExtrasWithColors([]);
      setQuantity(1);
      setStockPopup(null);
    } catch (e) {
      showPopup({ title: "Piece not available", message: e.message, type: "warning" });
    } finally {
      setStockBusy(false);
    }
  };
  const letGoOfPiece = (id) => {
    releaseCustomPiece(id);
    writeCustomHolds(readCustomHolds().filter((x) => x !== id));
  };
  const dropCustomPiece = () => {
    if (!customPiece) return;
    letGoOfPiece(customPiece.id);
    setCustomPiece(null);
  };

  // The same three choices for a product already in the order.
  const NOT_A_PIECE = { custom_piece_id: null, custom_piece_code: null, customised: null, piece_measurements: null, custom_piece_photo: null, stock_place: null };
  const lineColours = (d, colour, withDupatta) => {
    const row = designColour(d, colour);
    const named = findNamedColour(colour);
    return {
      color: named, design_colour: colour, design_colour_listed: !!row,
      top_color: row?.top_color?.name ? row.top_color : named,
      bottom_color: row?.bottom_color?.name ? row.bottom_color : named,
      dupatta_color: withDupatta ? (row?.dupatta_color?.name || colour || null) : null,
    };
  };
  const lineMeasurements = (line, top, bottom, size) => {
    const kids = KIDS_SIZE_OPTIONS.includes(size);
    const keys = [top, bottom].map((g) => g && CATEGORY_KEY_MAP[g]).filter(Boolean);
    const chart = kids ? KIDS_SIZE_CHART : SIZE_CHART_US;
    return measurementsForSize(line.measurements, chart[size], keys, kids ? KIDS_MEASUREMENT_FIELDS : measurementFields,
      new Set([...SIZE_CHART_VALUE_SET, ...chartValueSet(KIDS_SIZE_CHART)]));
  };
  /** The line's extras for another ready combination: that combination's own, and the add-ons it had. */
  const extrasOfStock = (line, v, colour) => {
    const d = designs[line.design_id];
    const isOwn = (x, name) => String(x?.name || "").trim().toLowerCase() === String(name || "").trim().toLowerCase();
    const added = (line.extras || []).filter((x) => !isOwn(x, line.design_extra) && !isOwn(x, v.extra));
    return { extras: [...startingExtras(d, v, extrasOnOffer({ product: d.product, design: d, all: globalExtras, choice: v }), outfitColour(d, colour), true), ...added] };
  };
  const lineToStandard = (line, group, size, place) => {
    const v = group.variation;
    const withDupatta = hasDupatta(v.dupatta);
    const free = (stockPopup?.stock || []).filter((x) => x.variation_id === v.id && sameSize(x.size, size)).reduce((n, x) => n + x.inventory, 0);
    const kids = KIDS_SIZE_OPTIONS.includes(size);
    updateItem(line._id, {
      ...NOT_A_PIECE, ...lineColours(designs[line.design_id], group.colour || line.design_colour || "", withDupatta),
      fabric: v.fabric || null, top: v.top || "", bottom: v.bottom || "", design_extra: v.extra || "",
      ...extrasOfStock(line, v, group.colour || line.design_colour || ""),
      includes_dupatta: withDupatta, dupatta_type: withDupatta ? v.dupatta : null,
      size, isKids: kids, category: kids ? "Kids" : "Women", quantity: Math.max(1, Math.min(line.quantity || 1, free, place?.qty ?? Infinity)),
      stock_place: place ? placeField(place) : null,
      measurements: lineMeasurements(line, v.top, v.bottom, size), fulfilment: "ready",
    });
    if (line.custom_piece_id) letGoOfPiece(line.custom_piece_id);
    setStockPopup(null);
  };
  const lineToCustomPiece = async (line, piece) => {
    setStockBusy(true);
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      const held = await holdCustomPiece(piece.id, sp.name, piece);
      writeCustomHolds([...readCustomHolds(), piece.id]);
      const d = designs[line.design_id];
      const fields = customPieceLineFields({ ...piece, ...held }, d, advancePctFor(d.product, catalogueSettings, false));
      updateItem(line._id, {
        ...lineColours(d, piece.colour || "", fields.includes_dupatta),
        image_url: designPhoto(d, piece), ...fields, stock_place: placeOfPiece(piece),
        isKids: false, category: "Women", extras: [], additionals: [], quantity: 1,
        measurements: lineMeasurements(line, piece.top, piece.bottom, piece.size),
      });
      if (line.custom_piece_id) letGoOfPiece(line.custom_piece_id);
      setStockPopup(null);
    } catch (e) {
      showPopup({ title: "Piece not available", message: e.message, type: "warning" });
    } finally {
      setStockBusy(false);
    }
  };
  const lineToMadeToOrder = (line) => {
    updateItem(line._id, { ...NOT_A_PIECE, fulfilment: "make" });
    if (line.custom_piece_id) letGoOfPiece(line.custom_piece_id);
    setStockPopup(null);
  };
  /** A scanned piece is a garment in the SA's hand, so it is not swapped here. */
  const canSeeStock = (line) => isDesignLine(line) && !!designs[line.design_id] && !line.stock_piece_code;
  /** A custom piece is sold as-is: nothing may be added or changed. */
  const customPieceProblem = () => {
    if (!activeCustomPiece) return null;
    if (selectedAdditionals.some((a) => a.name && a.name.trim())) return "A custom piece is sold as-is: remove the additional customisation.";
    if (selectedExtrasWithColors.length) return "A custom piece is sold as-is: remove the extras.";
    if (Number(quantity) !== 1) return "A custom piece is one piece: set the quantity to 1.";
    return null;
  };

  const onDesignChange = (patch) => {
    if (!selectedDesign) return;
    if ("ready" in patch) { setDesignReady(!!patch.ready); return; }
    if (patch.otherColour) {
      setDesignChoice((c) => ({ ...c, colour: "" }));
      setSelectedColor({ name: "", hex: "" });
      return;
    }
    setDesignChoice((c) => ({ ...c, ...patch }));
    if (patch.colour !== undefined) applyDesignColour(selectedDesign, patch.colour);
    if (patch.dupatta !== undefined) setIncludesDupatta(hasDupatta(patch.dupatta));
  };

  /** Top Colour of a design: it fills the bottom and dupatta colours too. A colour the design does not list is made to order. */
  const onDesignTopColour = (name) => {
    if (designColour(selectedDesign, name)) { onDesignChange({ colour: name }); return; }
    const obj = colors.find((c) => c.name === name) || { name: "", hex: "" };
    setDesignChoice((c) => ({ ...c, colour: "" }));
    setSelectedColor(obj);
    setSelectedTopColor(obj);
    if (obj.name) { setSelectedBottomColor(obj); setSelectedDupattaColor(obj.name); }
  };
  const designFieldsOn = !!selectedDesign && !activeCustomPiece;
  const accessoryNoColour = accessoryPicked && designFieldsOn && !currentDesignChoice().colour;

  /** Design fields for a new cart line (null for an old product). */
  const designFieldsForNewLine = () => {
    const dl = currentDesignLine();
    if (!dl) return null;
    if (activeCustomPiece) return { ...dl, color: findNamedColour(activeCustomPiece.colour) };
    const colour = currentDesignChoice().colour;
    return { ...dl, design_extra: currentDesignChoice().extra || null, color: designChoice.colour ? selectedColor : findNamedColour(colour) };
  };

  /** Comms reservations: { title, message } when this product (or size) is reserved now. */
  const commsReservation = async (product = selectedProduct) => {
    // Comms' own orders and stock orders are exempt.
    if (isCommsOrder || isStockOrder) return null;
    try {
      const today = new Date().toISOString().slice(0, 10);
      const reserved = async (column, id) => (await supabase.from("comms_inventory_blocks").select("end_date, purpose")
        .eq(column, id).eq("status", "active").gte("end_date", today).limit(1)).data?.[0];
      const until = (b) => `by the Comms team for "${b.purpose}" until ${new Date(b.end_date).toLocaleDateString("en-GB")}`;
      const whole = await reserved("product_id", product.id);
      if (whole) return { title: "Product Reserved", message: `This product is reserved ${until(whole)}. Please pick a different product or contact Nazreen.` };
      if (isSyncProduct && product === selectedProduct) {
        const variant = productVariants.find((v) => v.size === selectedSize && v.product_id === selectedProduct.id);
        const one = variant && await reserved("variant_id", variant.id);
        if (one) return { title: "Size Reserved", message: `Size ${selectedSize} of this product is reserved ${until(one)}. Pick a different size or contact Nazreen.` };
      }
    } catch (err) {
      // A failed check never stops an order.
      console.warn("Comms block check failed (non-blocking):", err);
    }
    return null;
  };

  /**
   * What stops the product in the form from going into the order, or null.
   * Used by both "Add and choose another" and "Continue", so neither can let
   * through something the other refuses.
   */
  const pendingProblem = async () => {
    if (!selectedProduct) return { title: "Product Required", message: "Please select a product before adding." };
    if (isNewDesign && !selectedDesign) return { title: "Product Not Loaded", message: "The details of this product could not be loaded. Please refresh the page. Your order is kept." };
    // A line without a size reaches the tailor with nothing, so it is refused.
    if (!selectedSize) return { title: "Size Required", message: "Please select a size for this product." };
    if (accessoryNoColour) return { title: "Colour Required", message: "Please choose the colour." };
    // Custom Men's Product: the garment(s) and the price are typed in.
    if (isCustomMens) {
      if (!selectedTop.trim() && !selectedBottom.trim()) return { title: "Garment Required", message: "Please type the Top and/or Bottom for this Custom Men's Product." };
      if (!isPrivateSA && !(Number(customMensPrice) > 0)) return { title: "Price Required", message: "Please enter the price for this Custom Men's Product." };
    }
    if (isSyncProduct) {
      const free = localInventory[selectedSize] || 0;
      if (free <= 0) return { title: "Out of Stock", message: `Size ${selectedSize} is out of stock.` };
      if (quantity > free) return { title: "Insufficient Stock", message: `Only ${free} available for size ${selectedSize}.` };
    }
    // Comms orders set one delivery date on the Comms form.
    if (!isCommsOrder && !deliveryDate) return { title: "Delivery Date Required", message: "Please select a delivery date for this product." };
    if (!isCommsOrder && deliveryDate < dateIn(0)) return { title: "Delivery Date Has Passed", message: "Please select a new delivery date for this product." };
    if (selectedDesign && !customPiece && isPausedChoice(selectedDesign, currentDesignChoice())) return PAUSED_MESSAGE;
    const noColour = extraWithoutColour(selectedExtrasWithColors);
    if (noColour) return { title: "Colour Required", message: `Please choose a colour for the extra "${noColour.name.trim()}", or remove it.` };
    if (orderItems.length > 0 && !!orderItems[0].is_gifting !== isGiftingOrder) {
      return { title: "Cannot Mix Order Types", message: "Regular and Gifting items cannot be part of the same order. Please place them as separate orders." };
    }
    const scanned = scannedPieceFields();
    if (scanned.error) return { title: "Scanned piece", message: scanned.error };
    const piece = customPieceProblem();
    if (piece) return { title: "Custom piece", message: piece };
    if (designReadyOn && quantity > designReadyHere) {
      return { title: "Not enough ready pieces", message: `Only ${designReadyHere} ready piece(s) in size ${selectedSize}. Lower the quantity or choose Make to order.` };
    }
    if (formPlaces.length && !formPlace) return { title: "Choose the location", message: "This piece is not in your store. Please choose where it is, under the size." };
    if (formPlace && quantity > formPlace.qty) {
      return { title: "Not enough pieces there", message: formPlace.id
        ? `${formPlace.name} has only ${formPlace.qty} in size ${selectedSize}. Lower the quantity, then add the rest from another location as a second product.`
        : `Only ${formPlace.qty} in size ${selectedSize} without a confirmed location. Lower the quantity or choose another location.` };
    }
    return commsReservation();
  };

  /** The product in the form as an order line. */
  const buildLine = () => ({
    ...scannedPieceFields().fields,
    _id: formLineId,
    product_id: selectedProduct.id,
    product_name: selectedProduct.name,
    sku_id: selectedProduct.sku_id,
    ...(isCustomMens ? { custom_price: Number(customMensPrice) || 0 } : {}),
    color: selectedColor, // { name, hex }, like every colour here
    top: selectedTop,
    top_color: selectedTopColor,
    bottom: selectedBottom,
    bottom_color: selectedBottomColor,
    // Dupatta is tracked as its own warehouse component/barcode when present.
    includes_dupatta: includesDupatta,
    dupatta_color: includesDupatta ? (selectedDupattaColor || null) : null,
    extras: selectedExtrasWithColors,
    extras_per_piece: true, // an extra is charged for every piece
    additionals: selectedAdditionals.filter((a) => a.name && a.name.trim() !== ""),
    size: selectedSize,
    quantity,
    price: getBasePrice(), // without extras
    // Part of the price that takes no % discount (a "with dupatta / potli"
    // design's dupatta or potli charge; client sheet, 26 Nov 2026). Per unit.
    discount_exempt: Number(selectedProduct.discount_exempt_amount) || 0,
    measurements: accessoryPicked ? {} : getRelevantMeasurements(),
    ...(accessoryPicked ? { accessory_type: selectedProduct.accessory_type } : {}),
    image_url: selectedProduct.image_url || selectedProduct.image || null,
    notes: comments,
    isKids: isKidsProduct,
    category: isKidsProduct ? "Kids" : isMenProduct ? "Men" : "Women",
    is_gifting: isGiftingOrder,
    is_custom_piece: isOneOff,
    order_type: getOrderType(),
    payment_order_type: getPaymentOrderType(),
    delivery_date: deliveryDate,
    mode_of_delivery: modeOfDelivery,
    sync_enabled: isSyncProduct,
    shopify_product_id: selectedProduct.shopify_product_id || null,
    // New-style design: built name, rule price, design fields (catalogue step 4).
    ...(designFieldsForNewLine() || {}),
    ...(activeCustomPiece ? { stock_place: placeOfPiece(activeCustomPiece) } : formPlace ? { stock_place: placeField(formPlace) } : {}),
  });

  // One press at a time: a second tap while the first is checking does nothing.
  const pressRef = useRef(false);
  const [checking, setChecking] = useState(false);
  // Right after Back or a refresh the product's design may still be loading:
  // the press is remembered and carried out when it is there.
  // new_catalogue ("NEW" badge) is also on the order helpers of the final sheet
  // (Separate Top / Bottom / Odhni ...), which are not designs: once the designs
  // have loaded, a NEW product counts as a design only if it is one (19 Dec 2026:
  // a separate bottom was refused with "Product Not Loaded").
  const isNewDesign = selectedProduct?.is_design === true
    || (selectedProduct?.new_catalogue === true && (!designsLoaded || !!designs[selectedProduct.id] || !!designLoadProblem()));
  const waitForDesign = isNewDesign && !designsLoaded;
  const [pressed, setPressed] = useState(null); // "add" | "save"
  const once = async (job, name) => {
    if (pressRef.current) return;
    if (waitForDesign) { setPressed(name); return; }
    pressRef.current = true;
    setChecking(true);
    try { await job(); } finally { pressRef.current = false; setChecking(false); }
  };

  const handleAddProduct = () => once(async () => {
    const problem = await pendingProblem();
    if (problem) { showPopup({ ...problem, type: "warning" }); return; }
    const line = buildLine();
    justAddedRef.current = true;
    setOrderItems((prev) => addLine(prev, line));
    setFormLineId(makeId());
    if (line.stock_piece_code) setScannedPiece(null); // the line now carries the piece

    // Clear the form for the next product. The delivery date stays: the next
    // product usually has the same one, and it is in plain sight to change.
    setSelectedProduct(null);
    setCustomMensPrice("");
    setSelectedColor({ name: "", hex: "" });
    setSelectedTop("");
    setSelectedBottom("");
    setSelectedTopColor({ name: "", hex: "" });
    setSelectedBottomColor({ name: "", hex: "" });
    setSelectedExtrasWithColors([]);
    setSelectedAdditionals([{ name: "", price: "" }]);
    setWorkOpen(false);
    setIncludesDupatta(false);
    setSelectedDupattaColor("");
    setDesignChoice({ productId: null, colour: "", fabric: "", dupatta: "", extra: "" });
    setDesignReady(false);
    setCustomPiece(null); // the line now carries it; the hold stays until the order is placed
    setSelectedSize("");
    setQuantity(1);
    setMeasurements({});
    setComments("");
    setIsSyncProduct(false);
    setProductVariants([]);
    setLocalInventory({});
  }, "add");

  // LIVE SUMMARY CALC
  // CHANGE #4: Calculate extras count for quantity
  const getExtrasCount = (items) => {
    return items.reduce((total, item) => {
      return total + (item.extras?.length || 0) * extrasQty(item);
    }, 0);
  };

  const cartQuantity = orderItems.reduce((a, b) => a + b.quantity, 0) + getExtrasCount(orderItems);
  const cartSubtotal = orderItems.reduce((sum, it) => sum + lineTotal(it), 0);

  const liveQuantity = quantity + selectedExtrasWithColors.length * quantity;

  const isPrivateSA = (() => {
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      return sp.designation === "Private SA";
    } catch { return false; }
  })();

  // Logged-in SA's store, normalized to "Delhi"/"Ludhiana" (or null if the
  // store_name can't be classified). Drives the product list store filter:
  // an SA only sees products tagged for their store plus "All Stores".
  // Stock & comms orders aren't tied to a retail store, so they skip the
  // filter (saStore=null → fail open, all products visible).
  const saStore = useMemo(() => {
    if (isStockOrder || isCommsOrder) return null;
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      return normalizeStore(sp.store_name);
    } catch { return null; }
  }, [isStockOrder, isCommsOrder]);

  // CHANGE #1: Get base price without extras (for product display)
  const getBasePrice = () => {
    if (!selectedProduct) return 0;
    if (isPrivateSA) {
      let price = 0;
      selectedAdditionals.forEach((additional) => {
        if (additional.name && additional.name.trim() !== "") {
          price += Number(additional.price || 0);
        }
      });
      return Math.round(price);
    }

    if (isPrivateSA) {
      let price = 0;
      selectedAdditionals.forEach((additional) => {
        if (additional.name && additional.name.trim() !== "") {
          price += Number(additional.price || 0);
        }
      });
      return Math.round(price);
    }

    // A new-style design: price rules, kids % and customisations (designOrderLine).
    if (selectedDesign) return currentDesignLine().price;

    // For LXRTS: use variant price based on selected size
    let price = 0;
    if (isSyncProduct && selectedSize && productVariants.length > 0) {
      const variant = productVariants.find(v => v.size === selectedSize);
      price = Number(variant?.price || selectedProduct.base_price || 0);
    } else if (isCustomMensProduct(selectedProduct)) {
      price = Number(customMensPrice) || 0; // typed per order
    } else {
      price = Number(selectedProduct.base_price || 0);
    }

    // 👶 APPLY KIDS DISCOUNT (ONLY IF KIDS + SIZE SELECTED)
    if (isKidsProduct && selectedSize && KIDS_DISCOUNT_PERCENT[selectedSize]) {
      const discountPercent = KIDS_DISCOUNT_PERCENT[selectedSize];
      const discountAmount = (price * discountPercent) / 100;
      price = price - discountAmount;
    }

    // ➕ ADD ADDITIONALS PRICE (additionals are part of product, not separate items)
    selectedAdditionals.forEach((additional) => {
      if (additional.name && additional.name.trim() !== "") {
        price += Number(additional.price || 0);
      }
    });

    return Math.round(price);
  };

  // Get live price including extras (for order summary)
  const getLivePrice = () => {
    let price = getBasePrice();

    // ➕ ADD EXTRAS PRICE
    selectedExtrasWithColors.forEach((extraItem) => { price += Number(extraItem.price || 0); });

    return Math.round(price);
  };

  // Determine if current selection is Custom or Standard
  const getOrderType = () => {
    if (!selectedProduct) return "Standard";
    if (selectedDesign && currentDesignLine().payment_order_type === "Custom") return "Custom";

    const defaultTop = selectedDesign ? selectedTop : (selectedProduct.default_top || selectedProduct.top_options?.[0] || "");
    const defaultBottom = selectedDesign ? selectedBottom : (selectedProduct.default_bottom || selectedProduct.bottom_options?.[0] || "");

    // Check if top changed from default
    if (selectedTop && selectedTop !== defaultTop) return "Custom";

    // Check if bottom changed from default
    if (selectedBottom && selectedBottom !== defaultBottom) return "Custom";

    // Color changes do NOT make the order Custom (per business rule).

    // ✅ Check if additionals are added
    if (selectedAdditionals && selectedAdditionals.length > 0) {
      // Check if any additional has a name (not just empty rows)
      const hasValidAdditional = selectedAdditionals.some(
        (add) => add.name && add.name.trim() !== ""
      );
      if (hasValidAdditional) return "Custom";
    }

    // Check for CUSTOM measurements (different from size chart)
    const currentSizeChart = isKidsProduct ? KIDS_SIZE_CHART : SIZE_CHART_US;
    const sizeData = currentSizeChart[selectedSize] || {};
    const sizeChartFields = ["Bust", "Waist", "Hip", "Length"];

    const hasCustomMeasurements = Object.entries(measurements).some(([categoryKey, fields]) => {
      if (!fields || typeof fields !== "object") return false;

      return Object.entries(fields).some(([field, value]) => {
        if (value === "" || value === null || value === undefined) return false;

        // For size chart fields, check if matches size chart
        if (sizeChartFields.includes(field)) {
          const sizeChartValue = sizeData[field];
          if (sizeChartValue !== undefined && Number(value) === Number(sizeChartValue)) {
            return false; // Matches size chart = NOT custom
          }
        }

        // Any non-size-chart field with value OR size chart field with different value = Custom
        return true;
      });
    });

    if (hasCustomMeasurements && !accessoryPicked) return "Custom";

    return "Standard";
  };

  // FOR PAYMENT - excludes measurements (used for 25%/50% advance calculation)
  const getPaymentOrderType = () => {
    if (!selectedProduct) return "Standard";
    if (selectedDesign) return currentDesignLine().payment_order_type;

    const defaultTop = selectedProduct.default_top || selectedProduct.top_options?.[0] || "";
    const defaultBottom = selectedProduct.default_bottom || selectedProduct.bottom_options?.[0] || "";

    if (selectedTop && selectedTop !== defaultTop) return "Custom";
    if (selectedBottom && selectedBottom !== defaultBottom) return "Custom";
    // Color changes do NOT make the order Custom (per business rule) — does not affect 25%/50% advance.

    if (selectedAdditionals && selectedAdditionals.length > 0) {
      const hasValidAdditional = selectedAdditionals.some(
        (add) => add.name && add.name.trim() !== ""
      );
      if (hasValidAdditional) return "Custom";
    }

    // NO measurement check - measurements don't affect payment type
    return "Standard";
  };

  //==================
  // livePrice is TAX-INCLUSIVE
  const gstRate = 0.18;

  // LIVE (single product)
  // const livePrice = getLivePrice();
  const liveSubtotalInclTax = lineTotal({ price: getBasePrice(), quantity, extras: selectedExtrasWithColors, extras_per_piece: true });

  // CART + LIVE inclusive subtotal — the summary counts what is already added
  // AND the product being filled in right now, so it moves as you type on the
  // 2nd product the same way it does on the 1st. getBasePrice() is 0 with no
  // product selected, so the live part contributes nothing on an empty form.
  const hasLiveProduct = !!selectedProduct;
  const inclusiveSubtotal =
    cartSubtotal + (hasLiveProduct ? liveSubtotalInclTax : 0);

  // Reverse GST calculation
  const subtotal = inclusiveSubtotal / (1 + gstRate); // taxable amount
  const taxes = inclusiveSubtotal - subtotal; // GST amount

  const totalQuantity = cartQuantity + (hasLiveProduct ? liveQuantity : 0);

  // Final payable (already tax-inclusive)
  const totalOrder = inclusiveSubtotal;
  totalRef.current = Math.round(totalOrder) || 0;

  //====================

  const handleFileUpload = async (event) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const uploadedUrls = [];

    for (const file of files) {
      const cleanName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const fileName = `${Date.now()}_${cleanName}`;
      const filePath = `attachments/${fileName}`;

      // console.log("Uploading:", filePath);

      const { error: uploadError } = await supabase.storage
        .from("attachments")
        .upload(filePath, file, {
          cacheControl: "3600",
          upsert: false,
          contentType: file.type || "application/octet-stream",
        });

      if (uploadError) {
        console.error("Upload failed:", uploadError);
        showPopup({
          title: "Upload Failed",
          message: uploadError.message,
          type: "error",
        });
        return;
      }


      const { data: urlData } = supabase.storage
        .from("attachments")
        .getPublicUrl(filePath);

      uploadedUrls.push(urlData.publicUrl);
    }

    setAttachments((prev) => [...prev, ...uploadedUrls]);

    // ✅ Clear the input so same file can be uploaded again if needed
    event.target.value = "";
  };

  // SAVE ORDER
  const saveOrder = () => once(async () => {
    // VALIDATION
    if (!modeOfDelivery) {
      showPopup({
        title: "Delivery Mode Required",
        message: "Please select a mode of delivery.",
        type: "warning",
      });
      return;
    }
    if (!orderFlag) {
      showPopup({
        title: "Order Flag Required",
        message: "Please select an order flag.",
        type: "warning",
      });
      return;
    }

    let finalItems = [...orderItems];

    // A product still in the form goes into the order too (never dropped, with
    // or without other products: the total on screen already counts it).
    if (selectedProduct) {
      const problem = await pendingProblem();
      if (problem) { showPopup({ ...problem, type: "warning" }); return; }
      finalItems = addLine(finalItems, buildLine());
    }

    finalItems = settleLinks(finalItems);

    // NEW VALIDATION: Ensure at least one product is in the order
    if (finalItems.length === 0) {
      showPopup({
        title: "No Products",
        message: "Please add at least one product to the order.",
        type: "warning",
      });
      return;
    }

    // Validate all items have delivery dates. For comms orders the field is
    // hidden and each item is auto-stamped from the CommsOrderForm date, so a
    // gap means that upstream date is missing — point the SA there instead of
    // to a hidden field.
    const itemsWithoutDeliveryDate = finalItems.filter(item => !item.delivery_date);
    if (itemsWithoutDeliveryDate.length > 0) {
      showPopup({
        title: "Delivery Date Missing",
        message: isCommsOrder
          ? "No delivery date was set on the Comms order form. Please go back and set the Delivery Date there."
          : `${itemsWithoutDeliveryDate.length} product(s) are missing delivery dates. Please expand and add delivery dates.`,
        type: "warning",
      });
      return;
    }

    const lateLine = !isCommsOrder && finalItems.find((item) => item.delivery_date < dateIn(0));
    if (lateLine) {
      showPopup({ title: "Delivery Date Has Passed", message: `The delivery date of "${lateLine.product_name}" has passed. Open Edit in the order summary and choose a new one.`, type: "warning" });
      return;
    }

    const overallOrderType = finalItems.some((item) => item.order_type === "Custom")
      ? "Custom"
      : "Standard";

    const overallPaymentOrderType = finalItems.some((item) => item.payment_order_type === "Custom")
      ? "Custom"
      : "Standard";

    // Calculate total quantity including extras
    const finalTotalQuantity = finalItems.reduce((a, b) => a + b.quantity, 0) + getExtrasCount(finalItems);

    // Get earliest delivery date from all items for order-level delivery_date
    const earliestDeliveryDate = finalItems.reduce((earliest, item) => {
      if (!earliest) return item.delivery_date;
      return new Date(item.delivery_date) < new Date(earliest) ? item.delivery_date : earliest;
    }, null);

    // Collect all measurements from order items for saving to customer profile
    const allMeasurements = {};
    finalItems.forEach(item => {
      if (item.measurements) {
        Object.entries(item.measurements).forEach(([categoryKey, fields]) => {
          if (!allMeasurements[categoryKey]) {
            allMeasurements[categoryKey] = {};
          }
          Object.entries(fields || {}).forEach(([field, value]) => {
            if (value !== "" && value !== null && value !== undefined) {
              allMeasurements[categoryKey][field] = value;
            }
          });
        });
      }
    });

    // Check if measurements have changed from saved measurements
    const measurementsChanged = JSON.stringify(allMeasurements) !== JSON.stringify(customerSavedMeasurements);

    // STOCK ORDER: zero every monetary field on each line item.
    // We mutate the items array (already a fresh copy) to keep downstream
    // payload calculations consistent. Extras and additionals are also zeroed.
    if (isStockOrder) {
      finalItems = finalItems.map((it) => ({
        ...it,
        price: 0,
        extras: Array.isArray(it.extras)
          ? it.extras.map((e) => ({ ...e, price: 0 }))
          : it.extras,
        additionals: Array.isArray(it.additionals)
          ? it.additionals.map((a) => ({ ...a, price: 0 }))
          : it.additionals,
      }));
    }

    const orderPayload = {
      // For stock orders we still write the auth.id of the placer (the SA
      // themselves — `user` here is the SA's auth user since stock orders
      // skip OTP and no customer auth swap-in happens). This keeps
      // orders.user_id NOT-NULL constraints satisfied and provides an
      // audit trail of who placed the stock order. Dashboards already
      // filter is_stock_order=true rows out, so this id leaks nowhere.
      user_id: user?.id,

      // Product level details
      items: finalItems,

      // Delivery Details
      delivery_date: formatDate(earliestDeliveryDate), // Use earliest date as order-level date
      mode_of_delivery: isStockOrder ? "WH Delhi" : modeOfDelivery,
      order_flag: orderFlag,

      urgent_reason:
        orderFlag === "Urgent"
          ? urgentReason === "Others"
            ? otherUrgentReason
            : urgentReason
          : null,

      // Extra fields
      comments: comments, // General order comments
      delivery_notes: deliveryNotes, // Order-wide delivery notes
      attachments: attachments,

      // Totals (forced to 0 for stock orders — see zeroing block above)
      // Stock orders zero everything. Comms free orders (Barter/Gifting/
      // Sourcing) zero only grand_total — item-level prices stay for PR reports.
      subtotal: isStockOrder ? 0 : (isCommsFreeOrder ? 0 : subtotal),
      taxes: isStockOrder ? 0 : (isCommsFreeOrder ? 0 : taxes),
      grand_total: isStockOrder ? 0 : (isCommsFreeOrder ? 0 : totalOrder),
      total_quantity: finalTotalQuantity,
      order_type: overallOrderType,
      payment_order_type: overallPaymentOrderType,
      is_gifting: isStockOrder ? false : isGiftingOrder,

      // Measurements for customer profile (skipped for stock — no customer)
      save_measurements: isStockOrder ? false : (measurementsChanged && Object.keys(allMeasurements).length > 0),
      measurements_to_save: isStockOrder ? {} : allMeasurements,

      // Timestamp
      created_at: new Date().toISOString(),

      // ─── Stock-order-specific fields ─────────────────────────────
      // Only includes columns that actually exist on the `orders` table.
      // Address is a single column (no _city/_state/_pincode for billing);
      // delivery_* uses the broken-out columns the schema does provide.
      ...(isStockOrder && {
        is_stock_order: true,
        // The head the SA explicitly assigned, or null to derive from channel.
        // Validated rather than passed through: the DB has a CHECK constraint
        // on this column, so a stale draft holding a designation that has since
        // been removed from STOCK_HEAD_OPTIONS would fail the insert at
        // placement — after the SA has filled the whole form. Drop it here
        // instead and fall back to the channel default.
        production_head_designation: isValidStockHeadDesignation(productionHead)
          ? productionHead
          : null,
        delivery_name: "Internal Stock",
        delivery_phone: "",
        delivery_email: "",
        delivery_address: "WH Delhi",
        delivery_city: "Delhi",
        delivery_state: "Delhi",
        delivery_pincode: "",
        delivery_country: "India",
        billing_same: true,
        billing_company: null,
        billing_gstin: null,
        billing_address: "WH Delhi",
        billing_country: "India",
        advance_payment: 0,
        discount_percent: 0,
        discount_amount: 0,
        net_total: 0,
        remaining_payment: 0,
        store_credit_used: 0,
        payment_mode: "",
      }),
    };

    // Routing after Next:
    //   - Stock orders → /orderDetail (skips OrderDetails customer/payment).
    //   - Comms orders → /comms-review-order (skips OrderDetails; comms-specific
    //     review handles mode of delivery, approval gate, and insert).
    //   - Everything else → /confirmDetail (the normal customer/payment flow).
    let targetRoute;
    if (isStockOrder) targetRoute = "/orderDetail";
    else if (isCommsOrder) targetRoute = "/comms-review-order";
    else targetRoute = "/confirmDetail";
    orderStep.finish(targetRoute === "/confirmDetail" ? 2 : 3); // stock and Comms orders have no payment page
    navigate(targetRoute, {
      state: {
        orderPayload,
        draftId: currentDraftId(), // removed once the order is placed
      }
    });
  }, "save");
  useEffect(() => {
    if (!pressed || waitForDesign) return;
    setPressed(null);
    if (pressed === "add") handleAddProduct(); else saveOrder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pressed, waitForDesign]);

  const toOptions = (arr = []) =>
    arr.map((x) => ({ label: String(x), value: x }));
  const toColorOptions = (colors = []) =>
    colors.map((c) => ({
      label: c.name,
      value: c.name, // ← Returns just the name string
      hex: c.hex,
    }));
  // const categoryKey = CATEGORY_KEY_MAP[activeCategory];
  // Get product's available tops/bottoms for edit mode
  const getProductOptions = (productId) => {
    const product = products.find((p) => p.id === productId);
    // CHANGE #5: Sort bottoms alphabetically
    const sortedBottoms = [...(product?.bottom_options || [])].sort((a, b) =>
      String(a).localeCompare(String(b))
    );
    // Release 38: made-to-order lines can switch to any top / bottom too.
    const fixed = product?.sync_enabled === true;
    return {
      tops: fixed ? (product?.top_options || []) : mergeOptions(allTopOptions, product?.top_options || []),
      bottoms: fixed ? sortedBottoms : mergeOptions(allBottomOptions, sortedBottoms),
      sizes: product?.available_size || [],
    };
  };

  // Get max quantity for current size (for sync products)
  const getMaxQuantity = () => {
    if (!isSyncProduct) return 999;
    return localInventory[selectedSize] || 0;
  };

  // ==================== SCREEN (Release 46) ====================
  // Everything below is layout. Prices, stock, checks and the order itself
  // come from the functions above.

  // After a product is added the form goes back to the product search.
  const pickerRef = useRef(null);
  useEffect(() => {
    if (!justAddedRef.current || !orderItems.length) return;
    justAddedRef.current = false;
    pickerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [orderItems.length]);

  const colourNamed = (n) => colors.find((c) => c.name === n) || { name: "", hex: "" };
  const closePreview = useCallback(() => setPreviewOpen(false), []);
  const garmentsLocked = isSyncProduct || designReadyOn || !!activeCustomPiece;
  const choiceLists = designFieldsOn ? designChoiceLists(selectedDesign) : { dupattas: [], fabrics: [] };
  const typedPrice = isCustomMens && !isPrivateSA;

  // ── Accessories added with a product, or on their own ──
  const hasAccessories = products.some(isAccessory);
  const formLine = selectedProduct ? { _id: formLineId, product_name: selectedProduct.name, extras: selectedExtrasWithColors, includes_dupatta: includesDupatta } : null;
  const productOf = (id) => (id === formLineId ? formLine : orderItems.find((it) => it._id === id)) || null;
  const nameOfLine = (line) => line?.design_name || line?.product_name || "";
  const askAboutAccessories = (id, name) => {
    const own = accessoriesOf(orderItems, id);
    if (!own.length) return;
    const names = own.map((it) => it.product_name).join(", ");
    showPopup({
      title: own.length === 1 ? "Remove its accessory too?" : "Remove its accessories too?", type: "confirm", confirmText: own.length === 1 ? "Remove it too" : "Remove them too", cancelText: own.length === 1 ? "Keep it" : "Keep them",
      message: `${name} was removed. ${names} ${own.length === 1 ? "was" : "were"} added with it and can stay on ${own.length === 1 ? "its" : "their"} own.`,
      onConfirm: () => setOrderItems((prev) => prev.filter((it) => it.goes_with?.id !== id)),
    });
  };
  const removeLine = (item) => { handleDelete(item._id); askAboutAccessories(item._id, nameOfLine(item)); };
  /** Ready pieces of an accessory choice, less the ones already in this order. */
  const accessoryStock = (product, d, choice) => {
    const v = variationFor(d, choice);
    if (!v || !designColour(d, choice.colour)) return { free: 0, places: [] };
    const free = Math.max(0, readyCount(d, choice) - readyInOrder(v.id, choice.size));
    return { free, places: placesAt(product.id, v.id, choice.size, free) };
  };
  const addAccessory = async ({ product, design, colour, style, size, quantity: qty, ready, place, deliveryDate: date }) => {
    if (design && isPausedChoice(design, accessoryChoice({ product, colour, style, size }))) return "This colour is switched off in the Stock Room, so it can't be ordered. Choose another one.";
    const taken = await commsReservation(product);
    if (taken) return taken.message;
    const parent = productOf(accessoryFor.id);
    const line = accessoryLine({
      id: makeId(), product, design, colour, style, size, quantity: qty, ready, settings: catalogueSettings, colors, noPrice: isStockOrder,
      place: ready && place ? placeField(place) : undefined, deliveryDate: isCommsOrder ? deliveryDate : date,
      goesWith: parent ? { id: accessoryFor.id, name: nameOfLine(parent) } : null,
    });
    setOrderItems((prev) => addLine(prev, { ...line, mode_of_delivery: modeOfDelivery, is_gifting: prev.length ? !!prev[0].is_gifting : isGiftingOrder }));
    setAccessoryFor(null);
    return null;
  };

  /** One product of the order summary; an accessory stands under the product it goes with. */
  const cartLine = (item) => {
    const parent = item.goes_with ? productOf(item.goes_with.id) : null;
    const twice = parent ? alreadyHas(parent, item.accessory_type) : "";
    return (
      <li key={item._id} className={parent ? "is-with" : undefined}>
        {item.image_url ? <img src={item.image_url} alt="" /> : <span className="of-nophoto" />}
        <div>
          <b>{item.product_name}</b>
          <small>{[item.accessory_type ? "Accessory" : getItemCategory(item), sizeText(item.size), `Qty ${item.quantity}`].join(" · ")}</small>
          <small>{item.delivery_date ? `Delivery ${formatDate(item.delivery_date)}` : parent ? "Delivery with the product" : "No delivery date"}</small>
          {parent && <small>With {nameOfLine(parent)}</small>}
          {twice && <small className="of-twice">{nameOfLine(parent)} already has {twice}</small>}
          <LinePlace item={item} />
          <span className="of-cart-foot">
            <button type="button" onClick={() => toggleExpand(item._id)}>Edit</button>
            {canSeeStock(item) && <button type="button" disabled={stockBusy} onClick={() => openStock(item.design_id, item._id)}>In stock</button>}
            <button type="button" onClick={() => removeLine(item)}>Remove</button>
            <b>₹{formatIndianNumber(lineTotal(item))}</b>
          </span>
          {hasAccessories && !item.accessory_type && <button type="button" className="of-link" onClick={() => setAccessoryFor({ id: item._id, name: nameOfLine(item) })}>+ Add accessory</button>}
        </div>
      </li>
    );
  };

  const styles = accessoryStyles(selectedDesign);
  const pickStyle = (v) => {
    const s = styles.find((x) => x.value === v);
    if (!s) return;
    onDesignChange({ fabric: s.fabric });
    setSelectedTop(s.top);
  };

  const pickAudience = (v) => {
    setIsKidsProduct(v === "kids");
    setIsMenProduct(v === "men");
    // Each list shows its own products (listedFor): drop a picked one that no longer belongs.
    if (selectedProduct && !accessoryPicked && !listedFor(selectedProduct, v)) setSelectedProduct(null);
  };
  const pickGifting = (v) => {
    const next = v === "gifting";
    if (orderItems.length > 0 && !!orderItems[0].is_gifting !== next) {
      showPopup({
        title: "Cannot Mix Order Types",
        message: `This order already has ${next ? "Regular" : "Gifting"} products. Remove them first or place a separate order.`,
        type: "warning",
      });
      return;
    }
    setIsGiftingOrder(next);
  };
  const pickProduct = (val) => {
    const next = products.find((p) => String(p.id) === String(val)) || null;
    if (next && mixesKinds(next)) { showPopup(mixMessage(next)); return; }
    if (!next && selectedProduct) askAboutAccessories(formLineId, selectedProduct.name);
    // Custom Men's Product starts blank: garments and price are typed in.
    if (isCustomMensProduct(next) && !isCustomMensProduct(selectedProduct)) {
      setSelectedTop("");
      setSelectedBottom("");
      setSelectedTopColor({ name: "", hex: "" });
      setSelectedBottomColor({ name: "", hex: "" });
      setCustomMensPrice("");
    }
    if (scannedPiece && next?.id !== scannedPiece.productId) dropScannedPiece();
    setSelectedProduct(next);
  };
  const audience = isKidsProduct ? "kids" : isMenProduct ? "men" : "women";
  const productOptionList = products
    .filter((p) => isProductVisibleForStore(p, saStore))
    // A scanned or reopened product stays in the list whatever its gender.
    .filter((p) => p.id === selectedProduct?.id || listedFor(p, audience))
    .map((p) => ({
      label: p.name,
      value: p.id,
      search: `${p.sku_id || ""} ${allCelebs(designs[p.id]).join(" ")}`,
      image: p.image_url || "",
      note: allCelebs(designs[p.id]).length ? wornByText(allCelebs(designs[p.id])) : p.sync_enabled ? "Ready stock (LXRTS)" : p.is_custom_piece ? (Number(p.inventory) > 0 ? "One-off piece" : "One-off piece, none in stock") : "",
      meta: isPrivateSA || !Number(p.base_price) ? "" : `₹${formatIndianNumber(p.base_price)}`,
      badge: designs[p.id]?.product.is_draft ? "DRAFT" : allCelebs(designs[p.id]).length ? "★ CELEB" : p.new_catalogue ? "NEW" : null,
    }));

  const measureKey = getCategoryKeyFromDisplayName(activeCategory) || activeCategory;
  const measureCount = countMeasurements(measurements);
  const copyFirstMeasurements = () => {
    const first = firstProduct;
    const has = first?.measurements && Object.keys(first.measurements).length > 0;
    if (has) setMeasurements(first.measurements);
    showPopup(has
      ? { title: "Measurements Copied", message: `Measurements copied from "${first.product_name}"`, type: "success" }
      : { title: "No Measurements", message: "The first product has no measurements to copy.", type: "info" });
  };
  // A private SA prices the product through the customisation rows, so they stay open.
  const namedWork = selectedAdditionals.filter((a) => a.name?.trim());
  const workShown = isPrivateSA || workOpen;
  const toggleWork = () => {
    const opening = !workShown;
    setWorkOpen(opening);
    if (opening && selectedAdditionals.length === 0) setSelectedAdditionals([{ name: "", price: "" }]);
  };
  const dateChoices = [
    { label: "1 week", value: dateIn(7) }, { label: "2 weeks", value: dateIn(14) }, { label: "3 weeks", value: dateIn(21) },
  ];
  const missing = !selectedProduct ? [] : [
    isCustomMens && !selectedTop.trim() && !selectedBottom.trim() && "top or bottom",
    typedPrice && !(Number(customMensPrice) > 0) && "price",
    accessoryNoColour && "colour",
    !selectedSize && "size",
    extraWithoutColour(selectedExtrasWithColors) && "colour of an extra",
    !isCommsOrder && !deliveryDate && "delivery date",
  ].filter(Boolean);
  const started = !!selectedProduct || orderItems.length > 0;
  // The photo follows the chosen combination and colour; the main photo when there is none.
  const photo = activeCustomPiece?.photo_url || (selectedDesign && designPhoto(selectedDesign, currentDesignChoice())) || selectedProduct?.image_url || null;
  const oldPriceLines = resumedDraft && designsLoaded && catalogueSettings && products.length
    ? orderItems.filter((it) => lineTotal(pricedToday(it)) !== lineTotal(it)) : [];
  const useTodaysPrices = () => { setOrderItems((prev) => prev.map(pricedToday)); setResumedDraft(null); };
  // A scanned piece is that one garment: its size and quantity are fixed.
  const oneScanned = !!scannedPiece && scannedPiece.productId === selectedProduct?.id;

  // "₹4,000 more for ₹2,200 off": only where codes can be used at all.
  const showOffers = canDraft && !isPrivateSA && started;
  const pendingExempt = selectedProduct && showOffers ? discountExempt([{
    price: getBasePrice(), quantity, extras: selectedExtrasWithColors, extras_per_piece: true,
    discount_exempt: selectedDesign ? currentDesignLine()?.discount_exempt : selectedProduct.discount_exempt_amount,
  }]) : 0;
  const offers = showOffers ? spendOffers(totalOrder - discountExempt(orderItems) - pendingExempt) : { best: null, next: null };
  // A hint only when it is within reach (a quarter of what is in the order).
  const nextOffer = offers.next && offers.next.short <= totalOrder / 4 ? offers.next : null;

  const draftNote = !canDraft || !started ? "" : autoDraft.status === "failed" ? "Draft not saved yet, trying again"
    : autoDraft.status === "saving" ? "Saving draft" : autoDraft.status === "saved" ? "Draft saved" : "";

  return (
    <div className="of">
      {/* Popup Component */}
      {PopupComponent}
      {scanBoxOpen && <ScanLabelWindow onCode={handlePieceScan} onClose={closeScanBox} busy={scanBusy} problem={scanIssue} />}
      {leaveDialog}
      {previewOpen && (
        <OrderPreview
          customer={customerInfo?.name?.split(" ")[0]}
          items={settleLinks(selectedProduct ? addLine(orderItems, buildLine()) : orderItems)}
          hexFor={(n) => colourNamed(n).hex}
          showPrices={!isStockOrder}
          details={[
            { label: "Order type", value: isGiftingOrder ? "Gift" : "" },
            { label: "Priority", value: orderFlag === "Urgent" ? "Urgent" : "" },
          ]}
          totals={[{ label: "Total, taxes included", value: `₹${formatIndianNumber(Math.round(totalOrder))}`, total: true }]}
          onClose={closePreview}
          onConfirm={saveOrder}
        />
      )}
      <FlowTop title={isStockOrder ? "Stock Order" : isCommsOrder ? "Comms Order" : "New Order"}
        step={isStockOrder || isCommsOrder ? undefined : 3} onBack={askLeave} onLogo={askLeave} />

      <div className="of-body">
        {/* Across both columns, so the product and summary cards start level. */}
        <div className="of-head">
          <CustomerStrip info={customerInfo} />
          {oldPriceLines.length > 0 && (
            <div className="of-note" role="status">
              <span><b>Prices have changed since this draft was saved</b><br />
                {oldPriceLines.map((it) => `${it.product_name}: ₹${formatIndianNumber(lineTotal(it))}, now ₹${formatIndianNumber(lineTotal(pricedToday(it)))}`).join(" · ")}</span>
              <button type="button" className="of-btn is-strong" onClick={useTodaysPrices}>Use today's prices</button>
            </div>
          )}
          {exchangeCtx && (
            <div className="of-note" data-testid="exchange-banner">
              <span>
                <b>Exchange for {exchangeCtx.originalNo}</b> · {exchangeCtx.clientName}<br />
                Giving back: {exchangeCtx.itemsText} · ₹{formatIndianNumber(exchangeCtx.returnedValue)} is taken off this order.
                Choose the new product below.
              </span>
            </div>
          )}
        </div>
        <main className="of-main">
          {/* ---------- product ---------- */}
          <div ref={pickerRef} className="of-anchor" />
          <Section
            title={orderItems.some((it) => it.goes_with?.id !== formLineId) ? "Add another product" : "Product"}
            action={scanAllowed && (
              <button type="button" className="of-btn" onClick={openScanBox} disabled={scanBusy} title="Scan a piece label with the scanner gun or camera, or type its code">
                {scanBusy ? "Checking" : "Scan label"}
              </button>
            )}
          >
            <div className="of-modes">
              <Seg label="For" value={audience} onChange={pickAudience} disabled={isSyncProduct || isOneOff}
                options={[{ value: "women", label: "Women" }, { value: "men", label: "Men" }, { value: "kids", label: "Kids" }]} />
              <Seg label="Order type" value={isGiftingOrder ? "gifting" : "regular"} onChange={pickGifting}
                options={[{ value: "regular", label: "Regular" }, { value: "gifting", label: "Gifting" }]} />
            </div>

            <SearchableSelect options={productOptionList} value={selectedProduct?.id || ""} onChange={pickProduct}
              placeholder={products.length ? "Search a product by name or SKU" : "Loading products"} className="of-product-search" />
            {hasAccessories && !selectedProduct && (
              <p className="of-only-acc">Only an accessory? <button type="button" className="of-link" onClick={() => setAccessoryFor({ id: null })}>Add it on its own</button></p>
            )}

            {selectedProduct && (
              <div className="of-product">
                {photo
                  ? <img src={photo} alt={selectedProduct.name} />
                  : <span className="of-nophoto">No photo</span>}
                <div className="of-product-info">
                  <h3>{selectedProduct.name}</h3>
                  <p className="of-tags">
                    {selectedProduct.sku_id && <span>{selectedProduct.sku_id}</span>}
                    {selectedProduct.new_catalogue && <i>New</i>}
                    {isSyncProduct && <i>LXRTS</i>}
                    {isGiftingOrder && <i>Gift</i>}
                    {isOneOff && <i>One-off piece</i>}
                  </p>
                  {typedPrice ? (
                    <Field label="Price (₹)" required>
                      <input type="number" min="1" inputMode="numeric" className="of-input" placeholder="Amount" value={customMensPrice} onChange={(e) => setCustomMensPrice(e.target.value)} />
                    </Field>
                  ) : (
                    <p className="of-price">₹{formatIndianNumber(getBasePrice())}</p>
                  )}
                  {selectedDesign && !scannedPiece && (
                    <button type="button" className="of-btn of-see-stock" disabled={stockBusy} onClick={() => openStock(selectedProduct.id)}>See pieces in stock</button>
                  )}
                  {hasAccessories && !accessoryPicked && <button type="button" className="of-link" onClick={() => setAccessoryFor({ id: formLineId, name: selectedProduct.name })}>+ Add accessory</button>}
                </div>
                <div className="of-product-qty">
                  <span className="of-label">Quantity</span>
                  <Qty value={quantity} onMinus={() => setQuantity((q) => Math.max(1, q - 1))}
                    onPlus={() => setQuantity((q) => Math.min(getMaxQuantity(), q + 1))}
                    plusDisabled={oneScanned || !!activeCustomPiece || (isSyncProduct && quantity >= getMaxQuantity())}
                    note={oneScanned ? "The scanned piece" : isSyncProduct && selectedSize ? `${getMaxQuantity()} in stock` : ""} />
                </div>
              </div>
            )}

            {scannedPiece && (
              <div className="of-note" role="status">
                <span>
                  Scanned <b>{scannedPiece.code}</b> · {scannedPiece.colour} · {scannedPiece.size}
                  {scannedPiece.kind === "mto"
                    ? " · made-to-order sample (nothing held)"
                    : scannedPiece.dryRun
                      ? " · test copy: not really held"
                      : ` · held for you until ${scannedPiece.heldUntil ? new Date(scannedPiece.heldUntil).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—"} (kept while this order is open)`}
                </span>
                <button type="button" className="of-btn" onClick={() => dropScannedPiece()}>Remove scan</button>
              </div>
            )}
            {selectedDesign && activeCustomPiece && (
              <div className="of-note is-custom" data-testid="custom-piece-banner">
                <span>
                  <b>Custom piece {activeCustomPiece.code} · Size {activeCustomPiece.size} · ₹{formatIndianNumber(Math.round(Number(activeCustomPiece.price) || 0))}</b><br />
                  {pieceChoiceText(activeCustomPiece)}<br />
                  Customised: {activeCustomPiece.customised}
                  {measurementsText(activeCustomPiece.measurements) && <><br />Measurements: {measurementsText(activeCustomPiece.measurements)}</>}
                  <small>Held for this order and sold as it is: {currentDesignLine()?.advance_pct}% advance, not returnable. Nothing can be changed.</small>
                </span>
                <button type="button" className="of-btn" onClick={dropCustomPiece}>Release this piece</button>
              </div>
            )}
          </Section>

          {selectedProduct && (
            <>
              {/* ---------- outfit ---------- */}
              <Section title={!accessoryPicked ? "Outfit" : selectedDesign ? "Colour" : "Piece"} hint={accessoryPicked ? "" : garmentsLocked && !activeCustomPiece ? "This is a ready piece, so its garments and colours are fixed." : ""}>
                {designsLoaded && designLoadProblem() && !selectedDesign && (selectedProduct?.is_design === true || selectedProduct?.new_catalogue === true) && (
                  <p className="of-wait is-problem" role="alert" data-testid="design-load-problem">
                    This design's options could not be loaded, so its Dupatta and colour choices are missing. Refresh the page (Ctrl+Shift+R). If it stays, send this to the tech team: {designLoadProblem()}
                  </p>
                )}
                {pickedDesignId && !designsLoaded && !activeCustomPiece ? (
                  <p className="of-wait" role="status" data-testid="design-loading">Loading this design's options<span className="of-dots" aria-hidden="true"><i /><i /><i /></span></p>
                ) : accessoryPicked ? (
                  selectedDesign ? (
                    <div className="of-grid of-stack">
                      <Field label="Colour">
                        <SearchableSelect options={designColourOptions(selectedDesign, colors)} value={selectedTopColor.name} onChange={onDesignTopColour} placeholder="Choose colour" disabled={garmentsLocked} />
                      </Field>
                      {styles.length > 0 && (
                        <Field label="Style">
                          <SearchableSelect options={styles} value={styleOf({ fabric: designChoice.fabric, top: selectedTop })} onChange={pickStyle} placeholder="Choose style" disabled={garmentsLocked} />
                        </Field>
                      )}
                    </div>
                  ) : <p className="of-muted">A one-off piece, sold as it is.</p>
                ) : (<>
                <div className="of-grid is-pairs">
                  <Field label="Top">
                    {isCustomMens ? (
                      <input type="text" className="of-input" placeholder="e.g. Sherwani" value={selectedTop} onChange={(e) => setSelectedTop(e.target.value)} onBlur={(e) => setSelectedTop(e.target.value.trim())} />
                    ) : (
                      <SearchableSelect options={toOptions(tops)} value={selectedTop} onChange={setSelectedTop} placeholder="Choose top" disabled={garmentsLocked} />
                    )}
                  </Field>
                  <Field label="Top colour">
                    <SearchableSelect
                      options={designFieldsOn ? designColourOptions(selectedDesign, colors) : toColorOptions(colors)}
                      value={selectedTop ? selectedTopColor.name : ""}
                      onChange={(name) => { if (designFieldsOn) onDesignTopColour(name); else setSelectedTopColor(colourNamed(name)); }}
                      placeholder={selectedTop ? "Choose colour" : "Choose a top first"} disabled={garmentsLocked || !selectedTop} />
                  </Field>
                  <Field label="Bottom">
                    {isCustomMens ? (
                      <input type="text" className="of-input" placeholder="e.g. Churidar" value={selectedBottom} onChange={(e) => setSelectedBottom(e.target.value)} onBlur={(e) => setSelectedBottom(e.target.value.trim())} />
                    ) : (
                      <SearchableSelect options={toOptions(bottoms)} value={selectedBottom} onChange={setSelectedBottom} placeholder="Choose bottom" disabled={garmentsLocked} />
                    )}
                  </Field>
                  <Field label="Bottom colour">
                    <SearchableSelect options={toColorOptions(colors)} value={selectedBottom ? selectedBottomColor.name : ""} onChange={(name) => setSelectedBottomColor(colourNamed(name))}
                      placeholder={selectedBottom ? "Choose colour" : "Choose a bottom first"} disabled={garmentsLocked || !selectedBottom} />
                  </Field>
                  {choiceLists.dupattas.length > 0 && (
                    <Field label="Dupatta">
                      <SearchableSelect options={designDupattaOptions(selectedDesign, currentDesignChoice())} value={designDupatta()} onChange={(v) => onDesignChange({ dupatta: v || NO_DUPATTA })} placeholder="Choose dupatta" disabled={designReadyOn} />
                    </Field>
                  )}
                  {/* The dupatta is its own piece with its own barcode, so it has its own colour. */}
                  {includesDupatta && (
                    <Field label="Dupatta colour">
                      <SearchableSelect options={dupattaColors.map((d) => ({ label: String(d), value: d, hex: colourNamed(d).hex }))} value={selectedDupattaColor} onChange={setSelectedDupattaColor} placeholder="Choose colour" />
                    </Field>
                  )}
                  {choiceLists.fabrics.length > 1 && (
                    <Field label="Fabric">
                      <SearchableSelect options={choiceLists.fabrics} value={designChoice.fabric || ""} onChange={(v) => onDesignChange({ fabric: v })} placeholder="Choose fabric" disabled={designReadyOn} />
                    </Field>
                  )}
                </div>
                {!isSyncProduct && !activeCustomPiece && (
                  <>
                    <p className="of-label of-xp-title">Extras <span>one tap adds it, in the outfit's colour</span></p>
                    <ExtrasPicker all={extrasOnOffer({ product: selectedProduct, design: selectedDesign, all: globalExtras, choice: currentDesignChoice() })} value={selectedExtrasWithColors} onChange={setSelectedExtrasWithColors}
                      needed={extraStillNeeded(selectedDesign, currentDesignChoice(), selectedExtrasWithColors)}
                      colours={colors} defaultColour={selectedTopColor?.name ? selectedTopColor : selectedBottomColor} />
                  </>
                )}
                </>)}
              </Section>

              {/* ---------- size ---------- */}
              {(!accessoryPicked || selectedDesign || availableSizes.length !== 1) && (
              <Section title={accessoryPicked && availableSizes.length === 1 ? "Stock" : "Size"} hint={!accessoryPicked && !selectedSize && customerInfo?.usualSize && !isKidsProduct ? `Usually orders size ${customerInfo.usualSize}.` : ""}>
                {syncLoading ? (
                  <p className="of-muted" role="status">Checking the stock</p>
                ) : isSyncProduct && !availableSizes.length ? (
                  <p className="of-muted">No sizes in stock</p>
                ) : accessoryPicked && availableSizes.length === 1 && selectedSize === availableSizes[0] ? null : (
                  /* Custom: no size-chart auto-fill, the SA enters the measurements. Not for
                     LXRTS, which sells fixed sizes. Always offered otherwise, so a product
                     with no sizes set up can still get one. */
                  <SizeChips sizes={availableSizes} value={selectedSize} disabled={!!activeCustomPiece || oneScanned}
                    counts={isSyncProduct ? localInventory : null}
                    onPick={(s) => { setSelectedSize(s); if (isSyncProduct) setQuantity(1); }}
                    customLabel={CUSTOM_SIZE} onCustom={isSyncProduct || accessoryPicked ? null : selectCustomSize} />
                )}
                {accessoryNoColour && <p className="of-muted">Choose the colour to see its stock.</p>}
                {designFieldsOn && !accessoryNoColour && (
                  <DesignSummary
                    off={!activeCustomPiece && isPausedChoice(selectedDesign, currentDesignChoice())}
                    ready={designReadyOn}
                    readyHere={designReadyLock ? 0 : designReadyHere}
                    line={currentDesignLine()}
                    lockReason={designReadyLock || (selectedSize === CUSTOM_SIZE ? "A ready piece has a standard size" : null)}
                    onReady={(v) => setDesignReady(!!v)}
                  />
                )}
                {formPlaces.length > 0 && !syncLoading && (
                  <div className="of-places">
                    <PlacePicker places={formPlaces} value={formPlace} label="Take it from"
                      onPick={(p) => setPickedPlace({ key: placeKeyOf(selectedProduct.id, readyNow.variationId, selectedSize), id: p.id })} />
                    <PlaceKey places={formPlaces} />
                  </div>
                )}
              </Section>
              )}

              {/* ---------- measurements ---------- */}
              {!accessoryPicked && <Fold title="Measurements" testId="measurements" open={showMeasurements} onToggle={() => setShowMeasurements(!showMeasurements)}
                summary={measureCount ? `${measureCount} filled${selectedSize && selectedSize !== CUSTOM_SIZE ? ` (size ${selectedSize})` : ""}. Open to check or change.` : "Optional. Open to enter them in inches."}>
                <div className="of-measure-bar">
                  <MeasureTabs names={getRelevantMeasurementCategories()} onPick={setActiveCategory}
                    isActive={(n) => n === activeCategory || (getCategoryKeyFromDisplayName(n) !== null && getCategoryKeyFromDisplayName(n) === getCategoryKeyFromDisplayName(activeCategory))} />
                  <div className="of-btns">
                    <button type="button" className="of-btn" onClick={handleAutoPopulate} disabled={!hasAutoPopulateData()}
                      title={hasAutoPopulateData() ? "Fill from the client's saved measurements or the size chart" : "No saved measurements yet"}>
                      Fill saved
                    </button>
                    {firstProduct && <button type="button" className="of-btn" onClick={copyFirstMeasurements}>Same as first product</button>}
                  </div>
                </div>
                <MeasureGrid
                  fields={(isKidsProduct ? KIDS_MEASUREMENT_FIELDS : measurementFields)[measureKey] || []}
                  chart={(isKidsProduct ? KIDS_SIZE_CHART : SIZE_CHART_US)[selectedSize] || {}}
                  values={measurements[measureKey]}
                  onChange={(field, val) => setMeasurements((prev) => ({ ...prev, [measureKey]: { ...(prev[measureKey] || {}), [field]: val } }))}
                />
              </Fold>}

              {/* ---------- customisation ---------- */}
              <Fold title={isPrivateSA ? "Price and customisation" : "Customisation"} testId="customisation" open={workShown} onToggle={toggleWork}
                summary={namedWork.length
                  ? `${namedWork.map((a) => a.name.trim()).join(", ")} · ₹${formatIndianNumber(namedWork.reduce((s, a) => s + Number(a.price || 0), 0))}`
                  : "Optional. Anything changed or added, with its price."}>
                <ExtraWork rows={selectedAdditionals} onChange={setSelectedAdditionals} />
              </Fold>
            </>
          )}

          {/* ---------- delivery ---------- */}
          {started && (
            <Section title="Delivery and notes">
              <div className="of-grid is-pairs">
                {/* Comms orders set one delivery date on the Comms form. */}
                {!isCommsOrder && selectedProduct && (
                  <Field label="Delivery date" required wide>
                    <div className="of-date">
                      <input type="date" className="of-input" aria-label="Delivery date" value={deliveryDate} min={dateIn(0)} onChange={(e) => setDeliveryDate(e.target.value)} />
                      {dateChoices.map((d) => (
                        <button key={d.label} type="button" className="of-btn" aria-pressed={deliveryDate === d.value} onClick={() => setDeliveryDate(d.value)}>{d.label}</button>
                      ))}
                    </div>
                  </Field>
                )}
                <Field label="Deliver to">
                  <SearchableSelect options={DELIVERY_OPTIONS} value={storeNameOf(modeOfDelivery)} onChange={setModeOfDelivery} placeholder="Choose" className="is-fixed" />
                </Field>
                {/* Stock orders only: adds the order to that head's dashboard (utils/stockProductionHead.js). */}
                {isStockOrder && (
                  <Field label="Production head">
                    <SearchableSelect options={STOCK_HEAD_OPTIONS.map((h) => ({ label: `${h.name} (${h.designation})`, value: h.designation }))} value={productionHead} onChange={setProductionHead} placeholder="Default (by channel)" />
                  </Field>
                )}
                <Field label="Priority">
                  <Seg label="Priority" value={orderFlag} options={[{ value: "Normal", label: "Normal" }, { value: "Urgent", label: "Urgent" }]}
                    onChange={(v) => { if (v === "Urgent") setShowUrgentModal(true); else { setOrderFlag(v); setUrgentReason(""); } }} />
                </Field>
                <Field label="Notes" wide>
                  <textarea className="of-input" rows={2} aria-label="Notes" placeholder="Anything the workshop should know" value={comments} onChange={(e) => setComments(e.target.value)} />
                </Field>
                <Field label="Attachments" wide>
                  <div className="of-extras">
                    {(attachments || []).map((url, idx) => (
                      <span key={url} className="of-chip">
                        <span className="of-file">{url.split("/").pop()}</span>
                        <button type="button" aria-label="Remove attachment" onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}>×</button>
                      </span>
                    ))}
                    <label className="of-btn">
                      Upload files
                      <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx" multiple onChange={handleFileUpload} />
                    </label>
                  </div>
                </Field>
              </div>
            </Section>
          )}
        </main>

        {/* ---------- the order so far ---------- */}
        <aside className="of-side">
          <section className="of-card of-summary">
            <div className="of-card-head"><div><h2>Order summary</h2></div>{draftNote && <small className="of-saved" role="status">{draftNote}</small>}</div>
            {!started && <p className="of-muted">Nothing added yet. Search a product or scan its label to start.</p>}
            {orderItems.length > 0 && (
              <ul className="of-cart">
                {orderItems.filter((it) => !formLine || it.goes_with?.id !== formLineId).map(cartLine)}
              </ul>
            )}
            {selectedProduct && (
              <div className="of-now">
                <b>{selectedProduct.name}</b>
                <small>Being added{selectedSize ? ` · ${sizeText(selectedSize)}` : ""} · Qty {quantity}</small>
              </div>
            )}
            {formLine && accessoriesOf(orderItems, formLineId).length > 0 && <ul className="of-cart">{accessoriesOf(orderItems, formLineId).map(cartLine)}</ul>}
            {started && (
              <dl className="of-totals">
                <div><dt>Pieces</dt><dd>{formatIndianNumber(totalQuantity)}</dd></div>
                <div><dt>Before tax</dt><dd>₹{formatIndianNumber(subtotal.toFixed(2))}</dd></div>
                <div><dt>GST (18%, included)</dt><dd>₹{formatIndianNumber(taxes.toFixed(2))}</dd></div>
                <div className="is-total"><dt>Total</dt><dd>₹{formatIndianNumber(totalOrder.toFixed(2))}</dd></div>
              </dl>
            )}
            {(offers.best || nextOffer) && (
              <p className="of-offer">
                {offers.best && <>Gets <b>₹{formatIndianNumber(offers.best.amount)} off</b> with {offers.best.code}, on the payment screen. </>}
                {nextOffer && <>₹{formatIndianNumber(nextOffer.short)} more gets <b>₹{formatIndianNumber(nextOffer.amount)} off</b>.</>}
              </p>
            )}
          </section>
          {started && (
            <div className="of-actions">
              {missing.length > 0 && <p className="of-missing" role="status">Still needed: {missing.join(", ")}</p>}
              <p className="of-actions-total"><small>Total</small><b>₹{formatIndianNumber(Math.round(totalOrder))}</b></p>
              <button type="button" className="of-btn is-primary" onClick={saveOrder} disabled={checking || !!pressed}>{checking || pressed ? "Checking" : "Continue"}</button>
              {selectedProduct && <button type="button" className="of-btn is-strong" onClick={handleAddProduct} disabled={checking || !!pressed}>Add and choose another</button>}
              <div className="of-actions-more">
                <button type="button" className="of-btn" onClick={() => setPreviewOpen(true)}>Preview</button>
                {canDraft && <button type="button" className="of-btn" onClick={keepAndLeave} disabled={!!leaving}>{leaving ? "Saving" : "Save and exit"}</button>}
              </div>
            </div>
          )}
        </aside>
      </div>

      {accessoryFor && (
        <AccessoryWindow products={products.filter((p) => isProductVisibleForStore(p, saStore))} designs={designs} designsLoaded={designsLoaded} colors={colors} settings={catalogueSettings}
          forLine={accessoryFor.id && productOf(accessoryFor.id) ? { ...productOf(accessoryFor.id), name: accessoryFor.name } : null}
          deliveryDate={(accessoryFor.id !== formLineId && productOf(accessoryFor.id)?.delivery_date) || deliveryDate} dateLater={accessoryFor.id === formLineId && !!formLine} noDate={isCommsOrder} noPrice={isStockOrder}
          stockOf={isStockOrder ? undefined : accessoryStock} onProduct={(p) => { if (designs[p.id] && !isStockOrder) stockNow(p.id).catch((e) => console.warn("Stock not read:", e.message)); }}
          onAdd={addAccessory} onClose={() => setAccessoryFor(null)} />
      )}

      {/* ---------- edit a product already in the order ---------- */}
      {orderItems.filter((it) => expandedRowIds[it._id]).slice(0, 1).map((item) => {
        const opts = getProductOptions(item.product_id);
        const kids = item.isKids || false;
        const mens = isCustomMensProduct(item);
        const asIs = !!item.custom_piece_id; // a custom piece from stock is sold as it is
        const onePiece = asIs || !!item.stock_piece_code || !!item.sync_enabled; // an existing garment: size and quantity were checked when it was added
        const fixed = onePiece || item.fulfilment === "ready";
        const readyMax = !onePiece && item.fulfilment === "ready" && designs[item.design_id]
          ? Math.max(1, readyCount(designs[item.design_id], choiceOfLine(item)) - readyInOrder(item.variation_id, item.size, item._id)) : Infinity;
        // Release 59: where this ready piece is taken from, and how many are there.
        const linePlaces = readyMax < Infinity && item.stock_place ? placesAt(item.product_id, item.variation_id, item.size, readyMax, item._id) : [];
        const placeMax = Math.min(readyMax, linePlaces.find((p) => p.id === item.stock_place?.id)?.qty ?? Infinity);
        const activeName = expandedItemCategories[item._id] || "Kurta/Choga/Kaftan";
        const key = getCategoryKeyFromDisplayName(activeName) || activeName;
        const keys = new Set(["Height"]);
        if (item.top && CATEGORY_KEY_MAP[item.top]) keys.add(CATEGORY_KEY_MAP[item.top]);
        if (item.bottom && CATEGORY_KEY_MAP[item.bottom]) keys.add(CATEGORY_KEY_MAP[item.bottom]);
        const names = keys.size > 1 ? Array.from(keys).map((k) => CATEGORY_DISPLAY_NAMES[k]) : ALL_MEASUREMENT_CATEGORIES;
        const set = (patch) => updateItem(item._id, patch);
        const accessory = !!item.accessory_type;
        const lineDesign = isDesignLine(item) ? designs[item.design_id] || null : null;
        const close = () => toggleExpand(item._id);
        return (
          <div className="of-veil" key={item._id} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
            <div className="of-drawer" role="dialog" aria-modal="true" aria-label={`Edit ${item.product_name}`}>
              <div className="of-drawer-head">
                <div><h2>{item.product_name}</h2><small>₹{formatIndianNumber(item.price ?? 0)} each</small></div>
                <button type="button" className="of-btn is-primary" onClick={close}>Done</button>
              </div>
              <div className="of-drawer-body">
                {canSeeStock(item) && <button type="button" className="of-btn of-see-stock" disabled={stockBusy} onClick={() => openStock(item.design_id, item._id)}>See pieces in stock</button>}
                {item.stock_place && <div className="of-places">{linePlaces.length > 0
                  ? <PlacePicker places={linePlaces} value={item.stock_place} label="Take it from" onPick={(p) => set({ stock_place: placeField(p), quantity: Math.min(item.quantity || 1, p.qty) })} />
                  : <LinePlace item={item} />}</div>}
                {isDesignLine(item) && (asIs || !accessory) && (asIs
                  ? <div className="of-note is-custom">Custom piece {item.custom_piece_code}: sold as it is. {item.customised}</div>
                  : <DesignLineEditor design={designs[item.design_id]} item={item} onChange={(patch) => onDesignLineChange(item, patch)} hideColour />)}

                {accessory && lineDesign && (
                  <div className="of-grid of-stack">
                    <Field label="Colour">
                      <SearchableSelect options={designColourOptions(lineDesign, colors)} value={item.design_colour || ""} onChange={(n) => { if (n) onDesignLineChange(item, { design_colour: n }); }} placeholder="Choose colour" disabled={fixed} />
                    </Field>
                    {accessoryStyles(lineDesign).length > 0 && (
                      <Field label="Style">
                        <SearchableSelect options={accessoryStyles(lineDesign)} value={styleOf(item)} disabled={fixed} placeholder="Choose style"
                          onChange={(v) => { const s = accessoryStyles(lineDesign).find((x) => x.value === v); if (s) onDesignLineChange(item, { fabric: s.fabric, top: s.top }); }} />
                      </Field>
                    )}
                  </div>
                )}
                {!accessory && <div className="of-grid is-pairs">
                  <Field label="Top">
                    {mens
                      ? <input type="text" className="of-input" value={item.top || ""} onChange={(e) => set({ top: e.target.value })} placeholder="Top" />
                      : <SearchableSelect options={toOptions(opts.tops)} value={item.top || ""} onChange={(v) => set({ top: v })} placeholder="Choose top" disabled={fixed} />}
                  </Field>
                  <Field label="Top colour">
                    {/* A design's top colour is its colour: the name, the other colours and the price follow it. */}
                    {isDesignLine(item) && designs[item.design_id]
                      ? <SearchableSelect options={designColourOptions(designs[item.design_id], colors)} value={item.design_colour || item.top_color?.name || ""} onChange={(n) => { if (n) onDesignLineChange(item, { design_colour: n }); }} placeholder="Choose colour" disabled={asIs} />
                      : <SearchableSelect options={toColorOptions(colors)} value={item.top_color?.name || ""} onChange={(n) => set({ top_color: colourNamed(n) })} placeholder="Choose colour" disabled={asIs || !item.top} />}
                  </Field>
                  <Field label="Bottom">
                    {mens
                      ? <input type="text" className="of-input" value={item.bottom || ""} onChange={(e) => set({ bottom: e.target.value })} placeholder="Bottom" />
                      : <SearchableSelect options={toOptions(opts.bottoms)} value={item.bottom || ""} onChange={(v) => set({ bottom: v })} placeholder="Choose bottom" disabled={fixed} />}
                  </Field>
                  <Field label="Bottom colour">
                    <SearchableSelect options={toColorOptions(colors)} value={item.bottom_color?.name || ""} onChange={(n) => set({ bottom_color: colourNamed(n) })} placeholder="Choose colour" disabled={asIs || !item.bottom} />
                  </Field>
                </div>}

                {!(accessory && opts.sizes.length <= 1) && <><h3>Size</h3>
                <SizeChips sizes={kids ? KIDS_SIZE_OPTIONS : opts.sizes} value={item.size} disabled={onePiece} onPick={(s) => selectSizeForItem(item, s)}
                  customLabel={CUSTOM_SIZE} onCustom={item.sync_enabled || accessory ? null : () => selectCustomSizeForItem(item)} /></>}

                {onePiece && !asIs && <p className="of-muted of-drawer-hint">This piece is already made. To change its size or quantity, remove it and add it again.</p>}

                {!asIs && !accessory && (
                  <>
                    <h3>Extras</h3>
                    <ExtrasPicker all={extrasOnOffer({ product: products.find((p) => p.id === item.product_id), design: lineDesign, all: globalExtras, choice: lineDesign ? choiceOfLine(item) : {} })} value={item.extras || []} onChange={(extras) => set(lineDesign ? { extras, design_extra: "" } : { extras })}
                      needed={lineDesign ? extraStillNeeded(lineDesign, choiceOfLine(item), item.extras) : ""}
                      colours={colors} defaultColour={item.top_color?.name ? item.top_color : item.bottom_color} />
                  </>
                )}

                {!asIs && (
                  <>
                    <h3>Customisation</h3>
                    <ExtraWork rows={item.additionals || []} onChange={(rows) => set({ additionals: rows })} addLabel="Add customisation" />

                    {!accessory && <><h3>Measurements (inches)</h3>
                    <MeasureTabs names={names} isActive={(n) => n === activeName || getCategoryKeyFromDisplayName(n) === key} onPick={(n) => setExpandedItemCategories((prev) => ({ ...prev, [item._id]: n }))} />
                    <MeasureGrid fields={(kids ? KIDS_MEASUREMENT_FIELDS : measurementFields)[key] || []} chart={(kids ? KIDS_SIZE_CHART : SIZE_CHART_US)[item.size] || {}}
                      values={item.measurements?.[key]} onChange={(field, v) => updateItemMeasurement(item._id, key, field, v)} /></>}
                  </>
                )}

                <h3>Quantity and delivery</h3>
                <div className="of-grid is-pairs">
                  <Field label="Quantity">
                    <Qty value={item.quantity || 1} plusDisabled={onePiece || (item.quantity || 1) >= placeMax} note={placeMax < Infinity ? `${placeMax} ${placeMax < readyMax ? "at this location" : "in stock"}` : ""}
                      onMinus={() => set({ quantity: Math.max(1, (item.quantity || 1) - 1) })} onPlus={() => set({ quantity: (item.quantity || 1) + 1 })} />
                  </Field>
                  {!isCommsOrder && (
                    <Field label="Delivery date" required>
                      <input type="date" className="of-input" value={item.delivery_date || ""} min={dateIn(0)} onChange={(e) => set({ delivery_date: e.target.value })} />
                    </Field>
                  )}
                  <Field label="Deliver to">
                    <SearchableSelect options={DELIVERY_OPTIONS} value={storeNameOf(item.mode_of_delivery || modeOfDelivery)} onChange={(v) => set({ mode_of_delivery: v })} placeholder="Choose" className="is-fixed" />
                  </Field>
                  <Field label="Notes" wide>
                    <textarea className="of-input" rows={2} placeholder="Notes for this product" value={item.notes || ""} onChange={(e) => set({ notes: e.target.value })} />
                  </Field>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {/*Urgent reason modal ------------------------------------- */}
      {showUrgentModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <h3>Urgent Order</h3>

            <label>Reason for Urgent</label>
            <div>
              <SearchableSelect
                options={[
                  { label: "Client Escalation", value: "Client Escalation" },
                  { label: "VIP Order", value: "VIP Order" },
                  { label: "Celebrity Order", value: "Celebrity Order" },
                  { label: "Others", value: "Others" },
                ]}
                value={urgentReason}
                onChange={(val) => {
                  setUrgentReason(val);
                  if (val !== "Others") {
                    setOtherUrgentReason(""); // Clear other reason if not 'Others'
                  }
                }}
                placeholder="Select Urgent Reason"
              />
            </div>

            {urgentReason === "Others" && (
              <textarea
                className="of-input"
                placeholder="Specify other reason..."
                value={otherUrgentReason}
                onChange={(e) => setOtherUrgentReason(e.target.value)}
                rows={2}
                style={{ marginTop: 12 }}
              />
            )}

            <div className="modal-actions">
              <button
                className="cancel-btn"
                onClick={() => {
                  setShowUrgentModal(false);
                  setOrderFlag("Normal"); // Revert order flag if cancelled
                  setUrgentReason("");
                  setOtherUrgentReason("");
                }}
              >
                Cancel
              </button>

              <button
                className="confirm-btn"
                onClick={() => {
                  const finalReason =
                    urgentReason === "Others"
                      ? otherUrgentReason
                      : urgentReason;
                  if (!finalReason.trim()) {
                    showPopup({
                      title: "Reason Required",
                      message: "Please select or enter a reason for urgent order.",
                      type: "warning",
                    });
                    return;
                  }
                  setOrderFlag("Urgent");
                  setShowUrgentModal(false);
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {stockPopup && designs[stockPopup.productId] && (() => {
        const line = stockPopup.lineId ? orderItems.find((it) => it._id === stockPopup.lineId) : null;
        if (stockPopup.lineId ? !line : stockPopup.productId !== selectedProduct?.id) return null;
        const d = designs[stockPopup.productId];
        const losesWork = line && (line.extras?.length > 0 || line.additionals?.length > 0);
        return (
          <DesignStockPopup
            design={d}
            stock={stockPopup.stock}
            pieces={stockPopup.pieces}
            busy={stockBusy}
            advanceCustom={advancePctFor(d.product, catalogueSettings, false)}
            placesOf={(g, size, qty) => placesAt(stockPopup.productId, g.variation.id, size, qty, stockPopup.lineId)}
            placeOfPiece={placeOfPiece}
            note={losesWork ? "Choosing a custom piece removes the extras and customisation on this product." : ""}
            onPickStandard={(g, size, place) => (line ? lineToStandard(line, g, size, place) : pickStandardStock(g, size, place))}
            onPickCustom={(piece) => (line ? lineToCustomPiece(line, piece) : pickCustomPiece(piece))}
            onMakeToOrder={() => {
              if (line) { lineToMadeToOrder(line); return; }
              dropCustomPiece(); setStockPopup(null); setDesignReady(false);
            }}
            onClose={() => setStockPopup(null)}
          />
        );
      })()}
    </div>
  );
}
