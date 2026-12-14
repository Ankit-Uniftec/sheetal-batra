import React, { useState, useEffect, useMemo, useCallback } from "react";
import { updatePartnerCredit } from "../../utils/partnerCredit";
import { getItemCategory } from "../../utils/itemCategory";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { orderNoLike, withLegacyOrderNo } from "../../utils/orderNumberLookup";
import { fetchAllRows } from "../../utils/fetchAllRows";
import "./B2bMerchandiserDashboard.css";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import { downloadCustomerPdf, downloadWarehousePdf } from "../../utils/pdfLazy";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { NOTIFICATION_TYPES, sendNotification } from "../../utils/notificationService";
import ComponentStageBadge from "../../components/ComponentStageBadge";
import ComponentJourneyModal from "../../components/ComponentJourneyModal";
import QcReportModal from "../../components/QcReportModal";
import UpdatePaymentModal from "../../components/UpdatePaymentModal";
import { canUpdateB2bPayment, b2bPaymentState, recordPayment, paymentRecordedPopup } from "../../utils/recordPayment";
import PostDispatchModal from "../../components/PostDispatchModal";
import PostDispatchAnalytics from "../../components/PostDispatchAnalytics";
import MerchAnalytics from "./MerchAnalytics";
import VendorPaymentModal from "./VendorPaymentModal";
import { canPostDispatch, revokeBlock, fetchPostDispatchActions, groupActionsByOrder } from "../../utils/postDispatch";
import { canCancelB2bAnytime } from "../../utils/appEnvironment";
import { enrichComponentsWithMovements, getOrderChannelLabel, getOrderStatusLabel, getOrderProgressStatus } from "../../utils/barcodeService";
import VendorSizeChartEditor from "../../components/VendorSizeChartEditor";
import { normalizeSizeChart } from "../../utils/b2bSizeChart";
// Aliased: `cancelOrder` is already a state variable here (the looked-up order).
import { cancelOrder as runCancelOrder } from "../../utils/cancelOrder";
import useTabParam from "../../hooks/useTabParam";
import useFilterParam, { useClearFilterParams } from "../../hooks/useFilterParam";
import Paginator from "../../components/Paginator";
import { usePeriodFilter, usePeriodFilterParam, comparisonPeriodRange, inRange, periodLabel } from "../../components/PeriodFilter";
import { startB2bStockOrder, clearB2bStockOrder, startNewB2bOrder, clearB2bOrderFlow, startB2bGifting, isPartnerGiftingRow } from "../../utils/b2bStockOrder";
import WarehouseTab from "../../components/stock/WarehouseTab";
import StockExchangeTab from "../../components/stock/StockExchangeTab";
import StockPanel from "../../components/stock/StockPanel";
import { poolsForUser } from "../../utils/stockVisibility";
import downloadCsv from "../../utils/downloadCsv";
import DashboardHeader from "../../components/DashboardHeader";
import { uniqueMerchandiserNames, isSameMerchandiser } from "../../utils/merchandiserName";

// Garment value with its colour swatch — "Short Kurta ● Mint Green" — matching
// how the Production Head / PM order cards render top and bottom.
function GarmentValue({ name, color }) {
    return (
        <>
            {name || "—"}
            {color?.hex && (
                <>
                    <span style={{ display: "inline-block", width: 12, height: 12, backgroundColor: color.hex, borderRadius: "50%", marginLeft: 6, border: "1px solid #ccc", verticalAlign: "middle" }} />
                    <span style={{ marginLeft: 4 }}>{color.name}</span>
                </>
            )}
        </>
    );
}

// An order that has finished (or was cancelled) is done — nothing about it is
// still approvable or actionable. Same terminal set the PM/PH dashboards use.
// How long after placing an order a merchandiser NOT on the cancel-anytime
// list (appEnvironment.canCancelB2bAnytime) may cancel it. Meeting point 17.
const CANCEL_WINDOW_HOURS = 48;

const TERMINAL_ORDER_STATUSES = ["completed", "delivered", "cancelled"];
const isTerminalOrder = (order) =>
    TERMINAL_ORDER_STATUSES.includes((order?.status || "").toLowerCase());

export default function B2bMerchandiserDashboard() {
    const navigate = useNavigate();
    const { showPopup, PopupComponent } = usePopup();

    const [activeTab, setActiveTab] = useTabParam("dashboard");
    const [user, setUser] = useState(null);
    const [profile, setProfile] = useState(null);
    const [orders, setOrders] = useState([]);
    const [components, setComponents] = useState([]); // order_components for the journey row
    // Production visibility on the order card (shared ComponentJourneyModal /
    // QcReportModal, the same two the Production Heads use). Reserved for the
    // B2B merchandiser who owns vendor production — her login address differs
    // between the PROD and UAT Supabase projects, so it is resolved per
    // environment rather than hardcoded (see utils/appEnvironment.js).
    const [journeyOrder, setJourneyOrder] = useState(null); // { order_no, components }
    const [qcReportOrder, setQcReportOrder] = useState(null); // { id, order_no }
    const [paymentOrder, setPaymentOrder] = useState(null); // B2B order whose payment is being recorded
    const [paymentSaving, setPaymentSaving] = useState(false);
    const [vendors, setVendors] = useState([]);
    const [vendorMap, setVendorMap] = useState({});
    const [sizeCharts, setSizeCharts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [showSidebar, setShowSidebar] = useState(false);
    const [pdfLoading, setPdfLoading] = useState(null);

    // Approvals
    const [approvalModal, setApprovalModal] = useState(null);
    const [approvalReason, setApprovalReason] = useState("");
    const [approvalProcessing, setApprovalProcessing] = useState(false);

    // Orders tab filters
    const [orderSearch, setOrderSearch] = useFilterParam("q", "");
    const [statusFilter, setStatusFilter] = useFilterParam("status", "all");
    const [typeFilter, setTypeFilter] = useFilterParam("type", "all");
    const [merchandiserFilter, setMerchandiserFilter] = useFilterParam("merch", "all");
    const [vendorFilter, setVendorFilter] = useFilterParam("vendor", "all");
    // Order-date scope — URL-persisted PeriodFilter (legacy ?from/?to links
    // still apply as a custom range).
    const {
        control: ordersPeriodControl, timeline: ordersTimeline,
        inPeriod: inOrdersPeriod, range: ordersPeriodRange,
        // No label: every other control in this toolbar is a self-describing
        // "All X" select, and the options ("All time", "Last 7 days") already
        // read as a date filter on their own.
    } = usePeriodFilterParam("all", { variant: "select", label: "" });
    // One navigation, or the setters clobber each other (see the hook).
    const clearOrderFilters = useClearFilterParams(["status", "type", "merch", "vendor", "period", "from", "to"]);
    const [currentPage, setCurrentPage] = useState(1);
    const ORDERS_PER_PAGE = 20;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { setCurrentPage(1); }, [ordersPeriodRange]);

    // Consignment tab filters
    const [consignSearch, setConsignSearch] = useState("");
    const [consignStatusFilter, setConsignStatusFilter] = useState("all");
    const [consignPage, setConsignPage] = useState(1);

    // Vendor tab
    const [vendorSearch, setVendorSearch] = useState("");
    const [vendorPage, setVendorPage] = useState(1);
    const VENDORS_PER_PAGE = 10;
    const [showAddVendor, setShowAddVendor] = useState(false);
    const [newVendor, setNewVendor] = useState({ store_brand_name: "", legal_name: "", vendor_code: "", location: "", gst_number: "", billing_address: "", shipping_address: "", payment_terms: "Credit", payment_type: "", contract_date: "", default_order_type: "Buyout", default_markdown_percent: 0, remarks: "", credit_limit: 1000000, credit_timeline_days: 30, advance_percent: 0, size_chart_id: null });
    const [newContact, setNewContact] = useState({ contact_name: "", contact_email: "", contact_phone: "" });
    const [vendorSaving, setVendorSaving] = useState(false);

    // Size-chart library (reusable charts picked by vendors)
    const [showSizeCharts, setShowSizeCharts] = useState(false);       // library list modal
    const [editingChart, setEditingChart] = useState(null);            // { id?, name, chart } being edited, or null
    const [chartSaving, setChartSaving] = useState(false);

    // Cancel Order tool (24h no-approval cancel, any channel)
    const [cancelSearch, setCancelSearch] = useState("");
    const [cancelLoading, setCancelLoading] = useState(false);
    const [cancelError, setCancelError] = useState("");
    const [cancelResults, setCancelResults] = useState(null); // matches from the last search, or null before searching
    const [cancelOrder, setCancelOrder] = useState(null);   // the looked-up order (with vendors join)
    const [cancelReason, setCancelReason] = useState("");
    const [cancelMode, setCancelMode] = useState("cancel"); // "cancel" | "revoke"
    // Post Dispatch Action (point #1). Before r29_01 runs the list is just empty.
    const [postDispatchActions, setPostDispatchActions] = useState([]);
    const [postDispatchOrder, setPostDispatchOrder] = useState(null);
    useEffect(() => {
        fetchPostDispatchActions().then(setPostDispatchActions).catch((err) => console.warn("Post dispatch actions not loaded:", err.message));
    }, []);
    const postDispatchByOrder = useMemo(() => groupActionsByOrder(postDispatchActions), [postDispatchActions]);
    const [cancelProcessing, setCancelProcessing] = useState(false);

    // Edit vendor
    const [editingVendor, setEditingVendor] = useState(null);
    const [editVendorData, setEditVendorData] = useState(null);
    const [editContact, setEditContact] = useState({ contact_name: "", contact_email: "", contact_phone: "", id: null });

    // Calendar
    const [calendarDate, setCalendarDate] = useState(() => new Date());
    const [selectedCalendarDate, setSelectedCalendarDate] = useState(null);

    // Analytics tab — its own shared-PeriodFilter instance (vendor growth
    // compares against the immediately-preceding period of the same length).
    const {
        control: analyticsPeriodControl, inPeriod: inAnalyticsPeriod, range: analyticsPeriodRange,
        timeline: analyticsTimeline,
    } = usePeriodFilter("month", { variant: "pills" });
    // Release 33: money received from a partner (Vendor Book card).
    const [payVendor, setPayVendor] = useState(null);
    const [analyticsPage, setAnalyticsPage] = useState(1);

    // ==================== FETCH DATA ====================
    const loadAllData = useCallback(async () => {
        try {
            // ✅ Role check - only merchandiser users allowed. A failed role
            // read is "couldn't check", not "denied" — the old .single() here
            // raised on zero rows and signed the user out on any transient
            // failure. See utils/b2bRoleGuard.js.
            const gate = await checkB2bRole(["merchandiser"]);
            if (!gate.ok) {
                if (gate.reason === "denied") await supabase.auth.signOut();
                if (gate.reason === "unavailable") {
                    showPopup({ title: "Connection Problem", message: "Could not load the dashboard. Check your connection and try again.", type: "error" });
                    return;
                }
                navigate("/login", { replace: true });
                return;
            }
            const user = gate.user;

            setUser(user);

            const [profileResult, ordersResult, vendorsResult, sizeChartsResult] = await Promise.all([
                supabase.from("salesperson").select("*").eq("email", user.email?.toLowerCase()).maybeSingle(),
                // Paged past the 1000-row cap — see B2bProductionDashboard note.
                fetchAllRows("orders", (q) => q.select("*").eq("is_b2b", true).order("created_at", { ascending: false })),
                supabase.from("vendors").select("*").eq("is_active", true).order("store_brand_name", { ascending: true }),
                supabase.from("size_charts").select("*").eq("is_active", true).order("name", { ascending: true })
            ]);

            if (sizeChartsResult.data) setSizeCharts(sizeChartsResult.data);
            if (profileResult.data) setProfile(profileResult.data);
            if (ordersResult.data) {
                setOrders(ordersResult.data);
                const vendorIds = [...new Set((ordersResult.data || []).map(o => o.vendor_id).filter(Boolean))];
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
                // components paged past the 1000-row cap and group by order_id
                // client-side. We avoid .in(order_id, [...all ids]) because on a
                // busy live DB that list is huge and the request silently
                // fails/truncates (journey showed on UAT but not on live).
                {
                    const PAGE = 1000;
                    let all = [];
                    let from = 0;
                    // eslint-disable-next-line no-constant-condition
                    while (true) {
                        const { data: cData, error: cErr } = await supabase
                            .from("order_components")
                            .select("id, order_id, barcode, component_type, component_label, current_stage, previous_stage, item_index, is_outside_wh, re_journey_count, stage_pass_counts")
                            .order("created_at", { ascending: false })
                            .range(from, from + PAGE - 1);
                        if (cErr) { console.warn("order_components fetch failed:", cErr.message); break; }
                        if (!cData || cData.length === 0) break;
                        all = [...all, ...cData];
                        if (cData.length < PAGE) break;
                        from += PAGE;
                    }
                    // Attach stages_outside for pieces out at a vendor so the badge
                    // reads "Out to Vendor (Embroidery)" instead of the stalled stage.
                    all = await enrichComponentsWithMovements(all);
                    setComponents(all);
                }
            }
            if (vendorsResult.data) setVendors(vendorsResult.data);
        } catch (err) {
            console.error("Load error:", err);
        } finally {
            // finally, not per-branch: every early return above (auth, denied,
            // unavailable) used to skip setLoading(false) and leave the
            // dashboard spinning forever.
            setLoading(false);
        }
    }, []);

    useEffect(() => { loadAllData(); }, [loadAllData]);
    // Back on the dashboard = no order is being entered or edited. Forget any
    // unfinished one, so a later NEW order can never overwrite an old order
    // whose edit was opened and abandoned.
    useEffect(() => { clearB2bOrderFlow(); }, []);

    // ==================== PERIOD FILTER ====================
    const { control: periodControl, inPeriod } = usePeriodFilter("all", { variant: "pills" });
    const periodOrders = useMemo(
        () => orders.filter(o => inPeriod(o.created_at)),
        [orders, inPeriod]
    );

    // ==================== STATS ====================
    const stats = useMemo(() => {
        // pending stays absolute — it drives the Approvals queue + sidebar badge
        // (an action list, not an overview stat); everything else is period-scoped.
        //
        // An order that already finished can never need approval: legacy B2B
        // orders (Jan-Feb, flagged is_b2b by migration 40) still carry
        // approval_status='pending' from before the approval flow existed, so
        // without this guard long-delivered orders sit in the queue forever.
        const pending = orders.filter(o => o.approval_status === "pending" && !isTerminalOrder(o));
        const approved = periodOrders.filter(o => o.approval_status === "approved");
        const rejected = periodOrders.filter(o => o.approval_status === "rejected");
        // Internal stock is not vendor business: zero value, no b2b_order_type.
        // It must be excluded from every commercial figure below — note that
        // `b2b_order_type !== "Consignment"` would otherwise sweep stock (whose
        // type is NULL) into salesOrders and inflate the sales count with ₹0 rows.
        // Partner Gifting is ₹0 and not a sale either (Release 24).
        const commercialOrders = periodOrders.filter(o => !o.is_stock_order && !isPartnerGiftingRow(o));
        const salesOrders = commercialOrders.filter(o => o.b2b_order_type !== "Consignment");
        const consignmentOrders = commercialOrders.filter(o => o.b2b_order_type === "Consignment");
        const salesRevenue = salesOrders.reduce((sum, o) => sum + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0);
        const buyoutValue = commercialOrders.filter(o => o.b2b_order_type === "Buyout").reduce((sum, o) => sum + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0);
        const clientOrderValue = commercialOrders.filter(o => o.b2b_order_type === "Client Order").reduce((sum, o) => sum + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0);
        const consignmentValue = consignmentOrders.reduce((sum, o) => sum + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0);
        const stockCount = periodOrders.filter(o => o.is_stock_order).length;
        // Achieved-vs-target must count real business only — a zero-value stock
        // order would otherwise pad the approved count behind the progress bar.
        const approvedValue = approved
            .filter(o => !o.is_stock_order)
            .reduce((s, o) => s + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0);
        return { salesRevenue, totalOrders: periodOrders.length, salesCount: salesOrders.length, pending, approved, rejected, buyoutValue, clientOrderValue, consignmentValue, consignmentCount: consignmentOrders.length, stockCount, approvedValue };
    }, [orders, periodOrders]);

    const ordersByDate = useMemo(() => {
        return orders.reduce((acc, order) => {
            const date = order.delivery_date ? formatDate(order.delivery_date) : null;
            if (date) acc[date] = (acc[date] || 0) + 1;
            return acc;
        }, {});
    }, [orders]);

    // Per-order component lookup for the card journey row (O(1) per card),
    // sorted by item then a stable TOP -> BTM -> DUP -> EXTRA order.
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

    // Every merchandiser gets the production journey / QC surfaces on an
    // approved order's card (meeting points 18/25/38 — this used to be one
    // designated login). Only role "merchandiser" can open this dashboard
    // (checkB2bRole on mount), so there is nothing left to gate on.
    const canViewProduction = true;

    // Cancelling: Prastuti and Tanuja may cancel at any time; every other
    // merchandiser within CANCEL_WINDOW_HOURS of the order being placed
    // (meeting points 1/17). A reason is required either way.
    const cancelAnytime = useMemo(() => canCancelB2bAnytime(user?.email), [user]);

    const uniqueMerchandisers = useMemo(() => {
        const names = uniqueMerchandiserNames(orders);
        return names.sort();
    }, [orders]);

    // Vendors that actually appear on an order — vendorMap is already scoped to
    // exactly those (see the fetch), so an unused vendor never clutters the list.
    // Filtered by id, not name, so two vendors sharing a brand name stay distinct.
    const uniqueVendors = useMemo(() => {
        const ids = [...new Set(orders.map(o => o.vendor_id).filter(Boolean))];
        return ids
            .map(id => ({ id, name: vendorMap[id]?.store_brand_name }))
            .filter(v => v.name)
            .sort((a, b) => a.name.localeCompare(b.name));
    }, [orders, vendorMap]);

    // ==================== VENDOR GROWTH ANALYTICS ====================
    const vendorGrowthStats = useMemo(() => {
        const prevRange = comparisonPeriodRange(analyticsPeriodRange, "previous_period");
        const currentOrders = orders.filter(o => inAnalyticsPeriod(o.created_at));
        const prevOrders = prevRange ? orders.filter(o => inRange(prevRange, o.created_at)) : [];

        // Aggregate by vendor
        const vendorData = {};
        vendors.forEach(v => {
            vendorData[v.id] = { name: v.store_brand_name, code: v.vendor_code, location: v.location, current: 0, prev: 0, currentOrders: 0, prevOrders: 0 };
        });

        currentOrders.forEach(o => {
            if (o.vendor_id && vendorData[o.vendor_id]) {
                vendorData[o.vendor_id].current += Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0);
                vendorData[o.vendor_id].currentOrders += 1;
            }
        });
        prevOrders.forEach(o => {
            if (o.vendor_id && vendorData[o.vendor_id]) {
                vendorData[o.vendor_id].prev += Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0);
                vendorData[o.vendor_id].prevOrders += 1;
            }
        });

        return Object.values(vendorData)
            .filter(v => v.current > 0 || v.prev > 0)
            .map(v => ({
                ...v,
                revenueGrowth: v.prev > 0 ? ((v.current - v.prev) / v.prev * 100) : v.current > 0 ? 100 : 0,
                ordersGrowth: v.prevOrders > 0 ? ((v.currentOrders - v.prevOrders) / v.prevOrders * 100) : v.currentOrders > 0 ? 100 : 0,
            }))
            .sort((a, b) => b.current - a.current);
    }, [orders, vendors, inAnalyticsPeriod, analyticsPeriodRange]);

    // ==================== FILTERED ORDERS ====================
    const filteredOrders = useMemo(() => {
        let filtered = [...orders];
        if (statusFilter === "cancelled") filtered = filtered.filter(o => (o.status || "").toLowerCase() === "cancelled");
        // "pending" additionally hides finished orders — a delivered order is not
        // awaiting anything (legacy B2B orders keep approval_status='pending').
        else if (statusFilter !== "all") filtered = filtered.filter(o => o.approval_status === statusFilter && (o.status || "").toLowerCase() !== "cancelled" && !(statusFilter === "pending" && isTerminalOrder(o)));
        // "stock" is not a b2b_order_type — internal stock orders carry a NULL
        // type and are identified by the flag, so they get their own filter case.
        if (typeFilter === "stock") filtered = filtered.filter(o => o.is_stock_order === true);
        else if (typeFilter !== "all") filtered = filtered.filter(o => !o.is_stock_order && o.b2b_order_type?.toLowerCase() === typeFilter);
        if (merchandiserFilter !== "all") filtered = filtered.filter(o => isSameMerchandiser(o.merchandiser_name, merchandiserFilter));
        // vendor_id is a uuid in the URL — compare as string, not by identity.
        if (vendorFilter !== "all") filtered = filtered.filter(o => String(o.vendor_id) === vendorFilter);
        if (ordersPeriodRange) filtered = filtered.filter(o => inOrdersPeriod(o.created_at));
        if (orderSearch.trim()) {
            const q = orderSearch.toLowerCase();
            // Client + product included so legacy SA-placed B2B orders (no PO,
            // vendor or merchandiser recorded) are still findable by what they DO have.
            filtered = filtered.filter(o =>
                o.order_no?.toLowerCase().includes(q) || o.po_number?.toLowerCase().includes(q) ||
                o.merchandiser_name?.toLowerCase().includes(q) || vendorMap[o.vendor_id]?.store_brand_name?.toLowerCase().includes(q) ||
                o.delivery_name?.toLowerCase().includes(q) || (o.items || []).some(it => it?.product_name?.toLowerCase().includes(q))
            );
        }
        return filtered;
    }, [orders, statusFilter, typeFilter, merchandiserFilter, vendorFilter, ordersPeriodRange, inOrdersPeriod, orderSearch, vendorMap]);

    const paginatedOrders = useMemo(() => {
        const start = (currentPage - 1) * ORDERS_PER_PAGE;
        return filteredOrders.slice(start, start + ORDERS_PER_PAGE);
    }, [filteredOrders, currentPage]);

    // ==================== CONSIGNMENT ORDERS ====================
    const consignmentOrders = useMemo(
        () => orders.filter(o => o.b2b_order_type === "Consignment"),
        [orders]
    );

    const consignmentStats = useMemo(() => ({
        total: consignmentOrders.length,
        value: consignmentOrders.reduce((s, o) => s + Number(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0), 0),
        // Same rule as the main queue: a finished order isn't awaiting approval.
        pending: consignmentOrders.filter(o => o.approval_status === "pending" && !isTerminalOrder(o)).length,
        approved: consignmentOrders.filter(o => o.approval_status === "approved").length,
    }), [consignmentOrders]);

    const filteredConsignments = useMemo(() => {
        let list = consignmentOrders;
        if (consignStatusFilter === "cancelled") list = list.filter(o => (o.status || "").toLowerCase() === "cancelled");
        else if (consignStatusFilter !== "all") list = list.filter(o => o.approval_status === consignStatusFilter && (o.status || "").toLowerCase() !== "cancelled" && !(consignStatusFilter === "pending" && isTerminalOrder(o)));
        if (consignSearch.trim()) {
            const q = consignSearch.toLowerCase();
            list = list.filter(o =>
                o.order_no?.toLowerCase().includes(q) || o.po_number?.toLowerCase().includes(q) ||
                vendorMap[o.vendor_id]?.store_brand_name?.toLowerCase().includes(q)
            );
        }
        return list;
    }, [consignmentOrders, consignStatusFilter, consignSearch, vendorMap]);

    const paginatedConsignments = useMemo(() => {
        const start = (consignPage - 1) * ORDERS_PER_PAGE;
        return filteredConsignments.slice(start, start + ORDERS_PER_PAGE);
    }, [filteredConsignments, consignPage]);

    useEffect(() => { setConsignPage(1); }, [consignSearch, consignStatusFilter]);

    const filteredVendors = useMemo(() => {
        const myName = profile?.saleperson || "";
        let list = vendors;
        if (vendorSearch.trim()) {
            const q = vendorSearch.toLowerCase();
            list = list.filter(v => v.store_brand_name?.toLowerCase().includes(q) || v.vendor_code?.toLowerCase().includes(q) || v.location?.toLowerCase().includes(q));
        }
        // Starred vendors appear first
        return [...list].sort((a, b) => {
            const aStarred = (a.starred_by || []).includes(myName) ? 1 : 0;
            const bStarred = (b.starred_by || []).includes(myName) ? 1 : 0;
            return bStarred - aStarred;
        });
    }, [vendors, vendorSearch, profile]);

    const paginatedVendors = useMemo(() => {
        const start = (vendorPage - 1) * VENDORS_PER_PAGE;
        return filteredVendors.slice(start, start + VENDORS_PER_PAGE);
    }, [filteredVendors, vendorPage]);

    const totalVendorPages = Math.ceil(filteredVendors.length / VENDORS_PER_PAGE);

    const handleToggleStar = async (e, vendor) => {
        e.stopPropagation();
        const myName = profile?.saleperson || "";
        if (!myName) return;
        const isStarred = (vendor.starred_by || []).includes(myName);
        const myStarredVendors = vendors.filter(v => (v.starred_by || []).includes(myName));
        if (!isStarred && myStarredVendors.length >= 5) {
            showPopup({ title: "Limit Reached", message: "You can only star up to 5 vendors. Unstar one to add another.", type: "warning" });
            return;
        }
        const newStarredBy = isStarred
            ? (vendor.starred_by || []).filter(n => n !== myName)
            : [...(vendor.starred_by || []), myName];
        const { error } = await supabase.from("vendors").update({ starred_by: newStarredBy }).eq("id", vendor.id);
        if (!error) {
            setVendors(prev => prev.map(v => v.id === vendor.id ? { ...v, starred_by: newStarredBy } : v));
        }
    };

    // ==================== APPROVAL ACTIONS ====================
    const handleApprovalAction = async () => {
        if (!approvalModal) return;
        if (approvalModal.action === "reject" && !approvalReason.trim()) return;
        setApprovalProcessing(true);
        try {
            const { order, action } = approvalModal;
            const newStatus = action === "approve" ? "approved" : "rejected";

            const { error: orderError } = await supabase.from("orders").update({
                approval_status: newStatus, approved_by: user?.email || "unknown",
                approved_at: new Date().toISOString(),
                // The person who placed the order reads this on their dashboard.
                rejection_reason: newStatus === "rejected" ? approvalReason.trim() : null,
            }).eq("id", order.id);
            if (orderError) throw orderError;

            await supabase.from("b2b_approvals").update({
                status: newStatus, reviewed_by: user?.email || "unknown",
                reviewed_at: new Date().toISOString(), notes: approvalReason.trim() || null,
            }).eq("order_id", order.id).eq("status", "pending");

            const creditProblem = await updatePartnerCredit(order, { ...order, approval_status: newStatus });
            if (creditProblem) showPopup({ title: "Order saved, credit not updated", message: creditProblem, type: "warning" });

            // On approval the B2B order enters the warehouse — generate its
            // barcode components. Idempotent (no-op if already generated) and
            // non-blocking so a barcode failure never breaks approval.
            if (newStatus === "approved") {
                try {
                    const { ensureOrderComponents } = await import("../../utils/barcodeService");
                    await ensureOrderComponents(order);
                } catch (compErr) {
                    console.warn("B2B barcode generation skipped:", compErr.message);
                }
            }

            // Send notification for rejected orders
            if (newStatus === "rejected") {
                sendNotification(NOTIFICATION_TYPES.B2B_ORDER_REJECTED, {
                    orderId: order.id,
                    orderNo: order.order_no,
                    metadata: { client_name: order.delivery_name, rejected_by: user?.email },
                });
            }

            setApprovalModal(null);
            setApprovalReason("");
            loadAllData();
        } catch (err) {
            console.error("Approval error:", err);
            alert("Failed to process. Please try again.");
        } finally { setApprovalProcessing(false); }
    };

    const handleSaveVendor = async () => {
        if (!newVendor.legal_name.trim()) {
            alert("Legal Name is required.");
            return;
        }
        setVendorSaving(true);
        try {
            const payload = {
                ...newVendor,
                credit_limit: Number(newVendor.credit_limit) || 0,
                default_markdown_percent: Number(newVendor.default_markdown_percent) || 0,
                credit_timeline_days: Number(newVendor.credit_timeline_days) || 30,
                advance_percent: Number(newVendor.advance_percent) || 0,
                current_credit_used: 0,
                is_active: true,
            };
            if (!payload.vendor_code.trim()) delete payload.vendor_code; // let trigger auto-generate
            if (!payload.contract_date) delete payload.contract_date;

            const { data, error } = await supabase.from("vendors").insert([payload]).select().single();
            if (error) throw error;

            // Add primary contact if provided
            if (newContact.contact_name.trim() || newContact.contact_email.trim() || newContact.contact_phone.trim()) {
                await supabase.from("vendor_contacts").insert([{
                    vendor_id: data.id,
                    contact_name: newContact.contact_name,
                    contact_email: newContact.contact_email,
                    contact_phone: newContact.contact_phone,
                    is_primary: true,
                }]);
            }

            setVendors(prev => [...prev, data].sort((a, b) => (a.store_brand_name || "").localeCompare(b.store_brand_name || "")));
            setShowAddVendor(false);
            setNewVendor({ store_brand_name: "", legal_name: "", vendor_code: "", location: "", gst_number: "", billing_address: "", shipping_address: "", payment_terms: "Credit", payment_type: "", contract_date: "", default_order_type: "Buyout", default_markdown_percent: 0, remarks: "", credit_limit: 1000000, credit_timeline_days: 30, advance_percent: 0 });
            setNewContact({ contact_name: "", contact_email: "", contact_phone: "" });
        } catch (err) {
            console.error("Error adding vendor:", err);
            alert("Failed to add vendor: " + (err.message || "Unknown error"));
        } finally {
            setVendorSaving(false);
        }
    };

    const handleEditVendor = async (vendor, e) => {
        if (e) e.stopPropagation();
        setEditingVendor(vendor);
        setEditVendorData({
            store_brand_name: vendor.store_brand_name || "",
            legal_name: vendor.legal_name || "",
            vendor_code: vendor.vendor_code || "",
            location: vendor.location || "",
            gst_number: vendor.gst_number || "",
            billing_address: vendor.billing_address || "",
            shipping_address: vendor.shipping_address || "",
            payment_terms: vendor.payment_terms || "Credit",
            payment_type: vendor.payment_type || "",
            contract_date: vendor.contract_date || "",
            default_order_type: vendor.default_order_type || "Buyout",
            default_markdown_percent: vendor.default_markdown_percent || 0,
            remarks: vendor.remarks || "",
            credit_limit: vendor.credit_limit || 0,
            credit_timeline_days: vendor.credit_timeline_days || 30,
            advance_percent: vendor.advance_percent || 0,
            size_chart_id: vendor.size_chart_id || null,
        });
        // Fetch primary contact
        try {
            const { data: contacts } = await supabase.from("vendor_contacts").select("*").eq("vendor_id", vendor.id).eq("is_primary", true).limit(1);
            if (contacts && contacts.length > 0) {
                setEditContact({ contact_name: contacts[0].contact_name || "", contact_email: contacts[0].contact_email || "", contact_phone: contacts[0].contact_phone || "", id: contacts[0].id });
            } else {
                setEditContact({ contact_name: "", contact_email: "", contact_phone: "", id: null });
            }
        } catch { setEditContact({ contact_name: "", contact_email: "", contact_phone: "", id: null }); }
    };

    const handleUpdateVendor = async () => {
        if (!editVendorData.legal_name.trim()) { alert("Legal Name is required."); return; }
        setVendorSaving(true);
        try {
            const payload = {
                ...editVendorData,
                credit_limit: Number(editVendorData.credit_limit) || 0,
                default_markdown_percent: Number(editVendorData.default_markdown_percent) || 0,
                credit_timeline_days: Number(editVendorData.credit_timeline_days) || 30,
                advance_percent: Number(editVendorData.advance_percent) || 0,
            };
            if (!payload.contract_date) delete payload.contract_date;

            const { error } = await supabase.from("vendors").update(payload).eq("id", editingVendor.id);
            if (error) throw error;

            // Upsert primary contact
            if (editContact.contact_name.trim() || editContact.contact_email.trim() || editContact.contact_phone.trim()) {
                if (editContact.id) {
                    await supabase.from("vendor_contacts").update({
                        contact_name: editContact.contact_name,
                        contact_email: editContact.contact_email,
                        contact_phone: editContact.contact_phone,
                    }).eq("id", editContact.id);
                } else {
                    await supabase.from("vendor_contacts").insert([{
                        vendor_id: editingVendor.id,
                        contact_name: editContact.contact_name,
                        contact_email: editContact.contact_email,
                        contact_phone: editContact.contact_phone,
                        is_primary: true,
                    }]);
                }
            }

            setEditingVendor(null);
            setEditVendorData(null);
            loadAllData();
        } catch (err) {
            console.error("Error updating vendor:", err);
            alert("Failed to update vendor: " + (err.message || "Unknown error"));
        } finally { setVendorSaving(false); }
    };

    // ==================== SIZE-CHART LIBRARY ====================
    const handleSaveChart = async () => {
        const name = (editingChart?.name || "").trim();
        if (!name) { alert("Chart name is required."); return; }
        const chart = normalizeSizeChart(editingChart?.chart);
        if (!chart) { alert("Enter at least one size's measurements."); return; }
        setChartSaving(true);
        try {
            if (editingChart.id) {
                const { error } = await supabase.from("size_charts").update({ name, chart }).eq("id", editingChart.id);
                if (error) throw error;
            } else {
                const { error } = await supabase.from("size_charts").insert([{ name, chart }]);
                if (error) throw error;
            }
            setEditingChart(null);
            loadAllData();
        } catch (err) {
            console.error("Error saving size chart:", err);
            alert("Failed to save size chart: " + (err.message || "Unknown error"));
        } finally { setChartSaving(false); }
    };

    const handleDeleteChart = async (chart) => {
        const usedBy = vendors.filter(v => v.size_chart_id === chart.id).length;
        const msg = usedBy > 0
            ? `"${chart.name}" is used by ${usedBy} vendor${usedBy === 1 ? "" : "s"}. Deleting it will revert them to the default size chart. Continue?`
            : `Delete size chart "${chart.name}"?`;
        if (!window.confirm(msg)) return;
        try {
            // Soft-delete so any vendor still pointing at it FK-resolves to null
            // (their join returns nothing → order form falls back to default).
            const { error } = await supabase.from("size_charts").update({ is_active: false }).eq("id", chart.id);
            if (error) throw error;
            loadAllData();
        } catch (err) {
            console.error("Error deleting size chart:", err);
            alert("Failed to delete size chart: " + (err.message || "Unknown error"));
        }
    };

    // ==================== CANCEL ORDER (24h, any channel, no approval) ====================
    // Channel badge label. This used to be a hand-copied CHANNEL_LABELS map,
    // which went stale the moment a channel was added (it still said
    // stock: "Stock" after the three-way stock split) and showed the user a raw
    // key. getOrderChannelLabel is the shared authority and cannot drift.
    //
    // NOT CHANNEL_KEY_LABELS: that map is keyed for the STORED channel_key
    // vocabulary (delhi | ludhiana), while getOrderChannelKey returns the JS one
    // (offline). Indexing it with a JS key renders a raw "offline" for every
    // store order.
    const hoursSince = (ts) => (ts ? (Date.now() - new Date(ts).getTime()) / 36e5 : Infinity);

    // The ONE cancel rule, shared by the card button, the Cancel tab's banner
    // and handleConfirmCancel, so the three can never disagree (the tab used to
    // skip the dispatched check the card had). Returns null when the order can
    // be cancelled, otherwise { kind, message } saying why not.
    //
    // DERIVED status, not o.status: an order reads "Dispatched" off
    // warehouse_stage / its components while orders.status can still say
    // something earlier, and a garment that has physically shipped must not be
    // cancellable whichever column recorded that.
    const cancelBlock = (o) => {
        if (!o) return { kind: "none", message: "" };
        const progress = getOrderProgressStatus(o, componentsByOrder[o.id]);
        if (["Cancelled", "Revoked"].includes(progress) || ["cancelled", "revoked"].includes((o.status || "").toLowerCase()))
            return { kind: "done", message: `This order is already ${progress === "Revoked" ? "revoked" : "cancelled"}${o.cancellation_reason ? ` — "${o.cancellation_reason}"` : ""}.` };
        if (["Dispatched", "Delivered"].includes(progress))
            return { kind: "shipped", message: `This order is already ${progress.toLowerCase()} — it can't be cancelled.` };
        if (!cancelAnytime && hoursSince(o.created_at) >= CANCEL_WINDOW_HOURS)
            return { kind: "window", message: `Cancellation window expired — this order was placed ${Math.floor(hoursSince(o.created_at))} hours ago (limit is ${CANCEL_WINDOW_HOURS}).` };
        return null;
    };

    // Show the card's Cancel button only when the cancel would actually be
    // allowed. A button that exists only to say "no" is worse than no button.
    const canCancelFromCard = (o) => !!o && !cancelBlock(o);
    const canRevokeFromCard = (o) => !!o && !revokeBlock(o);

    // The Cancel Order tab already owns the reason box, the eligibility banner
    // and the confirm. Jump to it with the order preloaded instead of building
    // a second cancel UI on the card.
    const openCancelForOrder = (o) => {
        setCancelOrder(o);
        setCancelResults(null);
        setCancelError("");
        setCancelReason("");
        setCancelSearch(o.order_no || "");
        setCancelMode("cancel");
        setActiveTab("cancel_order");
    };
    const openRevokeForOrder = (o) => {
        openCancelForOrder(o);
        setCancelMode("revoke");
    };
    const orderAmount = (o) => Number(o?.net_total ?? o?.grand_total_after_discount ?? o?.grand_total ?? 0);

    const handleFindCancelOrder = async () => {
        const term = cancelSearch.trim();
        if (!term) return;
        setCancelMode("cancel");
        setCancelLoading(true);
        setCancelError("");
        setCancelOrder(null);
        setCancelResults(null);
        setCancelReason("");
        try {
            // Partial match, not .eq: nobody types the whole SB-B2B-0826-000246.
            // Sequence-only terms ("246") have to hit the tail of order_no, so
            // every column is searched with a contains pattern.
            const like = `%${term.replace(/[%_,]/g, "")}%`;
            // B2B only — the same set this dashboard lists (is_b2b = true). A
            // merchandiser cancels the orders they can see, never a store,
            // website or Comms order (meeting point 1 / D2, 2026-10-11).
            const { data, error } = await withLegacyOrderNo((legacy) => supabase
                .from("orders")
                .select("*, vendors:vendor_id ( store_brand_name, vendor_code )")
                .eq("is_b2b", true)
                .or([
                    orderNoLike(like, legacy),
                    `po_number.ilike.${like}`,
                    `delivery_name.ilike.${like}`,
                    `merchandiser_name.ilike.${like}`,
                ].join(","))
                .order("created_at", { ascending: false })
                .limit(25));
            if (error) throw error;

            // Product name lives inside the items jsonb array, which PostgREST
            // cannot partial-match. The B2B orders are already in memory, so
            // match those locally and merge rather than pay for a second query.
            const q = term.toLowerCase();
            const seen = new Set((data || []).map(o => o.id));
            const byProduct = orders.filter(o =>
                !seen.has(o.id) && (o.items || []).some(it => it?.product_name?.toLowerCase().includes(q))
            );
            const matches = [...(data || []), ...byProduct];

            if (!matches.length) { setCancelError(`No B2B order found matching "${term}".`); return; }
            if (matches.length === 1) { setCancelOrder(matches[0]); return; }
            setCancelResults(matches);
        } catch (err) {
            console.error("Cancel lookup error:", err);
            setCancelError("Lookup failed: " + (err.message || "Unknown error"));
        } finally {
            setCancelLoading(false);
        }
    };

    const handleConfirmCancel = async () => {
        const order = cancelOrder;
        if (!order) return;
        if (!cancelReason.trim()) { alert("Please enter a reason for cancellation."); return; }
        // Re-checked at confirm time, not only when the order was opened: the
        // window can run out, or the order ship, while this screen sits open.
        const revoking = cancelMode === "revoke";
        const blocked = revoking ? revokeBlock(order) : cancelBlock(order);
        if (blocked) { alert(blocked.message); return; }
        const nextStatus = revoking ? "revoked" : "cancelled";
        setCancelProcessing(true);
        try {
            // Whole cancellation (status, components, inventory, credit, notify)
            // lives in utils/cancelOrder so the PM dashboard runs the same steps.
            const { cancelledComponents } = await runCancelOrder(order, cancelReason.trim(), {
                status: nextStatus,
                cancelledBy: profile?.saleperson || "",
                email: user?.email || "",
            });

            setCancelOrder(prev => prev ? { ...prev, status: nextStatus, cancellation_reason: cancelReason.trim() } : prev);
            // The card in the All Orders list is a different object — patch it too,
            // or the badge stays green until the next reload.
            setOrders(prev => prev.map(o => o.id === order.id ? { ...o, status: nextStatus } : o));
            setCancelReason("");
            showPopup({
                type: "success",
                title: revoking ? "Order Revoked" : "Order Cancelled",
                message: `Order ${order.order_no} has been ${nextStatus}.`
                    + (cancelledComponents ? ` ${cancelledComponents} piece(s) pulled out of production.` : ""),
                confirmText: "OK",
            });
        } catch (err) {
            console.error("Cancel error:", err);
            showPopup({ type: "error", title: "Error", message: `Failed to ${cancelMode}: ` + (err.message || "Unknown error"), confirmText: "OK" });
        } finally {
            setCancelProcessing(false);
        }
    };

    // ==================== HELPERS ====================
    // Clear the stock flag on logout so it can't leak into the next session and
    // make a normal B2B order behave as stock.
    const handleLogout = async () => { clearB2bStockOrder(); await supabase.auth.signOut(); navigate("/login"); };

    // B2B stock-order entry — the B2B twin of the SA "Stock Order" button.
    // Gated on salesperson.can_place_b2b_stock_orders (a separate permission
    // from the retail can_place_stock_orders). Skips vendor selection entirely
    // — internal stock has no vendor — and goes straight to the product form.
    const handleStartB2bStockOrder = () => {
        if (!profile?.can_place_b2b_stock_orders) {
            showPopup({
                title: "Not Permitted",
                message: "You don't have permission to place B2B stock orders. Ask an admin to enable it.",
                type: "error",
            });
            return;
        }
        startB2bStockOrder();
        navigate("/b2b-product-form", { state: { isB2bStockOrder: true } });
    };
    const handleViewOrder = (orderId) => navigate(`/b2b-order-view/${orderId}`);

    // Money received from a partner against a B2B order. Same ledger write as
    // retail Update Payment; the trigger keeps total_paid and the balance.
    const handleRecordB2bPayment = async (payment) => {
        if (!paymentOrder) return;
        setPaymentSaving(true);
        try {
            const result = await recordPayment(paymentOrder, payment, user?.email || null);
            if (result.fresh) setOrders((prev) => prev.map((o) => (o.id === result.fresh.id ? { ...o, ...result.fresh } : o)));
            setPaymentOrder(null);
            showPopup({ ...paymentRecordedPopup(result), confirmText: "Ok" });
        } catch (err) {
            console.error("B2B payment failed:", err);
            showPopup({ title: "Payment Not Recorded", message: err?.message || "The payment could not be saved. Nothing was recorded.", type: "error", confirmText: "Ok" });
        } finally {
            setPaymentSaving(false);
        }
    };
    const handleViewVendorOrders = (vendorId) => {
        const vendor = vendorMap[vendorId] || vendors.find(v => v.id === vendorId);
        setOrderSearch(vendor?.store_brand_name || "");
        setStatusFilter("all");
        setTypeFilter("all");
        setCurrentPage(1);
        setActiveTab("orders");
    };

    const handleDownloadPdf = async (e, order) => {
        e.stopPropagation();
        setPdfLoading(order.id);
        try {
            await downloadCustomerPdf(order);
        } catch (err) {
            console.error("PDF download failed:", err);
        } finally {
            setPdfLoading(null);
        }
    };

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

    const getStatusBadgeClass = (status) => {
        switch (status?.toLowerCase()) {
            case "approved": return "merch-status-approved";
            case "rejected": return "merch-status-rejected";
            case "cancelled": return "merch-status-cancelled";
            default: return "merch-status-pending";
        }
    };

    // The badge to show for an order: "Cancelled" overrides the approval badge,
    // since a cancelled order keeps approval_status="approved" and would
    // otherwise misleadingly read "Approved".
    const orderBadgeLabel = (order) => (order.status || "").toLowerCase() === "cancelled" ? "Cancelled" : (order.approval_status || "Pending");
    const orderBadgeClass = (order) => (order.status || "").toLowerCase() === "cancelled" ? "merch-status-cancelled" : getStatusBadgeClass(order.approval_status);

    // Export what the All Orders tab is currently showing — the filtered set,
    // not the page, so the search/status/vendor/period filters above the list
    // are the export's scope.
    const handleExportOrders = () => {
        if (filteredOrders.length === 0) {
            showPopup({ type: "info", title: "Nothing to export", message: "No orders match the current filters." });
            return;
        }
        downloadCsv({
            filename: "b2b_orders_export",
            headers: [
                "Order No", "PO Number", "Order Date", "Delivery Date", "Type",
                "Vendor", "Merchandiser", "Client", "Product", "Size", "Top", "Bottom",
                "Qty", "Amount", "Markdown %", "Approval", "Status",
            ],
            rows: filteredOrders.map((o) => {
                const it = o.items?.[0] || {};
                return [
                    o.order_no || "",
                    o.po_number || "",
                    formatDate(o.created_at) || "",
                    formatDate(o.delivery_date) || "",
                    o.is_stock_order ? "Stock" : (o.b2b_order_type || ""),
                    vendorMap[o.vendor_id]?.store_brand_name || "",
                    o.merchandiser_name || "",
                    o.delivery_name || "",
                    it.product_name || "",
                    it.size || "",
                    it.top || "",
                    it.bottom || "",
                    o.total_quantity || 1,
                    o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0,
                    o.markdown_percent || 0,
                    orderBadgeLabel(o),
                    getOrderStatusLabel(o.status) || "",
                ];
            }),
        });
    };

    if (loading) return <p className="loading-text">Loading Dashboard...</p>;

    return (
        <div className="merch-dashboard-wrapper">
            {PopupComponent}
            {/* ===== HEADER ===== */}
            <DashboardHeader
                title="B2B Merchandiser"
                onHome={() => setActiveTab("dashboard")}
                onMenuToggle={() => setShowSidebar(!showSidebar)}
                userEmail={user?.email}
                onOrderClick={handleViewOrder}
                onLogout={handleLogout}
            />

            {/* Period filter — dashboard tab stat cards only (grid cells below are
                explicitly placed, so the control sits above the grid). */}
            {activeTab === "dashboard" && (
                <div className="pfx-bar">{periodControl}</div>
            )}

            {/* ===== GRID LAYOUT ===== */}
            <div className={`merch-grid-table ${showSidebar ? "merch-sidebar-open" : ""}`}>

                {/* ===== SIDEBAR ===== */}
                <aside className={`merch-sidebar ${showSidebar ? "merch-open" : ""}`}>
                    <nav className="merch-menu">
                        <a className={`merch-menu-item ${activeTab === "profile" ? "active" : ""}`} onClick={() => { setActiveTab("profile"); setShowSidebar(false); }}>View Profile</a>
                        <a className={`merch-menu-item ${activeTab === "dashboard" ? "active" : ""}`} onClick={() => { setActiveTab("dashboard"); setShowSidebar(false); }}>Dashboard</a>
                        <a className={`merch-menu-item ${activeTab === "approvals" ? "active" : ""}`} onClick={() => { setActiveTab("approvals"); setShowSidebar(false); }}>Approvals {stats.pending.length > 0 && <span className="merch-badge-count">{stats.pending.length}</span>}</a>
                        <a className={`merch-menu-item ${activeTab === "orders" ? "active" : ""}`} onClick={() => { setActiveTab("orders"); setShowSidebar(false); }}>All Orders</a>
                        <a className={`merch-menu-item ${activeTab === "vendors" ? "active" : ""}`} onClick={() => { setActiveTab("vendors"); setShowSidebar(false); }}>Vendor Book</a>
                        <a className={`merch-menu-item ${activeTab === "cancel_order" ? "active" : ""}`} onClick={() => { setActiveTab("cancel_order"); setShowSidebar(false); }}>Cancel Order</a>
                        <a className={`merch-menu-item ${activeTab === "calendar" ? "active" : ""}`} onClick={() => { setActiveTab("calendar"); setShowSidebar(false); }}>Calendar</a>
                        <a className={`merch-menu-item ${activeTab === "consignment" ? "active" : ""}`} onClick={() => { setActiveTab("consignment"); setShowSidebar(false); }}>Consignment</a>
                        <a className={`merch-menu-item ${activeTab === "analytics" ? "active" : ""}`} onClick={() => { setActiveTab("analytics"); setShowSidebar(false); }}>Analytics</a>
                        <a className={`merch-menu-item ${activeTab === "stock" ? "active" : ""}`} onClick={() => { setActiveTab("stock"); setShowSidebar(false); }}>Stock</a>
                        <a className={`merch-menu-item ${activeTab === "warehouses" ? "active" : ""}`} onClick={() => { setActiveTab("warehouses"); setShowSidebar(false); }}>Warehouses</a>
                        <a className={`merch-menu-item ${activeTab === "exchanges" ? "active" : ""}`} onClick={() => { setActiveTab("exchanges"); setShowSidebar(false); }}>Stock Exchange</a>
                        {profile?.can_place_b2b_stock_orders && (
                            <a
                                className="merch-menu-item"
                                onClick={() => { setShowSidebar(false); handleStartB2bStockOrder(); }}
                            >B2B Stock Order</a>
                        )}
                        {/* B2B Partner Gifting (Release 24): same flow, gifting mode. */}
                        <a
                            className="merch-menu-item"
                            onClick={() => { setShowSidebar(false); startB2bGifting(); navigate("/b2b-vendor-selection", { state: { isB2bGifting: true } }); }}
                        >B2B Partner Gifting</a>
                        <a className="merch-menu-item-logout" onClick={handleLogout}>Log Out</a>
                    </nav>
                </aside>

                {/* ===== DASHBOARD TAB ===== */}
                {activeTab === "dashboard" && (
                    <>
                        <div className="merch-cell merch-stat-1">
                            <StatCard title="Pending Approval" value={stats.pending.length} change={`Total: ${stats.totalOrders}`} highlight />
                        </div>
                        <div className="merch-cell merch-stat-2">
                            <StatCard title="Sales Revenue" value={`\u20B9${formatIndianNumber(stats.salesRevenue)}`} change={`Approved: ${stats.approved.length}`} />
                        </div>
                        <div className="merch-cell merch-stat-3">
                            <StatCard title="Vendors" value={vendors.length} change="Active" />
                        </div>

                        <div className="merch-cell merch-revenue-section">
                            <div className="merch-revenue-card">
                                <div className="merch-revenue-header"><p className="merch-rev-label">Revenue Breakdown</p></div>
                                <div className="merch-rev-row">
                                    <div className="merch-rev-item"><span className="merch-rev-title">Buyout</span><span className="merch-rev-val">{`\u20B9${formatIndianNumber(stats.buyoutValue)}`}</span></div>
                                    <div className="merch-rev-divider"></div>
                                    <div className="merch-rev-item"><span className="merch-rev-title">Client Order</span><span className="merch-rev-val">{`\u20B9${formatIndianNumber(stats.clientOrderValue)}`}</span></div>
                                    <div className="merch-rev-divider"></div>
                                    <div className="merch-rev-item"><span className="merch-rev-title">Approved</span><span className="merch-rev-val">{stats.approved.length}</span></div>
                                    <div className="merch-rev-divider"></div>
                                    <div className="merch-rev-item"><span className="merch-rev-title">Rejected</span><span className="merch-rev-val merch-red">{stats.rejected.length}</span></div>
                                </div>
                                <div className="merch-rev-row" style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #eee" }}>
                                    <div className="merch-rev-item"><span className="merch-rev-title" style={{ color: "#9c27b0" }}>Consignment Value</span><span className="merch-rev-val" style={{ color: "#9c27b0" }}>{`\u20B9${formatIndianNumber(stats.consignmentValue)}`}</span></div>
                                    <div className="merch-rev-divider"></div>
                                    <div className="merch-rev-item"><span className="merch-rev-title" style={{ color: "#9c27b0" }}>Consignment Orders</span><span className="merch-rev-val" style={{ color: "#9c27b0" }}>{stats.consignmentCount}</span></div>
                                </div>
                            </div>
                        </div>

                        <div className="merch-cell merch-target-section">
                            <div className="merch-revenue-card">
                                <div className="merch-revenue-header"><p className="merch-rev-label">B2B Target vs Achieved</p></div>
                                <div className="merch-target-content">
                                    <div className="merch-target-row">
                                        <div className="merch-target-item">
                                            <span className="merch-target-label">Monthly Target</span>
                                            <span className="merch-target-val">{`\u20B9${formatIndianNumber(profile?.sales_target || 0)}`}</span>
                                        </div>
                                        <div className="merch-target-item">
                                            <span className="merch-target-label">Achieved</span>
                                            <span className="merch-target-val merch-green">{`\u20B9${formatIndianNumber(stats.approvedValue)}`}</span>
                                        </div>
                                        <div className="merch-target-item">
                                            <span className="merch-target-label">Remaining</span>
                                            <span className={`merch-target-val ${((profile?.sales_target || 0) - stats.approvedValue) > 0 ? "merch-red" : "merch-green"}`}>
                                                {`\u20B9${formatIndianNumber(Math.max(0, (profile?.sales_target || 0) - stats.approvedValue))}`}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="merch-target-bar">
                                        <div className="merch-target-fill" style={{ width: `${Math.min(100, (profile?.sales_target > 0 ? (stats.approvedValue / profile.sales_target) * 100 : 0))}%` }}></div>
                                    </div>
                                    <p className="merch-target-pct">{profile?.sales_target > 0 ? ((stats.approvedValue / profile.sales_target) * 100).toFixed(1) : 0}% achieved</p>
                                </div>
                            </div>
                        </div>

                        <aside className="merch-cell merch-pending-box">
                            <div className="merch-pending-header">
                                <span className="merch-pending-title">Pending Approvals</span>
                                <button className="merch-view-btn" onClick={() => setActiveTab("approvals")}>View All</button>
                            </div>
                            <div className="merch-pending-body">
                                {stats.pending.length === 0 ? (
                                    <p className="merch-muted">{"\u2728"} All caught up!</p>
                                ) : (
                                    stats.pending.slice(0, 8).map(order => (
                                        <div key={order.id} className="merch-pending-item">
                                            <div className="merch-pending-top">
                                                <b className="merch-gold-text">{order.order_no}</b>
                                                <span className={`merch-type-tag ${order.is_stock_order ? "merch-tag-stock" : order.b2b_order_type === "Buyout" ? "merch-tag-buyout" : "merch-tag-consignment"}`}>{order.is_stock_order ? "Stock" : (order.b2b_order_type || "\u2014")}</span>
                                            </div>
                                            {/* Stock orders carry no PO and zero value \u2014 both would read "\u2014". */}
                                            {!order.is_stock_order && (
                                                <p style={{ fontSize: 12, color: "#777", margin: "2px 0" }}>PO: {order.po_number || "\u2014"} {"\u00B7"} {`\u20B9${formatIndianNumber(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0)}`}</p>
                                            )}
                                            <div className="merch-pending-btns">
                                                <button className="merch-approve-sm" onClick={() => setApprovalModal({ order, action: "approve" })}>{"\u2713"}</button>
                                                <button className="merch-reject-sm" onClick={() => setApprovalModal({ order, action: "reject" })}>{"\u2715"}</button>
                                                <button className="merch-detail-sm" onClick={() => handleViewOrder(order.id)}>View</button>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </aside>

                        <div className="merch-cell merch-recent-orders">
                            <div className="merch-orders-card">
                                <div className="merch-card-header">
                                    <span className="merch-card-title">Recent Orders ({orders.slice(0, 10).length})</span>
                                    <button className="merch-view-btn" onClick={() => setActiveTab("orders")}>View All</button>
                                </div>
                                <div className="merch-cardbox">
                                    {orders.length === 0 ? (<p className="merch-muted">No orders yet</p>) : (
                                        orders.slice(0, 10).map(o => (
                                            <div className="merch-order-item" key={o.id} onClick={() => handleViewOrder(o.id)} style={{ cursor: "pointer" }}>
                                                <p><b>Order No:</b> {o.order_no}</p>
                                                {/* Internal stock: no PO, no vendor, no order type, no value. */}
                                                {!o.is_stock_order && (
                                                    <p><b>PO:</b> {o.po_number || "\u2014"} &nbsp;|&nbsp; <b>Vendor:</b> {vendorMap[o.vendor_id]?.store_brand_name || "\u2014"}</p>
                                                )}
                                                <p><b>Type:</b> {o.is_stock_order ? "Stock" : (o.b2b_order_type || "\u2014")} &nbsp;|&nbsp; <b>Status:</b> <span className={orderBadgeClass(o)}>{orderBadgeLabel(o)}</span></p>
                                                <p><b>Order Date:</b> {formatDate(o.created_at) || "\u2014"} &nbsp;|&nbsp; <b>Delivery:</b> {formatDate(o.delivery_date) || "\u2014"}</p>
                                                {!o.is_stock_order && (
                                                    <p><b>Total:</b> {`\u20B9${formatIndianNumber(o.net_total ?? o.grand_total_after_discount ?? o.grand_total ?? 0)}`}</p>
                                                )}
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>
                    </>
                )}

                {/* ===== APPROVALS TAB ===== */}
                {activeTab === "approvals" && (
                    <div className="merch-tab-wrapper">
                        <h2 className="merch-tab-title">Pending Approvals ({stats.pending.length})</h2>
                        {stats.pending.length === 0 ? (
                            <p className="merch-muted" style={{ padding: 40, textAlign: "center" }}>{"\u2728"} All caught up! No pending approvals.</p>
                        ) : (
                            <div className="merch-approval-list-scroll">
                                {stats.pending.map(order => {
                                    const item = order.items?.[0] || {};
                                    const imgSrc = item.image_url || "/placeholder.png";
                                    return (
                                        <div key={order.id} className="merch-approval-card">
                                            <div className="merch-appr-header">
                                                <div className="merch-appr-info">
                                                    <div className="merch-appr-field"><span className="merch-appr-label">ORDER NO:</span><span className="merch-appr-value">{order.order_no || "\u2014"}</span></div>
                                                    {!order.is_stock_order && (<div className="merch-appr-field"><span className="merch-appr-label">PO NUMBER:</span><span className="merch-appr-value">{order.po_number || "\u2014"}</span></div>)}
                                                    <div className="merch-appr-field"><span className="merch-appr-label">DATE:</span><span className="merch-appr-value">{formatDate(order.created_at)}</span></div>
                                                </div>
                                                <div className="merch-appr-badges">
                                                    <div className="merch-order-status-badge merch-status-pending">Pending</div>
                                                    {order.is_stock_order
                                                        ? (<div className="merch-order-type-badge merch-type-stock">Stock</div>)
                                                        : order.b2b_order_type && (<div className={`merch-order-type-badge ${order.b2b_order_type === "Buyout" ? "merch-type-buyout" : "merch-type-consignment"}`}>{order.b2b_order_type}</div>)}
                                                    {order.order_flag === "Urgent" && (<div className="merch-urgent-badge">{"\u26A0"} Urgent</div>)}
                                                    {order.credit_exceeded && (<div className="merch-credit-badge">Credit Exceeded</div>)}
                                                </div>
                                            </div>
                                            <div className="merch-appr-content">
                                                <div className="merch-appr-thumb" onClick={() => handleViewOrder(order.id)}><img src={imgSrc} alt={item.product_name || "Product"} /></div>
                                                <div className="merch-appr-details">
                                                    <div className="merch-appr-row"><span className="merch-appr-dlabel">Product:</span><span className="merch-appr-dvalue">{item.product_name || "\u2014"}</span></div>
                                                    {!order.is_stock_order && (<div className="merch-appr-row"><span className="merch-appr-dlabel">Vendor:</span><span className="merch-appr-dvalue">{vendorMap[order.vendor_id]?.store_brand_name || "\u2014"}</span></div>)}
                                                    {!order.is_stock_order && (<div className="merch-appr-row"><span className="merch-appr-dlabel">Merchandiser:</span><span className="merch-appr-dvalue">{order.merchandiser_name || "\u2014"}</span></div>)}
                                                    <div className="merch-appr-grid">
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Amount:</span><span className="merch-appr-dvalue">{`\u20B9${formatIndianNumber(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0)}`}</span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Qty:</span><span className="merch-appr-dvalue">{order.total_quantity || 1}</span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Top:</span><span className="merch-appr-dvalue"><GarmentValue name={item.top} color={item.top_color} /></span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Bottom:</span><span className="merch-appr-dvalue"><GarmentValue name={item.bottom} color={item.bottom_color} /></span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Size:</span><span className="merch-appr-dvalue">{item.size || "\u2014"}</span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Category:</span><span className="merch-appr-dvalue">{getItemCategory(item)}</span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Markdown:</span><span className="merch-appr-dvalue">{order.markdown_percent || 0}%</span></div>
                                                        <div className="merch-appr-gitem"><span className="merch-appr-dlabel">Delivery:</span><span className="merch-appr-dvalue">{formatDate(order.delivery_date) || "\u2014"}</span></div>
                                                    </div>
                                                    {item.extras?.length > 0 && (
                                                        <div className="merch-appr-row"><span className="merch-appr-dlabel">Extras:</span><span className="merch-appr-dvalue">{item.extras.map((ex, i) => (<span key={i}><GarmentValue name={ex.name} color={ex.color} />{i < item.extras.length - 1 && <span style={{ margin: "0 8px" }}>|</span>}</span>))}</span></div>
                                                    )}
                                                    {order.comments && (<div className="merch-appr-notes"><span className="merch-appr-dlabel">Notes:</span><span className="merch-appr-dvalue">{order.comments}</span></div>)}
                                                </div>
                                            </div>
                                            <div className="merch-appr-actions">
                                                <button className="merch-btn-approve" onClick={() => setApprovalModal({ order, action: "approve" })}>{"\u2713"} Approve</button>
                                                <button className="merch-btn-reject" onClick={() => setApprovalModal({ order, action: "reject" })}>{"\u2715"} Reject</button>
                                                <button className="merch-btn-detail" onClick={() => handleViewOrder(order.id)}>View Full Details</button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ===== ALL ORDERS TAB ===== */}
                {activeTab === "orders" && (
                    <div className="merch-tab-wrapper">
                        <h2 className="merch-tab-title">All Orders</h2>
                        {/* Search on its own line, the selects on a second one — they
                            share a height and baseline instead of the search stretching
                            the row and pushing the others out of alignment. */}
                        <div className="merch-filters-row">
                            <input type="text" placeholder="Search order #, PO, vendor, merchandiser, client, product..." value={orderSearch} onChange={(e) => { setOrderSearch(e.target.value); setCurrentPage(1); }} className="merch-search-input" />
                            <div className="merch-filters-controls">
                                <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }} className="merch-filter-select"><option value="all">All Status</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></select>
                                <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setCurrentPage(1); }} className="merch-filter-select"><option value="all">All Types</option><option value="buyout">Buyout</option><option value="consignment">Consignment</option><option value="client order">Client Order</option><option value="partner gifting">Partner Gifting</option><option value="stock">Stock</option></select>
                                <select value={vendorFilter} onChange={(e) => { setVendorFilter(e.target.value); setCurrentPage(1); }} className="merch-filter-select"><option value="all">All Vendors</option>{uniqueVendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
                                <select value={merchandiserFilter} onChange={(e) => { setMerchandiserFilter(e.target.value); setCurrentPage(1); }} className="merch-filter-select"><option value="all">All Merchandisers</option>{uniqueMerchandisers.map(m => <option key={m} value={m}>{m}</option>)}</select>
                                {ordersPeriodControl}
                                {(statusFilter !== "all" || typeFilter !== "all" || merchandiserFilter !== "all" || vendorFilter !== "all" || ordersTimeline !== "all") && (
                                    <button className="merch-clear-filters-btn" onClick={() => { clearOrderFilters(); setCurrentPage(1); }}>Clear</button>
                                )}
                                <button className="merch-export-btn" onClick={handleExportOrders} title="Export the filtered orders to CSV">
                                    {"⬇"} Order Export
                                </button>
                            </div>
                        </div>
                        <div className="merch-order-list-scroll">
                            {filteredOrders.length === 0 && <p className="merch-muted">No orders match your filters.</p>}
                            {paginatedOrders.map(order => {
                                const item = order.items?.[0] || {};
                                const imgSrc = item.image_url || "/placeholder.png";
                                return (
                                    <div key={order.id} className="merch-order-card-full" onClick={() => handleViewOrder(order.id)} style={{ cursor: "pointer" }}>
                                        <div className="merch-ocard-header">
                                            <div className="merch-ocard-info">
                                                <div className="merch-ocard-field"><span className="merch-ocard-label">ORDER NO:</span><span className="merch-ocard-val">{order.order_no || "\u2014"}</span></div>
                                                <div className="merch-ocard-field"><span className="merch-ocard-label">ORDER DATE:</span><span className="merch-ocard-val">{formatDate(order.created_at) || "\u2014"}</span></div>
                                                <div className="merch-ocard-field"><span className="merch-ocard-label">DELIVERY:</span><span className="merch-ocard-val">{formatDate(order.delivery_date) || "\u2014"}</span></div>
                                                {!order.is_stock_order && (<div className="merch-ocard-field"><span className="merch-ocard-label">PO NUMBER:</span><span className="merch-ocard-val">{order.po_number || "\u2014"}</span></div>)}
                                            </div>
                                            <div className="merch-ocard-badges">
                                                <div className={`merch-order-status-badge ${orderBadgeClass(order)}`}>{orderBadgeLabel(order)}</div>
                                                {order.is_stock_order
                                                        ? (<div className="merch-order-type-badge merch-type-stock">Stock</div>)
                                                        : order.b2b_order_type && (<div className={`merch-order-type-badge ${order.b2b_order_type === "Buyout" ? "merch-type-buyout" : "merch-type-consignment"}`}>{order.b2b_order_type}</div>)}
                                                {order.order_flag === "Urgent" && (<div className="merch-urgent-badge">{"\u26A0"} Urgent</div>)}
                                                {order.credit_exceeded && (<div className="merch-credit-badge">Credit Exceeded</div>)}
                                                <button className="merch-pdf-btn" onClick={(e) => handleDownloadPdf(e, order)} disabled={pdfLoading === order.id}>
                                                    {pdfLoading === order.id ? "..." : "\uD83D\uDCC4 Customer PDF"}
                                                </button>
                                                {/* Production work order \u2014 only once this order is approved
                                                    and actually headed into the warehouse. */}
                                                {order.approval_status === "approved" && (
                                                    <button className="merch-pdf-btn" onClick={(e) => handleDownloadWarehousePdf(e, order)} disabled={pdfLoading === order.id}>
                                                        {pdfLoading === order.id ? "..." : "\uD83D\uDCC4 Warehouse PDF"}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                        <div className="merch-ocard-content">
                                            <div className="merch-ocard-thumb"><img src={imgSrc} alt={item.product_name || "Product"} /></div>
                                            <div className="merch-ocard-details">
                                                <div className="merch-ocard-row"><span className="merch-ocard-dlabel">Product:</span><span className="merch-ocard-dval">{item.product_name || "\u2014"}</span></div>
                                                {!order.is_stock_order && (<div className="merch-ocard-row"><span className="merch-ocard-dlabel">Vendor:</span><span className="merch-ocard-dval">{vendorMap[order.vendor_id]?.store_brand_name || "\u2014"}</span></div>)}
                                                {!order.is_stock_order && (<div className="merch-ocard-row"><span className="merch-ocard-dlabel">Merchandiser:</span><span className="merch-ocard-dval">{order.merchandiser_name || "\u2014"}</span></div>)}
                                                <div className="merch-ocard-grid">
                                                    {!order.is_stock_order && !order.is_gifting && (() => { const pay = b2bPaymentState(order); return (<><div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Received:</span><span className="merch-ocard-dval">{`\u20B9${formatIndianNumber(Math.round(pay.received))}`}</span></div><div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Balance:</span><span className="merch-ocard-dval">{`\u20B9${formatIndianNumber(Math.round(pay.balance))}`}</span></div></>); })()}
                                                    {!order.is_stock_order && (<div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Amount:</span><span className="merch-ocard-dval">{`\u20B9${formatIndianNumber(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0)}`}</span></div>)}
                                                    <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Qty:</span><span className="merch-ocard-dval">{order.total_quantity || 1}</span></div>
                                                    <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Top:</span><span className="merch-ocard-dval"><GarmentValue name={item.top} color={item.top_color} /></span></div>
                                                    <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Bottom:</span><span className="merch-ocard-dval"><GarmentValue name={item.bottom} color={item.bottom_color} /></span></div>
                                                    <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Size:</span><span className="merch-ocard-dval">{item.size || "\u2014"}</span></div>
                                                    <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Category:</span><span className="merch-ocard-dval">{getItemCategory(item)}</span></div>
                                                    {!order.is_stock_order && (<div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Markdown:</span><span className="merch-ocard-dval">{order.markdown_percent || 0}%</span></div>)}
                                                    <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Delivery:</span><span className="merch-ocard-dval">{formatDate(order.delivery_date) || "\u2014"}</span></div>
                                                </div>
                                                {item.extras?.length > 0 && (
                                                    <div className="merch-ocard-row"><span className="merch-ocard-dlabel">Extras:</span><span className="merch-ocard-dval">{item.extras.map((ex, i) => (<span key={i}><GarmentValue name={ex.name} color={ex.color} />{i < item.extras.length - 1 && <span style={{ margin: "0 8px" }}>|</span>}</span>))}</span></div>
                                                )}
                                            </div>
                                        </div>
                                        {(componentsByOrder[order.id]?.length > 0) && (
                                            <div className="merch-comp-journey">
                                                {componentsByOrder[order.id].map((comp) => (
                                                    <div key={comp.id} className="merch-comp-card">
                                                        <div className="merch-comp-info">
                                                            <span className="merch-comp-barcode">{comp.barcode}</span>
                                                            <span className="merch-comp-label">{comp.component_label || comp.component_type}</span>
                                                        </div>
                                                        <ComponentStageBadge comp={comp} />
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                        {(order.approval_status === "pending" || (canViewProduction && order.approval_status === "approved") || canCancelFromCard(order) || canRevokeFromCard(order) || canPostDispatch(order) || canUpdateB2bPayment(order)) && (
                                            <div className="merch-ocard-actions" onClick={(e) => e.stopPropagation()}>
                                                {order.approval_status === "pending" ? (
                                                    <>
                                                        <button className="merch-btn-approve" onClick={() => setApprovalModal({ order, action: "approve" })}>{"\u2713"} Approve</button>
                                                        <button className="merch-btn-reject" onClick={() => setApprovalModal({ order, action: "reject" })}>{"\u2715"} Reject</button>
                                                    </>
                                                ) : (canViewProduction && order.approval_status === "approved") ? (
                                                    <>
                                                        {/* Barcodes are only minted at approval, so a pending order has
                                                            no journey to show \u2014 hence approved-only. */}
                                                        {componentsByOrder[order.id]?.length > 0 && (
                                                            <button className="merch-btn-journey" onClick={() => setJourneyOrder({ order_no: order.order_no, components: componentsByOrder[order.id] })}>View Journey</button>
                                                        )}
                                                        {/* Offered even before any QC has happened \u2014 the modal says so,
                                                            and "has this been checked yet?" is itself the question. */}
                                                        <button className="merch-btn-qc" onClick={() => setQcReportOrder({ id: order.id, order_no: order.order_no })}>QC Report</button>
                                                    </>
                                                ) : null}
                                                {/* Straight to the existing Cancel Order tab with this order already
                                                    loaded \u2014 the reason box and eligibility banner live there, and
                                                    cancelling still costs a typed reason plus a confirm. */}
                                                {canCancelFromCard(order) && (
                                                    <button className="merch-btn-cancel" onClick={() => openCancelForOrder(order)}>Cancel Order</button>
                                                )}
                                                {canRevokeFromCard(order) && (
                                                    <button className="merch-btn-cancel" onClick={() => openRevokeForOrder(order)}>Revoke</button>
                                                )}
                                                {canUpdateB2bPayment(order) && (
                                                    <button className="merch-btn-journey" onClick={() => setPaymentOrder(order)}>Update Payment</button>
                                                )}
                                                {canPostDispatch(order) && (
                                                    <button className="merch-btn-qc" onClick={() => setPostDispatchOrder(order)}>
                                                        Post Dispatch Action{postDispatchByOrder[order.id] ? ` (${postDispatchByOrder[order.id].length})` : ""}
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                            <Paginator
                                page={currentPage}
                                totalPages={Math.ceil(filteredOrders.length / ORDERS_PER_PAGE)}
                                onChange={setCurrentPage}
                            />
                        </div>
                    </div>
                )}

                {/* ===== VENDOR BOOK TAB ===== */}
                {activeTab === "vendors" && (
                    <div className="merch-tab-wrapper">
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                            <h2 className="merch-tab-title" style={{ margin: 0 }}>Vendor Book</h2>
                            <div style={{ display: "flex", gap: 8 }}>
                                <button className="merch-btn-reject" onClick={() => setShowSizeCharts(true)} style={{ padding: "8px 16px", fontSize: 13 }}>Manage Size Charts</button>
                                <button className="merch-btn-approve" onClick={() => setShowAddVendor(true)} style={{ padding: "8px 16px", fontSize: 13 }}>+ Add Vendor</button>
                            </div>
                        </div>
                        <div className="merch-vendor-search-bar"><input type="text" placeholder="Search vendors by name, code, or location..." value={vendorSearch} onChange={(e) => { setVendorSearch(e.target.value); setVendorPage(1); }} /></div>
                        <div className="merch-order-list-scroll">
                            {filteredVendors.length === 0 ? (<p className="merch-muted">No vendors found</p>) : (
                                paginatedVendors.map(vendor => {
                                    const creditUsed = vendor.current_credit_used || 0;
                                    const creditLimit = vendor.credit_limit || 0;
                                    const available = creditLimit - creditUsed;
                                    const pct = creditLimit > 0 ? (creditUsed / creditLimit) * 100 : 0;
                                    // Release 33: what the partner still owes (consignment apart).
                                    const owed = orders.filter(o => o.vendor_id === vendor.id && canUpdateB2bPayment(o) && String(o.b2b_order_type || "").toLowerCase() !== "consignment")
                                        .reduce((s, o) => s + b2bPaymentState(o).balance, 0);
                                    const vendorChartName = vendor.size_chart_id ? (sizeCharts.find(sc => sc.id === vendor.size_chart_id)?.name || null) : null;
                                    return (
                                        <div key={vendor.id} className="merch-vendor-card-full" onClick={() => handleViewVendorOrders(vendor.id)} style={{ cursor: "pointer" }}>
                                            {/* Header - like order card */}
                                            <div className="merch-ocard-header">
                                                <div className="merch-ocard-info">
                                                    <div className="merch-ocard-field"><span className="merch-ocard-label">VENDOR NAME:</span><span className="merch-ocard-val">{vendor.store_brand_name || "\u2014"}</span></div>
                                                    <div className="merch-ocard-field"><span className="merch-ocard-label">VENDOR CODE:</span><span className="merch-ocard-val">{vendor.vendor_code || "\u2014"}</span></div>
                                                    <div className="merch-ocard-field"><span className="merch-ocard-label">LOCATION:</span><span className="merch-ocard-val">{vendor.location || "\u2014"}</span></div>
                                                </div>
                                                <div className="merch-ocard-badges">
                                                    <div className={`merch-vc-pct-badge ${pct > 80 ? "danger" : pct > 50 ? "warn" : "safe"}`}>{pct.toFixed(0)}% Credit Used</div>
                                                    <div
                                                        className="merch-vc-chart-badge"
                                                        title={vendorChartName ? `Uses the "${vendorChartName}" size chart` : "Uses the default size chart"}
                                                        style={{
                                                            fontSize: 11,
                                                            fontWeight: 600,
                                                            padding: "3px 10px",
                                                            borderRadius: 999,
                                                            border: `1px solid ${vendorChartName ? "#d5b85a" : "#ddd"}`,
                                                            background: vendorChartName ? "#fff8e6" : "#f5f5f5",
                                                            color: vendorChartName ? "#8b7240" : "#888",
                                                            whiteSpace: "nowrap",
                                                        }}
                                                    >
                                                        {"📏 "}{vendorChartName || "Default"} chart
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Content - like order card */}
                                            <div className="merch-ocard-content">
                                                <div className="merch-vc-avatar-lg">{vendor.store_brand_name?.charAt(0) || "V"}</div>
                                                <div className="merch-ocard-details">
                                                    {vendor.gst_number && (
                                                        <div className="merch-ocard-row"><span className="merch-ocard-dlabel">GST Number:</span><span className="merch-ocard-dval">{vendor.gst_number}</span></div>
                                                    )}
                                                    <div className="merch-ocard-grid">
                                                        <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Credit Limit:</span><span className="merch-ocard-dval">{`\u20B9${formatIndianNumber(creditLimit)}`}</span></div>
                                                        <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Credit Used:</span><span className="merch-ocard-dval">{`\u20B9${formatIndianNumber(creditUsed)}`}</span></div>
                                                        <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Available:</span><span className={`merch-ocard-dval ${available <= 0 ? "merch-red" : ""}`}>{`\u20B9${formatIndianNumber(available)}`}</span></div>
                                                        <div className="merch-ocard-gitem"><span className="merch-ocard-dlabel">Outstanding:</span><span className={`merch-ocard-dval ${owed > 0 ? "merch-red" : ""}`}>{`\u20B9${formatIndianNumber(Math.round(owed))}`}</span></div>
                                                    </div>
                                                    <div className="merch-vc-bar-row">
                                                        <div className="merch-vc-bar-full"><div className={`merch-vc-fill ${pct > 80 ? "danger" : pct > 50 ? "warn" : "safe"}`} style={{ width: `${Math.min(pct, 100)}%` }}></div></div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Footer action */}
                                            <div className="merch-vc-footer" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                <p className="merch-vc-action">View Orders {"\u2192"}</p>
                                                <div style={{ display: "flex", gap: 8 }}>
                                                    <button onClick={(e) => handleToggleStar(e, vendor)} style={{ padding: "6px 14px", borderRadius: 8, border: `1px solid ${(vendor.starred_by || []).includes(profile?.saleperson || "") ? "#f9a825" : "#ddd"}`, background: (vendor.starred_by || []).includes(profile?.saleperson || "") ? "#fff8e1" : "#fff", color: (vendor.starred_by || []).includes(profile?.saleperson || "") ? "#f9a825" : "#999", fontWeight: 700, cursor: "pointer", fontSize: 14 }}>
                                                        {(vendor.starred_by || []).includes(profile?.saleperson || "") ? "\u2605" : "\u2606"}
                                                    </button>
                                                    <button className="merch-pay-open" onClick={(e) => { e.stopPropagation(); setPayVendor(vendor); }}>{"\u20B9"} Record payment</button>
                                                    <button onClick={(e) => handleEditVendor(vendor, e)} style={{ padding: "6px 14px", borderRadius: 8, border: "1px solid #d5b85a", background: "#fff", color: "#8b7240", fontWeight: 600, cursor: "pointer", fontSize: 12 }}>{"\u270E"} Edit</button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                            <Paginator page={vendorPage} totalPages={totalVendorPages} onChange={setVendorPage} />
                        </div>
                    </div>
                )}

                {/* ===== CANCEL ORDER TAB ===== */}
                {activeTab === "cancel_order" && (
                    <div className="merch-tab-wrapper">
                        <h2 className="merch-tab-title">Cancel Order</h2>
                        <p className="merch-muted" style={{ marginTop: -4, marginBottom: 16 }}>
                            {cancelAnytime
                                ? "You can cancel any B2B order at any time until it is dispatched — a reason is required, no approval needed. Search by order number, PO, client, product or merchandiser."
                                : `You can cancel a B2B order within ${CANCEL_WINDOW_HOURS} hours of it being placed, until it is dispatched — a reason is required, no approval needed. Search by order number, PO, client, product or merchandiser.`}
                        </p>

                        <div style={{ display: "flex", gap: 8, maxWidth: 460, marginBottom: 20 }}>
                            <input
                                type="text"
                                placeholder="Order #, PO, client, product, merchandiser..."
                                value={cancelSearch}
                                onChange={(e) => setCancelSearch(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") handleFindCancelOrder(); }}
                                style={{ flex: 1, padding: "10px 12px", border: "1px solid #ddd", borderRadius: 8, fontSize: 14 }}
                            />
                            <button className="merch-btn-approve" style={{ padding: "8px 18px", fontSize: 13 }} onClick={handleFindCancelOrder} disabled={cancelLoading || !cancelSearch.trim()}>
                                {cancelLoading ? "Finding..." : "Find Order"}
                            </button>
                        </div>

                        {cancelError && <p className="merch-muted" style={{ color: "#c62828" }}>{cancelError}</p>}

                        {cancelResults && !cancelOrder && (
                            <div className="merch-order-list-scroll" style={{ maxWidth: 720, marginBottom: 20 }}>
                                <p className="merch-muted" style={{ marginBottom: 8 }}>{cancelResults.length} orders match — pick one.</p>
                                {cancelResults.map(order => (
                                    <div key={order.id} className="merch-order-item" style={{ cursor: "pointer" }} onClick={() => { setCancelResults(null); setCancelOrder(order); }}>
                                        <p><b>Order No:</b> {order.order_no} &nbsp;|&nbsp; <b>PO:</b> {order.po_number || "—"}</p>
                                        <p><b>Client:</b> {order.delivery_name || "—"} &nbsp;|&nbsp; <b>Merchandiser:</b> {order.merchandiser_name || "—"}</p>
                                        <p><b>Product:</b> {order.items?.[0]?.product_name || "—"} &nbsp;|&nbsp; <b>Qty:</b> {order.total_quantity || 0} &nbsp;|&nbsp; <b>Date:</b> {formatDate(order.created_at)}</p>
                                    </div>
                                ))}
                            </div>
                        )}

                        {cancelOrder && (() => {
                            const o = cancelOrder;
                            const channelLabel = getOrderChannelLabel(o);
                            const hrs = hoursSince(o.created_at);
                            const hoursLeft = Math.max(0, Math.floor(CANCEL_WINDOW_HOURS - hrs));
                            // Same rule as the card button and the confirm.
                            const revoking = cancelMode === "revoke";
                            const blocked = revoking ? revokeBlock(o) : cancelBlock(o);
                            const canCancel = !blocked;
                            return (
                                <div className="merch-modal" style={{ maxWidth: 560, margin: 0, boxShadow: "0 1px 6px rgba(0,0,0,0.08)" }}>
                                    <div className="merch-modal-top">
                                        <h3>{o.order_no}</h3>
                                        <span style={{ fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 999, background: "#f0ece2", color: "#6b5842" }}>{channelLabel}</span>
                                    </div>
                                    <div className="merch-modal-body">
                                        {/* Eligibility banner */}
                                        {revoking && !blocked ? (
                                            <div style={{ padding: "10px 14px", borderRadius: 8, background: "#e8f5e9", color: "#2e7d32", fontSize: 13 }}>
                                                ✓ Eligible for revoke. This takes the order and its pieces out of production.
                                            </div>
                                        ) : blocked?.kind === "done" ? (
                                            <div style={{ padding: "10px 14px", borderRadius: 8, background: "#f5f5f5", color: "#888", fontWeight: 600, marginBottom: 14 }}>
                                                {blocked.message}
                                            </div>
                                        ) : blocked ? (
                                            <div style={{ padding: "10px 14px", borderRadius: 8, background: "#ffebee", color: "#c62828", fontWeight: 600, marginBottom: 14 }}>
                                                {blocked.message}
                                            </div>
                                        ) : cancelAnytime ? (
                                            <div style={{ padding: "10px 14px", borderRadius: 8, background: "#e8f5e9", color: "#2e7d32", fontWeight: 600, marginBottom: 14 }}>
                                                ✓ Eligible for cancellation — you can cancel B2B orders at any time until they are dispatched.
                                            </div>
                                        ) : (
                                            <div style={{ padding: "10px 14px", borderRadius: 8, background: "#e8f5e9", color: "#2e7d32", fontWeight: 600, marginBottom: 14 }}>
                                                ✓ Eligible for cancellation — about {hoursLeft} hour{hoursLeft === 1 ? "" : "s"} left in the {CANCEL_WINDOW_HOURS}-hour window.
                                            </div>
                                        )}

                                        {!revoking && blocked?.kind === "window" && !revokeBlock(o) && (
                                            <button type="button" className="merch-btn-cancel" style={{ marginTop: 10 }} onClick={() => setCancelMode("revoke")}>Revoke instead</button>
                                        )}

                                        {/* Details */}
                                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 16px", fontSize: 13 }}>
                                            <div><span className="merch-ocard-dlabel">Status:</span> <span className="merch-ocard-dval">{getOrderStatusLabel(o.status)}</span></div>
                                            <div><span className="merch-ocard-dlabel">Placed:</span> <span className="merch-ocard-dval">{formatDate(o.created_at)}</span></div>
                                            <div><span className="merch-ocard-dlabel">Amount:</span> <span className="merch-ocard-dval">{`₹${formatIndianNumber(orderAmount(o))}`}</span></div>
                                            <div><span className="merch-ocard-dlabel">Store:</span> <span className="merch-ocard-dval">{o.salesperson_store || "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">Customer:</span> <span className="merch-ocard-dval">{o.delivery_name || "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">Salesperson:</span> <span className="merch-ocard-dval">{o.salesperson || "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">Delivery Date:</span> <span className="merch-ocard-dval">{o.delivery_date ? formatDate(o.delivery_date) : "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">Product:</span> <span className="merch-ocard-dval">{o.items?.[0]?.product_name || "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">PO Number:</span> <span className="merch-ocard-dval">{o.po_number || "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">Merchandiser:</span> <span className="merch-ocard-dval">{o.merchandiser_name || "—"}</span></div>
                                            <div><span className="merch-ocard-dlabel">Quantity:</span> <span className="merch-ocard-dval">{o.total_quantity || 0}</span></div>
                                            {o.is_b2b && (
                                                <>
                                                    <div><span className="merch-ocard-dlabel">Vendor:</span> <span className="merch-ocard-dval">{o.vendors?.store_brand_name || vendorMap[o.vendor_id]?.store_brand_name || "—"}</span></div>
                                                    <div><span className="merch-ocard-dlabel">B2B Type:</span> <span className="merch-ocard-dval">{o.b2b_order_type || "—"}</span></div>
                                                </>
                                            )}
                                        </div>

                                        {/* Cancel action — only when eligible */}
                                        {canCancel && (
                                            <div style={{ marginTop: 18 }}>
                                                <label className="merch-ocard-dlabel" style={{ display: "block", marginBottom: 6 }}>{revoking ? "Reason for revoke" : "Reason for cancellation"} *</label>
                                                <textarea
                                                    rows={3}
                                                    value={cancelReason}
                                                    onChange={(e) => setCancelReason(e.target.value)}
                                                    placeholder={revoking ? "Why is this order being revoked?" : "Why is this order being cancelled?"}
                                                    style={{ width: "100%", padding: "10px 12px", border: "1px solid #ddd", borderRadius: 8, fontSize: 13, resize: "vertical" }}
                                                />
                                            </div>
                                        )}
                                    </div>
                                    {canCancel && (
                                        <div className="merch-modal-footer">
                                            <button className="merch-modal-confirm reject" onClick={handleConfirmCancel} disabled={cancelProcessing || !cancelReason.trim()}>
                                                {cancelProcessing ? (revoking ? "Revoking..." : "Cancelling...") : (revoking ? "Revoke This Order" : "Cancel This Order")}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })()}
                    </div>
                )}

                {/* ===== CONSIGNMENT TAB ===== */}
                {activeTab === "consignment" && (
                    <div className="merch-tab-wrapper">
                        <h2 className="merch-tab-title">Consignment Orders</h2>
                        <div className="merch-consignment-stats">
                            <div className="merch-cstat"><span className="merch-cstat-val">{consignmentStats.total}</span><span className="merch-cstat-label">Total</span></div>
                            <div className="merch-cstat"><span className="merch-cstat-val">{`\u20B9${formatIndianNumber(consignmentStats.value)}`}</span><span className="merch-cstat-label">Value</span></div>
                            <div className="merch-cstat"><span className="merch-cstat-val">{consignmentStats.pending}</span><span className="merch-cstat-label">Pending</span></div>
                            <div className="merch-cstat"><span className="merch-cstat-val">{consignmentStats.approved}</span><span className="merch-cstat-label">Approved</span></div>
                        </div>
                        <div className="merch-filters-row" style={{ flexWrap: "wrap" }}>
                            <input type="text" placeholder="Search order #, PO, vendor..." value={consignSearch} onChange={(e) => setConsignSearch(e.target.value)} className="merch-search-input" />
                            <select value={consignStatusFilter} onChange={(e) => setConsignStatusFilter(e.target.value)} className="merch-filter-select"><option value="all">All Status</option><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="cancelled">Cancelled</option></select>
                        </div>
                        <div className="merch-order-list-scroll">
                            {consignmentOrders.length === 0 ? (
                                <p className="merch-muted" style={{ textAlign: "center", padding: 40 }}>No consignment orders yet</p>
                            ) : filteredConsignments.length === 0 ? (
                                <p className="merch-muted" style={{ textAlign: "center", padding: 40 }}>No consignment orders match your filters.</p>
                            ) : (
                                <>
                                    {paginatedConsignments.map(order => (
                                        <div key={order.id} className="merch-order-item" onClick={() => handleViewOrder(order.id)} style={{ cursor: "pointer" }}>
                                            <p><b>Order No:</b> {order.order_no} &nbsp;|&nbsp; <b>PO:</b> {order.po_number || "\u2014"}</p>
                                            <p><b>Vendor:</b> {vendorMap[order.vendor_id]?.store_brand_name || "\u2014"} &nbsp;|&nbsp; <b>Status:</b> <span className={orderBadgeClass(order)}>{orderBadgeLabel(order)}</span></p>
                                            <p><b>Total:</b> {`\u20B9${formatIndianNumber(order.net_total ?? order.grand_total_after_discount ?? order.grand_total ?? 0)}`} &nbsp;|&nbsp; <b>Qty:</b> {order.total_quantity || 0} &nbsp;|&nbsp; <b>Date:</b> {formatDate(order.created_at)}</p>
                                        </div>
                                    ))}
                                    <Paginator
                                        page={consignPage}
                                        totalPages={Math.ceil(filteredConsignments.length / ORDERS_PER_PAGE)}
                                        onChange={setConsignPage}
                                    />
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* ===== CALENDAR TAB ===== */}
                {activeTab === "analytics" && (
                    <div className="merch-tab-wrapper">
                        <div className="merch-ios-card" style={{ marginBottom: 16 }}>
                            <span style={{ fontWeight: 600, fontSize: 15, display: 'block', marginBottom: 10 }}>Vendor Growth Analytics</span>
                            {analyticsPeriodControl}
                        </div>
                        <PostDispatchAnalytics actions={postDispatchActions} orders={orders} vendorMap={vendorMap} inPeriod={inAnalyticsPeriod} />
                        <MerchAnalytics orders={orders} vendorMap={vendorMap} componentsByOrder={componentsByOrder} inPeriod={inAnalyticsPeriod} periodName={periodLabel(analyticsTimeline)} />

                        {vendorGrowthStats.length === 0 ? (
                            <div className="merch-ios-card" style={{ textAlign: 'center', color: '#999', padding: 32 }}>No vendor data for this period</div>
                        ) : (
                            <>
                                <div className="merch-ios-card" style={{ padding: 0, overflow: 'hidden' }}>
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                                        <thead>
                                            <tr style={{ background: '#f9f5eb', borderBottom: '2px solid #e8d98a' }}>
                                                <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 600 }}>Vendor</th>
                                                <th style={{ padding: '10px 14px', textAlign: 'left', fontWeight: 600 }}>Location</th>
                                                <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>This Period</th>
                                                <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>Last Period</th>
                                                <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>Revenue Growth</th>
                                                <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>Orders</th>
                                                <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>Order Growth</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {vendorGrowthStats.slice((analyticsPage - 1) * 15, analyticsPage * 15).map((v, i) => (
                                                <tr key={i} style={{ borderBottom: '1px solid #f0e8c8', background: i % 2 === 0 ? '#fff' : '#fdfaf2' }}>
                                                    <td style={{ padding: '10px 14px', fontWeight: 500 }}>{v.name}<br /><span style={{ fontSize: 11, color: '#999' }}>{v.code}</span></td>
                                                    <td style={{ padding: '10px 14px', color: '#666' }}>{v.location || '—'}</td>
                                                    <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 600 }}>₹{Number(v.current.toFixed(0)).toLocaleString('en-IN')}</td>
                                                    <td style={{ padding: '10px 14px', textAlign: 'right', color: '#999' }}>₹{Number(v.prev.toFixed(0)).toLocaleString('en-IN')}</td>
                                                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                                                        <span style={{ fontWeight: 700, color: v.revenueGrowth >= 0 ? '#2e7d32' : '#c62828' }}>
                                                            {v.revenueGrowth >= 0 ? '↑' : '↓'} {Math.abs(v.revenueGrowth).toFixed(1)}%
                                                        </span>
                                                    </td>
                                                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>{v.currentOrders} <span style={{ color: '#999', fontSize: 11 }}>/ {v.prevOrders}</span></td>
                                                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                                                        <span style={{ fontWeight: 700, color: v.ordersGrowth >= 0 ? '#2e7d32' : '#c62828' }}>
                                                            {v.ordersGrowth >= 0 ? '↑' : '↓'} {Math.abs(v.ordersGrowth).toFixed(1)}%
                                                        </span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <Paginator
                                    page={analyticsPage}
                                    totalPages={Math.ceil(vendorGrowthStats.length / 15)}
                                    onChange={setAnalyticsPage}
                                />
                            </>
                        )}
                    </div>
                )}

                {activeTab === "calendar" && (() => {
                    const MIN_CALENDAR_DATE = new Date(2025, 11, 1);
                    return (
                        <div className="merch-calendar-wrapper">
                            <div className="merch-ios-calendar">
                                <div className="merch-ios-cal-header">
                                    <button
                                        className="merch-ios-nav-btn"
                                        disabled={new Date(calendarDate).getFullYear() === MIN_CALENDAR_DATE.getFullYear() && new Date(calendarDate).getMonth() === MIN_CALENDAR_DATE.getMonth()}
                                        onClick={() => setCalendarDate(d => { const n = new Date(d); n.setMonth(n.getMonth() - 1); return n; })}
                                    >{"\u2039"}</button>
                                    <span className="merch-ios-month-year">
                                        {new Date(calendarDate).toLocaleString("default", { month: "long", year: "numeric" })}
                                    </span>
                                    <button className="merch-ios-nav-btn" onClick={() => setCalendarDate(d => { const n = new Date(d); n.setMonth(n.getMonth() + 1); return n; })}>{"\u203A"}</button>
                                </div>

                                <div className="merch-ios-days-row">
                                    {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => (
                                        <div key={day} className="merch-ios-day-label">{day}</div>
                                    ))}
                                </div>

                                <div className="merch-ios-date-grid">
                                    {(() => {
                                        const year = new Date(calendarDate).getFullYear();
                                        const month = new Date(calendarDate).getMonth();
                                        const firstDayOfMonth = new Date(year, month, 1).getDay();
                                        const daysInMonth = new Date(year, month + 1, 0).getDate();
                                        const totalCells = Math.ceil((firstDayOfMonth + daysInMonth) / 7) * 7;

                                        return Array.from({ length: totalCells }).map((_, i) => {
                                            const date = i - firstDayOfMonth + 1;
                                            if (date <= 0 || date > daysInMonth) {
                                                return <div key={i} className="merch-ios-date-cell merch-ios-empty" />;
                                            }
                                            const currentDay = new Date(year, month, date);
                                            const fullDate = formatDate(currentDay);
                                            const todayDate = formatDate(new Date());
                                            const isToday = fullDate === todayDate;
                                            const isSelected = selectedCalendarDate === fullDate;
                                            const orderCount = ordersByDate[fullDate] || 0;

                                            return (
                                                <div key={i} className={`merch-ios-date-cell ${isToday ? "merch-ios-today" : ""} ${isSelected ? "merch-ios-selected" : ""}`} onClick={() => setSelectedCalendarDate(fullDate)}>
                                                    <span className="merch-ios-date-num">{date}</span>
                                                    {orderCount > 0 && <span className="merch-ios-order-count">{orderCount}</span>}
                                                </div>
                                            );
                                        });
                                    })()}
                                </div>
                            </div>

                            {selectedCalendarDate && (
                                <div className="merch-calendar-orders-section">
                                    <div className="merch-card-header" style={{ marginBottom: 8 }}>
                                        <span className="merch-tab-title" style={{ margin: 0 }}>Orders for {selectedCalendarDate} ({orders.filter(o => formatDate(o.delivery_date) === selectedCalendarDate).length})</span>
                                    </div>
                                    <div className="merch-calendar-orders-list">
                                        {orders.filter(o => formatDate(o.delivery_date) === selectedCalendarDate).length === 0 ? (
                                            <p className="merch-muted">No orders scheduled for this date</p>
                                        ) : (
                                            orders.filter(o => formatDate(o.delivery_date) === selectedCalendarDate).map((order) => (
                                                <div className="merch-calendar-order-item" key={order.id} onClick={() => navigate(`/b2b-order-view/${order.id}`)} style={{ cursor: "pointer" }}>
                                                    <p><b>Order No:</b> {order.order_no}</p>
                                                    <p><b>PO:</b> {order.po_number || "\u2014"}</p>
                                                    <p><b>Vendor:</b> {vendorMap[order.vendor_id]?.store_brand_name || "\u2014"}</p>
                                                    <p><b>Status:</b> {orderBadgeLabel(order)}
                                                        {order.order_flag === "Urgent" && <b style={{ color: "#e53935", marginLeft: 8 }}>{"\u26A0"} Urgent</b>}
                                                    </p>
                                                    <p><b>Delivery:</b> {formatDate(order.delivery_date)}</p>
                                                </div>
                                            ))
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })()}

                {/* ===== PROFILE TAB ===== */}
                {activeTab === "profile" && (
                    <div className="merch-tab-wrapper merch-profile-wrap">
                        <h2 className="merch-profile-title">My Profile</h2>
                        <div className="merch-profile-card">
                            <div className="merch-profile-row"><span className="merch-plabel">Name</span><span className="merch-pvalue">{profile?.saleperson || "User"}</span></div>
                            <div className="merch-profile-row"><span className="merch-plabel">Email</span><span className="merch-pvalue">{user?.email}</span></div>
                            <div className="merch-profile-row"><span className="merch-plabel">Role</span><span className="merch-pvalue">B2B Merchandiser</span></div>
                            <div className="merch-profile-row"><span className="merch-plabel">Store</span><span className="merch-pvalue">{profile?.store_name || "N/A"}</span></div>
                        </div>
                    </div>
                )}

                {/* ===== STOCK TAB ===== */}
                {/* B2B only — the B2B stock pool and consignment. Retail,
                    Shopify and the shop floors are not this desk's business. */}
                {activeTab === "stock" && (
                    <div className="merch-tab-wrapper">
                        <StockPanel pools={poolsForUser({ role: "merchandiser" })} />
                    </div>
                )}

                {/* ===== WAREHOUSES TAB ===== */}
                {/* Shared with the Inventory dashboard — see src/components/stock/. */}
                {activeTab === "warehouses" && (
                    <div className="merch-tab-wrapper"><WarehouseTab /></div>
                )}

                {postDispatchOrder && (
                    <PostDispatchModal
                        order={postDispatchOrder}
                        actions={postDispatchByOrder[postDispatchOrder.id] || []}
                        by={user?.email || ""}
                        onClose={() => setPostDispatchOrder(null)}
                        onSaved={(row) => setPostDispatchActions((prev) => [row, ...prev])}
                        showPopup={showPopup}
                    />
                )}

                {/* ===== STOCK EXCHANGE TAB ===== */}
                {activeTab === "exchanges" && (
                    <div className="merch-tab-wrapper"><StockExchangeTab /></div>
                )}
            </div>

            <button className="merch-add-btn" onClick={() => { startNewB2bOrder(); navigate("/b2b-vendor-selection"); }}>+</button>

            {/* ===== PRODUCTION JOURNEY / QC REPORT (shared modals) ===== */}
            {journeyOrder && (
                <ComponentJourneyModal
                    orderNo={journeyOrder.order_no}
                    components={journeyOrder.components}
                    onClose={() => setJourneyOrder(null)}
                />
            )}
            {payVendor && (
                <VendorPaymentModal
                    vendor={payVendor}
                    orders={orders}
                    userEmail={user?.email || ""}
                    showPopup={showPopup}
                    onClose={() => setPayVendor(null)}
                    onRecorded={({ fresh, vendorPatch }) => {
                        if (fresh?.length) {
                            const byId = Object.fromEntries(fresh.map(f => [f.id, f]));
                            setOrders(prev => prev.map(o => byId[o.id] ? { ...o, ...byId[o.id] } : o));
                        }
                        if (vendorPatch) setVendors(prev => prev.map(v => v.id === vendorPatch.id ? { ...v, ...vendorPatch } : v));
                    }}
                />
            )}
            {paymentOrder && (
                <UpdatePaymentModal
                    order={paymentOrder}
                    saving={paymentSaving}
                    onCancel={() => { if (!paymentSaving) setPaymentOrder(null); }}
                    onConfirm={handleRecordB2bPayment}
                />
            )}
            {qcReportOrder && (
                <QcReportModal
                    orderId={qcReportOrder.id}
                    orderNo={qcReportOrder.order_no}
                    onClose={() => setQcReportOrder(null)}
                />
            )}

            {/* ===== APPROVAL MODAL ===== */}
            {approvalModal && (
                <div className="merch-modal-overlay" onClick={() => { setApprovalModal(null); setApprovalReason(""); }}>
                    <div className="merch-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="merch-modal-top">
                            <h3>{approvalModal.action === "approve" ? "\u2705 Approve Order" : "\u274C Reject Order"}</h3>
                            <button className="merch-modal-close" onClick={() => { setApprovalModal(null); setApprovalReason(""); }}>{"\u00D7"}</button>
                        </div>
                        <div className="merch-modal-body">
                            <div className="merch-modal-info">
                                <p><b>Order:</b> {approvalModal.order.order_no}</p>
                                <p><b>PO:</b> {approvalModal.order.po_number || "N/A"}</p>
                                <p><b>Type:</b> {approvalModal.order.b2b_order_type || "N/A"}</p>
                                <p><b>Total:</b> <span className="merch-gold-text">{`\u20B9${formatIndianNumber(approvalModal.order.net_total ?? approvalModal.order.grand_total_after_discount ?? approvalModal.order.grand_total ?? 0)}`}</span></p>
                            </div>
                            {approvalModal.order.credit_exceeded && (
                                <div className="merch-modal-credit-warning">
                                    <strong>{"\u26A0"} Credit Limit Exceeded</strong>
                                    <p>This order exceeds the vendor's available credit. Approving will allow the order to proceed beyond the credit limit.</p>
                                    <div className="merch-modal-credit-info">
                                        <span>Credit Limit: {"\u20B9"}{formatIndianNumber(vendorMap[approvalModal.order.vendor_id]?.credit_limit || 0)}</span>
                                        <span>Currently Used: {"\u20B9"}{formatIndianNumber(vendorMap[approvalModal.order.vendor_id]?.current_credit_used || 0)}</span>
                                        <span>Order Value: {"\u20B9"}{formatIndianNumber(approvalModal.order.net_total ?? approvalModal.order.grand_total_after_discount ?? approvalModal.order.grand_total ?? 0)}</span>
                                    </div>
                                </div>
                            )}
                            <div className="merch-modal-field">
                                <label>{approvalModal.action === "approve" ? "Notes (Optional)" : "Reason for Rejection *"}</label>
                                <textarea placeholder={approvalModal.action === "approve" ? "Any notes..." : "Please provide a reason..."} value={approvalReason} onChange={(e) => setApprovalReason(e.target.value)} rows={4} />
                            </div>
                        </div>
                        <div className="merch-modal-footer">
                            <button className="merch-modal-cancel" onClick={() => { setApprovalModal(null); setApprovalReason(""); }}>Cancel</button>
                            <button className={`merch-modal-confirm ${approvalModal.action}`} onClick={handleApprovalAction} disabled={approvalProcessing || (approvalModal.action === "reject" && !approvalReason.trim())}>{approvalProcessing ? "Processing..." : approvalModal.action === "approve" ? "Confirm Approve" : "Confirm Reject"}</button>
                        </div>
                    </div>
                </div>
            )}

            {showAddVendor && (
                <div className="merch-modal-overlay" onClick={() => setShowAddVendor(false)}>
                    <div className="merch-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
                        <div className="merch-modal-top">
                            <h3>Add New Vendor</h3>
                            <button className="merch-modal-close" onClick={() => setShowAddVendor(false)}>{"\u00D7"}</button>
                        </div>
                        <div className="merch-modal-body" style={{ maxHeight: "60vh", overflowY: "auto" }}>
                            <p style={{ fontSize: 12, color: "#999", marginBottom: 12 }}>Fields marked * are required. Vendor code auto-generates if left blank.</p>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                                <div className="merch-modal-field"><label>Legal Name *</label><input type="text" value={newVendor.legal_name} onChange={(e) => setNewVendor(p => ({ ...p, legal_name: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Store / Brand Name</label><input type="text" value={newVendor.store_brand_name} onChange={(e) => setNewVendor(p => ({ ...p, store_brand_name: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Vendor Code</label><input type="text" placeholder="Auto-generated if blank" value={newVendor.vendor_code} onChange={(e) => setNewVendor(p => ({ ...p, vendor_code: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Location</label><input type="text" value={newVendor.location} onChange={(e) => setNewVendor(p => ({ ...p, location: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>GST Number</label><input type="text" value={newVendor.gst_number} onChange={(e) => setNewVendor(p => ({ ...p, gst_number: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Contract Date</label><input type="date" value={newVendor.contract_date} onChange={(e) => setNewVendor(p => ({ ...p, contract_date: e.target.value }))} /></div>
                                <div className="merch-modal-field">
                                    <label>Payment Terms</label>
                                    <select value={newVendor.payment_terms} onChange={(e) => setNewVendor(p => ({ ...p, payment_terms: e.target.value }))}>
                                        <option value="Credit">Credit</option>
                                        <option value="Advance">Advance</option>
                                        <option value="Partial">Partial</option>
                                        <option value="Full">Full</option>
                                    </select>
                                </div>
                                <div className="merch-modal-field">
                                    <label>Payment Type</label>
                                    <select value={newVendor.payment_type} onChange={(e) => setNewVendor(p => ({ ...p, payment_type: e.target.value }))}>
                                        <option value="">Select</option>
                                        <option value="Bank Transfer">Bank Transfer</option>
                                        <option value="Cheque">Cheque</option>
                                        <option value="Cash">Cash</option>
                                    </select>
                                </div>
                                <div className="merch-modal-field"><label>Credit Limit ({"\u20B9"})</label><input type="number" value={newVendor.credit_limit} onChange={(e) => setNewVendor(p => ({ ...p, credit_limit: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Credit Timeline (days)</label><input type="number" value={newVendor.credit_timeline_days} onChange={(e) => setNewVendor(p => ({ ...p, credit_timeline_days: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Advance %</label><input type="number" min={0} max={100} value={newVendor.advance_percent} onChange={(e) => setNewVendor(p => ({ ...p, advance_percent: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Default Markdown %</label><input type="number" min={0} max={100} value={newVendor.default_markdown_percent} onChange={(e) => setNewVendor(p => ({ ...p, default_markdown_percent: e.target.value }))} /></div>
                                <div className="merch-modal-field">
                                    <label>Default Order Type</label>
                                    <select value={newVendor.default_order_type} onChange={(e) => setNewVendor(p => ({ ...p, default_order_type: e.target.value }))}>
                                        <option value="Buyout">Buyout</option>
                                        <option value="Consignment">Consignment</option>
                                    </select>
                                </div>
                            </div>
                            <div className="merch-modal-field" style={{ marginTop: 12 }}><label>Billing Address</label><textarea rows={2} value={newVendor.billing_address} onChange={(e) => setNewVendor(p => ({ ...p, billing_address: e.target.value }))} /></div>
                            <div className="merch-modal-field" style={{ marginTop: 8 }}><label>Shipping Address</label><textarea rows={2} value={newVendor.shipping_address} onChange={(e) => setNewVendor(p => ({ ...p, shipping_address: e.target.value }))} /></div>
                            <div className="merch-modal-field" style={{ marginTop: 8 }}><label>Remarks</label><textarea rows={2} value={newVendor.remarks} onChange={(e) => setNewVendor(p => ({ ...p, remarks: e.target.value }))} /></div>

                            <div className="merch-modal-field" style={{ marginTop: 12 }}>
                                <label>Size Chart</label>
                                <select value={newVendor.size_chart_id || ""} onChange={(e) => setNewVendor(p => ({ ...p, size_chart_id: e.target.value || null }))}>
                                    <option value="">Default (house chart)</option>
                                    {sizeCharts.map(sc => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
                                </select>
                                <p style={{ fontSize: 11, color: "#999", margin: "4px 0 0" }}>Manage charts via "Manage Size Charts" on the Vendors list.</p>
                            </div>

                            <h4 style={{ margin: "16px 0 8px", fontSize: 14, color: "#555" }}>Primary Contact</h4>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                                <div className="merch-modal-field"><label>Name</label><input type="text" value={newContact.contact_name} onChange={(e) => setNewContact(p => ({ ...p, contact_name: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Email</label><input type="email" value={newContact.contact_email} onChange={(e) => setNewContact(p => ({ ...p, contact_email: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Phone</label><input type="text" value={newContact.contact_phone} onChange={(e) => setNewContact(p => ({ ...p, contact_phone: e.target.value }))} /></div>
                            </div>
                        </div>
                        <div className="merch-modal-footer">
                            <button className="merch-modal-cancel" onClick={() => setShowAddVendor(false)}>Cancel</button>
                            <button className="merch-modal-confirm approve" onClick={handleSaveVendor} disabled={vendorSaving}>{vendorSaving ? "Saving..." : "Add Vendor"}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* ===== EDIT VENDOR MODAL ===== */}
            {editingVendor && editVendorData && (
                <div className="merch-modal-overlay" onClick={() => { setEditingVendor(null); setEditVendorData(null); }}>
                    <div className="merch-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 560 }}>
                        <div className="merch-modal-top">
                            <h3>Edit Vendor: {editingVendor.store_brand_name || editingVendor.legal_name}</h3>
                            <button className="merch-modal-close" onClick={() => { setEditingVendor(null); setEditVendorData(null); }}>{"\u00D7"}</button>
                        </div>
                        <div className="merch-modal-body" style={{ maxHeight: "60vh", overflowY: "auto" }}>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                                <div className="merch-modal-field"><label>Legal Name *</label><input type="text" value={editVendorData.legal_name} onChange={(e) => setEditVendorData(p => ({ ...p, legal_name: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Store / Brand Name</label><input type="text" value={editVendorData.store_brand_name} onChange={(e) => setEditVendorData(p => ({ ...p, store_brand_name: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Vendor Code</label><input type="text" value={editVendorData.vendor_code} onChange={(e) => setEditVendorData(p => ({ ...p, vendor_code: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Location</label><input type="text" value={editVendorData.location} onChange={(e) => setEditVendorData(p => ({ ...p, location: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>GST Number</label><input type="text" value={editVendorData.gst_number} onChange={(e) => setEditVendorData(p => ({ ...p, gst_number: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Contract Date</label><input type="date" value={editVendorData.contract_date} onChange={(e) => setEditVendorData(p => ({ ...p, contract_date: e.target.value }))} /></div>
                                <div className="merch-modal-field">
                                    <label>Payment Terms</label>
                                    <select value={editVendorData.payment_terms} onChange={(e) => setEditVendorData(p => ({ ...p, payment_terms: e.target.value }))}>
                                        <option value="Credit">Credit</option>
                                        <option value="Advance">Advance</option>
                                        <option value="Partial">Partial</option>
                                        <option value="Full">Full</option>
                                    </select>
                                </div>
                                <div className="merch-modal-field">
                                    <label>Payment Type</label>
                                    <select value={editVendorData.payment_type} onChange={(e) => setEditVendorData(p => ({ ...p, payment_type: e.target.value }))}>
                                        <option value="">Select</option>
                                        <option value="Bank Transfer">Bank Transfer</option>
                                        <option value="Cheque">Cheque</option>
                                        <option value="Cash">Cash</option>
                                    </select>
                                </div>
                                <div className="merch-modal-field"><label>Credit Limit ({"\u20B9"})</label><input type="number" value={editVendorData.credit_limit} onChange={(e) => setEditVendorData(p => ({ ...p, credit_limit: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Credit Timeline (days)</label><input type="number" value={editVendorData.credit_timeline_days} onChange={(e) => setEditVendorData(p => ({ ...p, credit_timeline_days: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Advance %</label><input type="number" min={0} max={100} value={editVendorData.advance_percent} onChange={(e) => setEditVendorData(p => ({ ...p, advance_percent: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Default Markdown %</label><input type="number" min={0} max={100} value={editVendorData.default_markdown_percent} onChange={(e) => setEditVendorData(p => ({ ...p, default_markdown_percent: e.target.value }))} /></div>
                                <div className="merch-modal-field">
                                    <label>Default Order Type</label>
                                    <select value={editVendorData.default_order_type} onChange={(e) => setEditVendorData(p => ({ ...p, default_order_type: e.target.value }))}>
                                        <option value="Buyout">Buyout</option>
                                        <option value="Consignment">Consignment</option>
                                        <option value="Client Order">Client Order</option>
                                    </select>
                                </div>
                            </div>
                            <div className="merch-modal-field" style={{ marginTop: 12 }}><label>Billing Address</label><textarea rows={2} value={editVendorData.billing_address} onChange={(e) => setEditVendorData(p => ({ ...p, billing_address: e.target.value }))} /></div>
                            <div className="merch-modal-field" style={{ marginTop: 8 }}><label>Shipping Address</label><textarea rows={2} value={editVendorData.shipping_address} onChange={(e) => setEditVendorData(p => ({ ...p, shipping_address: e.target.value }))} /></div>
                            <div className="merch-modal-field" style={{ marginTop: 8 }}><label>Remarks</label><textarea rows={2} value={editVendorData.remarks} onChange={(e) => setEditVendorData(p => ({ ...p, remarks: e.target.value }))} /></div>

                            <div className="merch-modal-field" style={{ marginTop: 12 }}>
                                <label>Size Chart</label>
                                <select value={editVendorData.size_chart_id || ""} onChange={(e) => setEditVendorData(p => ({ ...p, size_chart_id: e.target.value || null }))}>
                                    <option value="">Default (house chart)</option>
                                    {sizeCharts.map(sc => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
                                </select>
                            </div>

                            <h4 style={{ margin: "16px 0 8px", fontSize: 14, color: "#555" }}>Primary Contact</h4>
                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                                <div className="merch-modal-field"><label>Name</label><input type="text" value={editContact.contact_name} onChange={(e) => setEditContact(p => ({ ...p, contact_name: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Email</label><input type="email" value={editContact.contact_email} onChange={(e) => setEditContact(p => ({ ...p, contact_email: e.target.value }))} /></div>
                                <div className="merch-modal-field"><label>Phone</label><input type="text" value={editContact.contact_phone} onChange={(e) => setEditContact(p => ({ ...p, contact_phone: e.target.value }))} /></div>
                            </div>
                        </div>
                        <div className="merch-modal-footer">
                            <button className="merch-modal-cancel" onClick={() => { setEditingVendor(null); setEditVendorData(null); }}>Cancel</button>
                            <button className="merch-modal-confirm approve" onClick={handleUpdateVendor} disabled={vendorSaving}>{vendorSaving ? "Saving..." : "Update Vendor"}</button>
                        </div>
                    </div>
                </div>
            )}

            {/* ===== SIZE-CHART LIBRARY: list ===== */}
            {showSizeCharts && (
                <div className="merch-modal-overlay" onClick={() => setShowSizeCharts(false)}>
                    <div className="merch-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 520 }}>
                        <div className="merch-modal-top">
                            <h3>Size Charts</h3>
                            <button className="merch-modal-close" onClick={() => setShowSizeCharts(false)}>{"×"}</button>
                        </div>
                        <div className="merch-modal-body" style={{ maxHeight: "60vh", overflowY: "auto" }}>
                            <p style={{ fontSize: 12, color: "#999", marginBottom: 12 }}>
                                Create a chart once, then pick it on any vendor. A vendor set to "Default" uses the house chart.
                            </p>
                            {sizeCharts.length === 0 ? (
                                <p className="merch-muted">No custom size charts yet.</p>
                            ) : (
                                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                    {sizeCharts.map(sc => {
                                        const rows = sc.chart ? Object.keys(sc.chart).length : 0;
                                        const usedBy = vendors.filter(v => v.size_chart_id === sc.id).length;
                                        return (
                                            <div key={sc.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", border: "1px solid #eee", borderRadius: 8, padding: "10px 12px" }}>
                                                <div>
                                                    <div style={{ fontWeight: 600 }}>{sc.name}</div>
                                                    <div style={{ fontSize: 11.5, color: "#999" }}>{rows} size{rows === 1 ? "" : "s"} · used by {usedBy} vendor{usedBy === 1 ? "" : "s"}</div>
                                                </div>
                                                <div style={{ display: "flex", gap: 8 }}>
                                                    <button className="merch-btn-approve" style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => setEditingChart({ id: sc.id, name: sc.name, chart: sc.chart || {} })}>Edit</button>
                                                    <button className="merch-btn-reject" style={{ padding: "6px 12px", fontSize: 12 }} onClick={() => handleDeleteChart(sc)}>Delete</button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                        <div className="merch-modal-footer">
                            <button className="merch-modal-cancel" onClick={() => setShowSizeCharts(false)}>Close</button>
                            <button className="merch-modal-confirm approve" onClick={() => setEditingChart({ name: "", chart: {} })}>+ New Chart</button>
                        </div>
                    </div>
                </div>
            )}

            {/* ===== SIZE-CHART LIBRARY: editor ===== */}
            {editingChart && (
                <div className="merch-modal-overlay" onClick={() => setEditingChart(null)}>
                    <div className="merch-modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
                        <div className="merch-modal-top">
                            <h3>{editingChart.id ? "Edit Size Chart" : "New Size Chart"}</h3>
                            <button className="merch-modal-close" onClick={() => setEditingChart(null)}>{"×"}</button>
                        </div>
                        <div className="merch-modal-body" style={{ maxHeight: "65vh", overflowY: "auto" }}>
                            <div className="merch-modal-field">
                                <label>Chart Name *</label>
                                <input type="text" placeholder="e.g. Aza" value={editingChart.name} onChange={(e) => setEditingChart(p => ({ ...p, name: e.target.value }))} />
                            </div>
                            <VendorSizeChartEditor
                                hideToggle
                                value={editingChart.chart}
                                onChange={(chart) => setEditingChart(p => ({ ...p, chart: chart || {} }))}
                            />
                        </div>
                        <div className="merch-modal-footer">
                            <button className="merch-modal-cancel" onClick={() => setEditingChart(null)}>Cancel</button>
                            <button className="merch-modal-confirm approve" onClick={handleSaveChart} disabled={chartSaving}>{chartSaving ? "Saving..." : "Save Chart"}</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function StatCard({ title, value, change, highlight }) {
    return (
        <div className={`merch-stat-card-inner ${highlight ? "merch-stat-highlight" : ""}`}>
            <p className="merch-stat-title">{title}</p>
            <div className="merch-stat-content">
                <span className="merch-stat-value">{value}</span>
                <span className="merch-stat-change">{change}</span>
            </div>
        </div>
    );
}