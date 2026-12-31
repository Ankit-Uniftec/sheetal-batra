import React, { useState, useEffect, useMemo, useCallback } from "react";
import ItemPhoto from "../../components/ItemPhoto";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { isAssignedToHead } from "../../utils/stockProductionHead";
import { isAmbawattaProductionOrder } from "../../utils/ambawattaProduction";
import "./B2bProductionDashboard.css";
import formatDate from "../../utils/formatDate";
// Production works to the WAREHOUSE deadline (T-2), never the customer's
// promised delivery_date — see utils/productionPrivacy.js.
import { getWarehouseDate } from "../../utils/warehouseDate";
import { downloadWarehousePdf } from "../../utils/pdfLazy";
import DashboardHeader from "../../components/DashboardHeader";
import ProductionHeadVendors from "../../components/ProductionHeadVendors";
import "../../components/ProductionHeadVendors.css";
import ComponentStageBadge from "../../components/ComponentStageBadge";
import ComponentJourneyModal from "../../components/ComponentJourneyModal";
import StageRequestModal from "../../components/StageRequestModal";
import { usePopup } from "../../components/Popup";
import { isAllLxrtsOrder, isLxrtsLine } from "../../utils/lxrtsProduct.mjs";
import useShipmentsByOrder from "../../hooks/useShipmentsByOrder";
import { dispatchSummary } from "../../utils/shipmentStatus";
import DispatchBadge from "../../components/DispatchBadge";
import useHalfMadeSuggestions from "../../hooks/useHalfMadeSuggestions";
import { HalfMadeBadge, HalfMadeBanner } from "../../components/HalfMadeSuggestion";
import useTabParam from "../../hooks/useTabParam";
import useFilterParam from "../../hooks/useFilterParam";
import Paginator from "../../components/Paginator";
import StageCountCards from "../../components/StageCountCards";
import ProductionOverview from "../../components/ProductionOverview";
import CompletePicker from "../../components/CompletePicker";
import QcHistoryPanel from "../../components/QcHistoryPanel";
import ReJourneyPanel from "../../components/ReJourneyPanel";
import { getStageLabel, getStageGroupKey, enrichComponentsWithMovements, classifyComponentForStageCard, STAGE_GROUPS } from "../../utils/barcodeService";
import { fetchQcRecords } from "../../utils/qcHistory";
import { fetchReJourneys } from "../../utils/reJourneys";
import { runManualCompleteWithOverride } from "../../utils/manualComplete";
import { isB2bStockOrderRow } from "../../utils/b2bStockOrder";
import { usePeriodFilter } from "../../components/PeriodFilter";
import { uniqueMerchandiserNames, isSameMerchandiser } from "../../utils/merchandiserName";
import { POST_DISPATCH_TYPES, postDispatchLabel, fetchPostDispatchActions, groupActionsByOrder } from "../../utils/postDispatch";
import { storeNameOf } from "../../utils/stores";

// Garment piece + its colour — "Short Kurta ● Mint Green" — matching how the
// PM / Merchandiser order cards render top and bottom.
// Colours come in TWO shapes: top/bottom are { name, hex } objects, but
// dupatta_color is a bare name string (the dupatta_colors table stores no hex).
// Guarding on hex alone would drop the dupatta colour entirely, so the swatch
// is optional and the NAME is what always renders.
function GarmentValue({ name, color }) {
    const colorName = typeof color === "object" ? color?.name : color;
    const colorHex = typeof color === "object" ? color?.hex : "";
    return (
        <>
            {name || "—"}
            {colorName && (
                <>
                    {colorHex && <span style={{ display: "inline-block", width: 12, height: 12, backgroundColor: colorHex, borderRadius: "50%", marginLeft: 6, border: "1px solid #ccc", verticalAlign: "middle" }} />}
                    <span style={{ marginLeft: 4 }}>{colorName}</span>
                </>
            )}
        </>
    );
}

export default function B2bProductionDashboard() {
    const navigate = useNavigate();

    // Tab in the URL (?tab=...) so Back from /b2b-order-view returns to the tab
    // the user left, instead of resetting to "dashboard".
    const [activeTab, setActiveTab] = useTabParam("dashboard");
    const [qcHistory, setQcHistory] = useState([]);
    const [qcHistoryLoading, setQcHistoryLoading] = useState(false);
    const [reJourneys, setReJourneys] = useState([]);
    const [reJourneysLoading, setReJourneysLoading] = useState(false);
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [orders, setOrders] = useState([]);
    const [components, setComponents] = useState([]); // order_components for the journey row
    // Order whose full component journey is open (shared ComponentJourneyModal).
    const [journeyOrder, setJourneyOrder] = useState(null); // { order_no, components }
    const openJourney = (order, comps) => setJourneyOrder({ order_no: order.order_no, components: comps || [] });
    // Skip / advance request to the Production Manager (meeting point 5).
    const [requestOrder, setRequestOrder] = useState(null);
    const { showPopup, PopupComponent } = usePopup();
    const [vendorMap, setVendorMap] = useState({});
    const [loading, setLoading] = useState(true);
    const [showSidebar, setShowSidebar] = useState(false);
    const [pdfLoading, setPdfLoading] = useState(null);

    // Mark as Completed confirm modal
    const [manualCompleteOrder, setManualCompleteOrder] = useState(null);
    const [completePicker, setCompletePicker] = useState(null); // { order, productIdxs }
    const [manualCompleteProcessing, setManualCompleteProcessing] = useState(false);
    const [manualCompleteError, setManualCompleteError] = useState("");

    // Calendar
    const [calendarDate, setCalendarDate] = useState(() => new Date());
    const [selectedCalendarDate, setSelectedCalendarDate] = useState(null);

    // All Orders tab
    const [orderSearch, setOrderSearch] = useFilterParam("q", "");
    const [prodFilter, setProdFilter] = useState("all");
    const [currentPage, setCurrentPage] = useState(1);
    const ORDERS_PER_PAGE = 20;

    // Queue tab
    const [queueSearch, setQueueSearch] = useState("");
    const [queueType, setQueueType] = useState("all");
    const [queuePage, setQueuePage] = useState(1);

    // In Production tab
    const [inprodSearch, setInprodSearch] = useState("");
    const [inprodType, setInprodType] = useState("all");
    const [inprodPage, setInprodPage] = useState(1);

    // Dispatch tab
    const [dispatchSearch, setDispatchSearch] = useState("");
    const [dispatchType, setDispatchType] = useState("all");
    const [dispatchSection, setDispatchSection] = useState("ready");
    const [dispatchPage, setDispatchPage] = useState(1);

    // All Orders type filter
    const [allTypeFilter, setAllTypeFilter] = useFilterParam("type", "all");
    const [merchandiserFilter, setMerchandiserFilter] = useFilterParam("merch", "all");
    // Post Dispatch Actions (point #1): read-only here. Merchandisers record them.
    const [postDispatchFilter, setPostDispatchFilter] = useFilterParam("postDispatch", "all");
    const [postDispatchByOrder, setPostDispatchByOrder] = useState({});
    useEffect(() => {
        fetchPostDispatchActions()
            .then((rows) => setPostDispatchByOrder(groupActionsByOrder(rows)))
            .catch((err) => console.warn("Post dispatch actions not loaded:", err.message));
    }, []);
    // Order-date scope for the All Orders list — shared PeriodFilter (select variant).
    const {
        control: ordersPeriodControl, timeline: ordersTimeline,
        inPeriod: inOrdersPeriod, range: ordersPeriodRange, props: ordersPeriodProps,
    // No label: every sibling control in this toolbar is a self-describing
    // "All Status"/"All Types" select, and the caption both read as clutter and
    // wrapped onto its own line — pushing the date select below the row while
    // its siblings stayed put. The "All time" option names the control already.
    } = usePeriodFilter("all", { variant: "select", label: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { setCurrentPage(1); }, [ordersPeriodRange]);
    // Stage-card drill-through: filter the All Orders list to a stage (and kind).
    const [stageFilter, setStageFilter] = useState(null);      // stage group key or null
    const [stageKindFilter, setStageKindFilter] = useState("both"); // 'both' | 'internal' | 'external'

    // Overview date-period filter for the stage cards (by piece scan time, not
    // order placement date — same pattern as PM / Offline PH dashboards).
    const { control: overviewPeriodControl, inPeriod: inOverviewPeriod } = usePeriodFilter("all", { variant: "pills" });

    // ==================== FETCH DATA ====================
    const loadAllData = useCallback(async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser();
            if (!user) {
                navigate("/login", { replace: true });
                return;
            }

            // ✅ Role check - only production users allowed
            const { data: roleCheck } = await supabase
                .from("salesperson")
                .select("role")
                .eq("email", user.email?.toLowerCase())
                .single();

            if (!roleCheck || roleCheck.role !== "production") {
                await supabase.auth.signOut();
                navigate("/login", { replace: true });
                return;
            }

            setUser(user);

            // Comms orders reach this dashboard by ASSIGNMENT, and the Comms
            // form stores the owner's designation (not an email — those dropdown
            // addresses are not real logins). Match on this head's designation,
            // and on the legacy email for the handful of rows written before
            // the form changed.
            const COMMS_ASSIGN_DESIGNATION = "B2B Production Head";
            const COMMS_ASSIGN_LEGACY_EMAIL = "production1.sheetalbatra@gmail.com";
            // Same designation, different column: stock orders raised in ANY
            // channel and pointed at this head via the stock-order head picker.
            const B2B_HEAD_DESIGNATION = "B2B Production Head";

            const [profileResult, ordersResult] = await Promise.all([
                supabase.from("salesperson").select("*").eq("email", user.email?.toLowerCase()).maybeSingle(),
                // Paged: Supabase caps unpaged queries at 1000 rows — with newest-first
                // ordering that silently dropped the OLDEST B2B orders once the total
                // crossed 1000 (the legacy Jan-Feb orders vanished from page 50 onward).
                // Also pulls Comms orders assigned to THIS production head. Comms
                // orders stay is_b2b = false (they must keep reporting as Comms
                // revenue on the SB-COM- prefix) — the Comms order form's "Order
                // Assign" is what puts the order on this dashboard. See the
                // designation constants above for why it is matched by
                // designation and not by email.
                // The third OR term is the stock-order head override: a RETAIL
                // stock order (SB-STOCK-…, is_b2b = false) that an SA explicitly
                // assigned to this head. Without it such an order exists but is
                // invisible here, because every other term keys off is_b2b.
                // Additive — it stays on the offline head's and the SA's
                // dashboards too. See utils/stockProductionHead.js.
                fetchAllRows("orders", (q) => q
                    .select("*")
                    .or(`is_b2b.eq.true,comms_order_assign.eq."${COMMS_ASSIGN_DESIGNATION}",comms_order_assign.eq.${COMMS_ASSIGN_LEGACY_EMAIL},production_head_designation.eq."${B2B_HEAD_DESIGNATION}"`)
                    .order("created_at", { ascending: false }))
            ]);

            if (profileResult.data) setProfile(profileResult.data);
            // A rejected orders query used to fall straight through the
            // `if (ordersResult.data)` below and render as an EMPTY dashboard —
            // indistinguishable from "no orders", with nothing in the console.
            if (ordersResult.error) console.error("orders fetch failed:", ordersResult.error.message);
            if (ordersResult.data) {
                // Production head only sees approved orders. B2B orders always
                // carry an approval_status; a Comms order only gets one when it
                // trips the >Rs 35,000 gate (CommsReviewOrder writes null below
                // it), so a null status on a Comms row means "no approval needed"
                // — treat it as approved or every assigned Comms order vanishes.
                //
                // A stock order assigned to this head via the head picker is the
                // THIRD case with no approval to wait for, and it needs its own
                // branch for a non-obvious reason.
                //
                // A RETAIL stock order is placed through ReviewDetail, which
                // never writes approval_status — retail has no approval concept,
                // only B2B and Comms do. But the COLUMN DEFAULTS TO 'pending' in
                // the DB, so the row does not arrive null: it arrives 'pending',
                // indistinguishable from a B2B order genuinely awaiting the
                // merchandiser. Verified against live data — every SB-DLC- and
                // SB-STOCK- row reads 'pending', while B2B stock is explicitly
                // set 'approved' by B2bReviewOrder.
                //
                // So this branch must NOT test !approval_status the way the
                // comms branch does; a retail stock order would never pass.
                // Internal stock has no counterparty to approve it (the same
                // reasoning db/…/v2/54 uses to auto-approve B2B stock), so the
                // default 'pending' is noise, not a real pending decision — the
                // only status that must still hide the order is an explicit
                // rejection.
                const approvedOrders = ordersResult.data.filter(o =>
                    // An order whose EVERY product is LXRTS (ready stock) has
                    // nothing to produce, so it is kept off this production
                    // screen (meeting point 44). Mixed orders stay; their LXRTS
                    // pieces are tagged on the card.
                    !isAllLxrtsOrder(o) &&
                    // Ambawatta orders belong to the Ambawatta Production Head
                    // only (utils/ambawattaProduction.js) — e.g. a B2B stock
                    // order assigned to that head.
                    !isAmbawattaProductionOrder(o) && (
                    o.approval_status === "approved" ||
                    (o.is_comms && !o.approval_status) ||
                    (isAssignedToHead(o, B2B_HEAD_DESIGNATION) &&
                     o.approval_status !== "rejected"))
                );
                setOrders(approvedOrders);
                const vendorIds = [...new Set(approvedOrders.map(o => o.vendor_id).filter(Boolean))];
                if (vendorIds.length > 0) {
                    const { data: vData } = await supabase
                        .from("vendors")
                        .select("id, store_brand_name, vendor_code, location")
                        .in("id", vendorIds);
                    const vMap = {};
                    (vData || []).forEach(v => { vMap[v.id] = v; });
                    setVendorMap(vMap);
                }

                // Per-piece components for the order-card journey row. Fetch ALL
                // B2B components, paged past the 1000-row cap, and group by
                // order_id client-side (componentsByOrder). We deliberately do
                // NOT use .in(order_id, [...all ids]) — on a busy live DB that
                // list is huge and the request silently fails/truncates (which
                // is why the journey showed on UAT but not on live). Mirrors the
                // working Production Manager dashboard fetch.
                {
                    const PAGE = 1000;
                    let all = [];
                    let from = 0;
                    // eslint-disable-next-line no-constant-condition
                    while (true) {
                        const { data: cData, error: cErr } = await supabase
                            .from("order_components")
                            .select("id, order_id, barcode, component_type, component_label, current_stage, previous_stage, item_index, is_outside_wh, vendor_name, vendor_location, vendor_exit_at, stage_updated_at, re_journey_count, stage_pass_counts, is_rework, is_active, channel_key")
                            .order("created_at", { ascending: false })
                            .range(from, from + PAGE - 1);
                        if (cErr) { console.warn("order_components fetch failed:", cErr.message); break; }
                        if (!cData || cData.length === 0) break;
                        all = [...all, ...cData];
                        if (cData.length < PAGE) break;
                        from += PAGE;
                    }
                    // Keep ONLY components of THIS dashboard's B2B (approved)
                    // orders. The query above pages the whole order_components
                    // table (no server-side order filter — a big .in() list
                    // truncates on live), so we scope it here. Without this the
                    // "Orders by Production Stage" cards would count every piece
                    // in the system, not just B2B.
                    const b2bOrderIds = new Set(approvedOrders.map(o => o.id));
                    all = all.filter(c => b2bOrderIds.has(c.order_id));
                    // Attach stages_outside for pieces out at a vendor so the badge
                    // reads "Out to Vendor (Embroidery)" (shared helper — one impl).
                    all = await enrichComponentsWithMovements(all);
                    setComponents(all);
                }
            }
            setLoading(false);
        } catch (err) {
            console.error("Load error:", err);
            setLoading(false);
        }
    }, []);

    useEffect(() => { loadAllData(); }, [loadAllData]);

    // Load QC records for this B2B PH's orders when the QC History tab opens.
    useEffect(() => {
        if (activeTab !== "qc_history") return;
        let cancelled = false;
        (async () => {
            setQcHistoryLoading(true);
            const recs = await fetchQcRecords({ orderIds: orders.map((o) => o.id) });
            if (!cancelled) { setQcHistory(recs); setQcHistoryLoading(false); }
        })();
        return () => { cancelled = true; };
    }, [activeTab, orders]);

    // Load live re-journeys for this B2B PH's orders when the tab opens.
    useEffect(() => {
        if (activeTab !== "rejourneys") return;
        let cancelled = false;
        (async () => {
            setReJourneysLoading(true);
            const rows = await fetchReJourneys({ orderIds: orders.map((o) => o.id) });
            if (!cancelled) { setReJourneys(rows); setReJourneysLoading(false); }
        })();
        return () => { cancelled = true; };
    }, [activeTab, orders]);

    // ==================== PRODUCTION STAGE HELPERS ====================
    // The dashboard segments orders by their REAL barcode production stage
    // (order.warehouse_stage, maintained by the DB trigger from component
    // stages) — NOT a manual status. Bucket an order into one of:
    //   queue         — not started yet (no stage / order_received)
    //   in_production — a component is somewhere in the flow (cloth issue..final QC)
    //   ready         — reached packaging, not yet dispatched
    //   dispatched    — fully dispatched, OR the order is completed/delivered
    //                   (covers Mark as Completed + legacy PM-delivered).
    const getStageBucket = (order) => {
        const st = (order.status || "").toLowerCase();
        if (st === "completed" || st === "delivered" || st === "dispatched") return "dispatched";
        const ws = order.warehouse_stage;
        if (ws === "dispatched") return "dispatched";
        if (ws === "packaging_dispatch") return "ready";
        const group = getStageGroupKey(ws); // null for order_received/none/legacy
        return group ? "in_production" : "queue";
    };

    // Per-order component lookup for the card journey row (O(1) per card),
    // sorted by item then a stable TOP -> BTM -> DUP -> EXTRA order.
    // Dispatched badge (meeting point 34): what the packaging desk has sent.
    const shipmentsByOrder = useShipmentsByOrder();
    // Half Made suggestions (Release 16).
    const halfMade = useHalfMadeSuggestions(orders);
    const componentsByOrder = useMemo(() => {
        const TYPE_ORDER = { top: 0, bottom: 1, dupatta: 2, extra: 3 };
        const map = {};
        components.forEach((c) => { (map[c.order_id] || (map[c.order_id] = [])).push(c); });
        Object.values(map).forEach((arr) => arr.sort((a, b) =>
            (a.item_index ?? 0) - (b.item_index ?? 0) ||
            (TYPE_ORDER[a.component_type] ?? 9) - (TYPE_ORDER[b.component_type] ?? 9)
        ));
        return map;
    }, [components]);

    // order_id -> status, so bypass-completed orders' pieces land under
    // Packaging & Dispatch on the stage cards, not their stalled stage.
    const orderStatusById = useMemo(() => {
        const m = {};
        orders.forEach((o) => { m[o.id] = o.status; });
        return m;
    }, [orders]);

    // Components whose stage activity (stage_updated_at) falls in the selected
    // Overview period — powers the stage cards. Filtered by the PIECE's own
    // scan time, not its order's created_at, so a scan today on an old order
    // shows up under "Today".
    const componentsInPeriod = useMemo(
        () => components.filter((c) => inOverviewPeriod(c.stage_updated_at || c.created_at)),
        [components, inOverviewPeriod]
    );

    // order_id -> { stageKey: Set('internal'|'external') }, using the SAME
    // classifier the cards use, so clicking a card / sub-count drills the order
    // list to exactly the pieces the card counted.
    const orderStageGroups = useMemo(() => {
        const map = {};
        componentsInPeriod.forEach((c) => {
            const info = classifyComponentForStageCard(c, orderStatusById[c.order_id]);
            if (!info || !info.key) return;
            const byStage = map[c.order_id] || (map[c.order_id] = {});
            (byStage[info.key] || (byStage[info.key] = new Set())).add(info.kind);
        });
        return map;
    }, [componentsInPeriod, orderStatusById]);

    // Clicking a stage card / sub-count: filter the All Orders list to that
    // stage (kind narrows to in-house / vendor) and jump to the orders tab.
    const handleStageCardClick = (stageKey, kind = "both") => {
        setStageFilter(stageKey);
        setStageKindFilter(kind);
        setProdFilter("all");
        setCurrentPage(1);
        setActiveTab("orders");
    };
    const pendingProduction = useMemo(() => orders.filter(o => getStageBucket(o) === "queue"), [orders]); // eslint-disable-line react-hooks/exhaustive-deps
    const inProduction = useMemo(() => orders.filter(o => getStageBucket(o) === "in_production"), [orders]); // eslint-disable-line react-hooks/exhaustive-deps
    const readyForDispatch = useMemo(() => orders.filter(o => getStageBucket(o) === "ready"), [orders]); // eslint-disable-line react-hooks/exhaustive-deps
    const dispatched = useMemo(() => orders.filter(o => getStageBucket(o) === "dispatched"), [orders]); // eslint-disable-line react-hooks/exhaustive-deps

    const stats = useMemo(() => {
        const salesOrders = orders.filter(o => o.b2b_order_type !== "Consignment");
        const consignmentOrders = orders.filter(o => o.b2b_order_type === "Consignment");
        return {
            total: orders.length,
            salesCount: salesOrders.length,
            // Counts now come from the real-stage buckets (below).
            pending: pendingProduction.length,   // not started
            inProd: inProduction.length,         // somewhere in the flow
            ready: readyForDispatch.length,      // at packaging
            dispatched: dispatched.length,       // dispatched / completed / delivered
            consignmentCount: consignmentOrders.length,
        };
    }, [orders, pendingProduction, inProduction, readyForDispatch, dispatched]);

    // Calendar orders by WAREHOUSE date (T-2), not the customer's delivery date.
    const ordersByDate = useMemo(() => {
        return orders.reduce((acc, order) => {
            const date = getWarehouseDate(order.delivery_date, order.created_at, null);
            if (date) acc[date] = (acc[date] || 0) + 1;
            return acc;
        }, {});
    }, [orders]);

    const uniqueMerchandisers = useMemo(() => {
        const names = uniqueMerchandiserNames(orders);
        return names.sort();
    }, [orders]);

    // ==================== FILTERED ORDERS ====================
    const filteredOrders = useMemo(() => {
        let filtered = [...orders];
        if (prodFilter === "cancelled") filtered = filtered.filter(o => (o.status || "").toLowerCase() === "cancelled");
        else if (prodFilter !== "all") filtered = filtered.filter(o => (o.status || "").toLowerCase() !== "cancelled" && getStageBucket(o) === prodFilter);
        if (allTypeFilter === "stock") filtered = filtered.filter(o => isB2bStockOrderRow(o));
        // Like "stock", "comms" is not a b2b_order_type — an assigned Comms
        // order carries a null type and is identified by is_comms.
        else if (allTypeFilter === "comms") filtered = filtered.filter(o => o.is_comms);
        else if (allTypeFilter !== "all") filtered = filtered.filter(o => !isB2bStockOrderRow(o) && !o.is_comms && o.b2b_order_type === allTypeFilter);
        if (merchandiserFilter !== "all") filtered = filtered.filter(o => isSameMerchandiser(o.merchandiser_name, merchandiserFilter));
        if (postDispatchFilter !== "all") {
            filtered = filtered.filter(o => (postDispatchByOrder[o.id] || []).some(a => postDispatchFilter === "any" || a.action_type === postDispatchFilter));
        }
        if (ordersPeriodRange) filtered = filtered.filter(o => inOrdersPeriod(o.created_at));
        if (orderSearch.trim()) {
            const q = orderSearch.toLowerCase();
            // Product included so legacy SA-placed B2B orders (no PO or vendor
            // recorded) are still findable by what they DO have. Searching by
            // CLIENT NAME was removed: matching on it confirms a customer's
            // identity even though nothing renders it (utils/productionPrivacy.js).
            filtered = filtered.filter(o =>
                o.order_no?.toLowerCase().includes(q) || o.po_number?.toLowerCase().includes(q) ||
                vendorMap[o.vendor_id]?.store_brand_name?.toLowerCase().includes(q) ||
                (o.items || []).some(it => it?.product_name?.toLowerCase().includes(q))
            );
        }
        // Stage-card drill-through: any-piece-at-stage, narrowed by kind.
        if (stageFilter) {
            filtered = filtered.filter(o => {
                const kinds = orderStageGroups[o.id]?.[stageFilter];
                if (!kinds) return false;
                if (stageKindFilter === "internal") return kinds.has("internal");
                if (stageKindFilter === "external") return kinds.has("external");
                return true;
            });
        }
        return filtered;
    }, [orders, prodFilter, allTypeFilter, merchandiserFilter, postDispatchFilter, postDispatchByOrder, ordersPeriodRange, inOrdersPeriod, orderSearch, vendorMap, stageFilter, stageKindFilter, orderStageGroups]);

    const paginatedOrders = useMemo(() => {
        const start = (currentPage - 1) * ORDERS_PER_PAGE;
        return filteredOrders.slice(start, start + ORDERS_PER_PAGE);
    }, [filteredOrders, currentPage]);

    // Helper to filter by search + type
    const applyFilters = (list, search, type) => {
        let result = [...list];
        // "stock" is not a b2b_order_type — internal stock orders carry a null
        // type and are identified by the is_stock_order flag instead.
        if (type === "stock") result = result.filter(o => isB2bStockOrderRow(o));
        else if (type === "comms") result = result.filter(o => o.is_comms);
        else if (type !== "all") result = result.filter(o => !isB2bStockOrderRow(o) && !o.is_comms && o.b2b_order_type === type);
        if (search.trim()) {
            const q = search.toLowerCase();
            result = result.filter(o =>
                o.order_no?.toLowerCase().includes(q) || o.po_number?.toLowerCase().includes(q) ||
                vendorMap[o.vendor_id]?.store_brand_name?.toLowerCase().includes(q)
            );
        }
        return result;
    };

    // Queue filtered + paginated
    const filteredQueue = useMemo(() => applyFilters(pendingProduction, queueSearch, queueType), [pendingProduction, queueSearch, queueType, vendorMap]);
    const paginatedQueue = useMemo(() => filteredQueue.slice((queuePage - 1) * ORDERS_PER_PAGE, queuePage * ORDERS_PER_PAGE), [filteredQueue, queuePage]);

    // In Production filtered + paginated
    const filteredInprod = useMemo(() => applyFilters(inProduction, inprodSearch, inprodType), [inProduction, inprodSearch, inprodType, vendorMap]);
    const paginatedInprod = useMemo(() => filteredInprod.slice((inprodPage - 1) * ORDERS_PER_PAGE, inprodPage * ORDERS_PER_PAGE), [filteredInprod, inprodPage]);

    // Dispatch filtered + paginated
    const filteredReady = useMemo(() => applyFilters(readyForDispatch, dispatchSearch, dispatchType), [readyForDispatch, dispatchSearch, dispatchType, vendorMap]);
    const filteredDispatched = useMemo(() => applyFilters(dispatched, dispatchSearch, dispatchType), [dispatched, dispatchSearch, dispatchType, vendorMap]);
    const dispatchList = useMemo(() => dispatchSection === "ready" ? filteredReady : filteredDispatched, [dispatchSection, filteredReady, filteredDispatched]);
    const paginatedDispatch = useMemo(() => dispatchList.slice((dispatchPage - 1) * ORDERS_PER_PAGE, dispatchPage * ORDERS_PER_PAGE), [dispatchList, dispatchPage]);

    // ==================== STATUS UPDATE ====================
    // Mark as Completed — production finished. Final QC is MANDATORY: the RPC
    // refuses if any piece has not passed it, and pieces land at
    // final_qc_passed, ready for Packaging & Dispatch to move them on.
    // Opens a styled confirm modal (below); the update runs in
    // confirmManualComplete.
    // Multi-product → product picker; single → the existing confirm modal.
    const markManualComplete = (order) => {
        const comps = componentsByOrder[order.id] || [];
        const productIdxs = [...new Set(comps.map((c) => c.item_index ?? 0))].sort((a, b) => a - b);
        if (productIdxs.length > 1) { setCompletePicker({ order, productIdxs }); return; }
        setManualCompleteError(""); setManualCompleteOrder(order);
    };

    // Loop the picked products through the RPC (null = whole order).
    // The B2B Production Head cannot override Final QC — only the Production
    // Manager can. Without allowOverride, a piece short of Final QC makes the
    // helper throw the RPC's "Final QC is mandatory" message (caught below).
    const runManualComplete = async (order, picked) => {
        try {
            const res = await runManualCompleteWithOverride({
                orderId: order.id,
                by: user?.email,
                picked,
            });
            if (res.cancelled) return false;
        } catch (err) {
            setManualCompleteError(err.message || "Could not complete the order.");
            return false;
        }
        loadAllData();
        return true;
    };

    const confirmManualComplete = async () => {
        if (!manualCompleteOrder) return;
        setManualCompleteProcessing(true);
        setManualCompleteError("");
        try {
            const res = await runManualCompleteWithOverride({
                orderId: manualCompleteOrder.id,
                by: user?.email,
                picked: null,
            });
            if (res.cancelled) return;   // nothing changed
            if (res.last?.order_completed) {
                setOrders(prev => prev.map(o => o.id === manualCompleteOrder.id ? { ...o, status: "completed" } : o));
            }
            setManualCompleteOrder(null);
            // Re-fetch components so the piece badges reflect the new stage live.
            loadAllData();
        } catch (err) {
            console.error("Manual complete error:", err);
            // Surface the refusal (e.g. FINAL_QC_REQUIRED) — silently failing
            // left the PH clicking a button that "did nothing".
            setManualCompleteError(err.message || "Could not complete the order.");
        } finally {
            setManualCompleteProcessing(false);
        }
    };


    // ==================== HELPERS ====================
    const handleLogout = async () => { await supabase.auth.signOut(); navigate("/login"); };
    const handleViewOrder = (orderId) => navigate(`/b2b-order-view/${orderId}`);

    const handleDownloadWarehousePdf = async (e, order) => {
        e.stopPropagation();
        setPdfLoading(order.id);
        try {
            await downloadWarehousePdf(order, null, true);
        } catch (err) {
            console.error("Warehouse PDF failed:", err);
        } finally {
            setPdfLoading(null);
        }
    };

    // Status badge label from the real bucket. For an in-production order, show
    // the actual current stage (e.g. "Embroidery") so the badge matches the
    // per-piece journey chips instead of a generic word.
    const getStageStatusLabel = (order) => {
        // Cancelled wins over any stale production stage.
        if ((order.status || "").toLowerCase() === "cancelled") return "Cancelled";
        const bucket = getStageBucket(order);
        if (bucket === "queue") return "Not Started";
        if (bucket === "ready") return "Ready for Dispatch";
        if (bucket === "dispatched") {
            const st = (order.status || "").toLowerCase();
            return st === "delivered" ? "Delivered" : "Completed";
        }
        // in_production → name the actual stage
        return getStageLabel(order.warehouse_stage) || "In Production";
    };

    const getStageStatusClass = (order) => {
        if ((order.status || "").toLowerCase() === "cancelled") return "prod-status-cancelled";
        switch (getStageBucket(order)) {
            case "in_production": return "prod-status-inprod";
            case "ready": return "prod-status-ready";
            case "dispatched": return "prod-status-dispatched";
            default: return "prod-status-pending";
        }
    };

    if (loading) return <p className="loading-text">Loading Dashboard...</p>;

    const MIN_CALENDAR_DATE = new Date(2025, 11, 1);

    return (
        <div className="prod-dashboard-wrapper">
            {/* ===== HEADER ===== */}
            <DashboardHeader
                title="B2B Production"
                onHome={() => setActiveTab("dashboard")}
                onMenuToggle={() => setShowSidebar(!showSidebar)}
                userEmail={user?.email}
                onOrderClick={handleViewOrder}
                onLogout={handleLogout}
            />

            {/* ===== GRID LAYOUT ===== */}
            <div className={`prod-grid-table ${showSidebar ? "prod-sidebar-open" : ""}`}>

                {/* ===== SIDEBAR ===== */}
                <aside className={`prod-sidebar ${showSidebar ? "prod-open" : ""}`}>
                    <nav className="prod-menu">
                        <a className={`prod-menu-item ${activeTab === "dashboard" ? "active" : ""}`} onClick={() => { setActiveTab("dashboard"); setShowSidebar(false); }}>Overview</a>
                        {/* Production Queue / In Production / Dispatch tabs hidden —
                            everything they showed is available in Order History (with
                            stage badges + status filter). The tab BLOCKS remain in
                            the code, just not linked, so they're easy to restore. */}
                        <a className={`prod-menu-item ${activeTab === "orders" ? "active" : ""}`} onClick={() => { setActiveTab("orders"); setShowSidebar(false); }}>Order History</a>
                        <a className={`prod-menu-item ${activeTab === "calendar" ? "active" : ""}`} onClick={() => { setActiveTab("calendar"); setShowSidebar(false); }}>Calendar</a>
                        <a className={`prod-menu-item ${activeTab === "vendors" ? "active" : ""}`} onClick={() => { setActiveTab("vendors"); setShowSidebar(false); }}>Vendor / External</a>
                        <a className={`prod-menu-item ${activeTab === "qc_history" ? "active" : ""}`} onClick={() => { setActiveTab("qc_history"); setShowSidebar(false); }}>QC History</a>
                        <a className={`prod-menu-item ${activeTab === "rejourneys" ? "active" : ""}`} onClick={() => { setActiveTab("rejourneys"); setShowSidebar(false); }}>Re-journeys</a>
                        <a className="prod-menu-item prod-menu-item-logout" onClick={handleLogout}>Log Out</a>
                    </nav>
                </aside>

                {/* ===== DASHBOARD TAB ===== */}
                {activeTab === "dashboard" && (
                    <>
                        {/* Orders by Production Stage — piece counts, split internal vs
                            out-at-vendor. Shown on top. B2B PH sees B2B orders only,
                            so this is already channel-scoped by the data load. Date
                            pills filter by piece scan time (stage_updated_at), not
                            order placement date. */}
                        <div className="prod-cell prod-stage-cards">
                            <div className="prod-orders-card">
                                <div className="prod-card-header">
                                    <span className="prod-card-title">Production Stages (Components)</span>
                                </div>
                                {overviewPeriodControl}
                                <StageCountCards components={componentsInPeriod} orderStatusById={orderStatusById} onStageClick={handleStageCardClick} />
                            </div>
                        </div>

                        <div className="prod-cell prod-stat-1">
                            <StatCard title="Alerts" value={stats.pending} change={`Sales Orders: ${stats.salesCount}`} highlight={stats.pending > 0} />
                        </div>
                        <div className="prod-cell prod-stat-2">
                            <StatCard title="In Production" value={stats.inProd} change={`Ready: ${stats.ready}`} />
                        </div>
                        <div className="prod-cell prod-stat-3">
                            <StatCard title="Completed" value={stats.dispatched} change={`Consignment: ${stats.consignmentCount}`} />
                        </div>

                        {/* Alerts */}
                        <aside className="prod-cell prod-pending-box">
                            <div className="prod-pending-header">
                                <span className="prod-pending-title">Alerts</span>
                                <button className="prod-view-btn" onClick={() => setActiveTab("orders")}>View All</button>
                            </div>
                            <div className="prod-pending-body">
                                {pendingProduction.length === 0 ? (
                                    <p className="prod-muted">{"\u2728"} No pending orders!</p>
                                ) : (
                                    pendingProduction.slice(0, 8).map(order => (
                                        <div key={order.id} className="prod-pending-item">
                                            <div className="prod-pending-top">
                                                <b className="prod-gold-text">{order.order_no}</b>
                                                <span className={`prod-type-tag ${isB2bStockOrderRow(order) ? "prod-tag-stock" : order.b2b_order_type === "Buyout" ? "prod-tag-buyout" : "prod-tag-consignment"}`}>{isB2bStockOrderRow(order) ? "Stock" : (order.b2b_order_type || "\u2014")}</span>
                                            </div>
                                            {!isB2bStockOrderRow(order) && (
                                                <p style={{ fontSize: 12, color: "#777", margin: "2px 0" }}>{vendorMap[order.vendor_id]?.store_brand_name || "\u2014"}</p>
                                            )}
                                            <div className="prod-pending-btns">
                                                <button className="prod-detail-sm" onClick={() => handleViewOrder(order.id)}>View</button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </aside>

                        {/* Recent Orders */}
                        <div className="prod-cell prod-recent-orders">
                            <div className="prod-orders-card">
                                <div className="prod-card-header">
                                    <span className="prod-card-title">Recent Orders ({orders.slice(0, 10).length})</span>
                                    <button className="prod-view-btn" onClick={() => setActiveTab("orders")}>View All</button>
                                </div>
                                <div className="prod-cardbox">
                                    {orders.length === 0 ? (<p className="prod-muted">No approved orders yet</p>) : (
                                        orders.slice(0, 10).map(o => {
                                            return (
                                                <div className="prod-order-item" key={o.id} onClick={() => handleViewOrder(o.id)} style={{ cursor: "pointer" }}>
                                                    {/* Stock orders have no PO / vendor / type \u2014 print the order no alone
                                                        rather than three em-dashes. */}
                                                    {isB2bStockOrderRow(o) ? (
                                                        <p><b>Order No:</b> {o.order_no} &nbsp;|&nbsp; <b>Type:</b> Stock</p>
                                                    ) : (
                                                        <>
                                                            <p><b>Order No:</b> {o.order_no} &nbsp;|&nbsp; <b>PO:</b> {o.po_number || "\u2014"}</p>
                                                            <p><b>Vendor:</b> {vendorMap[o.vendor_id]?.store_brand_name || "\u2014"} &nbsp;|&nbsp; <b>Type:</b> {o.b2b_order_type || "\u2014"}</p>
                                                        </>
                                                    )}
                                                    <p><b>Order Date:</b> {formatDate(o.created_at) || "\u2014"} &nbsp;|&nbsp; <b>Dispatch by:</b> {getWarehouseDate(o.delivery_date, o.created_at)}</p>
                                                    <p><b>Status:</b> <span className={getStageStatusClass(o)}>{getStageStatusLabel(o)}</span></p>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Production Overview — operational metrics for THIS
                            dashboard's B2B orders (single channel, no channel split). */}
                        <div className="prod-cell prod-overview-cell">
                            <ProductionOverview orders={orders} components={componentsInPeriod} allComponents={components} totalLabel="Total B2B Orders" />
                        </div>
                    </>
                )}

                {/* ===== PRODUCTION QUEUE TAB ===== */}
                {activeTab === "queue" && (
                    <div className="prod-tab-wrapper">
                        <h2 className="prod-tab-title">Production Queue ({pendingProduction.length})</h2>
                        <HalfMadeBanner byOrder={halfMade.byOrder} orders={orders} by={halfMade.me.email} onUsed={halfMade.reload} />
                        <div className="prod-filters-row">
                            <input type="text" placeholder="Search order #, PO, vendor..." value={queueSearch} onChange={(e) => { setQueueSearch(e.target.value); setQueuePage(1); }} className="prod-search-input" />
                            <select value={queueType} onChange={(e) => { setQueueType(e.target.value); setQueuePage(1); }} className="prod-filter-select">
                                <option value="all">All Types</option>
                                <option value="Buyout">Buyout</option>
                                <option value="Consignment">Consignment</option>
                                <option value="stock">Stock</option>
                                <option value="comms">Comms</option>
                            </select>
                        </div>
                        {filteredQueue.length === 0 ? (
                            <p className="prod-muted" style={{ padding: 40, textAlign: "center" }}>{"\u2728"} No orders pending production!</p>
                        ) : (
                            <div className="prod-list-scroll">
                                {paginatedQueue.map(order => <OrderCard key={order.id} postDispatch={postDispatchByOrder[order.id]} order={order} vendorMap={vendorMap} components={componentsByOrder[order.id] || []} shipments={shipmentsByOrder[order.id]} halfMade={halfMade} onJourney={openJourney} onRequest={setRequestOrder} onManualComplete={markManualComplete} onView={handleViewOrder} getStageStatusClass={getStageStatusClass} getStageStatusLabel={getStageStatusLabel} onWarehousePdf={handleDownloadWarehousePdf} pdfLoading={pdfLoading} />)}
                                <Paginator page={queuePage} totalPages={Math.ceil(filteredQueue.length / ORDERS_PER_PAGE)} onChange={setQueuePage} />
                            </div>
                        )}
                    </div>
                )}

                {/* ===== IN PRODUCTION TAB ===== */}
                {activeTab === "inprod" && (
                    <div className="prod-tab-wrapper">
                        <h2 className="prod-tab-title">In Production ({inProduction.length})</h2>
                        <div className="prod-filters-row">
                            <input type="text" placeholder="Search order #, PO, vendor..." value={inprodSearch} onChange={(e) => { setInprodSearch(e.target.value); setInprodPage(1); }} className="prod-search-input" />
                            <select value={inprodType} onChange={(e) => { setInprodType(e.target.value); setInprodPage(1); }} className="prod-filter-select">
                                <option value="all">All Types</option>
                                <option value="Buyout">Buyout</option>
                                <option value="Consignment">Consignment</option>
                                <option value="stock">Stock</option>
                                <option value="comms">Comms</option>
                            </select>
                        </div>
                        {filteredInprod.length === 0 ? (
                            <p className="prod-muted" style={{ padding: 40, textAlign: "center" }}>No orders in production</p>
                        ) : (
                            <div className="prod-list-scroll">
                                {paginatedInprod.map(order => <OrderCard key={order.id} postDispatch={postDispatchByOrder[order.id]} order={order} vendorMap={vendorMap} components={componentsByOrder[order.id] || []} shipments={shipmentsByOrder[order.id]} halfMade={halfMade} onJourney={openJourney} onRequest={setRequestOrder} onManualComplete={markManualComplete} onView={handleViewOrder} getStageStatusClass={getStageStatusClass} getStageStatusLabel={getStageStatusLabel} onWarehousePdf={handleDownloadWarehousePdf} pdfLoading={pdfLoading} />)}
                                <Paginator page={inprodPage} totalPages={Math.ceil(filteredInprod.length / ORDERS_PER_PAGE)} onChange={setInprodPage} />
                            </div>
                        )}
                    </div>
                )}

                {/* ===== DISPATCH TAB ===== */}
                {activeTab === "dispatch" && (
                    <div className="prod-tab-wrapper">
                        <h2 className="prod-tab-title">Dispatch</h2>
                        <div className="prod-dispatch-stats">
                            <div className="prod-dstat"><span className="prod-dstat-val">{stats.ready}</span><span className="prod-dstat-label">Ready for Dispatch</span></div>
                            <div className="prod-dstat"><span className="prod-dstat-val">{stats.dispatched}</span><span className="prod-dstat-label">Dispatched</span></div>
                        </div>
                        <div className="prod-filters-row">
                            <input type="text" placeholder="Search order #, PO, vendor..." value={dispatchSearch} onChange={(e) => { setDispatchSearch(e.target.value); setDispatchPage(1); }} className="prod-search-input" />
                            <select value={dispatchType} onChange={(e) => { setDispatchType(e.target.value); setDispatchPage(1); }} className="prod-filter-select">
                                <option value="all">All Types</option>
                                <option value="Buyout">Buyout</option>
                                <option value="Consignment">Consignment</option>
                                <option value="stock">Stock</option>
                                <option value="comms">Comms</option>
                            </select>
                            <select value={dispatchSection} onChange={(e) => { setDispatchSection(e.target.value); setDispatchPage(1); }} className="prod-filter-select">
                                <option value="ready">Ready for Dispatch</option>
                                <option value="dispatched">Dispatched</option>
                            </select>
                        </div>
                        {dispatchList.length === 0 ? (
                            <p className="prod-muted" style={{ padding: 40, textAlign: "center" }}>No {dispatchSection === "ready" ? "orders ready for dispatch" : "dispatched orders"}</p>
                        ) : (
                            <div className="prod-list-scroll">
                                {paginatedDispatch.map(order => (
                                    <OrderCard key={order.id} postDispatch={postDispatchByOrder[order.id]} order={order} vendorMap={vendorMap} components={componentsByOrder[order.id] || []} shipments={shipmentsByOrder[order.id]} halfMade={halfMade} onJourney={openJourney} onRequest={setRequestOrder} onManualComplete={markManualComplete} onView={handleViewOrder}
                                        getStageStatusClass={getStageStatusClass} getStageStatusLabel={getStageStatusLabel} onWarehousePdf={handleDownloadWarehousePdf} pdfLoading={pdfLoading} />
                                ))}
                                <Paginator page={dispatchPage} totalPages={Math.ceil(dispatchList.length / ORDERS_PER_PAGE)} onChange={setDispatchPage} />
                            </div>
                        )}
                    </div>
                )}

                {/* ===== ALL ORDERS TAB ===== */}
                {activeTab === "orders" && (
                    <div className="prod-tab-wrapper">
                        <h2 className="prod-tab-title">All Orders</h2>
                        <div className="prod-filters-row" style={{ flexWrap: "wrap" }}>
                            <input type="text" placeholder="Search order #, PO, vendor..." value={orderSearch} onChange={(e) => { setOrderSearch(e.target.value); setCurrentPage(1); }} className="prod-search-input" />
                            <select value={prodFilter} onChange={(e) => { setProdFilter(e.target.value); setCurrentPage(1); }} className="prod-filter-select">
                                <option value="all">All Status</option>
                                <option value="queue">Not Started</option>
                                <option value="in_production">In Production</option>
                                <option value="ready">Ready for Dispatch</option>
                                <option value="dispatched">Dispatched / Done</option>
                                <option value="cancelled">Cancelled</option>
                            </select>
                            <select value={allTypeFilter} onChange={(e) => { setAllTypeFilter(e.target.value); setCurrentPage(1); }} className="prod-filter-select">
                                <option value="all">All Types</option>
                                <option value="Buyout">Buyout</option>
                                <option value="Consignment">Consignment</option>
                                <option value="Client Order">Client Order</option>
                                <option value="stock">Stock</option>
                                <option value="comms">Comms</option>
                            </select>
                            <select value={merchandiserFilter} onChange={(e) => { setMerchandiserFilter(e.target.value); setCurrentPage(1); }} className="prod-filter-select">
                                <option value="all">All Merchandisers</option>
                                {uniqueMerchandisers.map(m => <option key={m} value={m}>{m}</option>)}
                            </select>
                            <select value={postDispatchFilter} onChange={(e) => { setPostDispatchFilter(e.target.value); setCurrentPage(1); }} className="prod-filter-select">
                                <option value="all">All Post Dispatch</option>
                                <option value="any">Any action</option>
                                {POST_DISPATCH_TYPES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
                            </select>
                            {ordersPeriodControl}
                            {stageFilter && (
                                <button onClick={() => { setStageFilter(null); setStageKindFilter("both"); setCurrentPage(1); }} title="Clear stage filter"
                                    className="prod-stage-chip">
                                    {(STAGE_GROUPS.find(g => g.key === stageFilter)?.label || stageFilter)}
                                    {stageKindFilter === "internal" ? " · In-house" : stageKindFilter === "external" ? " · Vendor" : ""}
                                    <span aria-hidden="true">{"✕"}</span>
                                </button>
                            )}
                            {(prodFilter !== "all" || allTypeFilter !== "all" || merchandiserFilter !== "all" || ordersTimeline !== "all") && (
                                <button onClick={() => { setProdFilter("all"); setAllTypeFilter("all"); setMerchandiserFilter("all"); ordersPeriodProps.setTimeline("all"); ordersPeriodProps.setCustomFrom(""); ordersPeriodProps.setCustomTo(""); setCurrentPage(1); }} className="prod-clear-filters">Clear filters</button>
                            )}
                        </div>
                        <div className="prod-list-scroll">
                            {filteredOrders.length === 0 && <p className="prod-muted">No orders match your filters.</p>}
                            {paginatedOrders.map(order => {
                                return <OrderCard key={order.id} postDispatch={postDispatchByOrder[order.id]} order={order} vendorMap={vendorMap} components={componentsByOrder[order.id] || []} shipments={shipmentsByOrder[order.id]} halfMade={halfMade} onJourney={openJourney} onRequest={setRequestOrder} onManualComplete={markManualComplete} onView={handleViewOrder} getStageStatusClass={getStageStatusClass} getStageStatusLabel={getStageStatusLabel} onWarehousePdf={handleDownloadWarehousePdf} pdfLoading={pdfLoading} />;
                            })}
                            <Paginator page={currentPage} totalPages={Math.ceil(filteredOrders.length / ORDERS_PER_PAGE)} onChange={setCurrentPage} />
                        </div>
                    </div>
                )}

                {/* ===== CALENDAR TAB ===== */}
                {activeTab === "calendar" && (
                    <div className="prod-calendar-wrapper">
                        <div className="prod-ios-calendar">
                            <div className="prod-ios-cal-header">
                                <button className="prod-ios-nav-btn" disabled={new Date(calendarDate).getFullYear() === MIN_CALENDAR_DATE.getFullYear() && new Date(calendarDate).getMonth() === MIN_CALENDAR_DATE.getMonth()} onClick={() => setCalendarDate(d => { const n = new Date(d); n.setMonth(n.getMonth() - 1); return n; })}>{"\u2039"}</button>
                                <span className="prod-ios-month-year">{new Date(calendarDate).toLocaleString("default", { month: "long", year: "numeric" })}</span>
                                <button className="prod-ios-nav-btn" onClick={() => setCalendarDate(d => { const n = new Date(d); n.setMonth(n.getMonth() + 1); return n; })}>{"\u203A"}</button>
                            </div>
                            <div className="prod-ios-days-row">
                                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => (<div key={day} className="prod-ios-day-label">{day}</div>))}
                            </div>
                            <div className="prod-ios-date-grid">
                                {(() => {
                                    const year = new Date(calendarDate).getFullYear();
                                    const month = new Date(calendarDate).getMonth();
                                    const firstDay = new Date(year, month, 1).getDay();
                                    const daysInMonth = new Date(year, month + 1, 0).getDate();
                                    const totalCells = Math.ceil((firstDay + daysInMonth) / 7) * 7;
                                    return Array.from({ length: totalCells }).map((_, i) => {
                                        const date = i - firstDay + 1;
                                        if (date <= 0 || date > daysInMonth) return <div key={i} className="prod-ios-date-cell prod-ios-empty" />;
                                        const currentDay = new Date(year, month, date);
                                        const fullDate = formatDate(currentDay);
                                        const todayDate = formatDate(new Date());
                                        const isToday = fullDate === todayDate;
                                        const isSelected = selectedCalendarDate === fullDate;
                                        const orderCount = ordersByDate[fullDate] || 0;
                                        return (
                                            <div key={i} className={`prod-ios-date-cell ${isToday ? "prod-ios-today" : ""} ${isSelected ? "prod-ios-selected" : ""}`} onClick={() => setSelectedCalendarDate(fullDate)}>
                                                <span className="prod-ios-date-num">{date}</span>
                                                {orderCount > 0 && <span className="prod-ios-order-count">{orderCount}</span>}
                                            </div>
                                        );
                                    });
                                })()}
                            </div>
                        </div>

                        {selectedCalendarDate && (() => {
                            // Keyed on the WAREHOUSE date (T-2), matching ordersByDate above.
                            const dayOrders = orders.filter(
                                o => getWarehouseDate(o.delivery_date, o.created_at, null) === selectedCalendarDate
                            );
                            return (
                            <div className="prod-calendar-orders-section">
                                <div className="prod-card-header">
                                    <span className="prod-card-title">Dispatch deadline {selectedCalendarDate} ({dayOrders.length})</span>
                                </div>
                                <div className="prod-calendar-orders-list">
                                    {dayOrders.length === 0 ? (
                                        <p className="prod-muted">Nothing due on this date</p>
                                    ) : (
                                        dayOrders.map(order => {
                                            return (
                                                <div className="prod-order-item" key={order.id} onClick={() => handleViewOrder(order.id)} style={{ cursor: "pointer" }}>
                                                    {isB2bStockOrderRow(order) ? (
                                                        <p><b>Order No:</b> {order.order_no} &nbsp;|&nbsp; <b>Type:</b> Stock</p>
                                                    ) : (
                                                        <>
                                                            <p><b>Order No:</b> {order.order_no} &nbsp;|&nbsp; <b>PO:</b> {order.po_number || "\u2014"}</p>
                                                            <p><b>Vendor:</b> {vendorMap[order.vendor_id]?.store_brand_name || "\u2014"}</p>
                                                        </>
                                                    )}
                                                    <p><b>Status:</b> <span className={getStageStatusClass(order)}>{getStageStatusLabel(order)}</span></p>
                                                </div>
                                            );
                                        })
                                    )}
                                </div>
                            </div>
                            );
                        })()}
                    </div>
                )}

                {/* ===== PROFILE TAB ===== */}
                {activeTab === "profile" && (
                    <div className="prod-tab-wrapper prod-profile-wrap">
                        <h2 className="prod-profile-title">My Profile</h2>
                        <div className="prod-profile-card">
                            <div className="prod-profile-row"><span className="prod-plabel">Name</span><span className="prod-pvalue">{profile?.saleperson || "User"}</span></div>
                            <div className="prod-profile-row"><span className="prod-plabel">Email</span><span className="prod-pvalue">{user?.email}</span></div>
                            <div className="prod-profile-row"><span className="prod-plabel">Role</span><span className="prod-pvalue">B2B Production Head</span></div>
                            <div className="prod-profile-row"><span className="prod-plabel">Store</span><span className="prod-pvalue">{storeNameOf(profile?.store_name) || "N/A"}</span></div>
                        </div>
                    </div>
                )}

                {/* ===== VENDOR / EXTERNAL (Production Head workspace) ===== */}
                {activeTab === "vendors" && (
                    <div className="prod-tab-wrapper">
                        <ProductionHeadVendors currentUserEmail={profile?.email || user?.email} channel="b2b" />
                    </div>
                )}
                {activeTab === "qc_history" && (
                    <div className="prod-tab-wrapper">
                        <h2 className="prod-tab-title">QC History</h2>
                        {/* Every record here is already B2B-scoped — a channel filter would be a one-option dropdown. */}
                        <QcHistoryPanel records={qcHistory} loading={qcHistoryLoading} showChannelFilter={false} />
                    </div>
                )}
                {activeTab === "rejourneys" && (
                    <div className="prod-tab-wrapper">
                        <h2 className="prod-tab-title">Re-journeys</h2>
                        {/* Every row here is already B2B-scoped — a channel filter would be a one-option dropdown. */}
                        <ReJourneyPanel rows={reJourneys} loading={reJourneysLoading} showChannelFilter={false} />
                    </div>
                )}
            </div>

            {PopupComponent}
            {requestOrder && (
                <StageRequestModal
                    order={requestOrder}
                    components={componentsByOrder[requestOrder.id] || []}
                    onClose={() => setRequestOrder(null)}
                    showPopup={showPopup}
                    requestedBy={profile?.email || user?.email || ""}
                />
            )}
            {/* ===== COMPONENT JOURNEY MODAL (shared) ===== */}
            {journeyOrder && (
                <ComponentJourneyModal
                    orderNo={journeyOrder.order_no}
                    components={journeyOrder.components}
                    onClose={() => setJourneyOrder(null)}
                />
            )}


            {completePicker && (
                <CompletePicker
                    order={completePicker.order}
                    components={componentsByOrder[completePicker.order.id] || []}
                    productIdxs={completePicker.productIdxs}
                    onConfirm={(picked) => runManualComplete(completePicker.order, picked)}
                    onClose={() => setCompletePicker(null)}
                />
            )}

            {/* ===== MARK AS COMPLETED CONFIRM ===== */}
            {manualCompleteOrder && (
                <div className="prod-modal-overlay" onClick={() => !manualCompleteProcessing && setManualCompleteOrder(null)}>
                    <div className="prod-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="prod-modal-top">
                            <h3>Mark as Completed</h3>
                            <button className="prod-modal-close" onClick={() => setManualCompleteOrder(null)}>{"×"}</button>
                        </div>
                        <div className="prod-modal-body">
                            <p>Mark order <b>{manualCompleteOrder.order_no}</b> as completed?</p>
                            <p style={{ color: "#c4631a", fontSize: 13, marginTop: 8 }}>Pieces become ready for Packaging &amp; Dispatch. If any piece has not passed Final QC you&apos;ll be asked to confirm an override.</p>
                            {manualCompleteError && <p style={{ color: "#c62828", fontSize: 13, marginTop: 8, fontWeight: 600 }}>{manualCompleteError}</p>}
                        </div>
                        <div className="prod-modal-footer">
                            <button className="prod-modal-cancel" onClick={() => setManualCompleteOrder(null)} disabled={manualCompleteProcessing}>Cancel</button>
                            <button className="prod-modal-confirm" onClick={confirmManualComplete} disabled={manualCompleteProcessing}>{manualCompleteProcessing ? "Completing..." : "Yes, complete it"}</button>
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}

// ==================== ORDER CARD COMPONENT ====================
function OrderCard({ postDispatch, order, vendorMap, components = [], shipments, halfMade, onView, getStageStatusClass, getStageStatusLabel, onWarehousePdf, pdfLoading, onJourney, onManualComplete, onRequest }) {
    const item = order.items?.[0] || {};
    // Internal stock: no vendor, no PO, no order type — hide those rows entirely.
    const isStock = isB2bStockOrderRow(order);

    return (
        <div className="prod-order-card-full" onClick={() => onView(order.id)} style={{ cursor: "pointer" }}>
            {postDispatch?.length > 0 && (
                <div style={{ padding: "6px 12px", background: "#fff3e0", color: "#b35c00", fontSize: 12, fontWeight: 600 }}>
                    Post Dispatch: {postDispatch.map(a => postDispatchLabel(a.action_type)).join(", ")}
                </div>
            )}
            <div className="prod-ocard-header">
                <div className="prod-ocard-info">
                    <div className="prod-ocard-field"><span className="prod-ocard-label">ORDER NO:</span><span className="prod-ocard-val">{order.order_no || "\u2014"}</span></div>
                    <div className="prod-ocard-field"><span className="prod-ocard-label">ORDER DATE:</span><span className="prod-ocard-val">{formatDate(order.created_at) || "\u2014"}</span></div>
                    <div className="prod-ocard-field"><span className="prod-ocard-label">DISPATCH BY:</span><span className="prod-ocard-val" title="Warehouse deadline (T-2)">{getWarehouseDate(order.delivery_date, order.created_at)}</span></div>
                    {!isStock && (<div className="prod-ocard-field"><span className="prod-ocard-label">PO NUMBER:</span><span className="prod-ocard-val">{order.po_number || "\u2014"}</span></div>)}
                </div>
                <div className="prod-ocard-badges">
                    <div className={`prod-order-status-badge ${getStageStatusClass(order)}`}>{getStageStatusLabel(order)}</div>
                    {isStock
                        ? (<div className="prod-order-type-badge prod-type-stock">Stock</div>)
                        : order.b2b_order_type && (<div className={`prod-order-type-badge ${order.b2b_order_type === "Buyout" ? "prod-type-buyout" : "prod-type-consignment"}`}>{order.b2b_order_type}</div>)}
                    {order.order_flag === "Urgent" && (<div className="prod-urgent-badge">{"\u26A0"} Urgent</div>)}
                    <DispatchBadge summary={dispatchSummary(shipments, components.length)} />
                    {halfMade && <HalfMadeBadge order={order} suggestions={halfMade.byOrder[order.id]} by={halfMade.me.email} onUsed={halfMade.reload} />}
                    <button className="prod-pdf-btn" onClick={(e) => onWarehousePdf(e, order)} disabled={pdfLoading === order.id}>
                        {pdfLoading === order.id ? "..." : "\uD83D\uDCC4 Warehouse PDF"}
                    </button>
                </div>
            </div>
            <div className="prod-ocard-content">
                <div className="prod-ocard-thumb"><ItemPhoto src={item.image_url} alt={item.product_name || "Product"} /></div>
                <div className="prod-ocard-details">
                    <div className="prod-ocard-row"><span className="prod-ocard-dlabel">Product:</span><span className="prod-ocard-dval">{item.product_name || "\u2014"}</span></div>
                    {!isStock && (<div className="prod-ocard-row"><span className="prod-ocard-dlabel">Vendor:</span><span className="prod-ocard-dval">{vendorMap[order.vendor_id]?.store_brand_name || "\u2014"}</span></div>)}
                    <div className="prod-ocard-grid">
                        <div className="prod-ocard-gitem"><span className="prod-ocard-dlabel">Qty:</span><span className="prod-ocard-dval">{order.total_quantity || 1}</span></div>
                        <div className="prod-ocard-gitem"><span className="prod-ocard-dlabel">Top:</span><span className="prod-ocard-dval"><GarmentValue name={item.top} color={item.top_color} /></span></div>
                        <div className="prod-ocard-gitem"><span className="prod-ocard-dlabel">Bottom:</span><span className="prod-ocard-dval"><GarmentValue name={item.bottom} color={item.bottom_color} /></span></div>
                        {item.dupatta_color && (<div className="prod-ocard-gitem"><span className="prod-ocard-dlabel">Dupatta:</span><span className="prod-ocard-dval"><GarmentValue name={item.dupatta || "Dupatta"} color={item.dupatta_color} /></span></div>)}
                    </div>
                    {item.extras?.length > 0 && (
                        <div className="prod-ocard-row"><span className="prod-ocard-dlabel">Extras:</span><span className="prod-ocard-dval">{item.extras.map((ex, i) => (<span key={i}><GarmentValue name={ex.name} color={ex.color} />{i < item.extras.length - 1 && <span style={{ margin: "0 8px" }}>|</span>}</span>))}</span></div>
                    )}
                </div>
            </div>
            {components.length > 0 && (
                <div className="prod-comp-journey">
                    {components.map((comp) => (
                        <div key={comp.id} className="prod-comp-card">
                            <div className="prod-comp-info">
                                <span className="prod-comp-barcode">{comp.barcode}</span>
                                <span className="prod-comp-label">{comp.component_label || comp.component_type}</span>
                                {/* Mixed order: a piece of an LXRTS (ready-stock) product (point 44). */}
                                {isLxrtsLine(order.items?.[comp.item_index ?? 0]) && (
                                    <span className="prod-comp-lxrts">LXRTS — ready stock, don't produce</span>
                                )}
                            </div>
                            <ComponentStageBadge comp={comp} />
                        </div>
                    ))}
                </div>
            )}
            <div className="prod-ocard-actions" onClick={(e) => e.stopPropagation()}>
                {onJourney && components.length > 0 && (
                    <button className="prod-btn-journey" onClick={() => onJourney(order, components)}>View Journey</button>
                )}
                {/* Ask the PM to skip / advance pieces (meeting point 5) */}
                {onRequest && components.length > 0 && (
                    <button className="prod-btn-journey" onClick={() => onRequest(order)}>Request Skip / Advance</button>
                )}
                <button className="prod-btn-detail" onClick={() => onView(order.id)}>View Details</button>
                {/* Production Head: force-complete bypassing the flow. */}
                {onManualComplete && !["completed", "delivered", "cancelled"].includes((order.status || "").toLowerCase()) && (
                    <button className="prod-btn-manual-complete" onClick={() => onManualComplete(order)}>Mark as Completed</button>
                )}
            </div>
        </div>
    );
}

function StatCard({ title, value, change, highlight }) {
    return (
        <div className={`prod-stat-card-inner ${highlight ? "prod-stat-highlight" : ""}`}>
            <p className="prod-stat-title">{title}</p>
            <div className="prod-stat-content">
                <span className="prod-stat-value">{value}</span>
                <span className="prod-stat-change">{change}</span>
            </div>
        </div>
    );
}