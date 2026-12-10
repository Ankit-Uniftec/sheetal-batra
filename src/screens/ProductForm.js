import React, { useEffect, useMemo, useRef, useState } from "react";
import { getItemCategory, KIDS_SIZE_OPTIONS, isCustomMensProduct } from "../utils/itemCategory";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { supabase } from "../lib/supabaseClient";
import "./Screen4.css";
import "./productFormLayout.css";
import Logo from "../images/logo.png";
import formatIndianNumber from "../utils/formatIndianNumber";
import formatDate from "../utils/formatDate";
import { normalizeStore, isProductVisibleForStore } from "../utils/storeCategory";
import { fetchAllRows } from "../utils/fetchAllRows";
import { restoreAssociateSession } from "../utils/restoreAssociateSession";
import { usePopup } from "../components/Popup"; // Import Popup component
import ExtrasPopup from "../components/ExtrasPopup";
import { fetchShopifyInventory } from "../utils/shopifyInventory";
import { isOrderMode } from "../utils/orderMode";
import { STOCK_HEAD_OPTIONS, isValidStockHeadDesignation } from "../utils/stockProductionHead";
import { chartValueSet, measurementsForSize } from "../utils/b2bSizeChart";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import useStockHoldKeepAlive from "../hooks/useStockHoldKeepAlive";
import { holdStockPiece, releaseStockPiece } from "../utils/shopifyInventory";
import { scanProblem, writeHeldCodes, isCustomPieceCode } from "../utils/stockPieces";
import { canonicalSize } from "./StockRoom/stockRoomModel";
import CameraScanner, { prefersCamera } from "../components/CameraScanner";
import { GARMENT_GROUP, GROUP_DISPLAY_NAMES, ALL_GROUP_DISPLAY_NAMES, MEASUREMENT_FIELDS, CLIENT_TOPS, CLIENT_BOTTOMS, mergeOptions } from "../utils/measurementChart";
import { DELIVERY_CHOICES, storeByName } from "../utils/stores";
import { DesignSummary, DesignLineEditor, designColourOptions, designDupattaOptions } from "../components/DesignPicker";
import DesignStockPopup from "../components/DesignStockPopup";
import { loadDesignStockNow, findCustomPieceByCode } from "../utils/catalogue/designData";
import { advancePctFor } from "../utils/catalogue/designPrice";
import {
  customPieceLineFields, holdCustomPiece, releaseCustomPiece, readCustomHolds, writeCustomHolds, pieceChoiceText, measurementsText,
} from "../utils/catalogue/customPieces";
import { loadSellableDesigns } from "../utils/catalogue/designData";
import { readExchangeContext, clearExchangeContext } from "../utils/exchange";
import { loadCatalogueSettings } from "../utils/catalogue/catalogueSettings";
import { designLineFields, isDesignLine, repriceDesignLine, readyCount, designColour, designChoiceLists, defaultDesignColour } from "../utils/catalogue/designOrderLine";
import { hasDupatta } from "../utils/catalogue/designPrice";
import { NO_DUPATTA } from "../utils/catalogue/designModel";

/**
 * Generic Searchable Select (no external libs)
 * - Keyboard: ↑/↓ to move, Enter to select, Esc to close
 * - Click outside closes menu
 * - Works with arrays of primitives or {label, value}
 */
// Release 40: add design products not already in the list (by id), sorted by name.
const withDesignProducts = (list, extra) => {
  const ids = new Set(list.map((p) => String(p.id)));
  const add = (extra || []).filter((p) => !ids.has(String(p.id)));
  if (!add.length) return list;
  return [...list, ...add].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
};

export function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = "Select…",
  disabled = false,
  className = "",
}) {
  const normalized = useMemo(() => {
    return (options || []).map((o) =>
      typeof o === "object" && o !== null && "label" in o && "value" in o
        ? o
        : { label: String(o), value: o }
    );
  }, [options]);

  const current = useMemo(
    () => normalized.find((o) => String(o.value) === String(value)) || null,
    [normalized, value]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [focusIdx, setFocusIdx] = useState(-1);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return normalized;
    return normalized.filter((o) => o.label.toLowerCase().includes(q));
  }, [normalized, query]);

  useEffect(() => {
    // Sync query from selected value ONLY when dropdown is closed
    if (!open) {
      if (!value) {
        setQuery("");
      } else if (current) {
        setQuery(current.label);
      }
    }
  }, [value, current, open]);


  useEffect(() => {
    const onDoc = (e) => {
      if (!rootRef.current) return;
      if (!rootRef.current.contains(e.target)) {
        setOpen(false);
        setFocusIdx(-1);
        // When closing by clicking outside, if a value is selected, ensure query reflects its label
        if (current) {
          setQuery(current.label);
        }
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [current]);

  useEffect(() => {
    if (!open || !listRef.current || focusIdx < 0) return;
    const el = listRef.current.querySelector(`[data-idx="${focusIdx}"]`);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: "nearest" });
  }, [focusIdx, open]);

  const handleSelect = (opt) => {
    onChange(opt?.value ?? "");
    setOpen(false);
    setQuery(opt?.label ?? ""); // Set query to the selected label
    setFocusIdx(-1);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e) => {
    if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
      setOpen(true);
      setFocusIdx(0);
      // If opening with keyboard and a value is selected, clear query for new search
      if (current) {
        setQuery("");
      }
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusIdx((i) => Math.min((filtered.length || 1) - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = filtered[focusIdx];
      if (opt) handleSelect(opt);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setFocusIdx(-1);
      // When closing with Escape, if a value is selected, ensure query reflects its label
      if (current) {
        setQuery(current.label);
      }
    }
  };

  const clear = (e) => {
    e.stopPropagation();
    onChange("");
    setQuery(""); // Clear the query when clearing the selection
    inputRef.current?.focus();
  };

  return (
    <div
      ref={rootRef}
      className={`ss-root ${disabled ? "ss-disabled" : ""} ${className}`}
    >
      <div
        className={`ss-control ${open ? "ss-open" : ""}`}
        onMouseDown={(e) => {
          e.preventDefault();     // ⛔ stops blur
          e.stopPropagation();    // ⛔ stops document close

          if (disabled) return;

          setOpen(true);
          setFocusIdx(-1);

          requestAnimationFrame(() => inputRef.current?.focus());
        }}
      >

        <input
          ref={inputRef}
          className="ss-input"
          placeholder={placeholder}
          value={query} /* Always bind to query for typing */
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
            setFocusIdx(0);
          }}
          onFocus={() => {
            // When input is focused, if a value is selected, clear query for new search
            if (current && query === current.label) {
              setQuery("");
            }
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          disabled={disabled}
        />
        {current && (
          <button className="ss-clear" title="Clear" onClick={clear}>
            ×
          </button>
        )}
        {/* <span className="ss-caret">▾</span> */}
      </div>

      {open && (
        <div className="ss-menu" role="listbox">
          {filtered.length === 0 ? (
            <div className="ss-empty">No matches</div>
          ) : (
            <ul ref={listRef} className="ss-list">
              {filtered.map((opt, idx) => {
                const selected = String(opt.value) === String(value);
                const focused = idx === focusIdx;
                return (
                  <li
                    key={String(opt.value)}
                    data-idx={idx}
                    className={`ss-option ${selected ? "is-selected" : ""} ${focused ? "is-focused" : ""
                      }`}
                    onMouseEnter={() => setFocusIdx(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelect(opt)}
                    role="option"
                    aria-selected={selected}
                  >
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      {opt.hex && (
                        <div
                          style={{
                            width: "14px",
                            height: "14px",
                            borderRadius: "50%",
                            backgroundColor: opt.hex,
                            border: "1px solid #ccc",
                          }}
                        />
                      )}
                      {opt.label}
                      {opt.badge && <span className="pf-opt-badge">{opt.badge}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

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

// Set of every numeric value that appears anywhere in the adult size chart —
// used to recognise (and clear) chart-derived measurement values when the user
// switches to Custom, while preserving values they typed themselves.
const SIZE_CHART_VALUE_SET = (() => {
  const set = new Set();
  Object.values(SIZE_CHART_US).forEach((d) =>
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

  // Draft order states
  const [saveDraftLoading, setSaveDraftLoading] = useState(false);
  const [currentDraftId, setCurrentDraftId] = useState(null);

  useEffect(() => {
    const saved = sessionStorage.getItem("screen4FormData");
    // console.log("Saved data:", saved);
    if (saved) {
      // console.log("Parsed:", JSON.parse(saved));
    }
  }, []);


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
  const allTopOptions = useMemo(() => mergeOptions(products.flatMap((p) => [...(p.top_options || []), p.default_top]), CLIENT_TOPS), [products]);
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
  const [selectedExtraColor, setSelectedExtraColor] = useState({
    name: "",
    hex: "",
  }); // Temporary state for extra color selection
  const [selectedTop, setSelectedTop] = useState("");
  const [selectedBottom, setSelectedBottom] = useState("");
  const [selectedExtra, setSelectedExtra] = useState(""); // Temporary state for extra selection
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
  const [designs, setDesigns] = useState({});
  const [catalogueSettings, setCatalogueSettings] = useState(null);
  const [designChoice, setDesignChoice] = useState({ productId: null, colour: "", fabric: "", dupatta: "", extra: "" });
  const [designReady, setDesignReady] = useState(false);
  // Release 40 (plan 14.4): what the picked design has in stock right now, and
  // the custom piece chosen from it (held for this order; sold as-is).
  const [stockPopup, setStockPopup] = useState(null); // { productId, stock, pieces }
  // Release 40: a scanned label chooses the stock itself (no popup):
  // { productId, variationId, size } for a design piece, { productId, piece } for a custom piece.
  const pendingStockScanRef = useRef(null);
  const [customPiece, setCustomPiece] = useState(null);
  const [stockBusy, setStockBusy] = useState(false);
  const [stockLocations, setStockLocations] = useState([]);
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
  const [showAdditionals, setShowAdditionals] = useState(true);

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
  // Custom Men's Product (no men's catalogue yet): price typed per order.
  const [customMensPrice, setCustomMensPrice] = useState("");
  const isCustomMens = isCustomMensProduct(selectedProduct);
  const [isGiftingOrder, setIsGiftingOrder] = useState(false); // Gifting order toggle
  // Custom Piece mode — independent of Gifting (a customer can gift a custom piece).
  // When ON, the product list filters to `is_custom_piece = true`, Women/Kids
  // is forced/disabled, and the item is flagged with is_custom_piece on save.
  const [isCustomPieceMode, setIsCustomPieceMode] = useState(false);

  // URGENT POPUP
  const [showUrgentModal, setShowUrgentModal] = useState(false);
  const [urgentReason, setUrgentReason] = useState(""); // Selected reason from dropdown
  const [otherUrgentReason, setOtherUrgentReason] = useState(""); // Input for 'Others' option

  // EXTRAS POPUP
  const [showExtrasModal, setShowExtrasModal] = useState(false); // For new product extras popup
  const [editExtrasModalItemId, setEditExtrasModalItemId] = useState(null); // For edit mode - which item's extras popup
  const [editExtraSelected, setEditExtraSelected] = useState("");
  const [editExtraSelectedColor, setEditExtraSelectedColor] = useState({ name: "", hex: "" });
  // Track active measurement category per expanded item
  const [expandedItemCategories, setExpandedItemCategories] = useState({}); // {[_id]: "Kurta/Choga/Kaftan"}

  // Flag to track if data was restored from sessionStorage
  // const [isRestored, setIsRestored] = useState(false);
  const isRestoredRef = useRef(false);
  // The product whose defaults (dupatta) were last applied. The defaults effect
  // also re-runs when colours / extras / saved measurements finish loading; it
  // must not reset the SA's choices for the SAME product (e.g. after Back).
  const defaultsForProductRef = useRef(null);

  // ==================== RELEASE 35: SCAN A PIECE LABEL ====================
  // Scanning a label (NAS-RED-ST-L-001) picks the product and fills size and
  // colour. An LXRTS / custom piece is HELD for this SA (no one else can sell
  // it; LXRTS also comes off Shopify) until the order is placed or the line is
  // removed; a made-to-order sample only fills the form.
  useStockHoldKeepAlive();
  const [scannedPiece, setScannedPiece] = useState(null); // { code, productId, size, colour, kind, stockHeld, heldUntil }
  const [scanBusy, setScanBusy] = useState(false);
  const [scanBoxOpen, setScanBoxOpen] = useState(false);
  const [scanText, setScanText] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  // Stable for the camera (a new function each render would restart it).
  const pieceScanRef = useRef(null);
  const onCameraCode = useRef((code) => { setCameraOn(false); pieceScanRef.current?.(code); }).current;
  const [variantsReadyFor, setVariantsReadyFor] = useState(null);
  const pendingScanRef = useRef(null);

  // tiny id helper so list keys are stable
  const makeId = () => `${Date.now()}_${Math.random().toString(16).slice(2)}`;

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

  const updateItem = (id, patch) =>
    setOrderItems((prev) =>
      prev.map((it) => {
        if (it._id !== id) return it;
        const updated = { ...it, ...patch };
        // A design line: name, price, advance and Standard/Custom follow the
        // new choice (catalogue step 4). Old lines keep the code below.
        if (isDesignLine(updated)) {
          const repriced = repriceDesignLine(updated, designs[updated.design_id], catalogueSettings, kidsPctFor, sizeChartRow);
          repriced.order_type = getItemOrderType(repriced);
          return repriced;
        }
        // Recalculate order_type after update
        updated.order_type = getItemOrderType(updated);
        updated.payment_order_type = getItemPaymentOrderType(updated);

        // Recalculate price when additionals change
        if (patch.additionals !== undefined) {
          const product = products.find((p) => p.id === updated.product_id);
          if (product) {
            let basePrice = isPrivateSA ? 0
              : isCustomMensProduct(updated) ? Number(updated.custom_price || 0)
              : Number(product.base_price || 0);

            // Kids discount
            if (updated.isKids && updated.size && KIDS_DISCOUNT_PERCENT[updated.size]) {
              basePrice = basePrice - (basePrice * KIDS_DISCOUNT_PERCENT[updated.size] / 100);
            }

            // Add additionals
            (updated.additionals || []).forEach((add) => {
              if (add.name && add.name.trim() !== "") {
                basePrice += Number(add.price || 0);
              }
            });

            updated.price = Math.round(basePrice);
          }
        }

        return updated;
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

  // CHANGE #3: Add prompt when adding extra without color
  const handleAddExtra = () => {
    if (!selectedExtra) return;

    // Check if color is selected
    if (!selectedExtraColor.name) {
      showPopup({
        title: "Color Required",
        message: "Please select a color for the extra before adding.",
        type: "warning",
      });
      return;
    }

    const extraDetails = globalExtras.find((e) => e.name === selectedExtra);
    setSelectedExtrasWithColors((prev) => [
      ...prev,
      {
        name: selectedExtra,
        color: selectedExtraColor,
        price: extraDetails?.price || 0,
      },
    ]);
    setSelectedExtra("");
    setSelectedExtraColor({ name: "", hex: "" });
  };

  const handleRemoveExtra = (index) => {
    setSelectedExtrasWithColors((prev) => prev.filter((_, i) => i !== index));
  };
  // Add extra to a specific item in edit mode
  const handleAddExtraToItem = (itemId, extraName, extraColor) => {
    if (!extraName) return;

    // Check if color is selected
    // if (!extraColor || !extraColor.name) {
    //   showPopup({
    //     title: "Color Required",
    //     message: "Please select a color for the extra before adding.",
    //     type: "warning",
    //   });
    //   return;
    // }

    const extraDetails = globalExtras.find((e) => e.name === extraName);
    setOrderItems((prev) =>
      prev.map((it) => {
        if (it._id !== itemId) return it;
        return {
          ...it,
          extras: [
            ...(it.extras || []),
            {
              name: extraName,
              color: extraColor,
              price: extraDetails?.price || 0,
            },
          ],
        };
      })
    );
  };

  // ==================== LOAD DRAFT DATA FROM LOCATION STATE ====================
  useEffect(() => {
    // Check if we're continuing from a draft
    if (location.state?.fromDraft && location.state?.draftData) {
      const draftData = location.state.draftData;
      const draftId = location.state.draftId;

      // Set the draft ID so we can delete it after order placement
      setCurrentDraftId(draftId);

      // Load all the form data from draft
      try {
        // Product & Colors
        if (draftData.selectedProduct) setSelectedProduct(draftData.selectedProduct);
        if (draftData.selectedColor) setSelectedColor(draftData.selectedColor);
        if (draftData.selectedTop) setSelectedTop(draftData.selectedTop);
        if (draftData.selectedBottom) setSelectedBottom(draftData.selectedBottom);
        if (draftData.selectedTopColor) setSelectedTopColor(draftData.selectedTopColor);
        if (draftData.selectedBottomColor) setSelectedBottomColor(draftData.selectedBottomColor);

        // Extras
        if (draftData.selectedExtra) setSelectedExtra(draftData.selectedExtra);
        if (draftData.selectedExtraColor) setSelectedExtraColor(draftData.selectedExtraColor);
        if (draftData.selectedExtrasWithColors) setSelectedExtrasWithColors(draftData.selectedExtrasWithColors);

        // Additionals
        if (draftData.selectedAdditionals && draftData.selectedAdditionals.length > 0) {
          setSelectedAdditionals(draftData.selectedAdditionals);
        }
        if (draftData.showAdditionals !== undefined) setShowAdditionals(draftData.showAdditionals);

        // Dupatta
        if (draftData.includesDupatta !== undefined) setIncludesDupatta(draftData.includesDupatta);
        if (draftData.selectedDupattaColor !== undefined) setSelectedDupattaColor(draftData.selectedDupattaColor);
        if (draftData.designChoice) setDesignChoice(draftData.designChoice);
        if (draftData.designReady !== undefined) setDesignReady(!!draftData.designReady);
        if (draftData.customPiece !== undefined) setCustomPiece(draftData.customPiece || null);

        // Size & Quantity
        if (draftData.selectedSize) setSelectedSize(draftData.selectedSize);
        defaultsForProductRef.current = draftData.selectedProduct?.id ?? null;
        if (draftData.quantity) setQuantity(draftData.quantity);
        if (draftData.availableSizes) setAvailableSizes(draftData.availableSizes);

        // Measurements
        if (draftData.measurements) setMeasurements(draftData.measurements);
        if (draftData.showMeasurements !== undefined) setShowMeasurements(draftData.showMeasurements);
        if (draftData.activeCategory) setActiveCategory(draftData.activeCategory);

        // Order Items & Expanded States
        if (draftData.orderItems) setOrderItems(draftData.orderItems);
        if (draftData.expandedRowIds) setExpandedRowIds(draftData.expandedRowIds);
        if (draftData.expandedItemCategories) setExpandedItemCategories(draftData.expandedItemCategories);

        // Delivery & Order Details
        if (draftData.deliveryDate) setDeliveryDate(draftData.deliveryDate);
        if (draftData.deliveryNotes) setDeliveryNotes(draftData.deliveryNotes);
        if (draftData.modeOfDelivery) setModeOfDelivery(draftData.modeOfDelivery);
        if (draftData.productionHead) setProductionHead(draftData.productionHead);
        if (draftData.orderFlag) setOrderFlag(draftData.orderFlag);
        if (draftData.comments) setComments(draftData.comments);
        if (draftData.attachments) setAttachments(draftData.attachments);

        // Kids Product
        if (draftData.isKidsProduct !== undefined) setIsKidsProduct(draftData.isKidsProduct);
        setIsMenProduct(draftData.isMenProduct === true);
        if (draftData.customMensPrice != null) setCustomMensPrice(draftData.customMensPrice);

        // Gifting Order
        if (draftData.isGiftingOrder !== undefined) setIsGiftingOrder(draftData.isGiftingOrder);

        // Urgent
        if (draftData.urgentReason) setUrgentReason(draftData.urgentReason);
        if (draftData.otherUrgentReason) setOtherUrgentReason(draftData.otherUrgentReason);

        // Product Options
        if (draftData.tops) setTops(draftData.tops);
        if (draftData.bottoms) setBottoms(draftData.bottoms);

        // Sync product states
        if (draftData.isSyncProduct !== undefined) setIsSyncProduct(draftData.isSyncProduct);
        if (draftData.productVariants) setProductVariants(draftData.productVariants);
        if (draftData.localInventory) setLocalInventory(draftData.localInventory);

        // Mark as restored so other useEffects don't override
        isRestoredRef.current = true;

        showPopup({
          title: "Draft Loaded",
          message: "Your draft order has been loaded. Continue where you left off!",
          type: "success",
        });
      } catch (e) {
        console.error("Error loading draft data:", e);
      }
    }
  }, [location.state]);

  // ==================== SESSION STORAGE RESTORE ====================
  useEffect(() => {
    const saved = sessionStorage.getItem("screen4FormData");
    if (saved) {
      try {
        isRestoredRef.current = true;
        const data = JSON.parse(saved);

        // Product & Colors
        if (data.selectedProduct) setSelectedProduct(data.selectedProduct);
        if (data.selectedColor) setSelectedColor(data.selectedColor);
        if (data.selectedTop) setSelectedTop(data.selectedTop);
        if (data.selectedBottom) setSelectedBottom(data.selectedBottom);
        if (data.selectedTopColor) setSelectedTopColor(data.selectedTopColor);
        if (data.selectedBottomColor) setSelectedBottomColor(data.selectedBottomColor);

        // Extras
        if (data.selectedExtra) setSelectedExtra(data.selectedExtra);
        if (data.selectedExtraColor) setSelectedExtraColor(data.selectedExtraColor);
        if (data.selectedExtrasWithColors) setSelectedExtrasWithColors(data.selectedExtrasWithColors);

        // Additionals - ensure at least one empty row and keep open
        if (data.selectedAdditionals && data.selectedAdditionals.length > 0) {
          setSelectedAdditionals(data.selectedAdditionals);
        }
        // Don't restore empty additionals - keep the default one empty row
        if (data.showAdditionals !== undefined) setShowAdditionals(data.showAdditionals);

        // Dupatta
        if (data.includesDupatta !== undefined) setIncludesDupatta(data.includesDupatta);
        if (data.selectedDupattaColor !== undefined) setSelectedDupattaColor(data.selectedDupattaColor);
        if (data.designChoice) setDesignChoice(data.designChoice);
        if (data.designReady !== undefined) setDesignReady(!!data.designReady);
        if (data.customPiece !== undefined) setCustomPiece(data.customPiece || null);

        // Size & Quantity
        if (data.selectedSize) setSelectedSize(data.selectedSize);
        defaultsForProductRef.current = data.selectedProduct?.id ?? null;
        if (data.quantity) setQuantity(data.quantity);
        if (data.availableSizes) setAvailableSizes(data.availableSizes);

        // Measurements
        if (data.measurements) setMeasurements(data.measurements);
        if (data.showMeasurements !== undefined) setShowMeasurements(data.showMeasurements); // ✅ ADD
        if (data.activeCategory) setActiveCategory(data.activeCategory); // ✅ ADD

        // Order Items & Expanded States
        if (data.orderItems) setOrderItems(data.orderItems);
        if (data.expandedRowIds) setExpandedRowIds(data.expandedRowIds); // ✅ ADD
        if (data.expandedItemCategories) setExpandedItemCategories(data.expandedItemCategories); // ✅ ADD

        // Delivery & Order Details
        if (data.deliveryDate) setDeliveryDate(data.deliveryDate);
        if (data.deliveryNotes) setDeliveryNotes(data.deliveryNotes); // ✅ ADD
        if (data.modeOfDelivery) setModeOfDelivery(data.modeOfDelivery);
        if (data.productionHead) setProductionHead(data.productionHead);
        if (data.orderFlag) setOrderFlag(data.orderFlag);
        if (data.comments) setComments(data.comments);
        if (data.attachments) setAttachments(data.attachments);

        // Kids Product
        if (data.isKidsProduct !== undefined) setIsKidsProduct(data.isKidsProduct);
        setIsMenProduct(data.isMenProduct === true);
        if (data.customMensPrice != null) setCustomMensPrice(data.customMensPrice);

        // Gifting Order
        if (data.isGiftingOrder !== undefined) setIsGiftingOrder(data.isGiftingOrder);

        // Urgent
        if (data.urgentReason) setUrgentReason(data.urgentReason);
        if (data.otherUrgentReason) setOtherUrgentReason(data.otherUrgentReason);

        // Product Options (dropdown data)
        if (data.tops) setTops(data.tops);
        if (data.bottoms) setBottoms(data.bottoms);

        // Sync product states
        if (data.isSyncProduct !== undefined) setIsSyncProduct(data.isSyncProduct);
        if (data.productVariants) setProductVariants(data.productVariants);
        if (data.localInventory) setLocalInventory(data.localInventory);

      } catch (e) {
        console.error("Error restoring form data:", e);
        isRestoredRef.current = false;
      }
    }
  }, []);

  // ==================== SESSION STORAGE SAVE ====================
  useEffect(() => {
    const formData = {
      selectedProduct,
      selectedColor,
      selectedTop,
      selectedBottom,
      selectedTopColor,
      selectedBottomColor,
      selectedExtra,
      selectedExtraColor,
      selectedExtrasWithColors,
      selectedAdditionals,
      showAdditionals,
      includesDupatta,
      selectedDupattaColor,
      designChoice,
      designReady,
      customPiece,
      selectedSize,
      quantity,
      measurements,
      orderItems,
      deliveryDate,
      deliveryNotes,
      modeOfDelivery,
      productionHead,
      orderFlag,
      comments,
      attachments,
      isKidsProduct,
      isMenProduct,
      customMensPrice,
      isGiftingOrder,
      urgentReason,
      otherUrgentReason,
      availableSizes,
      tops,
      bottoms,
      showMeasurements,
      activeCategory,
      expandedRowIds,
      expandedItemCategories,
      // Sync product states
      isSyncProduct,
      productVariants,
      localInventory,
    };
    sessionStorage.setItem("screen4FormData", JSON.stringify(formData));
  }, [
    selectedProduct,
    selectedColor,
    selectedTop,
    selectedBottom,
    selectedTopColor,
    selectedBottomColor,
    selectedExtra,
    selectedExtraColor,
    selectedExtrasWithColors,
    selectedAdditionals,
    showAdditionals,
    includesDupatta,
    selectedDupattaColor,
    designChoice,
    designReady,
    customPiece,
    selectedSize,
    quantity,
    measurements,
    orderItems,
    deliveryDate,
    deliveryNotes,
    modeOfDelivery,
    productionHead,
    orderFlag,
    comments,
    attachments,
    isKidsProduct,
    isMenProduct,
    customMensPrice,
    isGiftingOrder,
    urgentReason,
    otherUrgentReason,
    availableSizes,
    tops,
    bottoms,
    showMeasurements,
    activeCategory,
    expandedRowIds,
    expandedItemCategories,
    isSyncProduct,
    productVariants,
    localInventory,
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
      const { data: productsData, error } = await fetchAllRows("products_live", (q) =>
        q.select(`
        *,
        product_extra_prices (*)
      `)
      );

      if (error) {
        console.error("Error fetching products:", error);
        return;
      }

      const sorted = (productsData || [])
        .slice()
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
  useEffect(() => {
    let alive = true;
    Promise.all([loadSellableDesigns(), loadCatalogueSettings()]).then(([d, settings]) => {
      if (!alive) return;
      setDesigns(d);
      setCatalogueSettings(settings);
      const extra = Object.values(d).map((x) => x.product);
      if (extra.length) setProducts((prev) => withDesignProducts(prev, extra));
    }).catch((e) => console.warn("Designs not loaded:", e.message));
    return () => { alive = false; };
  }, []);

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
        const result = live ? { success: true, inventory: live } : { success: false };

        if (result.success && result.inventory) {
          // Use inventory from Shopify sync
          setLocalInventory(result.inventory);

          // Fetch variant prices from DB
          const { data: variants } = await supabase
            .from("product_variants")
            .select("*")
            .eq("product_id", selectedProduct.id);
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

          // Set default size if current not in list
          if (!syncSizes.includes(selectedSize) && syncSizes.length > 0) {
            setSelectedSize(syncSizes[0]);
          }
        } else {
          // Fallback to database if Shopify sync fails

          const { data: variants, error } = await supabase
            .from("product_variants")
            .select("*")
            .eq("product_id", selectedProduct.id);

          if (!error) {
            setProductVariants(variants || []);

            const inventoryMap = {};
            (variants || []).forEach((v) => {
              if (v.inventory > 0) {
                inventoryMap[v.size] = (inventoryMap[v.size] || 0) + v.inventory;
              }
            });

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

            if (!syncSizes.includes(selectedSize) && syncSizes.length > 0) {
              setSelectedSize(syncSizes[0]);
            }
          }
        }
      } catch (err) {
        console.error("Error fetching variants:", err);
      } finally {
        setSyncLoading(false);
        setVariantsReadyFor(selectedProduct.id);
      }
    };

    if (!isRestoredRef.current) {
      fetchVariants();
    }
  }, [selectedProduct]);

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
      setSelectedExtra("");
      setSelectedExtraColor({ name: "", hex: "" });
      setSelectedExtrasWithColors([]);
      setShowExtrasModal(false);
      setSelectedAdditionals([{ name: "", price: "" }]);
      setShowAdditionals(true);
      setQuantity(1);
      setMeasurements({});
      defaultsForProductRef.current = null;
      setIsSyncProduct(false);
      setProductVariants([]);
      setLocalInventory({});
      return;
    }

    // Check if sync product
    const syncEnabled = selectedProduct.sync_enabled || false;
    setIsSyncProduct(syncEnabled);

    // Auto-flip Custom Piece mode when the selected product is flagged as one.
    // This covers the case where the SA picks a custom product without first
    // toggling the Custom Piece switch (or when restoring from a draft).
    if (selectedProduct.is_custom_piece === true && !isCustomPieceMode) {
      setIsCustomPieceMode(true);
    }

    // Force Women for sync products or custom-piece products
    if ((syncEnabled || selectedProduct.is_custom_piece === true) && isKidsProduct) {
      setIsKidsProduct(false);
    }
    if (syncEnabled || selectedProduct.is_custom_piece === true) setIsMenProduct(false);
    // The Custom Men's Product is always Men.
    if (isCustomMensProduct(selectedProduct)) {
      setIsMenProduct(true);
      setIsKidsProduct(false);
    }

    // Pre-fill the dupatta toggle from the product. Staff can still override
    // before adding to the cart (e.g. a customer who declines the dupatta).
    // Only when the product itself changes: not on a re-run for the same product.
    if (defaultsForProductRef.current !== selectedProduct.id) {
      defaultsForProductRef.current = selectedProduct.id;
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

    // Only set sizes for non-sync products
    if (newAvailableSizes !== null) {
      setAvailableSizes(newAvailableSizes);

      // Only set default size if current size is not in new sizes
      // Custom is always allowed (it is never in a product's size list): keeping
      // it is what stops the custom measurements being replaced by size-chart
      // values when the SA comes Back to this page (client, 23 Nov 2026).
      setSelectedSize((currentSize) => {
        if (currentSize === CUSTOM_SIZE || newAvailableSizes.includes(currentSize)) {
          return currentSize;
        }
        return isKidsProduct
          ? KIDS_SIZE_OPTIONS[0] || ""
          : selectedProduct.available_size?.[0] || "";
      });
    }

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
      setSelectedExtra("");
      setSelectedExtraColor({ name: "", hex: "" });
    } else {
      // Only set defaults if not already set
      setSelectedTop((current) => current || defaultTop);
      setSelectedTopColor((current) =>
        current?.name ? current : (defaultTop ? defaultTopColor : { name: "", hex: "" })
      );

      setSelectedBottom((current) => current || defaultBottom);
      setSelectedBottomColor((current) =>
        current?.name ? current : (defaultBottom ? defaultBottomColor : { name: "", hex: "" })
      );

      // Auto-populate default extra only if no extras selected
      setSelectedExtrasWithColors((current) => {
        if (current.length > 0) return current;
        if (selectedProduct.default_extra) {
          const extraDetails = globalExtras.find((e) => e.name === selectedProduct.default_extra);
          if (extraDetails) {
            return [{
              name: selectedProduct.default_extra,
              color: defaultColor,
              price: extraDetails.price || 0,
            }];
          }
        }
        return [];
      });

      // Reset temporary selection states
      setSelectedExtra("");
      setSelectedExtraColor({ name: "", hex: "" });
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

  const handlePieceScan = async (rawCode) => {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code || scanBusy) return;
    if (!scanAllowed) {
      showPopup({ title: "Scan not available", message: "Piece labels can't be scanned on stock or Comms orders.", type: "warning" });
      return;
    }
    if (orderItems.some((it) => String(it.stock_piece_code || "").toUpperCase() === code) || scannedPiece?.code === code) {
      showPopup({ title: "Already scanned", message: `${code} is already in this order.`, type: "warning" });
      return;
    }
    if (isCustomPieceCode(code)) { await scanCustomPiece(code); return; }
    setScanBusy(true);
    try {
      const r = await holdStockPiece(code);
      if (!r.ok) {
        showPopup({ title: "Scan failed", message: r.error || "The label could not be checked. Try again.", type: "error" });
        return;
      }
      const problem = scanProblem({ ...r, code });
      if (problem) {
        showPopup({ ...problem, type: "warning" });
        return;
      }
      const piece = r.piece;
      let product = products.find((pr) => pr.id === piece.product_id);
      if (!product) {
        const { data } = await supabase.from("products_live").select("*, product_extra_prices (*)").eq("id", piece.product_id).maybeSingle();
        product = data;
      }
      if (!product) {
        if (r.kind !== "mto") releaseStockPiece(code).catch(() => null);
        showPopup({ title: "Product not on the order form", message: `${code} belongs to a design that is not live on the order form.`, type: "warning" });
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
      setIsCustomPieceMode(product.is_custom_piece === true);
      if (pendingStockScanRef.current && selectedProduct?.id === product.id && selectedDesign) {
        applyScanIfSameDesign(product.id);
        setScanBoxOpen(false); setCameraOn(false); setScanText("");
        return;
      }
      if (product.sync_enabled || product.is_custom_piece) { setIsKidsProduct(false); setIsMenProduct(false); }
      // Same design scanned again: a fresh object still re-runs the fill below.
      setSelectedProduct(selectedProduct?.id === product.id ? { ...product } : product);
      setScanBoxOpen(false);
      setCameraOn(false);
      setScanText("");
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

  pieceScanRef.current = handlePieceScan;
  useBarcodeScanner({ onScan: handlePieceScan, enabled: scanAllowed && !scanBusy });
  /** Release 40: a custom piece's own label (RAH-CP-M-001) picks that piece. */
  const scanCustomPiece = async (code) => {
    if (orderItems.some((it) => String(it.custom_piece_code || "").toUpperCase() === code) || customPiece?.code === code) {
      showPopup({ title: "Already scanned", message: `${code} is already in this order.`, type: "warning" });
      return;
    }
    setScanBusy(true);
    try {
      const piece = await findCustomPieceByCode(code);
      if (!piece) { showPopup({ title: "Label not recognised", message: `No piece has the code ${code}. Check the label or scan again.`, type: "warning" }); return; }
      if (piece.status === "sold") { showPopup({ title: "Already sold", message: `${code} was sold on order ${piece.sold_order_no || "—"}.`, type: "warning" }); return; }
      if (piece.status === "void") { showPopup({ title: "Label cancelled", message: `${code} was removed by the Stock Room${piece.void_reason ? ` (${piece.void_reason})` : ""}.`, type: "warning" }); return; }
      let product = products.find((pr) => pr.id === piece.product_id);
      if (!product) {
        const { data } = await supabase.from("products_live").select("*, product_extra_prices (*)").eq("id", piece.product_id).maybeSingle();
        product = data;
      }
      if (!product) { showPopup({ title: "Design not on the order form", message: `${code} belongs to a design that is not live on the order form.`, type: "warning" }); return; }
      if (scannedPiece) dropScannedPiece(scannedPiece);
      pendingStockScanRef.current = { productId: product.id, piece };
      if (selectedProduct?.id === product.id && selectedDesign) applyScanIfSameDesign(product.id);
      else setSelectedProduct(product);
      setScanBoxOpen(false);
      setCameraOn(false);
      setScanText("");
    } catch (e) {
      showPopup({ title: "Scan failed", message: e.message || "The label could not be checked. Try again.", type: "error" });
    } finally {
      setScanBusy(false);
    }
  };

  const openScanBox = () => { setScanText(""); setCameraOn(prefersCamera()); setScanBoxOpen(true); };
  const closeScanBox = () => { setCameraOn(false); setScanBoxOpen(false); };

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
  const currentDesignChoice = () => ({
    colour: designChoice.colour || selectedTopColor?.name || "",
    fabric: designChoice.fabric,
    top: selectedTop,
    bottom: selectedBottom,
    dupatta: designDupatta(),
    extra: designChoice.extra,
    size: selectedSize,
  });
  const designReadyHere = selectedDesign ? readyCount(selectedDesign, currentDesignChoice()) : 0;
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
    })
    : null);

  // A ready piece that is no longer possible (size, garments or colour changed) becomes made to order.
  useEffect(() => {
    if (designReady && !designReadyOn) setDesignReady(false);
  }, [designReady, designReadyOn]);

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
    let alive = true;
    loadDesignStockNow(pid).then(({ stock, pieces }) => {
      if (!alive) return;
      setDesigns((prev) => (prev[pid] ? { ...prev, [pid]: { ...prev[pid], stock } } : prev));
      const mine = new Set(readCustomHolds());
      const free = pieces.filter((x) => !mine.has(x.id) && !orderItems.some((it) => it.custom_piece_id === x.id));
      if (stock.length || free.length) setStockPopup({ productId: pid, stock, pieces: free });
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
    supabase.from("stock_room_location").select("id, name").then(({ data }) => setStockLocations(data || []));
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
    setSelectedSize(size);
  };
  const pickStandardStock = (group, size) => {
    applyStockChoice({ ...group.variation, colour: group.colour }, size);
    setDesignReady(true);
    setStockPopup(null);
  };
  const pickCustomPiece = async (piece) => {
    setStockBusy(true);
    try {
      const sp = JSON.parse(sessionStorage.getItem("currentSalesperson") || "{}");
      const held = await holdCustomPiece(piece.id, sp.name, piece);
      writeCustomHolds([...readCustomHolds(), piece.id]);
      setCustomPiece({ ...piece, ...held });
      applyStockChoice(piece, piece.size);
      setDesignReady(false);
      setSelectedAdditionals([{ name: "", price: "" }]);
      setSelectedExtrasWithColors([]);
      setSelectedExtra("");
      setQuantity(1);
      setStockPopup(null);
    } catch (e) {
      showPopup({ title: "Piece not available", message: e.message, type: "warning" });
    } finally {
      setStockBusy(false);
    }
  };
  const dropCustomPiece = () => {
    if (!customPiece) return;
    releaseCustomPiece(customPiece.id);
    writeCustomHolds(readCustomHolds().filter((x) => x !== customPiece.id));
    setCustomPiece(null);
  };
  /** A custom piece is sold as-is: nothing may be added or changed. */
  const customPieceProblem = () => {
    if (!activeCustomPiece) return null;
    if (selectedAdditionals.some((a) => a.name && a.name.trim())) return "A custom piece is sold as-is: remove the additional customisation.";
    if (selectedExtrasWithColors.length || selectedExtra) return "A custom piece is sold as-is: remove the extras.";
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

  /** Design fields for a new cart line (null for an old product). */
  const designFieldsForNewLine = () => {
    const dl = currentDesignLine();
    if (!dl) return null;
    if (activeCustomPiece) return { ...dl, color: findNamedColour(activeCustomPiece.colour) };
    const colour = currentDesignChoice().colour;
    return { ...dl, design_extra: designChoice.extra || null, color: designChoice.colour ? selectedColor : findNamedColour(colour) };
  };

  const handleAddProduct = async () => {
    if (!selectedProduct) {
      showPopup({
        title: "Product Required",
        message: "Please select a product before adding.",
        type: "warning",
      });
      return;
    }

    // A product whose `available_size` is empty used to add silently with
    // size:"" — the warehouse PDF then hid the Size field entirely and the
    // tailor got nothing (SAs were typing "XL size" into Notes instead).
    // Refuse the add rather than write a sizeless line item; the Custom
    // button below is always offered, so there is always a valid choice.
    if (!selectedSize) {
      showPopup({
        title: "Size Required",
        message: "Please select a size before adding this product.",
        type: "warning",
      });
      return;
    }

    // Custom Men's Product: the garment(s) and the price are typed in.
    if (isCustomMens) {
      if (!selectedTop.trim() && !selectedBottom.trim()) {
        showPopup({
          title: "Garment Required",
          message: "Please type the Top and/or Bottom for this Custom Men's Product.",
          type: "warning",
        });
        return;
      }
      if (!isPrivateSA && !(Number(customMensPrice) > 0)) {
        showPopup({
          title: "Price Required",
          message: "Please enter the price for this Custom Men's Product.",
          type: "warning",
        });
        return;
      }
    }

    // Comms inventory block check — refuse to add a product that's currently
    // reserved by Nazreen for a shoot/event. Comms-placed orders and stock
    // orders are exempt: Nazreen shouldn't be blocked by her own reservations,
    // and stock orders are internal warehouse moves.
    if (!isCommsOrder && !isStockOrder) {
      try {
        const todayIso = new Date().toISOString().slice(0, 10);
        // Product-level block (non-LXRTS or product-wide LXRTS block)
        const { data: blocks } = await supabase
          .from("comms_inventory_blocks")
          .select("end_date, purpose")
          .eq("product_id", selectedProduct.id)
          .eq("status", "active")
          .gte("end_date", todayIso)
          .limit(1);
        if (blocks && blocks.length > 0) {
          const b = blocks[0];
          showPopup({
            title: "Product Reserved",
            message: `This product is reserved by the Comms team for "${b.purpose}" until ${new Date(b.end_date).toLocaleDateString("en-GB")}. Please pick a different product or contact Nazreen.`,
            type: "warning",
            confirmText: "Ok",
          });
          return;
        }
        // Variant-level block (LXRTS — checks the specific size variant)
        if (isSyncProduct && selectedSize) {
          const { data: variants } = await supabase
            .from("product_variants")
            .select("id")
            .eq("product_id", selectedProduct.id)
            .eq("size", selectedSize)
            .limit(1);
          if (variants && variants.length > 0) {
            const { data: vBlocks } = await supabase
              .from("comms_inventory_blocks")
              .select("end_date, purpose")
              .eq("variant_id", variants[0].id)
              .eq("status", "active")
              .gte("end_date", todayIso)
              .limit(1);
            if (vBlocks && vBlocks.length > 0) {
              const b = vBlocks[0];
              showPopup({
                title: "Size Reserved",
                message: `Size ${selectedSize} of this product is reserved by Comms for "${b.purpose}" until ${new Date(b.end_date).toLocaleDateString("en-GB")}. Pick a different size or contact Nazreen.`,
                type: "warning",
                confirmText: "Ok",
              });
              return;
            }
          }
        }
      } catch (blockErr) {
        // Don't block the order on a block-check failure — log and continue.
        // Better to let the order through than to break placement because of
        // a Supabase hiccup. If a legitimate block exists, it'll be caught on
        // the next attempt.
        console.warn("Comms block check failed (non-blocking):", blockErr);
      }
    }

    // For sync products: validate inventory
    if (isSyncProduct) {
      const availableQty = localInventory[selectedSize] || 0;
      if (availableQty <= 0) {
        showPopup({
          title: "Out of Stock",
          message: `Size ${selectedSize} is out of stock.`,
          type: "warning",
        });
        return;
      }
      if (quantity > availableQty) {
        showPopup({
          title: "Insufficient Stock",
          message: `Only ${availableQty} available for size ${selectedSize}.`,
          type: "warning",
        });
        return;
      }
    }

    // Validate delivery date for this product. Comms orders capture it once on
    // CommsOrderForm (auto-stamped onto each item; field hidden here), so skip.
    if (!isCommsOrder && !deliveryDate) {
      showPopup({
        title: "Delivery Date Required",
        message: "Please select a delivery date for this product.",
        type: "warning",
      });
      return;
    }

    // Capture pending extra if selected but not added
    let finalExtras = [...selectedExtrasWithColors];
    if (selectedExtra) {
      // Check if extra has color
      if (!selectedExtraColor.name) {
        showPopup({
          title: "Color Required",
          message: "Please select a color for the extra before adding the product.",
          type: "warning",
        });
        return;
      }
      const extraDetails = globalExtras.find((e) => e.name === selectedExtra);
      finalExtras.push({
        name: selectedExtra,
        color: selectedExtraColor,
        price: extraDetails?.price || 0,
      });
    }

    // Gifting order restriction: prevent mixing Regular and Gifting items
    if (orderItems.length > 0) {
      const existingIsGifting = orderItems[0].is_gifting || false;
      if (existingIsGifting !== isGiftingOrder) {
        showPopup({
          title: "Cannot Mix Order Types",
          message: "Regular and Gifting items cannot be part of the same order. Please place them as separate orders.",
          type: "warning",
        });
        return;
      }
    }

    const scanned = scannedPieceFields();
    if (scanned.error) {
      showPopup({ title: "Scanned piece", message: scanned.error, type: "warning" });
      return;
    }

    if (customPieceProblem()) {
      showPopup({ title: "Custom piece", message: customPieceProblem(), type: "warning" });
      return;
    }

    if (designReadyOn && quantity > designReadyHere) {
      showPopup({ title: "Not enough ready pieces", message: `Only ${designReadyHere} ready piece(s) in size ${selectedSize}. Lower the quantity or choose Make to order.`, type: "warning" });
      return;
    }

    const newProduct = {
      ...scanned.fields,
      _id: makeId(),
      product_id: selectedProduct.id,
      product_name: selectedProduct.name,
      sku_id: selectedProduct.sku_id,
      ...(isCustomMens ? { custom_price: Number(customMensPrice) || 0 } : {}),
      color: selectedColor, // Now an object { name, hex }
      top: selectedTop,
      top_color: selectedTopColor, // Now an object { name, hex }
      bottom: selectedBottom,
      bottom_color: selectedBottomColor,
      // Dupatta is tracked as its own warehouse component/barcode when present.
      includes_dupatta: includesDupatta,
      dupatta_color: includesDupatta ? (selectedDupattaColor || null) : null,
      extras: finalExtras,
      additionals: selectedAdditionals.filter(a => a.name && a.name.trim() !== ""),
      size: selectedSize,
      quantity: quantity,
      price: getBasePrice(), // CHANGE #1: Use base price without extras
      // Part of the price that takes no % discount (a "with dupatta / potli"
      // design's dupatta or potli charge; client sheet, 26 Nov 2026). Per unit.
      discount_exempt: Number(selectedProduct.discount_exempt_amount) || 0,
      measurements: getRelevantMeasurements(),
      image_url: selectedProduct.image_url || selectedProduct.image || null,
      notes: comments, // Initialize notes as empty for new products
      isKids: isKidsProduct,
      category: isKidsProduct ? "Kids" : isMenProduct ? "Men" : "Women", // Store category string
      is_gifting: isGiftingOrder,
      // Custom piece flag — item-level so a mixed cart (custom + non-custom)
      // can be represented honestly. Driven by the form's toggle, falls back
      // to the product's flag (in case the toggle is off but the product
      // somehow has is_custom_piece=true on it).
      is_custom_piece: isCustomPieceMode || selectedProduct.is_custom_piece === true,
      order_type: getOrderType(),
      payment_order_type: getPaymentOrderType(),
      delivery_date: deliveryDate, // Add delivery date per product
      mode_of_delivery: modeOfDelivery, // Add delivery location per product
      // Sync product metadata
      sync_enabled: isSyncProduct,
      shopify_product_id: selectedProduct.shopify_product_id || null,
      // New-style design: built name, rule price, design fields (catalogue step 4).
      ...(designFieldsForNewLine() || {}),
    };

    setOrderItems((prev) => [...prev, newProduct]);
    if (scanned.fields.stock_piece_code) setScannedPiece(null); // the line now carries the piece

    // For sync products: decrease local inventory
    if (isSyncProduct) {
      setLocalInventory((prev) => ({
        ...prev,
        [selectedSize]: Math.max(0, (prev[selectedSize] || 0) - quantity),
      }));
    }

    // Reset inputs
    setSelectedProduct(null);
    setCustomMensPrice("");
    setSelectedColor({ name: "", hex: "" }); // Reset to initial object structure
    setSelectedTop("");
    setSelectedBottom("");
    setSelectedTopColor({ name: "", hex: "" }); // Reset to initial object structure
    setSelectedBottomColor({ name: "", hex: "" }); // Reset to initial object structure
    setSelectedExtra("");
    setSelectedExtraColor({ name: "", hex: "" }); // Reset to initial object structure
    setSelectedExtrasWithColors([]);
    setSelectedAdditionals([{ name: "", price: "" }]); // ✅ RESET ADDITIONALS to one empty row
    setShowAdditionals(true);  // Keep additionals open
    setIncludesDupatta(false);
    setSelectedDupattaColor("");
    setDesignChoice({ productId: null, colour: "", fabric: "", dupatta: "", extra: "" });
    setDesignReady(false);
    setCustomPiece(null); // the line now carries it; the hold stays until the order is placed
    setSelectedSize("S");
    setQuantity(1);
    setMeasurements({});
    setDeliveryDate(""); // Reset delivery date for next product
    setComments("");
    setIsSyncProduct(false);
    setProductVariants([]);
    setLocalInventory({});
  };

  // LIVE SUMMARY CALC
  // CHANGE #4: Calculate extras count for quantity
  const getExtrasCount = (items) => {
    return items.reduce((total, item) => {
      return total + (item.extras?.length || 0);
    }, 0);
  };

  const cartQuantity = orderItems.reduce((a, b) => a + b.quantity, 0) + getExtrasCount(orderItems);
  const cartSubtotal = orderItems.reduce((a, b) => {
    // Product price * quantity
    let itemTotal = b.price * b.quantity;
    // Add extras prices
    if (b.extras && b.extras.length > 0) {
      b.extras.forEach(extra => {
        itemTotal += Number(extra.price || 0);
      });
    }
    // Add additionals prices
    // if (b.additionals && b.additionals.length > 0) {
    //   b.additionals.forEach(additional => {
    //     if (additional.name && additional.name.trim() !== "") {
    //       itemTotal += Number(additional.price || 0);
    //     }
    //   });
    // }
    return a + itemTotal;
  }, 0);

  const liveQuantity = quantity + selectedExtrasWithColors.length;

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
    selectedExtrasWithColors.forEach((extraItem) => {
      const extraRow = globalExtras.find((e) => e.name === extraItem.name);
      if (extraRow) {
        price += Number(extraRow.price || 0);
      }
    });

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

    if (hasCustomMeasurements) return "Custom";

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
  const liveSubtotalInclTax = getBasePrice() * quantity + selectedExtrasWithColors.reduce((sum, e) => sum + Number(e.price || 0), 0);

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

  // ==================== SAVE AS DRAFT ====================
  const handleSaveAsDraft = async () => {
    // Validate we have at least something to save
    if (!selectedProduct && orderItems.length === 0) {
      showPopup({
        title: "Nothing to Save",
        message: "Please add at least one product or select a product before saving as draft.",
        type: "warning",
      });
      return;
    }

    setSaveDraftLoading(true);

    try {
      // Get current salesperson info from saved session
      let salespersonName = "";
      let salespersonEmail = "";
      const savedSession = sessionStorage.getItem("associateSession");

      if (savedSession) {
        try {
          const session = JSON.parse(savedSession);
          salespersonEmail = session.user?.email || "";

          // Get salesperson name
          const { data: spData } = await supabase
            .from("salesperson")
            .select("saleperson, email")
            .eq("email", session.user?.email)
            .single();
          if (spData) {
            salespersonName = spData.saleperson;
          }
        } catch (e) {
        }
      }

      // Fallback to current user if no saved session
      if (!salespersonEmail) {
        const { data: { user: authUser } } = await supabase.auth.getUser();
        if (authUser?.email) {
          salespersonEmail = authUser.email;
        }
      }

      // Collect all form data (same as sessionStorage)
      const formData = {
        selectedProduct,
        selectedColor,
        selectedTop,
        selectedBottom,
        selectedTopColor,
        selectedBottomColor,
        selectedExtra,
        selectedExtraColor,
        selectedExtrasWithColors,
        selectedAdditionals,
        showAdditionals,
        selectedSize,
        quantity,
        measurements,
        orderItems,
        deliveryDate,
        deliveryNotes,
        modeOfDelivery,
        orderFlag,
        comments,
        attachments,
        isKidsProduct,
        isMenProduct,
        customMensPrice,
        isGiftingOrder,
        urgentReason,
        otherUrgentReason,
        availableSizes,
        tops,
        bottoms,
        showMeasurements,
        activeCategory,
        expandedRowIds,
        expandedItemCategories,
        isSyncProduct,
        productVariants,
        localInventory,
      };

      // Generate draft name from products
      const productNames = orderItems.length > 0
        ? orderItems.map(item => item.product_name).join(", ")
        : selectedProduct?.name || "Untitled Draft";

      const draftName = productNames.length > 50
        ? productNames.substring(0, 47) + "..."
        : productNames;

      // If updating existing draft
      if (currentDraftId) {
        const { error } = await supabase
          .from("draft_orders")
          .update({
            form_data: formData,
            draft_name: draftName,
            updated_at: new Date().toISOString(),
          })
          .eq("id", currentDraftId);

        if (error) throw error;

        showPopup({
          title: "Draft Updated",
          message: "Your draft order has been updated successfully!",
          type: "success",
        });
      } else {
        // Create new draft
        const { error } = await supabase
          .from("draft_orders")
          .insert({
            customer_id: user?.id,
            salesperson_email: salespersonEmail,
            salesperson_name: salespersonName,
            draft_name: draftName,
            form_data: formData,
          });

        if (error) throw error;

        showPopup({
          title: "Draft Saved",
          message: "Your order has been saved as a draft. You can continue later from the customer's profile.",
          type: "success",
        });
      }

      // Clear form data and navigate back
      sessionStorage.removeItem("screen4FormData");

      // Navigate back to dashboard after short delay
      setTimeout(() => {
        handleLogout();
      }, 1500);

    } catch (err) {
      console.error("Save draft error:", err);
      showPopup({
        title: "Save Failed",
        message: "Failed to save draft: " + err.message,
        type: "error",
      });
    } finally {
      setSaveDraftLoading(false);
    }
  };

  // SAVE ORDER
  const saveOrder = () => {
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

    // AUTO ADD LAST PRODUCT IF USER DIDN'T CLICK "ADD PRODUCT".
    // Fires whenever a product is still pending in the form — NOT just when the
    // cart is empty. Gating this on `orderItems.length === 0` silently dropped
    // the pending product from `items` on any order that already had one, while
    // the payable total (computed further down from finalItems) still counted
    // it: the customer was billed for a garment production never received a
    // barcode for.
    if (selectedProduct) {
      // Validate delivery date for this product. Comms orders capture it once
      // on CommsOrderForm (auto-stamped; field hidden here), so skip.
      if (!isCommsOrder && !deliveryDate) {
        showPopup({
          title: "Delivery Date Required",
          message: "Please select a delivery date for this product.",
          type: "warning",
        });
        return;
      }
      // Same size guard as the manual "Add Product" path — this submit-time
      // auto-add is the other way a sizeless line item reached the warehouse.
      if (!selectedSize) {
        showPopup({
          title: "Size Required",
          message: "Please select a size for this product before continuing.",
          type: "warning",
        });
        return;
      }

      if (customPieceProblem()) {
        showPopup({ title: "Custom piece", message: customPieceProblem(), type: "warning" });
        return;
      }

      // Custom Men's Product: the garment(s) and the price are typed in.
      if (isCustomMens) {
        if (!selectedTop.trim() && !selectedBottom.trim()) {
          showPopup({
            title: "Garment Required",
            message: "Please type the Top and/or Bottom for this Custom Men's Product.",
            type: "warning",
          });
          return;
        }
        if (!isPrivateSA && !(Number(customMensPrice) > 0)) {
          showPopup({
            title: "Price Required",
            message: "Please enter the price for this Custom Men's Product.",
            type: "warning",
          });
          return;
        }
      }

      // Capture pending extra if selected but not added
      let finalExtras = [...selectedExtrasWithColors];
      if (selectedExtra) {
        // Check if extra has color
        if (!selectedExtraColor.name) {
          showPopup({
            title: "Color Required",
            message: "Please select a color for the extra before continuing.",
            type: "warning",
          });
          return;
        }
        const extraDetails = globalExtras.find((e) => e.name === selectedExtra);
        finalExtras.push({
          name: selectedExtra,
          color: selectedExtraColor,
          price: extraDetails?.price || 0,
        });
      }

      // Same mixing guard the manual "Add Product" path applies. Now that this
      // block can run with a non-empty cart, a pending product could otherwise
      // slip a Gifting item into a Regular order (or vice versa) at submit time.
      if (orderItems.length > 0) {
        const existingIsGifting = orderItems[0].is_gifting || false;
        if (existingIsGifting !== isGiftingOrder) {
          showPopup({
            title: "Cannot Mix Order Types",
            message: "Regular and Gifting items cannot be part of the same order. Please place them as separate orders.",
            type: "warning",
          });
          return;
        }
      }
      const scanned = scannedPieceFields();
      if (scanned.error) {
        showPopup({ title: "Scanned piece", message: scanned.error, type: "warning" });
        return;
      }
      finalItems.push({
        ...scanned.fields,
        _id: makeId(), // Ensure a unique ID for the item
        product_id: selectedProduct.id,
        product_name: selectedProduct.name,
        sku_id: selectedProduct.sku_id,
        ...(isCustomMens ? { custom_price: Number(customMensPrice) || 0 } : {}),
        color: selectedColor,
        top: selectedTop,
        top_color: selectedTopColor,
        bottom: selectedBottom,
        bottom_color: selectedBottomColor,
        includes_dupatta: includesDupatta,
        dupatta_color: includesDupatta ? (selectedDupattaColor || null) : null,
        extras: finalExtras,
        additionals: selectedAdditionals.filter(a => a.name && a.name.trim() !== ""),
        size: selectedSize,
        quantity,
        price: getBasePrice(), // Use base price
        discount_exempt: Number(selectedProduct.discount_exempt_amount) || 0, // no % discount on this part (per unit)
        measurements: getRelevantMeasurements(),
        image_url: selectedProduct.image_url || selectedProduct.image || null,
        notes: comments, // Initialize notes as empty for auto-added products
        isKids: isKidsProduct,
        // `category` and `is_custom_piece` were missing here while the manual
        // "Add Product" path set both — an auto-added item rendered with no
        // category on the PDFs and lost its custom-piece flag.
        category: isKidsProduct ? "Kids" : isMenProduct ? "Men" : "Women",
        is_custom_piece: isCustomPieceMode || selectedProduct.is_custom_piece === true,
        is_gifting: isGiftingOrder,
        order_type: getOrderType(),
        payment_order_type: getPaymentOrderType(),
        delivery_date: deliveryDate, // Add delivery date per product
        mode_of_delivery: modeOfDelivery, // Add delivery location per product
        sync_enabled: isSyncProduct,
        shopify_product_id: selectedProduct.shopify_product_id || null,
        ...(designFieldsForNewLine() || {}),
      });
    }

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
    navigate(targetRoute, {
      state: {
        orderPayload,
        draftId: currentDraftId, // Pass draft ID to delete after order placement
      }
    });
  };

  // Exit the order flow: discard the customer order-placing session, restore
  // the associate's login session, and return to the dashboard. Shared with
  // the OTP / customer-details back buttons so every exit behaves identically.
  const handleLogout = async () => {
    await restoreAssociateSession(navigate);
  };

  const toOptions = (arr = []) =>
    arr.map((x) => ({ label: String(x), value: x }));
  const toColorOptions = (colors = []) =>
    colors.map((c) => ({
      label: c.name,
      value: c.name, // ← Returns just the name string
      hex: c.hex,
    }));
  // const toExtraOptions = (extras = []) =>
  //   extras.map((e) => ({
  //     label: `${e.name} (₹${formatIndianNumber(e.price)})`,
  //     value: { name: e.name, hex: e.hex },
  //     price: e.price, // Also store price in the option object
  //   }));
  const toExtraOptions = (extras = []) =>
    extras.map((e) => ({
      label: `${e.name} (₹${formatIndianNumber(e.price)})`,
      value: e.name,           // ✅ STRING ONLY
      price: e.price,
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

  return (
    <div className="screen4-bg pf-page">
      {/* Popup Component */}
      {PopupComponent}
      {exchangeCtx && (
        <div data-testid="exchange-banner" style={{ border: "1px solid #d5b85a", background: "#fbf6e6", borderRadius: 8, padding: "10px 12px", margin: "10px 16px" }}>
          <b>Exchange for {exchangeCtx.originalNo}</b> · {exchangeCtx.clientName}<br />
          Giving back: {exchangeCtx.itemsText} · ₹{formatIndianNumber(exchangeCtx.returnedValue)} is taken off this order.
          Choose the new product below.
        </div>
      )}
      {scanBoxOpen && (
        <div className="pf-scan-overlay" onClick={closeScanBox}>
          <form className="pf-scan-box" onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); handlePieceScan(scanText); }}>
            <h3>Scan a piece label</h3>
            {cameraOn ? (
              <CameraScanner onDetected={onCameraCode} />
            ) : (
              <button type="button" className="pf-scan-camera-btn" onClick={() => setCameraOn(true)} disabled={scanBusy}>
                {scanBusy ? "Checking\u2026" : "Scan with camera"}
              </button>
            )}
            <p>{cameraOn ? "Camera not working? Type the code under the barcode:" : "Or use the scanner gun, or type the code under the barcode:"}</p>
            <input autoFocus={!cameraOn} className="input-line" value={scanText} placeholder="e.g. NAS-RED-ST-L-001"
              onChange={(e) => setScanText(e.target.value.toUpperCase())} aria-label="Label code" />
            <div className="pf-scan-actions">
              <button type="button" onClick={closeScanBox}>Cancel</button>
              <button type="submit" className="primary" disabled={!scanText.trim() || scanBusy}>{scanBusy ? "Checking\u2026" : "Find piece"}</button>
            </div>
          </form>
        </div>
      )}

      {/* HEADER */}
      <header className="pf-header">
        <img src={Logo} alt="logo" className="pf-header-logo" onClick={handleLogout} />
        <h1 className="pf-header-title">Order Form</h1>
      </header>

      <div className="screen4-card">
        <div className="screen4-layout">
          {/*left side */}
          <div className="screen4-form">
            <h4 className="product-title">Product</h4>

            {/* Category Dropdowns Row */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>

              {/* Category Dropdown - Women/Men/Kids */}
              <div className="category-dropdown-container">
                <select
                  className="category-select"
                  value={isKidsProduct ? "kids" : isMenProduct ? "men" : "women"}
                  onChange={(e) => {
                    const v = e.target.value;
                    setIsKidsProduct(v === "kids");
                    setIsMenProduct(v === "men");
                    // Men lists only the Custom Men's Product and Women / Kids
                    // never do: drop a picked product that no longer belongs.
                    if (selectedProduct && (v === "men") !== isCustomMensProduct(selectedProduct)) {
                      setSelectedProduct(null);
                    }
                  }}
                  disabled={isSyncProduct || isCustomPieceMode}
                >
                  <option value="women">Women</option>
                  <option value="men">Men</option>
                  <option value="kids">Kids</option>
                </select>
                {isSyncProduct && <span className="sync-badge">LXRTS</span>}
                {isCustomPieceMode && !isSyncProduct && (
                  <span className="sync-badge">NON-STD SKU</span>
                )}
              </div>

              {/* Gifting Order Dropdown */}
              <div className="category-dropdown-container" style={{ marginLeft: '10px' }}>
                <select
                  className="category-select"
                  value={isGiftingOrder ? "gifting" : "regular"}
                  onChange={(e) => {
                    const newVal = e.target.value === "gifting";
                    // Prevent switching if cart already has items of the other type
                    if (orderItems.length > 0) {
                      const existingIsGifting = orderItems[0].is_gifting || false;
                      if (existingIsGifting !== newVal) {
                        showPopup({
                          title: "Cannot Mix Order Types",
                          message: "Cart already has " + (existingIsGifting ? "Gifting" : "Regular") + " items. Clear the cart first or place a separate order.",
                          type: "warning",
                        });
                        return;
                      }
                    }
                    setIsGiftingOrder(newVal);
                  }}
                >
                  <option value="regular">Regular Order</option>
                  <option value="gifting">Gifting Order</option>
                </select>
                {isGiftingOrder && <span className="sync-badge" style={{ background: '#e91e63', color: '#fff' }}>GIFT</span>}
              </div>

              {/* Custom Piece Mode toggle — independent of Gifting. When ON,
                  the product list filters to is_custom_piece=true products,
                  Women/Kids is locked to Women, and each item gets is_custom_piece. */}
              <div className="category-dropdown-container" style={{ marginLeft: '10px' }}>
                <select
                  className="category-select"
                  value={isCustomPieceMode ? "custom" : "standard"}
                  onChange={(e) => {
                    const newVal = e.target.value === "custom";
                    // Switching mode mid-cart is confusing — block it if items already added.
                    if (orderItems.length > 0) {
                      const existingIsCustom = !!orderItems[0].is_custom_piece;
                      if (existingIsCustom !== newVal) {
                        showPopup({
                          title: "Cannot Mix Modes",
                          message: "Cart already has " + (existingIsCustom ? "Non-standard SKU" : "Standard") + " items. Clear the cart first or place a separate order.",
                          type: "warning",
                        });
                        return;
                      }
                    }
                    setIsCustomPieceMode(newVal);
                    // Clear the currently selected product since the list will change
                    setSelectedProduct(null);
                  }}
                  disabled={isSyncProduct}
                >
                  <option value="standard">Standard Product</option>
                  <option value="custom">Non-standard SKU</option>
                </select>
                {isCustomPieceMode && <span className="sync-badge">NON-STD SKU</span>}
              </div>
            </div> {/* End of dropdowns row */}

            {/* Product Image - Inline for tablet/mobile */}
            {selectedProduct?.image_url && (
              <div className="screen4-image-inline">
                <img src={selectedProduct.image_url} alt={selectedProduct.name} />
              </div>
            )}

            {/* ADDED PRODUCTS INSIDE CARD */}
            {orderItems.length > 0 && (
              <div className="added-products-box added-products-top">
                {orderItems.map((item, i) => {
                  const expanded = !!expandedRowIds[item._id];
                  const itemActiveCategory = expandedItemCategories[item._id] || "Kurta/Choga/Kaftan";
                  // const itemCategoryKey = CATEGORY_KEY_MAP[itemActiveCategory];
                  const productOptions = getProductOptions(item.product_id);
                  const itemIsKids = item.isKids || false;
                  const itemSizes = itemIsKids ? KIDS_SIZE_OPTIONS : productOptions.sizes;

                  return (
                    <div className="added-product-row" key={item._id}>
                      <span className="product-info">
                        {i + 1}. {item.product_name} | {getItemCategory(item)} | Size: {item.size} | Qty: {formatIndianNumber(item.quantity)} | ₹{formatIndianNumber(item.price)} | Delivery: {item.delivery_date ? formatDate(item.delivery_date) : "Not set"}
                      </span>

                      <div className="product-buttons">
                        <button
                          className="expand"
                          onClick={() => toggleExpand(item._id)}
                          title={expanded ? "Collapse" : "Expand to edit"}
                        >
                          {expanded ? "−" : "✚"}
                        </button>
                        <button
                          className="delete"
                          onClick={() => handleDelete(item._id)}
                          title="Remove"
                        >
                          🗑
                        </button>
                      </div>

                      {/* FULL EDITABLE FORM */}
                      {expanded && (
                        <div className="expand-panel full-edit">
                          {/* New-style design: colour, fabric, dupatta (catalogue step 4) */}
                          {isDesignLine(item) && (
                            item.custom_piece_id
                              ? <div style={{ fontSize: 12, color: "#e65100" }}>Custom piece {item.custom_piece_code}: sold as-is. {item.customised}</div>
                              : <DesignLineEditor design={designs[item.design_id]} item={item} onChange={(patch) => onDesignLineChange(item, patch)} />
                          )}

                          {/* ROW 1: Top, Top Color, Bottom, Bottom Color */}
                          <div className="row">
                            <div className="field">
                              <label>Top</label>
                              {isCustomMensProduct(item) ? (
                                <input
                                  type="text"
                                  className="input-line"
                                  value={item.top || ""}
                                  onChange={(e) => updateItem(item._id, { top: e.target.value })}
                                  placeholder="Top"
                                />
                              ) : (
                              <SearchableSelect
                                options={toOptions(productOptions.tops)}
                                value={item.top || ""}
                                onChange={(val) => updateItem(item._id, { top: val })}
                                placeholder="Select Top"
                                disabled={item.fulfilment === "ready"}
                              />
                              )}
                            </div>

                            {item.top && (
                              <div className="field">
                                <label>Top Color</label>
                                <SearchableSelect
                                  options={toColorOptions(colors)}
                                  value={item.top_color?.name || ""}
                                  onChange={(colorName) => {
                                    const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                                    updateItem(item._id, { top_color: colorObj });
                                  }}
                                  placeholder="Select Top Color"
                                />
                              </div>
                            )}

                            <div className="field">
                              <label>Bottom</label>
                              {isCustomMensProduct(item) ? (
                                <input
                                  type="text"
                                  className="input-line"
                                  value={item.bottom || ""}
                                  onChange={(e) => updateItem(item._id, { bottom: e.target.value })}
                                  placeholder="Bottom"
                                />
                              ) : (
                              <SearchableSelect
                                options={toOptions(productOptions.bottoms)}
                                value={item.bottom || ""}
                                onChange={(val) => updateItem(item._id, { bottom: val })}
                                placeholder="Select Bottom"
                                disabled={item.fulfilment === "ready"}
                              />
                              )}
                            </div>

                            {item.bottom && (
                              <div className="field">
                                <label>Bottom Color</label>
                                <SearchableSelect
                                  options={toColorOptions(colors)}
                                  value={item.bottom_color?.name || ""}
                                  onChange={(colorName) => {
                                    const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                                    updateItem(item._id, { bottom_color: colorObj });
                                  }}
                                  placeholder="Select Bottom Color"
                                />
                              </div>
                            )}
                          </div>

                          {/* ROW 2: Extras Section */}
                          <div className="row">
                            <div className="field extras-field">
                              <label>Extras</label>
                              {item.extras && item.extras.length > 0 ? (
                                <div className="extras-list">
                                  {item.extras.map((extraItem, idx) => (
                                    <div key={idx} className="added-extra-item-edit">
                                      <span className="extra-name">{extraItem.name}</span>
                                      <SearchableSelect
                                        options={toColorOptions(colors)}
                                        value={extraItem.color?.name || ""}
                                        onChange={(colorName) => {
                                          const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                                          const newExtras = [...item.extras];
                                          newExtras[idx].color = colorObj;
                                          updateItem(item._id, { extras: newExtras });
                                        }}
                                        placeholder="Color"
                                      />
                                      <span className="extra-price">
                                        ₹{formatIndianNumber(extraItem.price)}
                                      </span>
                                      <button
                                        className="remove-extra-btn"
                                        onClick={() => {
                                          const newExtras = item.extras.filter((_, i) => i !== idx);
                                          updateItem(item._id, { extras: newExtras });
                                        }}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="muted">No extras added</p>
                              )}

                              {/* Add Extras button - opens popup */}
                              <button
                                className="add-extra-btn"
                                style={{
                                  background: "#d5b85a",
                                  border: "none",
                                  color: "white",
                                  borderRadius: "3px",
                                  cursor: "pointer",
                                  padding: "6px 14px",
                                  fontSize: "13px",
                                  marginTop: "8px",
                                }}
                                onClick={() => {
                                  setEditExtrasModalItemId(item._id);
                                  setEditExtraSelected("");
                                  setEditExtraSelectedColor({ name: "", hex: "" });
                                }}
                              >
                                + Add Extras
                              </button>
                            </div>
                          </div>

                          {/* ROW: Additionals Section */}
                          <div className="row">
                            <div className="field additionals-field">
                              <label>Additionals</label>
                              {item.additionals && item.additionals.length > 0 ? (
                                <div className="additionals-list">
                                  {item.additionals.map((additional, idx) => (
                                    <div key={idx} className="additional-row-edit">
                                      <input
                                        type="text"
                                        className="input-line additional-name"
                                        placeholder="Item name"
                                        value={additional.name}
                                        onChange={(e) => {
                                          const newAdditionals = [...item.additionals];
                                          newAdditionals[idx].name = e.target.value;
                                          updateItem(item._id, { additionals: newAdditionals });
                                        }}
                                      />
                                      <input
                                        type="number"
                                        className="input-line additional-price"
                                        placeholder="Price"
                                        min={0}
                                        value={additional.price}
                                        onChange={(e) => {
                                          const newAdditionals = [...item.additionals];
                                          newAdditionals[idx].price = Number(e.target.value) || 0;
                                          updateItem(item._id, { additionals: newAdditionals });
                                        }}
                                      />
                                      <button
                                        className="remove-additional-btn"
                                        onClick={() => {
                                          const newAdditionals = item.additionals.filter((_, i) => i !== idx);
                                          updateItem(item._id, { additionals: newAdditionals });
                                        }}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <p className="muted">No additionals added</p>
                              )}

                              <button
                                className="add-additional-btn"
                                onClick={() => {
                                  const newAdditionals = [...(item.additionals || []), { name: "", price: 0 }];
                                  updateItem(item._id, { additionals: newAdditionals });
                                }}
                              >
                                + Add Additional
                              </button>
                            </div>
                          </div>

                          {/* ROW 3: Size Selection */}
                          <div className="size-box edit-size-box">
                            <span className="size-label">Size:</span>
                            <div className="sizes">
                              {itemSizes.length > 0 ? (
                                <>
                                  {itemSizes.map((s, idx) => (
                                    <button
                                      key={idx}
                                      className={item.size === s ? "size-btn active" : "size-btn"}
                                      onClick={() => selectSizeForItem(item, s)}
                                    >
                                      {s}
                                    </button>
                                  ))}
                                  {/* CUSTOM — clears chart-derived measurements on
                                      this item so they can be entered manually. */}
                                  {!item.sync_enabled && (
                                    <button
                                      className={item.size === CUSTOM_SIZE ? "size-btn active" : "size-btn"}
                                      onClick={() => selectCustomSizeForItem(item)}
                                    >
                                      {CUSTOM_SIZE}
                                    </button>
                                  )}
                                </>
                              ) : item.sync_enabled ? (
                                <span style={{ opacity: 0.6 }}>No sizes available</span>
                              ) : (
                                /* No configured sizes — Custom is the only way
                                   to give the warehouse a size. See handleAddProduct. */
                                <button
                                  className={item.size === CUSTOM_SIZE ? "size-btn active" : "size-btn"}
                                  onClick={() => selectCustomSizeForItem(item)}
                                >
                                  {CUSTOM_SIZE}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* ROW 4: Custom Measurements */}
                          <div className="measure-container edit-measure-container">
                            <div className="measure-menu">
                              {(() => {
                                const categoryKeys = new Set();

                                // Always include Height
                                categoryKeys.add("Height");

                                if (item.top && CATEGORY_KEY_MAP[item.top]) {
                                  categoryKeys.add(CATEGORY_KEY_MAP[item.top]);
                                }
                                if (item.bottom && CATEGORY_KEY_MAP[item.bottom]) {
                                  categoryKeys.add(CATEGORY_KEY_MAP[item.bottom]);
                                }

                                const displayNames = categoryKeys.size > 1
                                  ? Array.from(categoryKeys).map(key => CATEGORY_DISPLAY_NAMES[key])
                                  : ALL_MEASUREMENT_CATEGORIES;

                                return displayNames.map((displayName) => {
                                  const categoryKey = getCategoryKeyFromDisplayName(displayName);
                                  const itemCategoryKey = getCategoryKeyFromDisplayName(itemActiveCategory) || itemActiveCategory;

                                  return (
                                    <div
                                      key={displayName}
                                      className={
                                        categoryKey === itemCategoryKey || displayName === itemActiveCategory
                                          ? "measure-item active break-words"
                                          : "measure-item break-words"
                                      }
                                      onClick={() =>
                                        setExpandedItemCategories((prev) => ({
                                          ...prev,
                                          [item._id]: displayName,
                                        }))
                                      }
                                    >
                                      {displayName}
                                    </div>
                                  );
                                });
                              })()}
                            </div>

                            <div className="measure-fields">
                              <h3 className="measure-title">Custom Body Measurements (in)</h3>
                              <div className="measure-grid">
                                {(() => {
                                  const itemCategoryKey = getCategoryKeyFromDisplayName(itemActiveCategory) || itemActiveCategory;
                                  const fields = itemIsKids
                                    ? KIDS_MEASUREMENT_FIELDS[itemCategoryKey] || []
                                    : measurementFields[itemCategoryKey] || [];

                                  return fields.map((field) => {
                                    const currentSizeChart = itemIsKids ? KIDS_SIZE_CHART : SIZE_CHART_US;
                                    const sizeData = currentSizeChart[item.size] || {};
                                    const autoFilledFields = ["Bust", "Waist", "Hip", "Length"];
                                    const isAutoField = autoFilledFields.includes(field);
                                    const sizeChartValue = sizeData[field];
                                    const currentValue = item.measurements?.[itemCategoryKey]?.[field];

                                    const isEdited = isAutoField &&
                                      currentValue !== undefined &&
                                      currentValue !== "" &&
                                      sizeChartValue !== undefined &&
                                      Number(currentValue) !== Number(sizeChartValue);

                                    const isAutoFilled = isAutoField && !isEdited && currentValue !== undefined && currentValue !== "";

                                    // Check if auto-populated value changed by more than 2 inches
                                    const hasLargeDeviation = isAutoField &&
                                      sizeChartValue !== undefined &&
                                      currentValue !== undefined &&
                                      currentValue !== "" &&
                                      Math.abs(Number(currentValue) - Number(sizeChartValue)) > 2;

                                    return (
                                      <div className="measure-field" key={field}>
                                        <label>{field}</label>
                                        <div className="measure-input-wrapper">
                                          <input
                                            type="number"
                                            className={`input-line ${isAutoFilled ? "auto-filled" : "manual-input"} ${hasLargeDeviation ? "large-deviation" : ""}`}
                                            value={currentValue || ""}
                                            onChange={(e) =>
                                              updateItemMeasurement(
                                                item._id,
                                                itemCategoryKey,
                                                field,
                                                e.target.value
                                              )
                                            }
                                          />
                                          {hasLargeDeviation && (
                                            <span className="deviation-warning" title={`Changed by more than 2" from size chart (${sizeChartValue}")`}>
                                              ⚠️
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  });
                                })()}
                              </div>
                            </div>
                          </div>

                          {/* ROW 5: Quantity, Price, Delivery Date */}
                          <div className="row">
                            <div className="qty-field">
                              <label>Qty</label>
                              <div className="qty-controls">
                                <button
                                  onClick={() =>
                                    updateItem(item._id, {
                                      quantity: Math.max(1, (item.quantity || 1) - 1),
                                    })
                                  }
                                >
                                  −
                                </button>
                                <span>{item.quantity || 1}</span>
                                <button
                                  onClick={() =>
                                    updateItem(item._id, {
                                      quantity: (item.quantity || 1) + 1,
                                    })
                                  }
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div className="field" style={{ maxWidth: 200 }}>
                              <label>Price (₹)</label>
                              <span className="input-line" style={{
                                display: 'flex',
                                alignItems: 'center',
                                cursor: 'not-allowed'
                              }}>
                                {formatIndianNumber(item.price ?? 0)}
                              </span>
                            </div>

                            {/* Per-item Delivery Date — hidden for comms orders,
                                which set a single delivery date on the Comms
                                order form (auto-stamped onto each item). */}
                            {!isCommsOrder && (
                            <div className="field" style={{ maxWidth: 200 }}>
                              {/* <label>Delivery Date*</label> */}
                              <input
                                type="date"
                                className="input-line"
                                value={item.delivery_date || ""}
                                min={new Date().toISOString().split("T")[0]}
                                onChange={(e) =>
                                  updateItem(item._id, {
                                    delivery_date: e.target.value,
                                  })
                                }
                              />
                            </div>
                            )}

                            <div className="field" style={{ maxWidth: 200 }}>
                              {/* <label>Delivery Location</label> */}
                              <SearchableSelect
                                options={DELIVERY_OPTIONS}
                                value={item.mode_of_delivery || modeOfDelivery || ""}
                                onChange={(val) =>
                                  updateItem(item._id, {
                                    mode_of_delivery: val,
                                  })
                                }
                                placeholder="Delivery Location"
                              />
                            </div>
                          </div>

                          {/* ROW 6: Notes */}
                          <div className="row">
                            <div className="field full-width-field">
                              {/* <label>Notes:</label> */}
                              <textarea
                                className="input-line"
                                placeholder="Add notes for this product item..."
                                value={item.notes || ""}
                                onChange={(e) =>
                                  updateItem(item._id, { notes: e.target.value })
                                }
                                rows={2}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* PRODUCT ROW */}
            <div className="row">
              {/* PRODUCT SELECT */}
              <div className="flex items-center gap-2 pt-2 min-h-10 flex-1" style={{ borderBottom: "2px solid #D5B85A", margin: 0 }}>
                <SearchableSelect
                  options={products
                    .filter((p) => isCustomPieceMode ? p.is_custom_piece === true : !p.is_custom_piece)
                    .filter((p) => isProductVisibleForStore(p, saStore))
                    .filter((p) => isMenProduct ? isCustomMensProduct(p) : !isCustomMensProduct(p))
                    .map((p) => ({
                      label: p.name,
                      value: p.id,
                      // Release 38: the new catalogue is marked while the old one is still live.
                      badge: p.new_catalogue ? "NEW" : designs[p.id] ? (designs[p.id].product.is_draft ? "DRAFT" : "DESIGN") : null,
                    }))}
                  value={selectedProduct?.id || ""}
                  onChange={(val) => {
                    const next = products.find((p) => String(p.id) === String(val)) || null;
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
                  }}
                  placeholder="Select Product"
                  className="product-select"
                />

                {/* CHANGE #1: Price Display - Show base price without extras */}
                {selectedProduct && isCustomMens && !isPrivateSA && (
                  <p className="product-price">
                    Price ₹:{" "}
                    <input
                      type="number"
                      min="1"
                      className="input-line"
                      style={{ width: 130 }}
                      placeholder="Amount"
                      value={customMensPrice}
                      onChange={(e) => setCustomMensPrice(e.target.value)}
                    />
                  </p>
                )}
                {selectedProduct && !(isCustomMens && !isPrivateSA) && (
                  <p className="product-price">
                    {selectedProduct.new_catalogue && <span className="pf-opt-badge" style={{ marginLeft: 0, marginRight: 8 }}>NEW</span>}
                    Price:{" "}
                    <strong>₹{formatIndianNumber(getBasePrice())}</strong>
                    {isSyncProduct && selectedSize && localInventory[selectedSize] !== undefined && (
                      <span className="inventory-badge">
                        {" "}| Stock: {localInventory[selectedSize]}
                      </span>
                    )}
                  </p>
                )}
                {syncLoading && <p className="sync-loading">Loading inventory...</p>}
                {scanAllowed && (
                  <button type="button" className="pf-scan-btn" onClick={openScanBox} disabled={scanBusy}
                    title="Scan a piece label with the scanner gun, or type its code">
                    {scanBusy ? "Checking…" : "Scan label"}
                  </button>
                )}
              </div>
              {scannedPiece && (
                <div className="pf-scan-chip" role="status">
                  <span>
                    Scanned <b>{scannedPiece.code}</b> {"·"} {scannedPiece.colour} {"·"} {scannedPiece.size}
                    {scannedPiece.kind === "mto"
                      ? " · made-to-order sample (nothing held)"
                      : scannedPiece.dryRun
                        ? " · test copy: not really held"
                        : ` · held for you until ${scannedPiece.heldUntil ? new Date(scannedPiece.heldUntil).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—"} (kept while this order is open)`}
                  </span>
                  <button type="button" onClick={() => dropScannedPiece()}>Remove scan</button>
                </div>
              )}

              {/* COLOR */}
              {/* <div className="field" >
                <SearchableSelect
                  options={toColorOptions(colors)}
                  value={selectedColor.name} // Display name, but onChange gets object
                  onChange={(colorObj) => setSelectedColor(colorObj)}
                  placeholder="Select Color"
                />
              </div> */}

              {/* QUANTITY */}
              <div className="qty-field">
                <label>Qty</label>
                <div className="qty-controls">
                  <button onClick={() => setQuantity((q) => Math.max(1, q - 1))}>
                    −
                  </button>
                  <span>{quantity}</span>
                  <button
                    onClick={() => setQuantity((q) => Math.min(getMaxQuantity(), q + 1))}
                    disabled={isSyncProduct && quantity >= getMaxQuantity()}
                  >
                    +
                  </button>
                </div>
                {isSyncProduct && <span className="qty-max">Max: {getMaxQuantity()}</span>}
              </div>
            </div>

            {/* NEW-STYLE DESIGN: colour, fabric, dupatta, ready or make (catalogue step 4) */}
            {selectedDesign && activeCustomPiece && (
              <div data-testid="custom-piece-banner" style={{ border: "1px solid #e65100", background: "#fff8f0", borderRadius: 8, padding: "10px 12px", margin: "10px 0" }}>
                <div style={{ fontWeight: 600 }}>
                  Custom piece {activeCustomPiece.code} · Size {activeCustomPiece.size} · ₹{Math.round(Number(activeCustomPiece.price) || 0).toLocaleString("en-IN")}
                </div>
                <div style={{ fontSize: 13 }}>{pieceChoiceText(activeCustomPiece)}</div>
                <div style={{ fontSize: 13 }}><b>Customised:</b> {activeCustomPiece.customised}</div>
                {measurementsText(activeCustomPiece.measurements) && <div style={{ fontSize: 13 }}>Measurements: {measurementsText(activeCustomPiece.measurements)}</div>}
                <div style={{ fontSize: 12, color: "#e65100", marginTop: 4 }}>
                  Held for this order. Sold as-is: Custom ({currentDesignLine()?.advance_pct}% advance, not returnable). Nothing can be changed.
                </div>
                <button type="button" className="oh-modal-btn cancel" style={{ marginTop: 6 }} onClick={dropCustomPiece}>Release this piece</button>
              </div>
            )}
            {stockPopup && selectedDesign && stockPopup.productId === selectedProduct?.id && (
              <DesignStockPopup
                design={selectedDesign}
                stock={stockPopup.stock}
                pieces={stockPopup.pieces}
                busy={stockBusy}
                advanceCustom={advancePctFor(selectedDesign.product, catalogueSettings, false)}
                locationName={(id) => stockLocations.find((l) => l.id === id)?.name || ""}
                onPickStandard={pickStandardStock}
                onPickCustom={pickCustomPiece}
                onMakeToOrder={() => { setStockPopup(null); setDesignReady(false); }}
              />
            )}

            {/* TOP / BOTTOM / EXTRA */}
            <div className="row">
              <div className="field">
                {isCustomMens ? (
                  <input
                    type="text"
                    className="input-line"
                    placeholder="Top (type, e.g. Sherwani)"
                    value={selectedTop}
                    onChange={(e) => setSelectedTop(e.target.value)}
                    onBlur={(e) => setSelectedTop(e.target.value.trim())}
                  />
                ) : (
                <SearchableSelect
                  options={toOptions(tops)}
                  value={selectedTop}
                  onChange={setSelectedTop}
                  placeholder="Select Top"
                  disabled={isSyncProduct || designReadyOn || !!activeCustomPiece}
                />
                )}
              </div>

              {selectedTop && (
                <div className="field">
                  {/* <label>Top Color</label> */}
                  <SearchableSelect
                    options={designFieldsOn ? designColourOptions(selectedDesign, colors) : toColorOptions(colors)}
                    value={selectedTopColor.name} // Display name, but onChange gets object
                    onChange={(colorName) => {
                      if (designFieldsOn) { onDesignTopColour(colorName); return; }
                      const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                      setSelectedTopColor(colorObj);
                    }}
                    placeholder="Select Top Color"
                    disabled={isSyncProduct || designReadyOn || !!activeCustomPiece}
                  />
                </div>
              )}

              <div className="field">
                {isCustomMens ? (
                  <input
                    type="text"
                    className="input-line"
                    placeholder="Bottom (type, e.g. Churidar)"
                    value={selectedBottom}
                    onChange={(e) => setSelectedBottom(e.target.value)}
                    onBlur={(e) => setSelectedBottom(e.target.value.trim())}
                  />
                ) : (
                <SearchableSelect
                  options={toOptions(bottoms)}
                  value={selectedBottom}
                  onChange={setSelectedBottom}
                  placeholder="Select Bottom"
                  disabled={isSyncProduct || designReadyOn || !!activeCustomPiece}
                />
                )}
              </div>
              {selectedBottom && (
                <div className="field">
                  {/* <label>Bottom Color</label> */}
                  <SearchableSelect
                    options={toColorOptions(colors)}
                    value={selectedBottomColor.name} // Display name, but onChange gets object
                    onChange={(colorName) => {
                      const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                      setSelectedBottomColor(colorObj);
                    }}
                    placeholder="Select Bottom Color"
                    disabled={isSyncProduct || designReadyOn || !!activeCustomPiece}
                  />
                </div>
              )}

              <div className="">
                <button
                  className="add-extra-btn"
                  style={{
                    background: "#d5b85a",
                    border: "none",
                    color: "white",
                    borderRadius: "3px",
                    cursor: "pointer",
                    padding: "8px 16px",
                    fontSize: "13px",
                  }}
                  onClick={() => setShowExtrasModal(true)}
                >
                  + Add Extras
                </button>
              </div>
            </div>

            {/* Display selected extras */}
            {selectedExtrasWithColors.map((extra, index) => (
              <div key={index} className="selected-extra-item">
                <span>
                  {extra.name} (₹{formatIndianNumber(extra.price)})
                  {extra.color?.name && ` (${extra.color.name})`}
                </span>
                <button onClick={() => handleRemoveExtra(index)}>x</button>
              </div>
            ))}


            {/* TOP / BOTTOM COLORS */}

            {/* DUPATTA — driven by the product's has_dupatta flag (no manual
                toggle). When the product includes a dupatta, it is tracked as
                its own piece and the SA picks its colour (pre-filled from the
                product's default_dupatta_color). */}
            {/* A design's dupatta (with its price) and fabric, in the normal fields. */}
            {designFieldsOn && (designChoiceLists(selectedDesign).dupattas.length > 0 || designChoiceLists(selectedDesign).fabrics.length > 1) && (
              <div className="row" data-testid="design-fields">
                {designChoiceLists(selectedDesign).dupattas.length > 0 && (
                  <div className="field" style={{ maxWidth: 300 }}>
                    <SearchableSelect
                      options={designDupattaOptions(selectedDesign, currentDesignChoice())}
                      value={designDupatta()}
                      onChange={(v) => onDesignChange({ dupatta: v || NO_DUPATTA })}
                      placeholder="Dupatta"
                      disabled={designReadyOn}
                    />
                  </div>
                )}
                {designChoiceLists(selectedDesign).fabrics.length > 1 && (
                  <div className="field" style={{ maxWidth: 300 }}>
                    <SearchableSelect
                      options={designChoiceLists(selectedDesign).fabrics}
                      value={designChoice.fabric || ""}
                      onChange={(v) => onDesignChange({ fabric: v })}
                      placeholder="Fabric"
                      disabled={designReadyOn}
                    />
                  </div>
                )}
              </div>
            )}

            {includesDupatta && (
              <div className="dupatta-box" style={{ margin: "10px 0" }}>
                <span style={{ fontSize: "14px", fontWeight: 600 }}>
                  Dupatta included — tracked as a separate piece with its own barcode
                </span>
                <div className="field" style={{ marginTop: 8 }}>
                  <SearchableSelect
                    options={toOptions(dupattaColors)}
                    value={selectedDupattaColor}
                    onChange={setSelectedDupattaColor}
                    placeholder="Select Dupatta Color"
                  />
                </div>
              </div>
            )}

            {/* SIZE */}

            <div className="size-box">
              <span className="size-label">Size:</span>

              <div className="sizes">
                {syncLoading ? (
                  <span style={{ opacity: 0.6 }}>Loading sizes...</span>
                ) : Array.isArray(availableSizes) && availableSizes.length > 0 ? (
                  <>
                    {availableSizes.map((s, i) => (
                      <button
                        key={i}
                        className={selectedSize === s ? "size-btn active" : "size-btn"}
                        disabled={!!activeCustomPiece}
                        onClick={() => {
                          setSelectedSize(s);
                          if (isSyncProduct) setQuantity(1);
                        }}
                      >
                        {s}
                        {isSyncProduct && localInventory[s] !== undefined && (
                          <span className="size-inventory">({localInventory[s]})</span>
                        )}
                      </button>
                    ))}
                    {/* CUSTOM size — no size-chart auto-fill. Selecting it clears
                        any chart-derived measurements so the user enters their
                        own. Not offered for sync (LXRTS) products, which sell
                        fixed Shopify variant sizes. */}
                    {!isSyncProduct && (
                      <button
                        className={selectedSize === CUSTOM_SIZE ? "size-btn active" : "size-btn"}
                        disabled={!!activeCustomPiece}
                        onClick={() => selectCustomSize()}
                      >
                        {CUSTOM_SIZE}
                      </button>
                    )}
                  </>
                ) : isSyncProduct ? (
                  <span style={{ opacity: 0.6 }}>No sizes in stock</span>
                ) : (
                  /* Product has no `available_size` configured. Still offer
                     Custom — otherwise there is no way to set a size at all
                     and the line item would go to the warehouse sizeless. */
                  <button
                    className={selectedSize === CUSTOM_SIZE ? "size-btn active" : "size-btn"}
                    disabled={!!activeCustomPiece}
                    onClick={() => selectCustomSize()}
                  >
                    {CUSTOM_SIZE}
                  </button>
                )}
              </div>
            </div>
            {designFieldsOn && (
              <DesignSummary
                ready={designReadyOn}
                readyHere={designReadyLock ? 0 : designReadyHere}
                line={currentDesignLine()}
                lockReason={designReadyLock || (selectedSize === CUSTOM_SIZE ? "A ready piece has a standard size" : null)}
                onReady={(r) => setDesignReady(!!r)}
              />
            )}

            {/* MEASUREMENTS */}
            <div className="measure-bar">
              <span>Custom Body Measurements </span>
              <button
                className="plus-btn"
                onClick={() => setShowMeasurements(!showMeasurements)}
              >
                {showMeasurements ? "−" : "+"}
              </button>
            </div>

            {showMeasurements && (
              <div className="measure-container">
                <div className="measure-menu">
                  {getRelevantMeasurementCategories().map((displayName) => {
                    const categoryKey = getCategoryKeyFromDisplayName(displayName);
                    return (
                      <div
                        key={displayName}
                        className={
                          getCategoryKeyFromDisplayName(activeCategory) === categoryKey ||
                            activeCategory === displayName
                            ? "measure-item active break-words"
                            : "measure-item break-words"
                        }
                        onClick={() => setActiveCategory(displayName)}
                      >
                        {displayName}
                      </div>
                    );
                  })}
                </div>

                <div className="measure-fields">
                  <div className="measure-header">
                    <h3 className="measure-title">Custom Body Measurements (in)</h3>
                    <div style={{ display: "flex", gap: "10px" }}>
                      <button
                        className="auto-populate-btn"
                        onClick={handleAutoPopulate}
                        disabled={!hasAutoPopulateData()}
                        title={hasAutoPopulateData() ? "Auto-fill from saved profile or size chart" : "No saved data available"}
                      >
                        Auto Populate
                      </button>
                      {orderItems.length > 0 && (
                        <button
                          className="auto-populate-btn"
                          style={{ background: "#1565c0" }}
                          onClick={() => {
                            const firstItem = orderItems[0];
                            if (firstItem?.measurements && Object.keys(firstItem.measurements).length > 0) {
                              setMeasurements(firstItem.measurements);
                              showPopup({
                                title: "Measurements Copied",
                                message: `Measurements copied from "${firstItem.product_name}"`,
                                type: "success",
                              });
                            } else {
                              showPopup({
                                title: "No Measurements",
                                message: "First product has no measurements to copy.",
                                type: "info",
                              });
                            }
                          }}
                          title="Copy measurements from first product"
                        >
                          Same as Before
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="measure-grid">
                    {(() => {
                      const categoryKey = getCategoryKeyFromDisplayName(activeCategory) || activeCategory;
                      const fields = isKidsProduct
                        ? KIDS_MEASUREMENT_FIELDS[categoryKey] || []
                        : measurementFields[categoryKey] || [];

                      return fields.map((field) => {
                        const currentSizeChart = isKidsProduct ? KIDS_SIZE_CHART : SIZE_CHART_US;
                        const sizeData = currentSizeChart[selectedSize] || {};
                        const autoFilledFields = ["Bust", "Waist", "Hip", "Length"];
                        const isAutoField = autoFilledFields.includes(field);
                        const sizeChartValue = sizeData[field];
                        const currentValue = measurements[categoryKey]?.[field];

                        const isEdited = isAutoField &&
                          currentValue !== undefined &&
                          currentValue !== "" &&
                          sizeChartValue !== undefined &&
                          Number(currentValue) !== Number(sizeChartValue);

                        const isAutoFilled = isAutoField && !isEdited && currentValue !== undefined && currentValue !== "";

                        // Check if auto-populated value changed by more than 2 inches
                        const hasLargeDeviation = isAutoField &&
                          sizeChartValue !== undefined &&
                          currentValue !== undefined &&
                          currentValue !== "" &&
                          Math.abs(Number(currentValue) - Number(sizeChartValue)) > 2;

                        return (
                          <div className="measure-field" key={field}>
                            <label>{field}</label>
                            <div className="measure-input-wrapper">
                              <input
                                type="number"
                                className={`input-line ${isAutoFilled ? "auto-filled" : "manual-input"} ${hasLargeDeviation ? "large-deviation" : ""}`}
                                value={currentValue || ""}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setMeasurements((prev) => ({
                                    ...prev,
                                    [categoryKey]: {
                                      ...(prev[categoryKey] || {}),
                                      [field]: val,
                                    },
                                  }));
                                }}
                              />
                              {hasLargeDeviation && (
                                <span className="deviation-warning" title={`Changed by more than 2" from size chart (${sizeChartValue}")`}>
                                  ⚠️
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>
              </div>
            )}

            {/* ADDITIONALS */}
            <>
              <div className="measure-bar">
                <span>Additional Customization</span>
                <button
                  className="plus-btn"
                  onClick={() => {
                    const opening = !showAdditionals;
                    setShowAdditionals(opening);
                    // Auto-add one empty row when expanding if list is empty
                    if (opening && selectedAdditionals.length === 0) {
                      setSelectedAdditionals([{ name: "", price: "" }]);
                    }
                  }}
                >
                  {showAdditionals ? "−" : "+"}
                </button>
              </div>

              {showAdditionals && (
                <div className="additionals-container">
                  <div className="additionals-list">
                    {selectedAdditionals.map((item, index) => (
                      <div key={index} className="additional-row">
                        <input
                          type="text"
                          className="input-line additional-name"
                          placeholder="Item name"
                          value={item.name}
                          onChange={(e) => {
                            const newAdditionals = [...selectedAdditionals];
                            newAdditionals[index].name = e.target.value;
                            setSelectedAdditionals(newAdditionals);
                          }}
                        />
                        <input
                          type="number"
                          className="input-line additional-price"
                          placeholder="Price"
                          min={0}
                          value={item.price}
                          onChange={(e) => {
                            const newAdditionals = [...selectedAdditionals];
                            newAdditionals[index].price = Number(e.target.value) || 0;
                            setSelectedAdditionals(newAdditionals);
                          }}
                        />
                        <button
                          className="remove-additional-btn"
                          onClick={() => {
                            setSelectedAdditionals((prev) =>
                              prev.filter((_, i) => i !== index)
                            );
                          }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>

                  <button
                    className="add-additional-btn"
                    onClick={() => {
                      setSelectedAdditionals((prev) => [
                        ...prev,
                        { name: "", price: "" },
                      ]);
                    }}
                  >
                    + Add More
                  </button>
                </div>
              )}
            </>

            {/* ORDER DETAILS */}
            {/* Every field carries a label and a .field-control wrapper so the
                labels, the controls and the gold underlines all line up across
                both rows, regardless of whether the control is an input, a
                SearchableSelect or the file-upload button. */}
            <div className="row form-row-3">
              {/* Delivery Date — hidden for comms orders, which capture a single
                  delivery date on the Comms order form (it's the one stored on
                  the order and is auto-applied to each item). Avoids asking the
                  SA for the same date twice. */}
              {!isCommsOrder && (
              <div className="field">
                <label>Delivery Date*</label>
                <div className="field-control">
                  <input
                    type="date"
                    className={`input-line ${deliveryDate ? "date-filled" : "date-empty"}`}
                    value={deliveryDate}
                    min={new Date().toISOString().split("T")[0]}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                  />
                </div>
              </div>
              )}

              <div className="field">
                <label>Mode of Delivery</label>
                <div className="field-control">
                  <SearchableSelect
                    options={DELIVERY_OPTIONS}
                    value={modeOfDelivery}
                    onChange={setModeOfDelivery}
                    placeholder="Mode of Delivery"
                  />
                </div>
              </div>

              {/* STOCK ONLY — assign a Production Head regardless of the channel
                  this order is raised in. Optional: left blank, the order behaves
                  exactly as before (channel decides). Picking one ADDS the order
                  to that head's dashboard without removing it from the SA's, the
                  warehouse's or the PM's. See utils/stockProductionHead.js. */}
              {isStockOrder && (
                <div className="field">
                  <label>Production Head</label>
                  <div className="field-control">
                    <SearchableSelect
                      options={STOCK_HEAD_OPTIONS.map((h) => ({
                        label: `${h.name} (${h.designation})`,
                        value: h.designation,
                      }))}
                      value={productionHead}
                      onChange={setProductionHead}
                      placeholder="Default (by channel)"
                    />
                  </div>
                </div>
              )}

              <div className="field">
                <label>Order Flag</label>
                <div className="field-control">
                  <SearchableSelect
                    options={[
                      { label: "Urgent", value: "Urgent" },
                      { label: "Normal", value: "Normal" },
                    ]}
                    value={orderFlag}
                    onChange={(val) => {
                      if (val === "Urgent") {
                        setShowUrgentModal(true);
                      } else {
                        setOrderFlag(val);
                        setUrgentReason("");
                      }
                    }}
                    placeholder="Order Flag"
                  />
                </div>
              </div>
            </div>

            {/* GENERAL ORDER COMMENTS */}
            <div className="row form-row-3">
              <div className="field field-span-2">
                <label>Notes</label>
                <div className="field-control">
                  <input
                    className="input-line"
                    placeholder=""
                    value={comments}
                    onChange={(e) => setComments(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label>Attachments</label>

                <div className="field-control">
                  <div className="custom-file-upload">
                    <label className="upload-btn">
                      Upload Files
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx"
                        multiple
                        onChange={handleFileUpload}
                      />
                    </label>
                  </div>
                </div>

                {attachments && attachments.length > 0 && (
                  <div className="attachment-preview">
                    {attachments.map((url, idx) => (
                      <span key={idx} className="file-item">
                        {url.split("/").pop()}
                        <button
                          type="button"
                          className="remove-attachment-btn"
                          onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* ALWAYS-VISIBLE SUMMARY */}
            <div className="summary-box-fixed">
              <h3>Order Summary</h3>

              <p>
                Total Quantity:{" "}
                <strong>{formatIndianNumber(totalQuantity)}</strong>
              </p>
              <p>
                Subtotal:{" "}
                <strong>₹{formatIndianNumber(subtotal.toFixed(2))}</strong>
              </p>
              <p>
                Taxes (18%):{" "}
                <strong>₹{formatIndianNumber(taxes.toFixed(2))}</strong>
              </p>

              <p className="grand-total">
                Total:{" "}
                <strong>₹{formatIndianNumber(totalOrder.toFixed(2))}</strong>
              </p>
            </div>

            {/* BUTTONS */}
            <div className="footer-btns">
              <button className="productBtn" onClick={handleAddProduct}>
                Add Product
              </button>

              <button
                className="draftBtn"
                onClick={handleSaveAsDraft}
                disabled={saveDraftLoading}
              >
                {saveDraftLoading ? "Saving..." : "Save as Draft"}
              </button>

              <button className="continueBtn" onClick={saveOrder}>
                Continue
              </button>
            </div>
          </div>
          {/* ================= RIGHT IMAGE ================= */}
          {selectedProduct?.image_url && (
            <div className="screen4-image-fixed">
              <img src={selectedProduct.image_url} alt={selectedProduct.name} />
            </div>
          )}
        </div>
      </div>
      {/*Urgent reason modal ------------------------------------- */}
      {showUrgentModal && (
        <div className="modal-overlay">
          <div className="modal-box">
            <h3>Urgent Order</h3>

            <label>Reason for Urgent</label>
            <div style={{ border: "1px solid #D5B85A" }}>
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
                className="input-line"
                placeholder="Specify other reason..."
                value={otherUrgentReason}
                onChange={(e) => setOtherUrgentReason(e.target.value)}
                rows={2}
                style={{ marginTop: "20px", border: '1px solid #d5b85a', alignItems: "center" }}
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

      {/* EXTRAS POPUP - New Product Mode */}
      <ExtrasPopup
        isOpen={showExtrasModal}
        onClose={() => {
          setShowExtrasModal(false);
          setSelectedExtra("");
          setSelectedExtraColor({ name: "", hex: "" });
        }}
        title="Add Extras"
      >
        <div className="ep-field">
          <label className="ep-label">Select Extra</label>
          <SearchableSelect
            options={toExtraOptions(globalExtras)}
            value={selectedExtra}
            onChange={setSelectedExtra}
            placeholder="Select Extra"
          />
        </div>

        {selectedExtra && (
          <div className="ep-field">
            <label className="ep-label">Select Color</label>
            <SearchableSelect
              options={toColorOptions(colors)}
              value={selectedExtraColor.name}
              onChange={(colorName) => {
                const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                setSelectedExtraColor(colorObj);
              }}
              placeholder="Select Extra Color"
            />
          </div>
        )}

        <div className="ep-field">
          <button
            className="ep-add-btn"
            onClick={() => {
              if (!selectedExtra) {
                showPopup({ title: "Extra Required", message: "Please select an extra to add.", type: "warning" });
                return;
              }
              handleAddExtra();
            }}
          >
            + Add Extra
          </button>
        </div>

        {selectedExtrasWithColors.length > 0 && (
          <div className="ep-added-list">
            <label className="ep-added-label">Added Extras:</label>
            {selectedExtrasWithColors.map((extra, index) => (
              <div key={index} className="ep-added-item">
                <span>
                  {extra.name} (₹{formatIndianNumber(extra.price)})
                  {extra.color?.name && ` — ${extra.color.name}`}
                </span>
                <button onClick={() => handleRemoveExtra(index)}>×</button>
              </div>
            ))}
          </div>
        )}
      </ExtrasPopup>

      {/* EXTRAS POPUP - Edit Mode (per item) */}
      <ExtrasPopup
        isOpen={!!editExtrasModalItemId}
        onClose={() => {
          setEditExtrasModalItemId(null);
          setEditExtraSelected("");
          setEditExtraSelectedColor({ name: "", hex: "" });
        }}
        title="Add Extras"
      >
        <div className="ep-field">
          <label className="ep-label">Select Extra</label>
          <SearchableSelect
            options={globalExtras.map((e) => ({
              label: `${e.name} (₹${formatIndianNumber(e.price)})`,
              value: e.name,
            }))}
            value={editExtraSelected}
            onChange={setEditExtraSelected}
            placeholder="Select Extra"
          />
        </div>

        {editExtraSelected && (
          <div className="ep-field">
            <label className="ep-label">Select Color</label>
            <SearchableSelect
              options={toColorOptions(colors)}
              value={editExtraSelectedColor.name}
              onChange={(colorName) => {
                const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" };
                setEditExtraSelectedColor(colorObj);
              }}
              placeholder="Select Extra Color"
            />
          </div>
        )}

        <div className="ep-field">
          <button
            className="ep-add-btn"
            onClick={() => {
              if (!editExtraSelected) {
                showPopup({ title: "Extra Required", message: "Please select an extra to add.", type: "warning" });
                return;
              }
              if (!editExtraSelectedColor.name) {
                showPopup({ title: "Color Required", message: "Please select a color for the extra.", type: "warning" });
                return;
              }
              handleAddExtraToItem(editExtrasModalItemId, editExtraSelected, editExtraSelectedColor);
              setEditExtraSelected("");
              setEditExtraSelectedColor({ name: "", hex: "" });
            }}
          >
            + Add Extra
          </button>
        </div>

        {(() => {
          const currentItem = orderItems.find(it => it._id === editExtrasModalItemId);
          if (currentItem?.extras?.length > 0) {
            return (
              <div className="ep-added-list">
                <label className="ep-added-label">Current Extras:</label>
                {currentItem.extras.map((extraItem, idx) => (
                  <div key={idx} className="ep-added-item">
                    <span>
                      {extraItem.name} (₹{formatIndianNumber(extraItem.price)})
                      {extraItem.color?.name && ` — ${extraItem.color.name}`}
                    </span>
                    <button onClick={() => {
                      const newExtras = currentItem.extras.filter((_, i) => i !== idx);
                      updateItem(editExtrasModalItemId, { extras: newExtras });
                    }}>×</button>
                  </div>
                ))}
              </div>
            );
          }
          return null;
        })()}
      </ExtrasPopup>

      {/* BACK BUTTON */}
      <button className="back-btn" onClick={handleLogout}>
        ←
      </button>
    </div>
  );
}