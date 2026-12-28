import { groupKind } from "../utils/measurementChart";
import React, { useEffect, useState, useMemo, useRef } from "react";
import "./WarehouseDashboard.css";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import { fetchAllRows } from "../utils/fetchAllRows";
import formatDate from "../utils/formatDate";
import { getWarehouseDate as sharedWarehouseDate, getWarehouseDateObj } from "../utils/warehouseDate";
import { standardSizeMeasurementsByCategory } from "../utils/b2bSizeChart";
import { downloadWarehousePdf } from "../utils/pdfLazy";
import { usePopup } from "../components/Popup";
import ScanStation from "../components/ScanStation";
import "../components/ScanStation.css";
import ProductionHeadVendors from "../components/ProductionHeadVendors";
import "../components/ProductionHeadVendors.css";
import { getStageGroupKey, STAGE_GROUPS, enrichComponentsWithMovements, scopeOrdersToDesignation, getChannelKeyForDesignation, getOrderChannelKey, classifyComponentForStageCard } from "../utils/barcodeService";
import { isAllLxrtsOrder, isLxrtsLine } from "../utils/lxrtsProduct.mjs";
import useShipmentsByOrder from "../hooks/useShipmentsByOrder";
import { dispatchSummary } from "../utils/shipmentStatus";
import DispatchBadge from "../components/DispatchBadge";
import useHalfMadeSuggestions from "../hooks/useHalfMadeSuggestions";
import { HalfMadeBadge, HalfMadeBanner } from "../components/HalfMadeSuggestion";
import { isAssignedToHead } from "../utils/stockProductionHead";
import { ambawattaProductionScope, isAmbawattaHead, isAmbawattaProductionOrder } from "../utils/ambawattaProduction";
import ComponentJourneyModal from "../components/ComponentJourneyModal";
import StageRequestModal from "../components/StageRequestModal";
import ComponentStageBadge from "../components/ComponentStageBadge";
import QcReportModal from "../components/QcReportModal";
import QcHistoryPanel from "../components/QcHistoryPanel";
import { fetchQcRecords } from "../utils/qcHistory";
import ReJourneyPanel from "../components/ReJourneyPanel";
import { fetchReJourneys } from "../utils/reJourneys";
import StageCountCards from "../components/StageCountCards";
import ProductionOverview from "../components/ProductionOverview";
import SearchByDropdown from "../components/SearchByDropdown";
import useTabParam from "../hooks/useTabParam";
import Paginator from "../components/Paginator";
import CompletePicker from "../components/CompletePicker";
import { runManualCompleteWithOverride } from "../utils/manualComplete";
import PeriodFilter, { usePeriodFilter, periodLabel } from "../components/PeriodFilter";
import DashboardHeader from "../components/DashboardHeader";
import { STORE_LABELS, salespersonStoreIs, storeNameOf } from "../utils/stores";

// Warehouse production stages (manual dropdown)
// const WAREHOUSE_STAGES = [
//   { value: "order_received", label: "Order Received", color: "#9e9e9e" },
//   { value: "cloth_issued", label: "Cloth Issued", color: "#795548" },
//   { value: "dyeing_in_progress", label: "Dyeing In-Progress", color: "#e91e63" },
//   { value: "pattern_cutting_in_progress", label: "Pattern Cutting In-Progress", color: "#9c27b0" },
//   { value: "pattern_printing_in_progress", label: "Pattern Printing In-Progress", color: "#673ab7" },
//   { value: "embroidery_in_progress", label: "Embroidery In-Progress", color: "#3f51b5" },
//   { value: "dry_cleaning_in_progress", label: "Dry Cleaning In-Progress", color: "#00bcd4" },
//   { value: "trims_in_progress", label: "Trims In-Progress", color: "#009688" },
//   { value: "cutting_stitching_in_progress", label: "Cutting & Stitching In-Progress", color: "#ff9800" },
//   { value: "hemming_in_progress", label: "Hemming In-Progress", color: "#ff5722" },
//   { value: "finishing_in_progress", label: "Finishing In-Progress", color: "#607d8b" },
//   { value: "qc_in_progress", label: "QC In-Progress", color: "#f44336" },
//   { value: "qc_passed", label: "QC Passed", color: "#4caf50" },
//   { value: "qc_failed", label: "QC Failed", color: "#d32f2f" },
//   { value: "packaging_dispatch", label: "Packaging & Dispatch", color: "#2e7d32" },
// ];

// // Stages available for re-journey restart
// const REJOURNEY_STAGES = [
//   { value: "dyeing_in_progress", label: "Dyeing" },
//   { value: "pattern_cutting_in_progress", label: "Pattern Cutting" },
//   { value: "pattern_printing_in_progress", label: "Pattern Printing" },
//   { value: "embroidery_in_progress", label: "Embroidery" },
//   { value: "dry_cleaning_in_progress", label: "Dry Cleaning" },
//   { value: "trims_in_progress", label: "Trims" },
//   { value: "cutting_stitching_in_progress", label: "Cutting & Stitching" },
//   { value: "hemming_in_progress", label: "Hemming" },
//   { value: "finishing_in_progress", label: "Finishing" },
// ];

// Status Tabs (Primary Filter - Mutually Exclusive by Order Lifecycle)
const STATUS_TABS = [
  { value: "all", label: "All Orders" },
  { value: "unfulfilled", label: "Unfulfilled" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  // { value: "alteration", label: "Alterations" },
];

const getMeasurementLabel = (key) => (key ? groupKind(key) : key); // Release 38: shared chart

const WarehouseDashboard = () => {
  const { showPopup, PopupComponent } = usePopup();
  const navigate = useNavigate();

  // The Ambawatta Production Head sees ready-stock orders too (every Ambawatta
  // order), so for that head no order counts as LXRTS-hidden.
  const isLxrtsOrder = (order) => {
    if (isAmbawattaHeadUser) return false;
    return order.items?.[0]?.sync_enabled === true;
  };

  // Every order this screen loaded. Read `orders` below instead: it is this
  // list after the Ambawatta production split, which must apply everywhere on
  // the screen (list, counts, calendar, overview, half-made).
  const [loadedOrders, setOrders] = useState([]);
  // Components of THIS PH's channel orders — powers the channel-scoped
  // "Orders by Production Stage" overview (Offline/Online head only). The order
  // LIST stays global; only these analytics are scoped to their channel.
  const [overviewComponents, setOverviewComponents] = useState([]);
  const [overviewLoading, setOverviewLoading] = useState(false);
  // Overview date-period filter — shared PeriodFilter (scopes the stage cards +
  // Production Overview).
  const { control: overviewPeriodControl, inPeriod: inOverviewPeriod } = usePeriodFilter("all", { variant: "pills" });
  // The vendor lookup that backed B2B "client name" was removed with it —
  // production does not see client identity (utils/productionPrivacy.js).
  const [loading, setLoading] = useState(true);
  // A failed order fetch must never render as "No orders found." — that reads
  // as an empty warehouse and hides an outage. Set on error, shown in place of
  // the list.
  const [ordersError, setOrdersError] = useState("");
  const [activeTab, setActiveTab] = useTabParam("orders");
  const [showSidebar, setShowSidebar] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(null);
  const [currentUserEmail, setCurrentUserEmail] = useState("");
  // Stations the logged-in warehouse user is allowed to scan at. Empty array
  // means no restriction (passed-through ScanStation will show all stations).
  const [assignedStations, setAssignedStations] = useState([]);
  const [userDesignation, setUserDesignation] = useState("");

  // Ambawatta production is exclusive (utils/ambawattaProduction.js): the
  // Ambawatta Production Head sees only Ambawatta orders, every other warehouse
  // user sees everything except them.
  // Ready-stock (all-LXRTS) Ambawatta orders are loaded only for that head;
  // anyone else would have lost them anyway, and does so here.
  const isAmbawattaHeadUser = isAmbawattaHead(userDesignation);
  const orders = useMemo(
    () => ambawattaProductionScope(loadedOrders, userDesignation)
      .filter((o) => isAmbawattaHead(userDesignation) || !isAllLxrtsOrder(o)),
    [loadedOrders, userDesignation]
  );

  // Warehouse-based Production Heads who get the Vendor / External tools here:
  // Offline (Khushnuma — Store/Exhibition) and Online (Gulafsha — Website/LXRTS).
  // Other heads (B2B/Comms/Pvt) work from their own dashboards.
  const _designNorm = (userDesignation || "").trim().toLowerCase();
  const isWarehouseProdHead = _designNorm === "offline production head" || _designNorm === "online production head";
  // The Offline PH runs the Retail dashboard — B2B orders belong to the B2B
  // Production Head, so they're hidden from this list (only for this designation;
  // every other warehouse user's view is unchanged).
  const isOfflineProdHead = _designNorm === "offline production head";

  // The Offline Production Head handles retail (Store/Exhibition) orders, so
  // their header reads "Retail Order Dashboard" instead of the generic title.
  const dashboardTitle = isOfflineProdHead
    ? "Retail Order Dashboard"
    : isAmbawattaHeadUser ? "Ambawatta Production Dashboard" : "Warehouse Dashboard";

  // Search & Sort
  const [searchQuery, setSearchQuery] = useState("");
  const [searchField, setSearchField] = useState("order_no");
  const [sortBy, setSortBy] = useState("newest");

  const WAREHOUSE_SEARCH_FIELDS = [
    { value: "order_no", label: "Order Number" },
    { value: "product_name", label: "Product Name" },
  ];

  // Status Tab (Primary Filter)
  const [statusTab, setStatusTab] = useState("all");

  // Order-date scope for the orders list (by WAREHOUSE date, T-2) — shared
  // PeriodFilter (select), rendered inside the Date Range dropdown panel.
  const {
    timeline: ordersTimeline, inPeriod: inOrdersPeriod,
    range: ordersPeriodRange, props: ordersPeriodProps,
  } = usePeriodFilter("all", { variant: "select", label: "Warehouse date:" });
  const clearOrdersPeriod = () => { ordersPeriodProps.setTimeline("all"); ordersPeriodProps.setCustomFrom(""); ordersPeriodProps.setCustomTo(""); };

  // Secondary Filters
  const [filters, setFilters] = useState({
    priority: [],
    orderType: [],
    store: [],
    salesperson: "",
    stage: [],   // stage group keys
    stageKind: "both", // 'both' | 'internal' | 'external' (from a card sub-count click)
  });

  // Filter dropdown states
  const [openDropdown, setOpenDropdown] = useState(null);
  const dropdownRef = useRef(null);

  // Tracks the previous activeTab so we can detect "Scan -> back to Orders/
  // Calendar" transitions and re-fetch fresh data (otherwise the per-order
  // component cache would still show pre-scan stages).
  const prevTabRef = useRef("orders");

  // Calendar state
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState(null);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const ordersPerPage = 5;

  // Image viewer modal
  const [viewingImages, setViewingImages] = useState(null);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);

  const [attachmentLoading, setAttachmentLoading] = useState(null);

  // Component tracking per order
  const [orderComponentsMap, setOrderComponentsMap] = useState({});
  // Dispatched badge (meeting point 34): what the packaging desk has sent.
  const shipmentsByOrder = useShipmentsByOrder();
  // Half Made suggestions (Release 16): orders with a not-started piece that
  // has an exact half-made match.
  const halfMade = useHalfMadeSuggestions(orders);
  const [componentLoadingMap, setComponentLoadingMap] = useState({});
  // QC report modal: the order whose QC report is open. The shared
  // QcReportModal loads the qc_records itself.
  const [qcReportOrder, setQcReportOrder] = useState(null); // { id, order_no }
  // QC History tab (channel-scoped to this PH's orders).
  const [qcHistory, setQcHistory] = useState([]);
  const [qcHistoryLoading, setQcHistoryLoading] = useState(false);
  // Re-journeys tab (channel-scoped).
  const [reJourneys, setReJourneys] = useState([]);
  const [reJourneysLoading, setReJourneysLoading] = useState(false);
  // Order whose full component journey is being viewed (shared modal).
  const [journeyOrder, setJourneyOrder] = useState(null); // { order_no, components }
  const [requestOrder, setRequestOrder] = useState(null); // order being sent as a skip/advance request
  const [completePicker, setCompletePicker] = useState(null); // { order, productIdxs }

  // QC Fail Popup state
  // const [qcFailPopup, setQcFailPopup] = useState({
  //   isOpen: false,
  //   orderId: null,
  //   orderNo: "",
  //   reason: "",
  //   outcome: "", // dispose | scrap | rejourney
  //   rejourneyStage: "",
  // });
  // const [stageUpdating, setStageUpdating] = useState(null);

  // Orders visible on THIS dashboard. The Offline Production Head runs the
  // Retail dashboard, so B2B orders (owned by the B2B Production Head) are
  // hidden from every list/count/calendar here. Every other warehouse user
  // (generic warehouse, Online PH) sees the full set, unchanged. Data-load and
  // the channel-scoped overview are handled separately and are not affected.
  // NOTE: detect B2B by BOTH the is_b2b flag AND salesperson_store='B2B' — some
  // B2B orders carry the store but not the flag, so !is_b2b alone let them slip
  // through (this is why they were still showing).
  const isB2bOrder = (o) => o?.is_b2b === true || (o?.salesperson_store || "").trim().toUpperCase() === "B2B";
  // EXCEPT a stock order explicitly assigned to this head via the stock-order
  // head picker. That assignment is the SA saying "this one is yours" and it
  // must beat the blanket B2B exclusion above — otherwise picking the Offline
  // head on a B2B stock order writes the designation, passes every other gate,
  // and the order still never appears here. Additive: the B2B head keeps it too.
  // See utils/stockProductionHead.js.
  const visibleOrders = useMemo(
    () => (isOfflineProdHead
      ? orders.filter(o => !isB2bOrder(o) || isAssignedToHead(o, userDesignation))
      : orders),
    [orders, isOfflineProdHead, userDesignation]
  );

  // Get unique salespersons from orders
  const salespersons = useMemo(() => {
    const spSet = new Set();
    visibleOrders.forEach(o => {
      if (o.salesperson) spSet.add(o.salesperson);
    });
    return Array.from(spSet).sort();
  }, [visibleOrders]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    navigate("/login");
  };

  // The T-2 rule lives in src/utils/warehouseDate.js — one definition shared by
  // this dashboard, the warehouse PDF and the Production Manager, so every
  // warehouse-facing surface shows the same deadline for an order.
  const getWarehouseDate = (dateStr, orderDateStr) => sharedWarehouseDate(dateStr, orderDateStr, "-");
  // Calendar keys off a real formatted date or null — never a placeholder.
  const getWarehouseDateForCalendar = (dateStr, orderDateStr) => {
    const d = getWarehouseDateObj(dateStr, orderDateStr);
    return d ? formatDate(d) : null;
  };

  // What was measured, or — when nothing was (a standard-size line, e.g. an
  // older bulk stock order) — the house chart for its size, the same fallback
  // the warehouse PDF prints. Custom / kids / unknown sizes give nothing.
  const measurementsToShow = (item) => {
    const stored = item?.measurements;
    const hasStored = stored && typeof stored === "object" && Object.values(stored).some((v) =>
      v && typeof v === "object" ? Object.values(v).some((x) => x !== "" && x != null) : v !== "" && v != null);
    return hasStored ? stored : standardSizeMeasurementsByCategory(item);
  };

  const renderMeasurements = (m) => {
    if (!m || typeof m !== "object") {
      return <span className="wd-no-measurements">No measurements</span>;
    }
    return Object.entries(m).map(([key, value]) => {
      if (typeof value === "object" && value !== null) {
        const nonEmptyFields = Object.entries(value).filter(
          ([_, v]) => v !== '' && v !== null && v !== undefined
        );
        if (nonEmptyFields.length === 0) return null;
        const displayLabel = getMeasurementLabel(key);
        return (
          <div key={key} className="wd-measurement-card">
            <div className="wd-measurement-card-title">{displayLabel}</div>
            <div className="wd-measurement-card-values">
              {nonEmptyFields.map(([subKey, subValue]) => (
                <span key={subKey} className="wd-measurement-item">
                  <span className="wd-measurement-key">{subKey}:</span>
                  <span className="wd-measurement-value">{subValue}</span>
                </span>
              ))}
            </div>
          </div>
        );
      }
      if (value === '' || value === null || value === undefined) return null;
      return (
        <div key={key} className="wd-measurement-card wd-flat">
          <span className="wd-measurement-item">
            <span className="wd-measurement-key">{key}:</span>
            <span className="wd-measurement-value">{value}</span>
          </span>
        </div>
      );
    });
  };

  // Exactly the columns this dashboard renders. Deliberately NOT select("*"):
  // that shipped every client-identity and money column to the browser, where
  // they were visible in devtools even once the JSX stopped rendering them.
  // See utils/productionPrivacy.js. Adding a field here is fine — adding a
  // money or delivery_name column is the thing to think twice about.
  const ORDER_COLUMNS = [
    "id", "order_no", "created_at", "delivery_date", "status", "warehouse_stage",
    "items", "attachments", "priority", "order_flag",
    "is_b2b", "approval_status", "po_number", "is_private_order", "is_stock_order",
    // getOrderChannelKey's fallbacks when salesperson_store doesn't say
    // "COMMS"/"Shopify". No row needs them today, but a Comms or web order
    // whose store string is blank would otherwise misclassify as offline and
    // land in the wrong head's analytics.
    "is_comms", "shopify_order_id",
    "is_rework", "parent_order_id", "mode_of_delivery", "exb_name",
    // Drives isAssignedToHead: a stock order explicitly assigned to this head
    // must beat the blanket B2B exclusion in visibleOrders. Omitted from the
    // original narrowed select, which silently made every assignment read as
    // "unassigned" and dropped those orders from the list.
    "production_head_designation",
    "salesperson", "salesperson_store", "sb_representative_name",
    "is_alteration", "alteration_type", "alteration_notes",
    "alteration_number", "alteration_location", "alteration_attachments",
  ].join(", ");
  // NOT listed because they do not exist on `orders`: is_urgent,
  // salesperson_name, alteration_status. PostgREST fails the WHOLE select on
  // one unknown column (42703), which emptied this dashboard entirely. Every
  // reader of the three falls back on its own (order_flag/priority for
  // urgency, sb_representative_name/salesperson for the SA), so dropping them
  // costs nothing. Verify a column exists before adding it here.

  const fetchOrders = async () => {
    // Paginate past Supabase's default 1000-row cap so warehouse can see all orders
    const { data, error } = await fetchAllRows("orders", (q) =>
      q.select(ORDER_COLUMNS).order("created_at", { ascending: false })
    );
    if (error) {
      // Fail loudly. Swallowing this left every tab reading 0 and the page
      // saying "No orders found." — indistinguishable from a real empty list.
      console.error("Failed to fetch orders:", error);
      setOrdersError(error.message || "Could not load orders. Please refresh.");
      setOrders([]);
    } else {
      setOrdersError("");
      const filtered = (data || []).filter(o => {
        // Private orders are not visible in warehouse — handled outside warehouse flow
        if (o.is_private_order) return false;
        // Comms orders DO run the warehouse pipeline now (they get barcodes and
        // scan through all stages since 2026-07-10), so they are visible here.
        // An order whose EVERY product is LXRTS (ready stock) is hidden from
        // every warehouse account (meeting point 44): the pieces already exist
        // and are sold directly, so there is nothing to produce. A mixed order
        // stays — its other products still have to be made — and its LXRTS lines
        // are tagged on the card. Filtering here covers every tab, count and
        // calendar on this screen; the Shopify dashboard, the Production Manager
        // and every sales / management screen still show these orders.
        // Exception: the Ambawatta Production Head sees every Ambawatta order,
        // ready stock included, so they are kept here and dropped for everyone
        // else in `orders` (top of the component).
        if (isAllLxrtsOrder(o) && !isAmbawattaProductionOrder(o)) return false;
        // B2B orders only visible after merchandiser approval
        if (o.is_b2b) return o.approval_status === "approved";
        return true;
      });
      setOrders(filtered);

      // Resolve B2B "client name" — fetch vendors referenced by B2B orders.
    }
    setLoading(false);
  };

  // getClientName was removed with the client-name displays and the CSV column —
  // production does not see client identity (utils/productionPrivacy.js).

  // Jump to the Orders tab, scope filters to make the order visible, and
  // visually highlight its card. Used by the NotificationBell click and by
  // calendar order items.
  const goToOrder = (orderId, orderNo) => {
    setActiveTab("orders");
    setStatusTab("all");
    setSearchQuery(orderNo || "");
    setTimeout(() => {
      const el = document.querySelector(`[data-order-id="${orderId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.style.outline = "2px solid #d5b85a";
        setTimeout(() => { el.style.outline = ""; }, 3000);
      }
    }, 300);
  };

  // Fetch (and cache) an order's components. Returns them so callers can await
  // the result directly (e.g. Mark as Completed needs item_index to decide
  // whether to open the product picker) instead of racing the lazy card load.
  const fetchComponentsForOrder = async (orderId, force = false) => {
    if (!force && orderComponentsMap[orderId]) return orderComponentsMap[orderId];
    if (!force && componentLoadingMap[orderId]) return null;

    setComponentLoadingMap(prev => ({ ...prev, [orderId]: true }));
    try {
      const { data, error } = await supabase
        .from("order_components")
        .select("id, barcode, component_type, component_label, current_stage, previous_stage, item_index, is_active, qc_status, is_delayed, re_journey_count, stage_pass_counts, is_outside_wh, vendor_name, vendor_location, vendor_exit_at")
        .eq("order_id", orderId)
        .order("component_type", { ascending: true });
      if (error) throw error;

      // Attach stages_outside for any piece out at a vendor so the badge can
      // read "Out to Vendor (Embroidery)" (shared helper — one impl app-wide).
      const enriched = await enrichComponentsWithMovements(data || []);
      setOrderComponentsMap(prev => ({ ...prev, [orderId]: enriched }));
      return enriched;
    } catch (err) {
      console.error("Failed to fetch components:", err);
      return [];
    } finally {
      // Always clear the loading flag — the "Loading stages…" spinner is gated
      // on it, so a missed reset leaves the card spinning forever.
      setComponentLoadingMap(prev => ({ ...prev, [orderId]: false }));
    }
  };

  // Force a fresh component fetch even if the order is already cached (used
  // after an action changes a piece's stage — e.g. Mark as Completed). Bypasses
  // the cache guard directly rather than racing an async setState clear.
  const refreshComponentsForOrder = (orderId) => fetchComponentsForOrder(orderId, true);

  // Orders scoped to THIS Production Head's channel (Offline → retail/store,
  // Online → website). Used ONLY for the overview analytics; the order list
  // stays global so heads can still look up any order.
  const scopedOrders = useMemo(() => {
    const scoped = scopeOrdersToDesignation(orders, userDesignation);
    // Comms orders are produced in THIS warehouse, so the Offline head's
    // overview includes them alongside the store/exhibition channel.
    if (getChannelKeyForDesignation(userDesignation) === "offline") {
      const have = new Set(scoped.map((o) => o.id));
      orders.forEach((o) => {
        if (!have.has(o.id) && getOrderChannelKey(o) === "comms") scoped.push(o);
      });
    }
    return scoped;
  }, [orders, userDesignation]);

  // Load QC records for this PH's channel when the QC History tab opens.
  useEffect(() => {
    if (!isWarehouseProdHead || activeTab !== "qc_history") return;
    let cancelled = false;
    (async () => {
      setQcHistoryLoading(true);
      const recs = await fetchQcRecords({ orderIds: scopedOrders.map((o) => o.id) });
      if (!cancelled) { setQcHistory(recs); setQcHistoryLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [isWarehouseProdHead, activeTab, scopedOrders]);

  // Load live re-journeys for this PH's channel when the Re-journeys tab opens.
  useEffect(() => {
    if (!isWarehouseProdHead || activeTab !== "rejourneys") return;
    let cancelled = false;
    (async () => {
      setReJourneysLoading(true);
      const rows = await fetchReJourneys({ orderIds: scopedOrders.map((o) => o.id) });
      if (!cancelled) { setReJourneys(rows); setReJourneysLoading(false); }
    })();
    return () => { cancelled = true; };
  }, [isWarehouseProdHead, activeTab, scopedOrders]);

  // Channel-scoped orders further narrowed by the Overview date period (by order
  // created_at). Drives the orders-count label + Production Overview summary —
  // NOT the stage cards, which filter by the piece's own scan time instead (see
  // overviewComponentsInPeriod below).
  const periodScopedOrders = useMemo(
    () => scopedOrders.filter((o) => inOverviewPeriod(o.created_at)),
    [scopedOrders, inOverviewPeriod]
  );

  // order_id -> status for ALL channel-scoped orders (not date-narrowed), so a
  // bypass-completed order's pieces show under Packaging & Dispatch even when
  // its own created_at falls outside the selected period.
  const overviewOrderStatusById = useMemo(() => {
    const m = {};
    scopedOrders.forEach((o) => { m[o.id] = o.status; });
    return m;
  }, [scopedOrders]);

  // Components whose stage activity (stage_updated_at) falls in the selected
  // Overview period — powers the stage cards. Filtered by the PIECE's own scan
  // time, not its order's created_at, so a scan today on an old order shows up
  // under "Today".
  const overviewComponentsInPeriod = useMemo(
    () => overviewComponents.filter((c) => inOverviewPeriod(c.stage_updated_at || c.created_at)),
    [overviewComponents, inOverviewPeriod]
  );

  // order_id -> { stageKey: Set('internal'|'external') }, from the period-
  // filtered overview components, so clicking a card / sub-count drills the
  // order list to exactly the pieces the card counted.
  const overviewOrderStageGroups = useMemo(() => {
    const map = {};
    overviewComponentsInPeriod.forEach((c) => {
      const info = classifyComponentForStageCard(c, overviewOrderStatusById[c.order_id]);
      if (!info || !info.key) return;
      const byStage = map[c.order_id] || (map[c.order_id] = {});
      (byStage[info.key] || (byStage[info.key] = new Set())).add(info.kind);
    });
    return map;
  }, [overviewComponentsInPeriod, overviewOrderStatusById]);

  // Clicking a stage card / sub-count on the Overview: filter the order list to
  // that stage (kind narrows to in-house / vendor) and jump to Order History.
  const handleStageCardClick = (stageKey, kind = "both") => {
    setFilters((prev) => ({ ...prev, stage: [stageKey], stageKind: kind }));
    setStatusTab("all");
    setActiveTab("orders");
  };

  // Load the components of the PH's channel orders (ALL dates — the stage
  // cards apply their own period filter by scan time, see
  // overviewComponentsInPeriod) when the Overview tab opens, enriched with
  // vendor movement so the stage cards can split internal/external.
  useEffect(() => {
    if (!isWarehouseProdHead || activeTab !== "overview") return;
    if (scopedOrders.length === 0) { setOverviewComponents([]); return; }
    let cancelled = false;
    (async () => {
      setOverviewLoading(true);
      try {
        const ids = scopedOrders.map((o) => o.id);
        let all = [];
        for (let i = 0; i < ids.length; i += 200) {
          const chunk = ids.slice(i, i + 200);
          const { data, error } = await supabase
            .from("order_components")
            .select("id, order_id, barcode, component_type, current_stage, is_active, is_rework, is_outside_wh, stage_updated_at, channel_key")
            .in("order_id", chunk);
          if (error) { console.error("overview components fetch failed:", error); break; }
          all = all.concat(data || []);
        }
        const enriched = await enrichComponentsWithMovements(all);
        if (!cancelled) setOverviewComponents(enriched);
      } catch (e) {
        console.error("overview components load error:", e);
      }
      if (!cancelled) setOverviewLoading(false);
    })();
    return () => { cancelled = true; };
  }, [isWarehouseProdHead, activeTab, scopedOrders]);

  // Open the QC report for an order — every QC check (QC 1 + Final QC) recorded
  // for its components. The shared QcReportModal does the fetching.
  const openQcReport = (order) => setQcReportOrder({ id: order.id, order_no: order.order_no });

  // Open the full-journey modal (shared ComponentJourneyModal fetches the
  // transition + movement data itself).
  const openJourney = (order) => {
    setJourneyOrder({ order_no: order.order_no, components: orderComponentsMap[order.id] || [] });
  };

  useEffect(() => {
    const checkAuthAndFetch = async () => {
      const { data: { session } } = await supabase.auth.getSession();

      if (!session) {
        navigate("/login", { replace: true });
        return;
      }

      // ✅ Role check - only warehouse users allowed
      const { data: userRecord } = await supabase
        .from("salesperson")
        .select("role, assigned_stations, designation")
        .eq("email", session.user.email?.toLowerCase())
        .single();

      if (!userRecord || userRecord.role !== "warehouse") {
        await supabase.auth.signOut();
        navigate("/login", { replace: true });
        return;
      }

      setCurrentUserEmail(session.user.email?.toLowerCase() || "");
      setAssignedStations(userRecord.assigned_stations || []);
      setUserDesignation(userRecord.designation || "");
      fetchOrders();
    };

    checkAuthAndFetch();
  }, [navigate]);

  // After the worker scans something at the Scan Station tab and switches
  // back to Orders or Calendar, re-pull the orders + clear the per-order
  // component cache so the cards reflect the latest stages without a
  // manual page refresh.
  useEffect(() => {
    const prev = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (prev === "scan" && activeTab !== "scan") {
      fetchOrders();
      setOrderComponentsMap({});
      setComponentLoadingMap({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const MIN_CALENDAR_DATE = new Date(2025, 11, 1);

  // Get priority of an order
  const getPriority = (order) => {
    if (order.is_urgent || order.order_flag === "Urgent" || order.alteration_status === "upcoming_occasion" || order.priority === "urgent") {
      return "urgent";
    }
    return "normal";
  };

  // Product name(s) for an order. The card UI shows items[0].product_name, but
  // an order can have multiple items, so for the export we list every product
  // name (deduped, comma-separated) to keep the column genuinely useful.
  const getProductNames = (order) => {
    const items = Array.isArray(order.items) ? order.items : order.items ? [order.items] : [];
    const names = items.map((it) => (it?.product_name || "").trim()).filter(Boolean);
    return [...new Set(names)].join(", ");
  };

  // Get order type. Stock and B2B are treated as their own categories so the
  // filter selects all matching orders regardless of their alteration/custom
  // flags. Stock orders skip the customer/B2B flow entirely, so they take
  // precedence over B2B.
  const getOrderType = (order) => {
    if (order.is_stock_order) return "stock";
    if (order.is_b2b) return "b2b";
    if (order.is_alteration) return "alteration";
    const item = order.items?.[0];
    if (item?.order_type === "Custom" || item?.payment_order_type === "Custom") return "custom";
    return "standard";
  };

  // Filter orders based on status tab
  const filteredByStatus = useMemo(() => {
    return visibleOrders.filter(o => {
      if (isLxrtsOrder(o)) return false;

      const status = o.status?.toLowerCase();

      // Alterations are NOT filtered by alteration_location. Every alteration
      // mints barcodes and runs the production flow; the location says where
      // the work happens, not whether it's tracked. In-store alterations used
      // to be hidden here because they had no components to show.
      switch (statusTab) {
        case "unfulfilled":
          // All orders that are still being worked on (not completed/delivered/cancelled)
          return status !== "completed" &&
            status !== "delivered" &&
            status !== "cancelled";
        case "completed":
          // Finished orders
          return status === "completed" || status === "delivered";
        case "cancelled":
          return status === "cancelled";
        case "alteration":
          return o.is_alteration;
        default:
          // "all"
          return true;
      }
    });
  }, [visibleOrders, statusTab]);

  // Apply secondary filters
  const filteredOrders = useMemo(() => {
    let result = filteredByStatus;

    // Search filter — user picks the field via the dropdown
    if (searchQuery.trim()) {
      const query = searchQuery.trim().toLowerCase();
      result = result.filter((order) => {
        switch (searchField) {
          case "product_name":
            return (order.items || []).some(
              (it) => it?.product_name?.toLowerCase().includes(query)
            );
          case "order_no":
          default:
            return order.order_no?.toLowerCase().includes(query);
        }
      });
    }

    // Date range filter (by warehouse date, T-2)
    if (ordersPeriodRange) {
      result = result.filter((order) => {
        const warehouseDate = getWarehouseDateForCalendar(order.delivery_date, order.created_at);
        if (!warehouseDate) return false;
        const [day, month, year] = warehouseDate.split("-");
        return inOrdersPeriod(new Date(year, month - 1, day));
      });
    }

    // Priority filter
    if (filters.priority.length > 0) {
      result = result.filter((order) => filters.priority.includes(getPriority(order)));
    }

    // Order type filter
    if (filters.orderType.length > 0) {
      result = result.filter((order) => filters.orderType.includes(getOrderType(order)));
    }

    // Store filter
    if (filters.store.length > 0) {
      result = result.filter((order) => filters.store.some((opt) => salespersonStoreIs(order, opt)));
    }

    // Stage filter. Two sources match the same filters.stage:
    //   • Card drill-through (PH overview): component-level, "any piece at this
    //     stage", optionally narrowed to in-house / vendor (filters.stageKind).
    //     Uses overviewOrderStageGroups (built from the channel-scoped pieces).
    //   • Manual Stage dropdown (any warehouse user): order-level fallback on
    //     warehouse_stage, since the component map only covers the PH channel.
    if (filters.stage.length > 0) {
      result = result.filter((order) => {
        const byStage = overviewOrderStageGroups[order.id];
        if (byStage) {
          return filters.stage.some((k) => {
            const kinds = byStage[k];
            if (!kinds) return false;
            if (filters.stageKind === "internal") return kinds.has("internal");
            if (filters.stageKind === "external") return kinds.has("external");
            return true;
          });
        }
        // Fallback: order-level warehouse_stage group match (kind not available).
        const ws = order.warehouse_stage;
        const key = ws === "order_received" ? "order_received" : getStageGroupKey(ws);
        return filters.stage.includes(key);
      });
    }

    // Salesperson filter
    if (filters.salesperson) {
      result = result.filter((order) => order.salesperson === filters.salesperson);
    }

    // Sorting
    const getOrderNum = (no) => {
      const clean = (no || "").replace(/-[A-Z]\d*$/, "");
      const match = clean.match(/(\d{2})(\d{2})-(\d{6})$/);
      if (!match) return 0;
      return parseInt(match[2] + match[1] + match[3]);
    };

    result = [...result].sort((a, b) => {
      switch (sortBy) {
        case "oldest":
          return getOrderNum(a.order_no) - getOrderNum(b.order_no);
        case "delivery":
          return new Date(a.delivery_date || 0) - new Date(b.delivery_date || 0);
        default:
          return getOrderNum(b.order_no) - getOrderNum(a.order_no);
      }
    });

    return result;
  }, [filteredByStatus, searchQuery, searchField, filters, sortBy, overviewOrderStageGroups]);

  const handleExportCSV = () => {
    if (filteredOrders.length === 0) return;
    // Matches what the dashboard shows: no client identity, and the WAREHOUSE
    // (T-2) deadline rather than the customer's promised date. The export is the
    // usual way this leaks back out — see utils/productionPrivacy.js.
    const headers = [
      "Order No", "Order Date", "Product Name",
      "Dispatch By (T-2)", "Mode of Delivery", "Item Count",
      "Priority", "Status", "Salesperson", "Store",
    ];
    const rows = filteredOrders.map((order) => [
      order.order_no || "",
      order.created_at ? new Date(order.created_at).toLocaleDateString("en-GB") : "",
      getProductNames(order),
      sharedWarehouseDate(order.delivery_date, order.created_at, ""),
      storeNameOf(order.mode_of_delivery),
      Array.isArray(order.items) ? order.items.length : 0,
      getPriority(order),
      order.status || "",
      order.salesperson || "",
      storeNameOf(order.salesperson_store),
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`));
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `warehouse_orders_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Tab counts
  const tabCounts = useMemo(() => {
    const validOrders = visibleOrders.filter(o => !isLxrtsOrder(o));
    // Must mirror filteredByStatus exactly — no alteration_location gate — or
    // the tab badges disagree with the lists they label.
    return {
      all: validOrders.length,
      unfulfilled: validOrders.filter(o => {
        const status = o.status?.toLowerCase();
        return status !== "completed" &&
          status !== "delivered" &&
          status !== "cancelled";
      }).length,
      completed: validOrders.filter(o => {
        const status = o.status?.toLowerCase();
        return status === "completed" || status === "delivered";
      }).length,
      cancelled: validOrders.filter(o => o.status?.toLowerCase() === "cancelled").length,
      alteration: validOrders.filter(o => o.is_alteration).length,
    };
  }, [visibleOrders]);

  // Applied filters for chips
  const appliedFilters = useMemo(() => {
    const chips = [];
    if (ordersTimeline !== "all") {
      chips.push({ type: "date", label: periodLabel(ordersTimeline) });
    }
    filters.priority.forEach(p => chips.push({ type: "priority", value: p, label: p.charAt(0).toUpperCase() + p.slice(1) }));
    filters.orderType.forEach(t => chips.push({ type: "orderType", value: t, label: t === "b2b" ? "B2B" : (t.charAt(0).toUpperCase() + t.slice(1)) }));
    filters.store.forEach(s => chips.push({ type: "store", value: s, label: s }));
    filters.stage.forEach(k => {
      const base = STAGE_GROUPS.find(g => g.key === k)?.label || k;
      const suffix = filters.stageKind === "internal" ? " · In-house" : filters.stageKind === "external" ? " · Vendor" : "";
      chips.push({ type: "stage", value: k, label: base + suffix });
    });
    if (filters.salesperson) {
      chips.push({ type: "salesperson", label: filters.salesperson });
    }
    return chips;
  }, [filters, ordersTimeline]);

  // Remove a filter
  const removeFilter = (type, value) => {
    if (type === "date") {
      clearOrdersPeriod();
    } else if (type === "salesperson") {
      setFilters(prev => ({ ...prev, salesperson: "" }));
    } else if (type === "stage") {
      setFilters(prev => ({ ...prev, stage: prev.stage.filter(v => v !== value), stageKind: "both" }));
    } else {
      setFilters(prev => ({ ...prev, [type]: prev[type].filter(v => v !== value) }));
    }
  };

  // Clear all filters
  const clearAllFilters = () => {
    clearOrdersPeriod();
    setFilters({
      priority: [],
      orderType: [],
      store: [],
      salesperson: "",
      stage: [],
      stageKind: "both",
    });
  };

  // Toggle filter checkbox
  const toggleFilter = (category, value) => {
    setFilters(prev => ({
      ...prev,
      [category]: prev[category].includes(value)
        ? prev[category].filter(v => v !== value)
        : [...prev[category], value],
      // Manual stage-dropdown picks are kind-agnostic.
      ...(category === "stage" ? { stageKind: "both" } : {}),
    }));
  };

  // Download all attachments
  const handleDownloadAttachments = async (e, order) => {
    e.stopPropagation();
    if (!order.attachments || order.attachments.length === 0) return;

    setAttachmentLoading(order.id);
    try {
      for (let i = 0; i < order.attachments.length; i++) {
        const url = order.attachments[i];
        const response = await fetch(url);
        const blob = await response.blob();

        const fileName = url.split("/").pop() || `attachment_${i + 1}`;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `${order.order_no}_${fileName}`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(link.href);

        if (i < order.attachments.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 300));
        }
      }
    } catch (err) {
      console.error("Download failed:", err);
      showPopup({
        type: "error",
        title: "Download Failed",
        message: "Failed to download attachments",
        confirmText: "OK",
      });
    } finally {
      setAttachmentLoading(null);
    }
  };

  // Orders complete automatically once every component is scanned through to
  // Dispatch (DB trigger fn_sync_order_warehouse_stage), so there's no manual
  // "Mark as Completed" — only the Production-Head bypass below for orders that
  // can't finish the normal flow.

  // Mark as Completed — production finished. Final QC is mandatory (the RPC
  // refuses otherwise) but the Production Head can override it and complete the
  // product anyway; a second confirm lists the pieces being skipped and the
  // override is recorded in the order's QC Report. A multi-product order opens
  // the product picker so one finished product can be completed while others
  // are still in production; the completed product's pieces move to
  // production_complete (badge "Completed"), ready for Packaging & Dispatch.
  const runManualComplete = async (order, picked) => {
    // picked: null = whole order; else an array of item indexes to loop.
    try {
      // The Production Head cannot override Final QC — only the Production
      // Manager can. Without allowOverride, a piece short of Final QC makes the
      // helper throw the RPC's "Final QC is mandatory" message (caught below).
      const res = await runManualCompleteWithOverride({
        orderId: order.id,
        by: currentUserEmail,
        picked,
      });
      if (res.cancelled) return false;
    } catch (err) {
      showPopup({ type: "error", title: "Update Failed", message: err.message || "Could not complete the order.", confirmText: "OK" });
      return false;
    }
    fetchOrders();
    // The completed product's pieces moved to production_complete. Drop this
    // order's cached components and re-fetch so the badges — and the picker if
    // reopened — reflect the new stage instead of the stale one.
    await refreshComponentsForOrder(order.id);
    return true;
  };

  const markManualComplete = async (order) => {
    // Components load lazily per card; if this one hasn't loaded yet, fetch it
    // now so we can tell single- from multi-product (else the picker never opens).
    let comps = orderComponentsMap[order.id];
    if (!comps || comps.length === 0) {
      comps = (await fetchComponentsForOrder(order.id)) || orderComponentsMap[order.id] || [];
    }
    const productIdxs = [...new Set(comps.map((c) => c.item_index ?? 0))].sort((a, b) => a - b);

    // Multi-product → pick which; single → confirm whole order.
    if (productIdxs.length > 1) {
      setCompletePicker({ order, productIdxs });
      return;
    }
    const ok = await new Promise((resolve) => {
      showPopup({
        type: "confirm",
        title: "Mark as Completed",
        message: `Mark order ${order.order_no} as completed? Pieces become ready for Packaging & Dispatch. If any piece has not passed Final QC you'll be asked to confirm an override.`,
        confirmText: "Yes, complete it",
        cancelText: "Cancel",
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!ok) return;
    await runManualComplete(order, null);
  };

  // Calendar ordersByDate
  const ordersByDate = useMemo(() => {
    return visibleOrders
      .filter(o => !isLxrtsOrder(o))
      .reduce((acc, order) => {
        if (!order.delivery_date) return acc;
        const warehouseDate = getWarehouseDateForCalendar(order.delivery_date, order.created_at);
        if (warehouseDate) {
          acc[warehouseDate] = (acc[warehouseDate] || 0) + 1;
        }
        return acc;
      }, {});
  }, [visibleOrders]);

  // Set of calendar dates that have at least one stock order. Rendered as a
  // small brown dot on the calendar so WH staff spot stock days at a glance.
  const stockOrderDates = useMemo(() => {
    const s = new Set();
    visibleOrders
      .filter(o => !isLxrtsOrder(o) && o.is_stock_order && o.delivery_date)
      .forEach((order) => {
        const d = getWarehouseDateForCalendar(order.delivery_date, order.created_at);
        if (d) s.add(d);
      });
    return s;
  }, [visibleOrders]);

  // Update warehouse stage from dropdown
  // const updateWarehouseStage = async (orderId, orderNo, newStage) => {
  //   // If QC Failed selected, open popup instead of saving directly
  //   if (newStage === "qc_failed") {
  //     setQcFailPopup({
  //       isOpen: true,
  //       orderId,
  //       orderNo,
  //       reason: "",
  //       outcome: "",
  //       rejourneyStage: "",
  //     });
  //     return;
  //   }

  //   setStageUpdating(orderId);
  //   try {
  //     const updateData = {
  //       warehouse_stage: newStage,
  //       warehouse_stage_updated_at: new Date().toISOString(),
  //     };

  //     // If Packaging & Dispatch, auto-complete the order
  //     if (newStage === "packaging_dispatch") {
  //       updateData.status = "completed";
  //     }

  //     const { error } = await supabase
  //       .from("orders")
  //       .update(updateData)
  //       .eq("id", orderId);

  //     if (!error) {
  //       fetchOrders();
  //       if (newStage === "packaging_dispatch") {
  //         showPopup({
  //           title: "Order Completed",
  //           message: `Order ${orderNo} has been marked as Packaging & Dispatch. Status updated to Completed.`,
  //           type: "success",
  //           confirmText: "OK",
  //         });
  //       }
  //     } else {
  //       showPopup({ title: "Error", message: "Failed to update stage", type: "error", confirmText: "OK" });
  //     }
  //   } catch (err) {
  //     console.error("Stage update error:", err);
  //     showPopup({ title: "Error", message: "Something went wrong", type: "error", confirmText: "OK" });
  //   } finally {
  //     setStageUpdating(null);
  //   }
  // };

  // QC-fail handling REMOVED (migration 52): it wrote the retired
  // orders.warehouse_stage model and supported a Scrap outcome that no
  // longer exists. Live QC fail/dispose is in ScanStation.jsx.

  // // Get stage label and color for display
  // const getStageInfo = (stageValue) => {
  //   const stage = WAREHOUSE_STAGES.find(s => s.value === stageValue);
  //   return stage || { label: stageValue || "Order Received", color: "#9e9e9e" };
  // };

  // updateAlterationStatus REMOVED: it hand-wrote orders.status for warehouse
  // alterations, which now derive their status from component scans like any
  // other order. See the note on the alteration details grid below.

  const handleGeneratePdf = async (order) => {
    setPdfLoading(order.id);
    try {
      await downloadWarehousePdf(order, null, true);
      fetchOrders();
    } catch (error) {
      console.error("PDF generation failed:", error);
    } finally {
      setPdfLoading(null);
    }
  };

  const viewParentOrder = (parentOrderId) => {
    const parentOrder = orders.find(o => o.id === parentOrderId);
    if (parentOrder) {
      setSearchQuery(parentOrder.order_no);
      setStatusTab("all");
    }
  };

  // Pagination
  const totalPages = Math.ceil(filteredOrders.length / ordersPerPage);
  const startIndex = (currentPage - 1) * ordersPerPage;
  const currentOrders = filteredOrders.slice(startIndex, startIndex + ordersPerPage);

  // Auto-fetch components for visible orders
  useEffect(() => {
    if (currentOrders && currentOrders.length > 0) {
      currentOrders.forEach(order => {
        if (!orderComponentsMap[order.id] && !componentLoadingMap[order.id]) {
          fetchComponentsForOrder(order.id);
        }
      });
    }
  }, [currentOrders]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusTab, filters, sortBy]);

  const getAlterationTypeLabel = (type) => {
    const types = {
      fitting_tightening: "Fitting Issue (Tightening)",
      fitting_loosening: "Fitting Issue (Loosening)",
      length_issue: "Length Issue",
      fabric_issue: "Fabric Issue",
      other: "Other",
    };
    return types[type] || type || "-";
  };

  return (
    <div className="wd-dashboard-wrapper">
      {PopupComponent}

      {/* ===== QC REPORT MODAL (shared) ===== */}
      {qcReportOrder && (
        <QcReportModal
          orderId={qcReportOrder.id}
          orderNo={qcReportOrder.order_no}
          onClose={() => setQcReportOrder(null)}
        />
      )}

      {/* ===== COMPONENT JOURNEY MODAL (shared) ===== */}
      {completePicker && (
        <CompletePicker
          order={completePicker.order}
          components={orderComponentsMap[completePicker.order.id] || []}
          productIdxs={completePicker.productIdxs}
          onConfirm={(picked) => runManualComplete(completePicker.order, picked)}
          onClose={() => setCompletePicker(null)}
        />
      )}
      {journeyOrder && (
        <ComponentJourneyModal
          orderNo={journeyOrder.order_no}
          components={journeyOrder.components}
          onClose={() => setJourneyOrder(null)}
        />
      )}
      {/* Skip / advance request to the Production Manager (meeting point 5). */}
      {requestOrder && (
        <StageRequestModal
          order={requestOrder}
          components={orderComponentsMap[requestOrder.id] || []}
          onClose={() => setRequestOrder(null)}
          showPopup={showPopup}
          requestedBy={currentUserEmail}
        />
      )}

      {/* HEADER */}
      <DashboardHeader
        title={dashboardTitle}
        onHome={() => setActiveTab("orders")}
        onMenuToggle={() => setShowSidebar(!showSidebar)}
        userEmail={currentUserEmail}
        onOrderClick={goToOrder}
        onLogout={handleLogout}
      />

      {/* MAIN LAYOUT */}
      <div className="wd-main-layout">

        {/* Sidebar Overlay — click outside to close on mobile/tablet */}
        {showSidebar && <div className="wd-sidebar-overlay" onClick={() => setShowSidebar(false)} />}

        {/* SIDEBAR */}
        <aside className={`wd-sidebar ${showSidebar ? "wd-open" : ""}`}>
          <nav className="wd-menu">
            {isWarehouseProdHead && (
              <a className={`wd-menu-item ${activeTab === "overview" ? "active" : ""}`}
                onClick={() => { setActiveTab("overview"); setShowSidebar(false); }}>
                Overview
              </a>
            )}
            <a className={`wd-menu-item ${activeTab === "orders" ? "active" : ""}`}
              onClick={() => { setActiveTab("orders"); setShowSidebar(false); }}>
              Order History
            </a>
            <a className={`wd-menu-item ${activeTab === "calendar" ? "active" : ""}`}
              onClick={() => { setActiveTab("calendar"); setShowSidebar(false); }}>
              Calendar
            </a>
            <a className={`wd-menu-item ${activeTab === "scan" ? "active" : ""}`}
              onClick={() => { setActiveTab("scan"); setShowSidebar(false); }}>
              Scan Station
            </a>
            {isWarehouseProdHead && (
              <a className={`wd-menu-item ${activeTab === "vendors" ? "active" : ""}`}
                onClick={() => { setActiveTab("vendors"); setShowSidebar(false); }}>
                Vendor / External
              </a>
            )}
            {isWarehouseProdHead && (
              <a className={`wd-menu-item ${activeTab === "qc_history" ? "active" : ""}`}
                onClick={() => { setActiveTab("qc_history"); setShowSidebar(false); }}>
                QC History
              </a>
            )}
            {isWarehouseProdHead && (
              <a className={`wd-menu-item ${activeTab === "rejourneys" ? "active" : ""}`}
                onClick={() => { setActiveTab("rejourneys"); setShowSidebar(false); }}>
                Re-journeys
              </a>
            )}
            <a className="wd-menu-item" onClick={handleLogout}>Log Out</a>
          </nav>
        </aside>

        {/* CONTENT AREA */}
        <div className="wd-content-area">
          {activeTab === "overview" && isWarehouseProdHead && (
            /* --wide: this tab is a card grid, not a table. The 1000px cap
               squeezed the 13 stage cards into ragged rows and left the Total
               stranded on a row of its own. */
            <div className="wd-orders-section wd-orders-section--wide">
              <div className="wd-orders-header">
                <h2 className="wd-section-title">Production Stages (Components)</h2>
                <span className="wd-orders-count">{periodScopedOrders.length} orders in your channel</span>
              </div>

              {/* Date-period filter — scopes the stage cards by piece scan time
                  (stage_updated_at) and Production Overview by order placement
                  date (created_at). Same pattern as the PM dashboard. */}
              {overviewPeriodControl}

              {overviewLoading ? (
                <p className="wd-muted" style={{ padding: "12px 2px" }}>Loading production stages…</p>
              ) : (
                <StageCountCards components={overviewComponentsInPeriod} orderStatusById={overviewOrderStatusById} onStageClick={handleStageCardClick} />
              )}

              {/* Production Overview — operational metrics for the PH's own
                  channel orders (retail for Offline, website for Online). */}
              <ProductionOverview orders={periodScopedOrders} components={overviewComponentsInPeriod} allComponents={overviewComponents} totalLabel="Total Orders (Your Channel)" />
            </div>
          )}

          {activeTab === "orders" && (
            <div className="wd-orders-section">
              {/* Header */}
              <div className="wd-orders-header">
                <h2 className="wd-section-title">Order History</h2>
                <span className="wd-orders-count">{filteredOrders.length} Orders</span>
              </div>

              {/* Search & Sort Bar */}
              <div className="wd-search-sort-bar">
                <SearchByDropdown
                  fields={WAREHOUSE_SEARCH_FIELDS}
                  selectedField={searchField}
                  onFieldChange={setSearchField}
                  query={searchQuery}
                  onQueryChange={setSearchQuery}
                  placeholder="Type to search..."
                />
                <div className="wd-sort-export">
                  <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="wd-sort-select">
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                    <option value="delivery">Delivery Date</option>
                  </select>
                  {userDesignation?.trim().toLowerCase() === "offline production head" && (
                    <button
                      className="wd-export-btn"
                      onClick={handleExportCSV}
                      title="Export current view to CSV"
                      disabled={filteredOrders.length === 0}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      Export CSV
                    </button>
                  )}
                </div>
              </div>

              {/* Status Tabs */}
              <div className="wd-status-tabs">
                {STATUS_TABS.map((tab) => (
                  <button
                    key={tab.value}
                    className={`wd-status-tab ${statusTab === tab.value ? "active" : ""}`}
                    onClick={() => setStatusTab(tab.value)}
                  >
                    {tab.label}
                    <span className="wd-tab-count">{tabCounts[tab.value]}</span>
                  </button>
                ))}
              </div>

              {/* Horizontal Filter Dropdowns */}
              <div className="wd-filter-dropdowns" ref={dropdownRef}>
                {/* Date Filter */}
                <div className="wd-filter-dropdown">
                  <button
                    className={`wd-filter-btn ${ordersTimeline !== "all" ? "active" : ""}`}
                    onClick={() => setOpenDropdown(openDropdown === "date" ? null : "date")}
                  >
                    Date Range
                    <span className="wd-dropdown-arrow">&#9662;</span>
                  </button>
                  {openDropdown === "date" && (
                    <div className="wd-dropdown-panel">
                      <div className="wd-dropdown-title">Select Period</div>
                      <PeriodFilter {...ordersPeriodProps} variant="select" label="Warehouse date:" />
                      <button className="wd-dropdown-apply" onClick={() => setOpenDropdown(null)}>Apply</button>
                    </div>
                  )}
                </div>

                {/* Price filter, amount sorts and the price chip were removed with
                    their state and logic — order value is withheld from production.
                    See utils/productionPrivacy.js */}
                {/* Priority Filter */}
                <div className="wd-filter-dropdown">
                  <button
                    className={`wd-filter-btn ${filters.priority.length > 0 ? "active" : ""}`}
                    onClick={() => setOpenDropdown(openDropdown === "priority" ? null : "priority")}
                  >
                    Priority
                    <span className="wd-dropdown-arrow">&#9662;</span>
                  </button>
                  {openDropdown === "priority" && (
                    <div className="wd-dropdown-panel">
                      <div className="wd-dropdown-title">Priority</div>
                      {["normal", "urgent"].map(opt => (
                        <label key={opt} className="wd-checkbox-label">
                          <input
                            type="checkbox"
                            checked={filters.priority.includes(opt)}
                            onChange={() => toggleFilter("priority", opt)}
                          />
                          <span>{opt.charAt(0).toUpperCase() + opt.slice(1)}</span>
                        </label>
                      ))}
                      <button className="wd-dropdown-apply" onClick={() => setOpenDropdown(null)}>Apply</button>
                    </div>
                  )}
                </div>

                {/* Order Type Filter */}
                <div className="wd-filter-dropdown">
                  <button
                    className={`wd-filter-btn ${filters.orderType.length > 0 ? "active" : ""}`}
                    onClick={() => setOpenDropdown(openDropdown === "orderType" ? null : "orderType")}
                  >
                    Order Type
                    <span className="wd-dropdown-arrow">&#9662;</span>
                  </button>
                  {openDropdown === "orderType" && (
                    <div className="wd-dropdown-panel">
                      <div className="wd-dropdown-title">Order Type</div>
                      {["standard", "custom", "alteration", "b2b", "stock"].map(opt => (
                        <label key={opt} className="wd-checkbox-label">
                          <input
                            type="checkbox"
                            checked={filters.orderType.includes(opt)}
                            onChange={() => toggleFilter("orderType", opt)}
                          />
                          <span>{opt === "b2b" ? "B2B" : opt.charAt(0).toUpperCase() + opt.slice(1)}</span>
                        </label>
                      ))}
                      <button className="wd-dropdown-apply" onClick={() => setOpenDropdown(null)}>Apply</button>
                    </div>
                  )}
                </div>

                {/* Store Filter */}
                <div className="wd-filter-dropdown">
                  <button
                    className={`wd-filter-btn ${filters.store.length > 0 ? "active" : ""}`}
                    onClick={() => setOpenDropdown(openDropdown === "store" ? null : "store")}
                  >
                    Store
                    <span className="wd-dropdown-arrow">&#9662;</span>
                  </button>
                  {openDropdown === "store" && (
                    <div className="wd-dropdown-panel">
                      <div className="wd-dropdown-title">Store</div>
                      {STORE_LABELS.map(opt => (
                        <label key={opt} className="wd-checkbox-label">
                          <input
                            type="checkbox"
                            checked={filters.store.includes(opt)}
                            onChange={() => toggleFilter("store", opt)}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                      <button className="wd-dropdown-apply" onClick={() => setOpenDropdown(null)}>Apply</button>
                    </div>
                  )}
                </div>

                {/* Stage Filter — by the order's warehouse_stage (10 V2 stages) */}
                <div className="wd-filter-dropdown">
                  <button
                    className={`wd-filter-btn ${filters.stage.length > 0 ? "active" : ""}`}
                    onClick={() => setOpenDropdown(openDropdown === "stage" ? null : "stage")}
                  >
                    Stage
                    <span className="wd-dropdown-arrow">&#9662;</span>
                  </button>
                  {openDropdown === "stage" && (
                    <div className="wd-dropdown-panel">
                      <div className="wd-dropdown-title">Production Stage</div>
                      {STAGE_GROUPS.map(g => (
                        <label key={g.key} className="wd-checkbox-label">
                          <input
                            type="checkbox"
                            checked={filters.stage.includes(g.key)}
                            onChange={() => toggleFilter("stage", g.key)}
                          />
                          <span>{g.label}</span>
                        </label>
                      ))}
                      <button className="wd-dropdown-apply" onClick={() => setOpenDropdown(null)}>Apply</button>
                    </div>
                  )}
                </div>

                {/* Salesperson Filter */}
                <div className="wd-filter-dropdown">
                  <button
                    className={`wd-filter-btn ${filters.salesperson ? "active" : ""}`}
                    onClick={() => setOpenDropdown(openDropdown === "salesperson" ? null : "salesperson")}
                  >
                    Salesperson
                    <span className="wd-dropdown-arrow">&#9662;</span>
                  </button>
                  {openDropdown === "salesperson" && (
                    <div className="wd-dropdown-panel">
                      <div className="wd-dropdown-title">Salesperson</div>
                      <select
                        value={filters.salesperson}
                        onChange={(e) => setFilters(prev => ({ ...prev, salesperson: e.target.value }))}
                        className="wd-sp-select"
                      >
                        <option value="">All Salespersons</option>
                        {salespersons.map(sp => (
                          <option key={sp} value={sp}>{sp}</option>
                        ))}
                      </select>
                      <button className="wd-dropdown-apply" onClick={() => setOpenDropdown(null)}>Apply</button>
                    </div>
                  )}
                </div>
              </div>

              {/* Applied Filter Chips */}
              {appliedFilters.length > 0 && (
                <div className="wd-applied-filters">
                  <span className="wd-applied-label">Applied:</span>
                  {appliedFilters.map((chip, i) => (
                    <span key={i} className="wd-filter-chip">
                      {chip.label}
                      <button onClick={() => removeFilter(chip.type, chip.value)}>x</button>
                    </span>
                  ))}
                  <button className="wd-clear-all" onClick={clearAllFilters}>Clear All</button>
                </div>
              )}

              <HalfMadeBanner byOrder={halfMade.byOrder} orders={orders} by={halfMade.me.email} onUsed={halfMade.reload} />

              {/* Orders List - OLD DESIGN */}
              <div className="wd-orders-scroll-container">
                {loading ? (
                  <p className="wd-loading-text">Loading orders...</p>
                ) : ordersError ? (
                  <p className="wd-no-orders">Could not load orders — {ordersError}</p>
                ) : filteredOrders.length === 0 ? (
                  <p className="wd-no-orders">No orders found.</p>
                ) : (
                  currentOrders.map((order) => {
                    const firstItem = Array.isArray(order.items) ? order.items[0] || {} : order.items || {};
                    const isAlteration = order.is_alteration;
                    const isUrgent = order.alteration_status === "upcoming_occasion" || order.is_urgent || order.order_flag === "Urgent" || order.priority === "urgent";

                    return (
                      <div
                        key={order.id}
                        data-order-id={order.id}
                        className={`wd-order-dropdown ${isAlteration ? "wd-alteration-order" : ""} ${isUrgent ? "wd-urgent-order" : ""}`}
                      >
                        {/* Order Header with Badges */}
                        <div className="wd-order-header-row">
                          <div className="wd-order-badges">
                            <h3 className="wd-dropdown-title">
                              {isAlteration ? "Alteration Order" : "Product Details"}
                            </h3>

                            {isAlteration && (
                              <span className="wd-badge wd-badge-alteration">
                                ALTERATION
                              </span>
                            )}

                            {isUrgent && (
                              <span className="wd-badge wd-badge-urgent">
                                URGENT
                              </span>
                            )}
                            {/* 
                            {order.is_rework && (
                              <span className="wd-badge wd-badge-rework">
                                REWORK
                              </span>
                            )} */}

                            {isAlteration && order.alteration_number && (
                              <span className="wd-badge wd-badge-number">
                                #{order.alteration_number}
                              </span>
                            )}

                            <DispatchBadge summary={dispatchSummary(shipmentsByOrder[order.id], (orderComponentsMap[order.id] || []).length)} />
                            <HalfMadeBadge order={order} suggestions={halfMade.byOrder[order.id]} by={halfMade.me.email} onUsed={halfMade.reload} />
                          </div>

                          <div className="wd-order-actions">
                            <span className="wd-product-count-label">
                              {Array.isArray(order.items) ? order.items.length : 1} Product{(Array.isArray(order.items) ? order.items.length : 1) !== 1 ? "s" : ""}
                            </span>
                            <button
                              className="wd-pdf-Btn"
                              onClick={() => handleGeneratePdf(order)}
                              disabled={pdfLoading === order.id}
                            >
                              {pdfLoading === order.id ? "Generating..." : "Generate PDF"}
                            </button>
                            {order.attachments && order.attachments.length > 0 && (
                              <button
                                className="ad-attachments-btn"
                                onClick={(e) => handleDownloadAttachments(e, order)}
                                disabled={attachmentLoading === order.id}
                                title={`Download ${order.attachments.length} attachment(s)`}
                              >
                                {attachmentLoading === order.id ? "..." : `📎 Attachments`}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Parent Order Link (for alterations) */}
                        {isAlteration && order.parent_order_id && (
                          <div className="wd-parent-order-link">
                            <span>Original Order: </span>
                            <button
                              className="wd-link-btn"
                              onClick={() => viewParentOrder(order.parent_order_id)}
                            >
                              View Parent Order
                            </button>
                          </div>
                        )}

                        {/* Alteration Details Section */}
                        {isAlteration && (
                          <div className="wd-alteration-details">
                            <div className="wd-alteration-grid">
                              <div className="wd-alteration-field">
                                <span className="wd-alt-label">Alteration Type:</span>
                                <span className="wd-alt-value">{getAlterationTypeLabel(order.alteration_type)}</span>
                              </div>
                              <div className="wd-alteration-field">
                                <span className="wd-alt-label">Location:</span>
                                <span className="wd-alt-value">{order.alteration_location || "-"}</span>
                              </div>
                              {/* Status is NOT editable here. Warehouse alterations
                                  mint scannable components like any other order, so
                                  their status derives from component scans. A manual
                                  dropdown existed only while alterations had no
                                  barcodes; keeping it would let a hand-picked value
                                  race the scan-derived one. In-store alterations
                                  (which have no components) never reach this
                                  dashboard — they're filtered out of every tab. */}
                            </div>

                            {order.alteration_notes && (
                              <div className="wd-alteration-notes">
                                <span className="wd-alt-label">Notes:</span>
                                <p className="wd-alt-notes-text">{order.alteration_notes}</p>
                              </div>
                            )}

                            {order.alteration_attachments && order.alteration_attachments.length > 0 && (
                              <div className="wd-alteration-attachments">
                                <span className="wd-alt-label">Attachments:</span>
                                <div className="wd-attachment-thumbnails">
                                  {order.alteration_attachments.map((url, idx) => (
                                    <img
                                      key={idx}
                                      src={url}
                                      alt={`Attachment ${idx + 1}`}
                                      className="wd-attachment-thumb"
                                      onClick={() => {
                                        setViewingImages(order.alteration_attachments);
                                        setCurrentImageIndex(idx);
                                      }}
                                    />
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="wd-dropdown-content">
                          {/* IMAGE */}
                          <div className="wd-dropdown-img">
                            {firstItem.image_url ? (
                              <img
                                src={firstItem.image_url}
                                alt={firstItem.product_name || "Product"}
                                onError={(e) => {
                                  e.target.onerror = null;
                                  e.target.src = "/placeholder.png";
                                }}
                              />
                            ) : (
                              <div className="wd-placeholder-img-box">
                                <span>No Image</span>
                              </div>
                            )}
                          </div>

                          <div className="wd-dropdown-info">
                            <p><strong className="wd-label">Order Id:</strong> {order.order_no}</p>
                            {order.is_b2b && order.po_number && (
                              <p><strong className="wd-label">PO Number:</strong> {order.po_number}</p>
                            )}
                            <p><strong className="wd-label">Product Name:</strong> {firstItem.product_name}</p>
                            {/* Only MIXED orders reach this screen with LXRTS products
                                (all-LXRTS orders are filtered out) — say so up front. */}
                            {(order.items || []).some(isLxrtsLine) && (
                              <p className="wd-lxrts-note">
                                Includes LXRTS (ready-stock) product{(order.items || []).filter(isLxrtsLine).length > 1 ? "s" : ""}:{" "}
                                {(order.items || []).filter(isLxrtsLine).map((it) => it.product_name).join(", ")} — don't produce; their pieces are tagged below.
                              </p>
                            )}

                            {/* Client & SA Name — responsive row. For exhibition orders the SA is
                                always stored as "Exhibition"; the actual person is on sb_representative_name. */}
                            {/* Client identity is withheld from production — see
                                utils/productionPrivacy.js. The SA stays: internal staff,
                                and the PH needs someone to raise queries with. */}
                            <div className="wd-info-row">
                              <p><strong className="wd-label">SA Name:</strong> {order.sb_representative_name || order.salesperson_name || order.salesperson || "-"}</p>
                            </div>

                            {/* Exhibition Name — only present on exhibition orders */}
                            {order.exb_name && (
                              <p><strong className="wd-label">Exhibition:</strong> {order.exb_name}</p>
                            )}

                            {/* Top & Bottom colors — responsive row */}
                            <div className="wd-info-row">
                              <div className="wd-color-info">
                                <p><strong className="wd-label">Top:</strong> {firstItem.top || "-"}</p>
                                {firstItem.top_color?.hex && (
                                  <>
                                    <span className="wd-color-swatch" style={{ backgroundColor: firstItem.top_color.hex }}></span>
                                    <p>{firstItem.top_color?.name}</p>
                                  </>
                                )}
                              </div>
                              <div className="wd-color-info">
                                <p><strong className="wd-label">Bottom:</strong> {firstItem.bottom || "-"}</p>
                                {firstItem.bottom_color?.hex && (
                                  <>
                                    <span className="wd-color-swatch" style={{ backgroundColor: firstItem.bottom_color.hex }}></span>
                                    <p>{firstItem.bottom_color?.name}</p>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Extras & Size — responsive row */}
                            <div className="wd-info-row">
                              {firstItem.extras && firstItem.extras.length > 0 && (
                                <p><strong className="wd-label">Extras:</strong> {firstItem.extras.map(e => e.name).join(", ")}</p>
                              )}
                              <p><strong className="wd-label">Size:</strong> {firstItem.size || "-"}</p>
                            </div>

                            <div className="wd-measurement-section">
                              <strong className="wd-label wd-measurement-label">Body Measurements:</strong>
                              <div className="wd-measurement-grid">
                                {renderMeasurements(measurementsToShow(firstItem))}
                              </div>
                            </div>

                            {/* Order Date & Delivery Date — responsive row */}
                            <div className="wd-info-row">
                              <p><strong className="wd-label">Order Date:</strong> {formatDate(order.created_at)}</p>
                              <p><strong className="wd-label">Delivery Date:</strong> {getWarehouseDate(order.delivery_date, order.created_at)}</p>
                            </div>

                            {/* Per-component barcode stage tracker — shows each
                                component's live production stage (re-enabled with the scan flow).
                                Alterations included: they mint barcodes and run the same
                                production flow, so they get the same stage badges,
                                journey and QC report as any other order. */}
                            <div className="wd-component-tracker">
                                {order.status === "cancelled" ? (
                                  <div className="wd-order-status-badge wd-status-cancelled">Cancelled</div>
                                ) : componentLoadingMap[order.id] ? (
                                  <p className="wd-comp-loading">Loading stages...</p>
                                ) : orderComponentsMap[order.id] && orderComponentsMap[order.id].length > 0 ? (
                                  <>
                                    <div className="wd-comp-list">
                                      {orderComponentsMap[order.id].map(comp => (
                                        <div key={comp.id} className={`wd-comp-row ${comp.is_delayed ? "wd-comp-delayed" : ""}`}>
                                          <div className="wd-comp-left">
                                            <span className="wd-comp-barcode">{comp.barcode}</span>
                                            <span className="wd-comp-label">{comp.component_label || comp.component_type}</span>
                                          </div>
                                          <div className="wd-comp-right">
                                            {/* "At Vendor" removed from the row — vendor + due-back
                                                now live in the View Journey modal. */}
                                            {comp.re_journey_count > 0 && (
                                              <span className="wd-comp-rework-tag">Rework {comp.re_journey_count}</span>
                                            )}
                                            {/* Mixed order: this piece belongs to an LXRTS
                                                (ready-stock) product — it already exists, so it
                                                is not produced (meeting point 44). */}
                                            {isLxrtsLine(order.items?.[comp.item_index ?? 0]) && (
                                              <span className="wd-comp-lxrts-tag" title={order.items?.[comp.item_index ?? 0]?.product_name}>
                                                LXRTS — ready stock, don't produce
                                              </span>
                                            )}
                                            <ComponentStageBadge comp={comp} />
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                    {/* completed = production finished — dispatch is a separate,
                                        later event (Packaging & Dispatch), so don't claim it. */}
                                    {order.status === "completed" && (
                                      <div className="wd-order-status-badge wd-status-completed">Completed</div>
                                    )}
                                    {order.status === "delivered" && (
                                      <div className="wd-order-status-badge wd-status-delivered">Delivered</div>
                                    )}
                                  </>
                                ) : (
                                  <div className="wd-order-status-badge wd-status-pending">
                                    {order.status === "completed" ? "Completed" :
                                      order.status === "delivered" ? "Delivered" :
                                        (order.status === "pending" || order.status === "order_received") ? "Order Received" :
                                          "Awaiting Production"}
                                  </div>
                                )}
                                {/* View Journey — full stage-by-stage flow of every
                                    component in this order (vendor trips included,
                                    shown inline on the security-gate steps). */}
                                {(orderComponentsMap[order.id] || []).length > 0 && (
                                  <button
                                    className="wd-vendor-btn"
                                    onClick={() => openJourney(order)}
                                  >
                                    View Journey
                                  </button>
                                )}
                                {/* Ask the PM to skip / advance pieces (meeting point 5) */}
                                {(orderComponentsMap[order.id] || []).length > 0 && (
                                  <button
                                    className="wd-vendor-btn"
                                    onClick={() => setRequestOrder(order)}
                                  >
                                    Request Skip / Advance
                                  </button>
                                )}
                                {/* View the QC report (QC 1 + Final QC results) for this order */}
                                <button
                                  className="wd-qc-report-btn"
                                  onClick={() => openQcReport(order)}
                                >
                                  QC Report
                                </button>
                                {/* No manual "Mark as Completed": an order completes
                                    automatically once every component is scanned through
                                    to Dispatch (DB trigger fn_sync_order_warehouse_stage).
                                    Only the manual bypass below remains, for the
                                    Production Head, when the flow can't finish normally. */}
                                {isWarehouseProdHead && !["completed", "delivered", "cancelled"].includes(order.status) && (
                                  <button
                                    className="wd-manual-complete-btn"
                                    onClick={() => markManualComplete(order)}
                                  >
                                    Mark as Completed
                                  </button>
                                )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pagination */}
              {!loading && (
                <Paginator page={currentPage} totalPages={totalPages} onChange={setCurrentPage} />
              )}
            </div>
          )}

          {/* CALENDAR TAB */}
          {activeTab === "calendar" && (
            <div className="wd-calendar-wrapper">
              <h2 className="wd-section-title">Calendar</h2>
              <div className="wd-ios-calendar">
                <div className="wd-ios-cal-header">
                  <button
                    className="wd-ios-nav-btn"
                    disabled={new Date(calendarDate).getFullYear() === 2025 && new Date(calendarDate).getMonth() === 11}
                    onClick={() => setCalendarDate(prev => {
                      const d = new Date(prev);
                      d.setMonth(d.getMonth() - 1);
                      if (d < MIN_CALENDAR_DATE) return prev;
                      return d;
                    })}
                  >
                    &#8249;
                  </button>
                  <span className="wd-ios-month-year">
                    {new Date(calendarDate).toLocaleString("default", { month: "long", year: "numeric" })}
                  </span>
                  <button
                    className="wd-ios-nav-btn"
                    onClick={() => setCalendarDate(prev => {
                      const d = new Date(prev);
                      d.setMonth(d.getMonth() + 1);
                      return d;
                    })}
                  >
                    &#8250;
                  </button>
                </div>

                <div className="wd-ios-days-row">
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => (
                    <div key={day} className="wd-ios-day-label">{day}</div>
                  ))}
                </div>

                <div className="wd-ios-date-grid">
                  {(() => {
                    const year = new Date(calendarDate).getFullYear();
                    const month = new Date(calendarDate).getMonth();
                    const firstDayOfMonth = new Date(year, month, 1).getDay();
                    const daysInMonth = new Date(year, month + 1, 0).getDate();
                    const totalCells = Math.ceil((firstDayOfMonth + daysInMonth) / 7) * 7;

                    return Array.from({ length: totalCells }).map((_, i) => {
                      const date = i - firstDayOfMonth + 1;
                      if (date <= 0 || date > daysInMonth) {
                        return <div key={i} className="wd-ios-date-cell wd-ios-empty" />;
                      }
                      const currentDay = new Date(year, month, date);
                      const fullDate = formatDate(currentDay);
                      const todayDate = formatDate(new Date());
                      const isToday = fullDate === todayDate;
                      const isSelected = selectedCalendarDate === fullDate;
                      const orderCount = ordersByDate[fullDate] || 0;
                      const hasStock = stockOrderDates.has(fullDate);

                      return (
                        <div
                          key={i}
                          className={`wd-ios-date-cell ${isToday ? "wd-ios-today" : ""} ${isSelected ? "wd-ios-selected" : ""} ${orderCount > 0 ? "wd-ios-has-orders" : ""}`}
                          onClick={() => setSelectedCalendarDate(fullDate)}
                        >
                          <span className="wd-ios-date-num">{date}</span>
                          {orderCount > 0 && <span className="wd-ios-order-count">{orderCount}</span>}
                          {hasStock && <span className="wd-ios-stock-dot" title="Stock order on this date" />}
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              {selectedCalendarDate && (
                <div className="wd-calendar-orders-section">
                  <div className="wd-calendar-header">
                    <span className="wd-calendar-title">
                      Orders for {selectedCalendarDate} ({visibleOrders.filter(o => getWarehouseDateForCalendar(o.delivery_date, o.created_at) === selectedCalendarDate).length})
                    </span>
                  </div>
                  <div className="wd-calendar-orders-list">
                    {visibleOrders.filter(o => getWarehouseDateForCalendar(o.delivery_date, o.created_at) === selectedCalendarDate).length === 0 ? (
                      <p className="wd-no-orders">No orders scheduled for this date</p>
                    ) : (
                      visibleOrders
                        .filter(o => getWarehouseDateForCalendar(o.delivery_date, o.created_at) === selectedCalendarDate)
                        .map((order) => (
                          <div
                            className="wd-calendar-order-item wd-calendar-order-clickable"
                            key={order.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => goToOrder(order.id, order.order_no)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                goToOrder(order.id, order.order_no);
                              }
                            }}
                          >
                            <p><b>Order No:</b> {order.order_no}</p>
                            {order.is_b2b && order.po_number && (
                              <p><b>PO Number:</b> {order.po_number}</p>
                            )}
                            <p><b>Status:</b> {order.status === "pending" || order.status === "order_received" || !order.status ? "Order Received" : order.status}</p>
                          </div>
                        ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          {activeTab === "scan" && (
            <ScanStation
              currentUserEmail={currentUserEmail}
              allowedStations={assignedStations}
              allowStageRequest
            />
          )}
          {activeTab === "vendors" && isWarehouseProdHead && (
            <ProductionHeadVendors currentUserEmail={currentUserEmail} channel="retail" />
          )}
          {activeTab === "qc_history" && isWarehouseProdHead && (
            <div className="wd-orders-section wd-orders-section--wide">
              <div className="wd-orders-header">
                <h2 className="wd-section-title">QC History</h2>
                <span className="wd-orders-count">{scopedOrders.length} orders in your channel</span>
              </div>
              <QcHistoryPanel records={qcHistory} loading={qcHistoryLoading} />
            </div>
          )}
          {activeTab === "rejourneys" && isWarehouseProdHead && (
            <div className="wd-orders-section wd-orders-section--wide">
              <div className="wd-orders-header">
                <h2 className="wd-section-title">Re-journeys</h2>
                <span className="wd-orders-count">Currently in rework · your channel</span>
              </div>
              <ReJourneyPanel rows={reJourneys} loading={reJourneysLoading} />
            </div>
          )}
        </div>
      </div>

      {/* QC Fail Popup — REMOVED (migration 52).
          Dead code: it drove the retired orders.warehouse_stage model and
          offered a Scrap outcome that no longer exists. QC fail/dispose now
          lives in ScanStation.jsx against order_components. */}

      {/* Image Viewer Modal */}
      {viewingImages && (
        <div className="wd-image-modal" onClick={() => setViewingImages(null)}>
          <div className="wd-image-modal-content" onClick={(e) => e.stopPropagation()}>
            <button className="wd-image-close" onClick={() => setViewingImages(null)}>x</button>
            <img src={viewingImages[currentImageIndex]} alt="Attachment" className="wd-image-full" />
            {viewingImages.length > 1 && (
              <div className="wd-image-nav">
                <button onClick={() => setCurrentImageIndex((prev) => (prev - 1 + viewingImages.length) % viewingImages.length)}>
                  &#8592;
                </button>
                <span>{currentImageIndex + 1} / {viewingImages.length}</span>
                <button onClick={() => setCurrentImageIndex((prev) => (prev + 1) % viewingImages.length)}>
                  &#8594;
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default WarehouseDashboard;