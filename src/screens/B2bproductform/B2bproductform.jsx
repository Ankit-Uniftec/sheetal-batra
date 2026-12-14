import React, { useEffect, useMemo, useRef, useState } from "react";
import { getItemCategory, KIDS_SIZE_OPTIONS } from "../../utils/itemCategory";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import "../Screen4.css";
import "../productFormLayout.css";
import "./B2bProductForm.css";
import Logo from "../../images/logo.png";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import ExtrasPopup from "../../components/ExtrasPopup";
import { B2B_SIZE_OPTIONS, SIZE_CHART_US, resolveSizeChart, chartValueSet, measurementsForSize } from "../../utils/b2bSizeChart";
import { isB2bStockOrder, clearB2bStockOrder, isB2bGifting } from "../../utils/b2bStockOrder";
import { DesignSummary, designColourOptions, designDupattaOptions } from "../../components/DesignPicker";
import { loadSellableDesigns } from "../../utils/catalogue/designData";
import { loadCatalogueSettings } from "../../utils/catalogue/catalogueSettings";
import { lineTotalOf, extrasQty, patchB2bLine } from "../../utils/orderLine";
import { designLineFields, repriceDesignLine, designColour, isDesignLine, designChoiceLists, defaultDesignColour } from "../../utils/catalogue/designOrderLine";
import { hasDupatta } from "../../utils/catalogue/designPrice";
import { NO_DUPATTA } from "../../utils/catalogue/designModel";

/**
 * Session Storage Keys
 */
const VENDOR_SESSION_KEY = "b2bVendorData";
const PRODUCT_SESSION_KEY = "b2bProductFormData";

/**
 * Searchable Select
 */
export function SearchableSelect({ options, value, onChange, placeholder = "Select…", disabled = false, className = "" }) {
    const normalized = useMemo(() => (options || []).map((o) => typeof o === "object" && o !== null && "label" in o && "value" in o ? o : { label: String(o), value: o }), [options]);
    const current = useMemo(() => normalized.find((o) => String(o.value) === String(value)) || null, [normalized, value]);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [focusIdx, setFocusIdx] = useState(-1);
    const rootRef = useRef(null);
    const inputRef = useRef(null);
    const listRef = useRef(null);
    const filtered = useMemo(() => { const q = query.trim().toLowerCase(); if (!q) return normalized; return normalized.filter((o) => o.label.toLowerCase().includes(q)); }, [normalized, query]);

    useEffect(() => { if (!open) { if (!value) setQuery(""); else if (current) setQuery(current.label); } }, [value, current, open]);
    useEffect(() => { const onDoc = (e) => { if (!rootRef.current?.contains(e.target)) { setOpen(false); setFocusIdx(-1); if (current) setQuery(current.label); } }; document.addEventListener("mousedown", onDoc); return () => document.removeEventListener("mousedown", onDoc); }, [current]);
    useEffect(() => { if (!open || !listRef.current || focusIdx < 0) return; const el = listRef.current.querySelector(`[data-idx="${focusIdx}"]`); if (el?.scrollIntoView) el.scrollIntoView({ block: "nearest" }); }, [focusIdx, open]);

    const handleSelect = (opt) => { onChange(opt?.value ?? ""); setOpen(false); setQuery(opt?.label ?? ""); setFocusIdx(-1); requestAnimationFrame(() => inputRef.current?.focus()); };
    const handleKeyDown = (e) => { if (!open && (e.key === "ArrowDown" || e.key === "Enter")) { setOpen(true); setFocusIdx(0); if (current) setQuery(""); return; } if (!open) return; if (e.key === "ArrowDown") { e.preventDefault(); setFocusIdx((i) => Math.min((filtered.length || 1) - 1, i + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setFocusIdx((i) => Math.max(0, i - 1)); } else if (e.key === "Enter") { e.preventDefault(); const opt = filtered[focusIdx]; if (opt) handleSelect(opt); } else if (e.key === "Escape") { e.preventDefault(); setOpen(false); setFocusIdx(-1); if (current) setQuery(current.label); } };
    const clear = (e) => { e.stopPropagation(); onChange(""); setQuery(""); inputRef.current?.focus(); };

    return (
        <div ref={rootRef} className={`ss-root ${disabled ? "ss-disabled" : ""} ${className}`}>
            <div className={`ss-control ${open ? "ss-open" : ""}`} onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); if (disabled) return; setOpen(true); setFocusIdx(-1); requestAnimationFrame(() => inputRef.current?.focus()); }}>
                <input ref={inputRef} className="ss-input" placeholder={placeholder} value={query} onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true); setFocusIdx(0); }} onFocus={() => { if (current && query === current.label) setQuery(""); setOpen(true); }} onKeyDown={handleKeyDown} disabled={disabled} />
                {current && <button className="ss-clear" title="Clear" onClick={clear}>×</button>}
            </div>
            {open && (
                <div className="ss-menu" role="listbox">
                    {filtered.length === 0 ? <div className="ss-empty">No matches</div> : (
                        <ul ref={listRef} className="ss-list">
                            {filtered.map((opt, idx) => (
                                <li key={String(opt.value)} data-idx={idx} className={`ss-option ${String(opt.value) === String(value) ? "is-selected" : ""} ${idx === focusIdx ? "is-focused" : ""}`} onMouseEnter={() => setFocusIdx(idx)} onMouseDown={(e) => e.preventDefault()} onClick={() => handleSelect(opt)} role="option" aria-selected={String(opt.value) === String(value)}>
                                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                        {opt.hex && <div style={{ width: "14px", height: "14px", borderRadius: "50%", backgroundColor: opt.hex, border: "1px solid #ccc" }} />}
                                        {opt.label}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

// Default B2B size list + house size chart live in one shared module so the
// vendor admin grid and this order form's lookup can never drift apart.
const SIZE_OPTIONS = B2B_SIZE_OPTIONS;

// CUSTOM size — a deliberate "no standard size" choice. Not in any size chart,
// so the auto-fill effect skips it; the user enters every measurement.
const CUSTOM_SIZE = "Custom";

const CATEGORY_KEY_MAP = {
    "Short Kurta": "KurtaChogaKaftan", "Kurta": "KurtaChogaKaftan", "Long Kurta": "KurtaChogaKaftan", "Short A-Line Kurta": "KurtaChogaKaftan",
    "Short Choga": "KurtaChogaKaftan", "Choga": "KurtaChogaKaftan", "Chauga": "KurtaChogaKaftan", "Long Choga": "KurtaChogaKaftan", "Kaftan": "KurtaChogaKaftan",
    "Short Chauga": "KurtaChogaKaftan", "Long Chauga": "KurtaChogaKaftan",
    // A jacket takes the same upper-body measurements — shares the Kurta/Choga/
    // Kaftan tab (client-confirmed). Unmapped tops open NO measurement tab.
    "Jacket": "KurtaChogaKaftan", "Suit": "KurtaChogaKaftan",
    "Blouse": "Blouse", "Short Anarkali": "Anarkali", "Anarkali": "Anarkali",
    "Salwar": "SalwarDhoti", "Dhoti": "SalwarDhoti",
    "Churidaar": "ChuridaarTrouserPantsPlazo", "Churidar": "ChuridaarTrouserPantsPlazo", "Trouser": "ChuridaarTrouserPantsPlazo", "Pants": "ChuridaarTrouserPantsPlazo", "Palazzo": "ChuridaarTrouserPantsPlazo",
    "Sharara": "ShararaGharara", "Gharara": "ShararaGharara", "Garara": "ShararaGharara", "Lehenga": "Lehenga",
};

const CATEGORY_DISPLAY_NAMES = {
    "Height": "Height", "KurtaChogaKaftan": "Kurta / Choga / Kaftan", "Blouse": "Blouse", "Anarkali": "Anarkali",
    "SalwarDhoti": "Salwar / Dhoti", "ChuridaarTrouserPantsPlazo": "Churidaar / Trouser / Pants / Palazzo",
    "ShararaGharara": "Sharara / Gharara", "Lehenga": "Lehenga",
};

const ALL_MEASUREMENT_CATEGORIES = ["Height", "Kurta / Choga / Kaftan", "Blouse", "Anarkali", "Salwar / Dhoti", "Churidaar / Trouser / Pants / Palazzo", "Sharara / Gharara", "Lehenga"];

const measurementFields = {
    Height: ["Height"],
    KurtaChogaKaftan: ["Shoulder", "Neck", "Upper Bust", "Bust", "Dart Point", "Sleeves", "Mori", "Bicep", "Arm Hole", "Waist", "Hip", "Length", "Front Cross", "Back Cross", "Front Neck", "Back Neck"],
    Blouse: ["Shoulder", "Upper Bust", "Bust", "Dart Point", "Sleeves", "Mori", "Arm Hole", "Waist", "Length", "Front Cross", "Back Cross", "Front Neck", "Back Neck"],
    Anarkali: ["Shoulder", "Upper Bust", "Bust", "Dart Point", "Sleeves", "Mori", "Bicep", "Arm Hole", "Length", "Front Neck", "Back Neck"],
    SalwarDhoti: ["Waist", "Hip", "Length"],
    ChuridaarTrouserPantsPlazo: ["Waist", "Hip", "Length", "Thigh", "Calf", "Ankle", "Knee", "Yoke Length"],
    ShararaGharara: ["Waist", "Hip", "Length"],
    Lehenga: ["Waist", "Hip", "Length"],
};

// ===== KIDS CONSTANTS (matching B2C ProductForm) =====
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
    "1-2 yrs": 65, "2-3 yrs": 60, "3-4 yrs": 60,
    "4-5 yrs": 55, "5-6 yrs": 55, "6-7 yrs": 50,
    "7-8 yrs": 42, "8-9 yrs": 42, "9-10 yrs": 34,
    "10-11 yrs": 34, "11-12 yrs": 34, "12-13 yrs": 20,
    "13-14 yrs": 20, "14-15 yrs": 20, "15-16 yrs": 8,
};

const KIDS_MEASUREMENT_FIELDS = {
    Height: ["Height"],
    KurtaChogaKaftan: ["Shoulder", "Neck", "Upper Bust", "Bust", "Dart Point", "Sleeves", "Mori", "Bicep", "Arm Hole", "Waist", "Hip", "Length", "Front Cross", "Back Cross", "Front Neck", "Back Neck"],
    Blouse: ["Shoulder", "Upper Bust", "Bust", "Dart Point", "Sleeves", "Mori", "Arm Hole", "Waist", "Length", "Front Cross", "Back Cross", "Front Neck", "Back Neck"],
    Anarkali: ["Shoulder", "Upper Bust", "Bust", "Dart Point", "Sleeves", "Mori", "Bicep", "Arm Hole", "Length", "Front Neck", "Back Neck"],
    SalwarDhoti: ["Waist", "Hip", "Length"],
    ChuridaarTrouserPantsPlazo: ["Waist", "Hip", "Length", "Thigh", "Calf", "Ankle", "Knee", "Yoke Length"],
    ShararaGharara: ["Waist", "Hip", "Length"],
    Lehenga: ["Waist", "Hip", "Length"],
};

export default function B2bProductForm() {
    const navigate = useNavigate();
    const location = useLocation();
    const { showPopup, PopupComponent } = usePopup();

    // B2B STOCK ORDER: internal inventory, no vendor and no pricing. Reached
    // from the merchandiser dashboard's "B2B Stock Order" item, which skips
    // vendor selection — so the vendor guard below must not bounce it back, and
    // every monetary field is zeroed. See src/utils/b2bStockOrder.js.
    const isStockOrder = isB2bStockOrder(location.state);

    // Vendor data from session
    const [vendorData, setVendorData] = useState(null);
    const [vendor, setVendor] = useState(null);

    // Products & Options
    const [products, setProducts] = useState([]);
    const [selectedProduct, setSelectedProduct] = useState(null);
    // Release 40 (catalogue): new-style designs use the same option picker as
    // the store form. B2B is made to order: no ready pieces or custom pieces
    // here. The line price is the design's rule price (MRP); the vendor's
    // markdown and collector code still apply on the next page, as before.
    const [designs, setDesigns] = useState({});
    const [catalogueSettings, setCatalogueSettings] = useState(null);
    const [designChoice, setDesignChoice] = useState({ productId: null, colour: "", fabric: "", dupatta: "", extra: "" });
    const [colors, setColors] = useState([]);
    const [dupattaColors, setDupattaColors] = useState([]); // own list, names only
    const [tops, setTops] = useState([]);
    const [bottoms, setBottoms] = useState([]);
    const [globalExtras, setGlobalExtras] = useState([]);

    // Selections
    const [selectedTop, setSelectedTop] = useState("");
    const [selectedBottom, setSelectedBottom] = useState("");
    const [selectedTopColor, setSelectedTopColor] = useState({ name: "", hex: "" });
    const [selectedBottomColor, setSelectedBottomColor] = useState({ name: "", hex: "" });
    const [selectedExtra, setSelectedExtra] = useState("");
    const [selectedExtraColor, setSelectedExtraColor] = useState({ name: "", hex: "" });
    const [selectedExtrasWithColors, setSelectedExtrasWithColors] = useState([]);
    const [selectedAdditionals, setSelectedAdditionals] = useState([{ name: "", price: "" }]);
    const [showAdditionals, setShowAdditionals] = useState(true);
    const [showExtrasModal, setShowExtrasModal] = useState(false);
    const [editExtrasModalItemId, setEditExtrasModalItemId] = useState(null);
    const [editExtraSelected, setEditExtraSelected] = useState("");
    const [editExtraSelectedColor, setEditExtraSelectedColor] = useState({ name: "", hex: "" });

    // Size & Quantity
    const [selectedSize, setSelectedSize] = useState("M");
    const [quantity, setQuantity] = useState(1);
    // Pre-filled from the product's has_dupatta; captured on the item as
    // includes_dupatta so the warehouse generates a separate dupatta barcode.
    const [includesDupatta, setIncludesDupatta] = useState(false);
    const [selectedDupattaColor, setSelectedDupattaColor] = useState("");
    const [availableSizes, setAvailableSizes] = useState(SIZE_OPTIONS);

    const [isKidsProduct, setIsKidsProduct] = useState(false);

    // The adult size chart in effect: the selected vendor's chart
    // (vendors.size_chart_id → size_charts.chart, joined in on selection) layered
    // over the house default, so any size the vendor left blank (e.g. XXS) still
    // resolves to the standard number instead of auto-filling nothing. No vendor
    // chart → the plain default. Kids products bypass this. One place resolves it
    // so the auto-fill effect and the Custom-clear logic agree on what's
    // "chart-derived".
    const activeAdultSizeChart = useMemo(
        () => resolveSizeChart(vendor?.size_charts?.chart),
        [vendor]
    );
    // Numbers that count as chart-derived when clearing on "Custom" — spans both
    // the default AND the active vendor chart, so a vendor value is still
    // recognised and cleared (and a hand-typed value is still preserved).
    const currentChartValueSet = useMemo(() => {
        const set = chartValueSet(SIZE_CHART_US);
        chartValueSet(activeAdultSizeChart).forEach((v) => set.add(v));
        return set;
    }, [activeAdultSizeChart]);

    // Measurements
    const [measurements, setMeasurements] = useState({});
    const [showMeasurements, setShowMeasurements] = useState(false);
    const [activeCategory, setActiveCategory] = useState("Kurta / Choga / Kaftan");

    // Order Items
    const [orderItems, setOrderItems] = useState([]);
    const [expandedRowIds, setExpandedRowIds] = useState({});

    // Order Details
    const [deliveryDate, setDeliveryDate] = useState("");
    const [modeOfDelivery, setModeOfDelivery] = useState("B2B Store");
    const [orderFlag, setOrderFlag] = useState("Normal");
    const [comments, setComments] = useState("");
    const [attachments, setAttachments] = useState([]);

    // Urgent Modal
    const [showUrgentModal, setShowUrgentModal] = useState(false);
    const [urgentReason, setUrgentReason] = useState("");
    const [otherUrgentReason, setOtherUrgentReason] = useState("");

    const isRestoredRef = useRef(false);
    const makeId = () => `${Date.now()}_${Math.random().toString(16).slice(2)}`;

    // ==================== LOAD VENDOR DATA FROM SESSION ====================
    useEffect(() => {
        const checkAuthAndLoad = async () => {
            // ✅ Auth check - only B2B users allowed. A failed role read is
            // "couldn't check", not "denied" — see utils/b2bRoleGuard.js.
            const gate = await checkB2bRole();
            if (!gate.ok) {
                if (gate.reason === "denied") await supabase.auth.signOut();
                if (gate.reason === "unavailable") {
                    showPopup({ title: "Connection Problem", message: "Could not verify your access. Check your connection and try again.", type: "error" });
                    return;
                }
                navigate("/login", { replace: true });
                return;
            }

            // Load vendor data
            const saved = sessionStorage.getItem(VENDOR_SESSION_KEY);
            if (saved) {
                try {
                    const data = JSON.parse(saved);
                    setVendorData(data);
                    setVendor(data.vendor);
                } catch (e) {
                    console.error("Error loading vendor data:", e);
                }
            }

            // A stock order legitimately has no vendor — it never went through
            // vendor selection — so don't bounce it back there.
            if (!saved && !isStockOrder) {
                showPopup({ title: "No Vendor Selected", message: "Please select a vendor first.", type: "warning" });
                setTimeout(() => navigate("/b2b-vendor-selection"), 1500);
            }
        };

        checkAuthAndLoad();
    }, [navigate]);

    // ==================== RESTORE PRODUCT FORM DATA FROM SESSION ====================
    useEffect(() => {
        const saved = sessionStorage.getItem(PRODUCT_SESSION_KEY);
        if (saved) {
            try {
                isRestoredRef.current = true;
                const data = JSON.parse(saved);
                if (data.orderItems) setOrderItems(data.orderItems);
                if (data.deliveryDate) setDeliveryDate(data.deliveryDate);
                if (data.modeOfDelivery) setModeOfDelivery(data.modeOfDelivery);
                if (data.orderFlag) setOrderFlag(data.orderFlag);
                if (data.comments) setComments(data.comments);
                if (data.attachments) setAttachments(data.attachments);
                if (data.urgentReason) setUrgentReason(data.urgentReason);
                if (data.otherUrgentReason) setOtherUrgentReason(data.otherUrgentReason);
                setTimeout(() => { isRestoredRef.current = false; }, 100);
            } catch (e) {
                console.error("Error restoring product form data:", e);
                isRestoredRef.current = false;
            }
        }
    }, []);

    // ==================== SAVE PRODUCT FORM DATA TO SESSION ====================
    useEffect(() => {
        const data = {
            orderItems,
            deliveryDate,
            modeOfDelivery,
            orderFlag,
            comments,
            attachments,
            urgentReason,
            otherUrgentReason,
        };
        sessionStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify(data));
    }, [orderItems, deliveryDate, modeOfDelivery, orderFlag, comments, attachments, urgentReason, otherUrgentReason]);

    // ==================== FETCH DATA ====================
    useEffect(() => {
        // Paginate past the 1000-row cap so the full catalog (1000+ products)
        // shows in the dropdown, not just the first 1000 (late-alphabet
        // products were silently dropping off).
        // products_live excludes reserved-but-unfilled barcode rows (name IS NULL)
        // so they can't be picked as a blank, priceless line. See v2/74.
        fetchAllRows("products_live", (q) => q.select("*, product_extra_prices (*)").order("name")).then(({ data }) => setProducts(data || []));
        supabase.from("colors").select("name, hex").order("name").then(({ data }) => setColors(data || []));
        // hex was added in migration 47; fall back to name-only if it is not
        // there yet so this keeps working before the migration runs.
        supabase.from("dupatta_colors").select("name, hex").order("name").then(({ data, error }) => {
            if (error) {
                supabase.from("dupatta_colors").select("name").order("name")
                    .then(({ data: d2 }) => setDupattaColors((d2 || []).map((d) => ({ name: d.name, hex: null }))));
                return;
            }
            setDupattaColors(data || []);
        });
        supabase.from("extras").select("name, price, sort_order").order("sort_order").then(({ data }) => setGlobalExtras(data || []));
        Promise.all([loadSellableDesigns(), loadCatalogueSettings()]).then(([d, settings]) => {
            setDesigns(d);
            setCatalogueSettings(settings);
            const extra = Object.values(d).map((x) => x.product);
            if (extra.length) setProducts((prev) => {
                const ids = new Set(prev.map((x) => String(x.id)));
                const add = extra.filter((x) => !ids.has(String(x.id)));
                return add.length ? [...prev, ...add].sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""))) : prev;
            });
        }).catch((e) => console.warn("Designs not loaded:", e.message));
    }, []);

    // ── Release 40: design option picker ──
    const selectedDesign = selectedProduct ? designs[selectedProduct.id] || null : null;
    const findNamedColour = (n) => colors.find((c) => String(c.name).toLowerCase() === String(n || "").toLowerCase()) || { name: n || "", hex: "" };
    const applyDesignColour = (d, name) => {
        const row = designColour(d, name);
        const named = findNamedColour(name);
        setSelectedTopColor(row?.top_color?.name ? row.top_color : named);
        setSelectedBottomColor(row?.bottom_color?.name ? row.bottom_color : named);
        setSelectedDupattaColor(row?.dupatta_color?.name || name || "");
    };
    const b2bSizeChart = (size, kids) => (kids ? KIDS_SIZE_CHART : activeAdultSizeChart)[size] || null;
    const kidsPctFor = (size) => KIDS_DISCOUNT_PERCENT[size] || 0;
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
    const currentDesignLine = () => (selectedDesign
        ? designLineFields(selectedDesign, currentDesignChoice(), catalogueSettings, {
            kidsPct: isKidsProduct ? kidsPctFor(selectedSize) : 0,
            additionals: selectedAdditionals,
            sizeChart: b2bSizeChart(selectedSize, isKidsProduct),
            measurements,
        })
        : null);
    const onDesignChange = (patch) => {
        if (!selectedDesign || "ready" in patch) return;
        if (patch.otherColour) { setDesignChoice((c) => ({ ...c, colour: "" })); return; }
        setDesignChoice((c) => ({ ...c, ...patch }));
        if (patch.colour !== undefined) applyDesignColour(selectedDesign, patch.colour);
        if (patch.dupatta !== undefined) setIncludesDupatta(hasDupatta(patch.dupatta));
    };
    /** Design fields for a new line (none for an old product). */
    const designFieldsForNewLine = () => {
        const dl = currentDesignLine();
        if (!dl) return {};
        const colour = currentDesignChoice().colour;
        return { ...dl, design_extra: designChoice.extra || null, color: findNamedColour(colour), ...(isStockOrder ? { price: 0 } : {}) };
    };

    // Product change
    useEffect(() => {
        if (isRestoredRef.current) return;
        if (!selectedProduct) {
            setTops([]); setBottoms([]); setAvailableSizes(SIZE_OPTIONS); setSelectedSize("M");
            setSelectedTop(""); setSelectedBottom(""); setSelectedTopColor({ name: "", hex: "" }); setSelectedBottomColor({ name: "", hex: "" });
            setSelectedExtrasWithColors([]); setSelectedAdditionals([]); setQuantity(1); setMeasurements({});
            setIncludesDupatta(false);
            setSelectedDupattaColor("");
            return;
        }
        setTops(selectedProduct.top_options || []);
        setBottoms([...(selectedProduct.bottom_options || [])].sort((a, b) => String(a).localeCompare(String(b))));
        const sizes = isKidsProduct ? KIDS_SIZE_OPTIONS : (selectedProduct.available_size?.length > 0 ? selectedProduct.available_size : SIZE_OPTIONS);
        setAvailableSizes(sizes);
        const defaultTop = selectedProduct.default_top || selectedProduct.top_options?.[0] || "";
        const defaultBottom = selectedProduct.default_bottom || selectedProduct.bottom_options?.[0] || "";
        const defaultColorName = selectedProduct.default_color || "";
        const defaultColor = colors.find(c => c.name === defaultColorName) || { name: "", hex: "" };
        setSelectedTop(defaultTop);
        setSelectedTopColor(defaultTop ? defaultColor : { name: "", hex: "" });
        setSelectedBottom(defaultBottom);
        setSelectedBottomColor(defaultBottom ? defaultColor : { name: "", hex: "" });
        if (!sizes.includes(selectedSize)) setSelectedSize(isKidsProduct ? KIDS_SIZE_OPTIONS[0] : (sizes[0] || "M"));
        if (selectedProduct.default_extra) {
            const extra = globalExtras.find(e => e.name === selectedProduct.default_extra);
            if (extra) setSelectedExtrasWithColors([{ name: selectedProduct.default_extra, color: defaultColor, price: extra.price || 0 }]);
        } else setSelectedExtrasWithColors([]);
        setSelectedExtra(""); setSelectedExtraColor({ name: "", hex: "" });
        // A new-style design sets its dupatta from its first combination (below).
        if (!designs[selectedProduct.id]) {
            setIncludesDupatta(selectedProduct.has_dupatta === true);
            setSelectedDupattaColor(selectedProduct.default_dupatta_color || "");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedProduct, isKidsProduct, colors, globalExtras]);

    // Select CUSTOM size: no standard size, no auto-filled measurements. Clears
    // only chart-derived measurement values (keeps anything typed manually).
    const selectCustomSize = () => {
        setSelectedSize(CUSTOM_SIZE);
        setMeasurements((prev) => {
            const cleared = {};
            Object.entries(prev || {}).forEach(([categoryKey, fields]) => {
                const newFields = {};
                Object.entries(fields || {}).forEach(([field, value]) => {
                    const isChartValue = value !== "" && value != null && currentChartValueSet.has(Number(value));
                    newFields[field] = isChartValue ? "" : value;
                });
                cleared[categoryKey] = newFields;
            });
            return cleared;
        });
    };

    // Auto-fill size chart
    // First open of a design: its first colour and first listed combination.
    useEffect(() => {
        if (!selectedDesign || isRestoredRef.current) return;
        if (designChoice.productId === selectedProduct.id) return;
        const d = selectedDesign;
        const first = d.variations.find((v) => v.top === selectedProduct.default_top && v.bottom === selectedProduct.default_bottom) || d.variations[0] || {};
        const colour = defaultDesignColour(d);
        setDesignChoice({ productId: selectedProduct.id, colour, fabric: first.fabric || "", dupatta: first.dupatta || "", extra: first.extra || "" });
        if (first.top) setSelectedTop(first.top);
        if (first.bottom) setSelectedBottom(first.bottom);
        setIncludesDupatta(hasDupatta(first.dupatta));
        if (colour) applyDesignColour(d, colour);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedDesign, selectedProduct?.id, colors]);

    useEffect(() => {
        if (isRestoredRef.current || !selectedSize || !selectedProduct) return;
        // CUSTOM never auto-fills — the user enters every measurement.
        if (selectedSize === CUSTOM_SIZE) return;
        const currentSizeChart = isKidsProduct ? KIDS_SIZE_CHART : activeAdultSizeChart;
        const sizeData = currentSizeChart[selectedSize];
        if (!sizeData) return;
        const relevantKeys = new Set();
        if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) relevantKeys.add(CATEGORY_KEY_MAP[selectedTop]);
        if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) relevantKeys.add(CATEGORY_KEY_MAP[selectedBottom]);
        if (relevantKeys.size === 0) {
            const key = getCategoryKeyFromDisplayName(activeCategory);
            if (key) relevantKeys.add(key);
        }
        const updated = {};
        relevantKeys.forEach(categoryKey => {
            const fields = isKidsProduct ? (KIDS_MEASUREMENT_FIELDS[categoryKey] || []) : (measurementFields[categoryKey] || []);
            const vals = {};
            if (fields.includes("Bust") && sizeData.Bust) vals.Bust = sizeData.Bust;
            if (fields.includes("Waist") && sizeData.Waist) vals.Waist = sizeData.Waist;
            if (fields.includes("Hip") && sizeData.Hip) vals.Hip = sizeData.Hip;
            if (fields.includes("Length") && sizeData.Length) vals.Length = sizeData.Length;
            if (Object.keys(vals).length > 0) updated[categoryKey] = vals;
        });
        if (Object.keys(updated).length > 0) {
            setMeasurements(prev => {
                const newM = { ...prev };
                Object.entries(updated).forEach(([k, v]) => { newM[k] = { ...(prev[k] || {}), ...v }; });
                return newM;
            });
        }
    }, [selectedSize, isKidsProduct, selectedProduct, selectedTop, selectedBottom, activeAdultSizeChart]);

    // Helpers
    const toOptions = (arr = []) => arr.map(x => ({ label: String(x), value: x }));
    const toColorOptions = (clrs = []) => clrs.map(c => ({ label: c.name, value: c.name, hex: c.hex }));
    // Dupatta swatches: prefer the row's own hex (migration 47). Before that
    // migration — or for a colour whose hex has not been filled in yet — fall
    // back to a name match against the main colours table. No match means no
    // dot; we never invent a colour.
    const toDupattaColorOptions = (rows = []) => rows.map((r) => {
        const name = typeof r === "string" ? r : r.name;
        const own = typeof r === "object" ? r.hex : null;
        const match = colors.find((c) => (c.name || "").toLowerCase() === String(name).toLowerCase());
        const hex = own || match?.hex || null;
        return { label: String(name), value: name, ...(hex ? { hex } : {}) };
    });
    const toExtraOptions = (extras = []) => extras.map(e => ({ label: `${e.name} (₹${formatIndianNumber(e.price)})`, value: e.name, price: e.price }));
    const getCategoryKeyFromDisplayName = (displayName) => { for (const [k, v] of Object.entries(CATEGORY_DISPLAY_NAMES)) if (v === displayName) return k; return null; };
    const getRelevantMeasurementCategories = () => {
        const keys = new Set(["Height"]);
        if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) keys.add(CATEGORY_KEY_MAP[selectedTop]);
        if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) keys.add(CATEGORY_KEY_MAP[selectedBottom]);
        return keys.size === 1 ? ALL_MEASUREMENT_CATEGORIES : Array.from(keys).map(k => CATEGORY_DISPLAY_NAMES[k]);
    };
    const getRelevantMeasurements = () => {
        const keys = new Set(["Height"]);
        if (selectedTop && CATEGORY_KEY_MAP[selectedTop]) keys.add(CATEGORY_KEY_MAP[selectedTop]);
        if (selectedBottom && CATEGORY_KEY_MAP[selectedBottom]) keys.add(CATEGORY_KEY_MAP[selectedBottom]);
        const filtered = {};
        for (const [k, v] of Object.entries(measurements)) if (keys.has(k)) filtered[k] = v;
        return filtered;
    };
    const getBasePrice = () => {
        if (!selectedProduct) return 0;
        // Stock orders carry no value — internal inventory is not a sale. Zeroing
        // at the single pricing entry point keeps the item payload, the live
        // preview and every total consistent (the retail flow zeroes the same way
        // in ProductForm.js).
        if (isStockOrder) return 0;
        if (selectedDesign) return currentDesignLine().price; // rules, kids % and customisations included
        let price = Number(selectedProduct.base_price || 0);
        // Kids discount
        if (isKidsProduct && selectedSize && KIDS_DISCOUNT_PERCENT[selectedSize]) {
            const discountPercent = KIDS_DISCOUNT_PERCENT[selectedSize];
            price = price - (price * discountPercent / 100);
        }
        selectedAdditionals.forEach(a => { price += Number(a.price || 0); });
        return Math.round(price);
    };
    const toggleExpand = (id) => setExpandedRowIds(e => ({ ...e, [id]: !e[id] }));
    const handleDelete = (id) => setOrderItems(prev => prev.filter(it => it._id !== id));
    // Release 40: a design line follows its rules when its garments, size or customisations change.
    const updateItem = (id, patch) => setOrderItems(prev => prev.map((it) => {
        if (it._id !== id) return it;
        const isDesign = isDesignLine(it) && !!designs[it.design_id];
        const next = patchB2bLine(it, patch, { kidsPctFor, isStock: isStockOrder, isDesign });
        if (!isDesign) return next;
        const repriced = repriceDesignLine(next, designs[next.design_id], catalogueSettings, kidsPctFor, b2bSizeChart);
        return isStockOrder ? { ...repriced, price: 0 } : repriced;
    }));

    // Edit-mode CUSTOM size: set the item's size to Custom and clear only its
    // chart-derived measurement values (keep anything entered manually).
    const selectCustomSizeForItem = (item) => {
        const clearedMeasurements = {};
        Object.entries(item.measurements || {}).forEach(([categoryKey, fields]) => {
            const newFields = {};
            Object.entries(fields || {}).forEach(([field, value]) => {
                const isChartValue = value !== "" && value != null && currentChartValueSet.has(Number(value));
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
        const chart = item.isKids ? KIDS_SIZE_CHART : activeAdultSizeChart;
        const values = new Set([...currentChartValueSet, ...chartValueSet(KIDS_SIZE_CHART)]);
        const fields = item.isKids ? KIDS_MEASUREMENT_FIELDS : measurementFields;
        updateItem(item._id, { size, measurements: measurementsForSize(item.measurements, chart[size], keys, fields, values) });
    };

    const handleAddExtra = () => {
        if (!selectedExtra) return;
        if (!selectedExtraColor.name) { showPopup({ title: "Color Required", message: "Please select a color for the extra.", type: "warning" }); return; }
        const extra = globalExtras.find(e => e.name === selectedExtra);
        setSelectedExtrasWithColors(prev => [...prev, { name: selectedExtra, color: selectedExtraColor, price: extra?.price || 0 }]);
        setSelectedExtra(""); setSelectedExtraColor({ name: "", hex: "" });
    };
    const handleRemoveExtra = (idx) => setSelectedExtrasWithColors(prev => prev.filter((_, i) => i !== idx));
    const handleAddExtraToItem = (itemId, extraName, extraColor) => {
        const extra = globalExtras.find(e => e.name === extraName);
        if (!extra) return;
        setOrderItems(prev => prev.map(item => {
            if (item._id !== itemId) return item;
            return { ...item, extras_per_piece: true, extras: [...(item.extras || []), { name: extraName, color: extraColor, price: extra.price || 0 }] };
        }));
    };
    const handleFileUpload = async (e) => {
        const files = e.target.files;
        if (!files?.length) return;
        const urls = [];
        for (const file of files) {
            const name = `${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
            const { error } = await supabase.storage.from("attachments").upload(`attachments/${name}`, file);
            if (error) { showPopup({ title: "Upload Failed", message: error.message, type: "error" }); return; }
            const { data } = supabase.storage.from("attachments").getPublicUrl(`attachments/${name}`);
            urls.push(data.publicUrl);
        }
        setAttachments(prev => [...prev, ...urls]);
        e.target.value = "";
    };
    const getProductOptions = (productId) => {
        const p = products.find(x => x.id === productId);
        return { tops: p?.top_options || [], bottoms: [...(p?.bottom_options || [])].sort((a, b) => String(a).localeCompare(String(b))), sizes: p?.available_size?.length > 0 ? p.available_size : SIZE_OPTIONS };
    };

    // Add Product
    const handleAddProduct = () => {
        if (!selectedProduct) { showPopup({ title: "Product Required", message: "Please select a product.", type: "warning" }); return; }
        if (!deliveryDate) { showPopup({ title: "Delivery Date Required", message: "Please select a delivery date.", type: "warning" }); return; }
        let finalExtras = [...selectedExtrasWithColors];
        if (selectedExtra && selectedExtraColor.name) {
            const extra = globalExtras.find(e => e.name === selectedExtra);
            finalExtras.push({ name: selectedExtra, color: selectedExtraColor, price: extra?.price || 0 });
        }
        setOrderItems(prev => [...prev, {
            _id: makeId(), product_id: selectedProduct.id, product_name: selectedProduct.name, sku_id: selectedProduct.sku_id,
            top: selectedTop, top_color: selectedTopColor, bottom: selectedBottom, bottom_color: selectedBottomColor,
            includes_dupatta: includesDupatta,
            dupatta_color: includesDupatta ? (selectedDupattaColor || null) : null,
            extras: finalExtras, extras_per_piece: true, additionals: selectedAdditionals.filter(a => a.name?.trim()), size: selectedSize, quantity,
            price: getBasePrice(), measurements: getRelevantMeasurements(), image_url: selectedProduct.image_url, notes: comments, delivery_date: deliveryDate,
            isKids: isKidsProduct, category: isKidsProduct ? "Kids" : "Women",
            ...designFieldsForNewLine(),
        }]);
        setSelectedProduct(null); setSelectedTop(""); setSelectedBottom(""); setSelectedTopColor({ name: "", hex: "" }); setSelectedBottomColor({ name: "", hex: "" }); setIncludesDupatta(false); setSelectedDupattaColor("");
        setSelectedExtra(""); setSelectedExtraColor({ name: "", hex: "" }); setSelectedExtrasWithColors([]); setSelectedAdditionals([{ name: "", price: "" }]);
        setShowExtrasModal(false); setShowAdditionals(true);
        setSelectedSize("M"); setQuantity(1); setMeasurements({}); setComments("");
    };

    // Calculations
    const cartQty = orderItems.reduce((a, b) => a + b.quantity, 0);
    const cartSubtotal = orderItems.reduce((a, b) => a + lineTotalOf(b), 0);
    const liveQty = quantity;
    const liveSubtotal = isStockOrder ? 0 : lineTotalOf({ price: getBasePrice(), quantity, extras: selectedExtrasWithColors, extras_per_piece: true });
    // CART + LIVE — the summary counts what is already added AND the product
    // being filled in right now, so it moves as you type on the 2nd product the
    // same way it does on the 1st. getBasePrice() is 0 with no product selected,
    // so the live part contributes nothing on an empty form.
    const hasLiveProduct = !!selectedProduct;
    const totalQty = cartQty + (hasLiveProduct ? liveQty : 0);
    const inclusiveSubtotal = cartSubtotal + (hasLiveProduct ? liveSubtotal : 0);
    const gstRate = 0.18;
    const subtotal = inclusiveSubtotal / (1 + gstRate);
    const taxes = inclusiveSubtotal - subtotal;
    const totalOrder = inclusiveSubtotal;

    // Continue
    const handleContinue = () => {
        let finalItems = [...orderItems];
        // Fires whenever a product is still pending in the form — NOT just when
        // the cart is empty. Gating on `orderItems.length === 0` silently
        // dropped the pending product from `items` on any order that already
        // had one. Mirrors the same fix in ProductForm.js.
        if (selectedProduct) {
            if (!deliveryDate) { showPopup({ title: "Delivery Date Required", message: "Please select a delivery date.", type: "warning" }); return; }
            let finalExtras = [...selectedExtrasWithColors];
            if (selectedExtra && selectedExtraColor.name) {
                const extra = globalExtras.find(e => e.name === selectedExtra);
                finalExtras.push({ name: selectedExtra, color: selectedExtraColor, price: extra?.price || 0 });
            }
            finalItems.push({
                _id: makeId(), product_id: selectedProduct.id, product_name: selectedProduct.name, sku_id: selectedProduct.sku_id,
                top: selectedTop, top_color: selectedTopColor, bottom: selectedBottom, bottom_color: selectedBottomColor,
                includes_dupatta: includesDupatta,
                dupatta_color: includesDupatta ? (selectedDupattaColor || null) : null,
                extras: finalExtras, extras_per_piece: true, additionals: selectedAdditionals.filter(a => a.name?.trim()), size: selectedSize, quantity,
                price: getBasePrice(), measurements: getRelevantMeasurements(), image_url: selectedProduct.image_url, notes: comments, delivery_date: deliveryDate,
                isKids: isKidsProduct, category: isKidsProduct ? "Kids" : "Women",
                ...designFieldsForNewLine(),
            });
        }
        if (finalItems.length === 0) { showPopup({ title: "No Products", message: "Please add at least one product.", type: "warning" }); return; }

        // STOCK ORDER: zero every monetary field on each line item. getBasePrice()
        // already returns 0 for `price`, but extras and additionals carry their own
        // prices from the catalogue, so they must be zeroed here too — otherwise a
        // "free" stock order would still total up its extras. Mirrors the retail
        // flow's zeroing block in ProductForm.js.
        if (isStockOrder) {
            finalItems = finalItems.map((it) => ({
                ...it,
                price: 0,
                extras: Array.isArray(it.extras) ? it.extras.map((e) => ({ ...e, price: 0 })) : it.extras,
                additionals: Array.isArray(it.additionals) ? it.additionals.map((a) => ({ ...a, price: 0 })) : it.additionals,
            }));
        }

        // Calculate totals
        const finalSubtotal = finalItems.reduce((a, b) => a + lineTotalOf(b), 0);
        const finalQuantity = finalItems.reduce((a, b) => a + b.quantity, 0);

        // Save to session
        const productData = {
            orderItems: finalItems,
            subtotal: finalSubtotal / (1 + gstRate),
            taxes: finalSubtotal - finalSubtotal / (1 + gstRate),
            grandTotal: finalSubtotal,
            totalQuantity: finalQuantity,
            modeOfDelivery,
            orderFlag,
            urgentReason: orderFlag === "Urgent" ? (urgentReason === "Others" ? otherUrgentReason : urgentReason) : null,
            attachments,
        };
        sessionStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify(productData));

        navigate("/b2b-order-details");
    };

    // A stock order never visited vendor selection, so Back returns to the
    // dashboard it started from. Clear the flag on the way out — an abandoned
    // stock order must not leave the session in stock mode for the next order.
    const handleBack = () => {
        if (isStockOrder) {
            clearB2bStockOrder();
            navigate("/b2b-merchandiser-dashboard");
            return;
        }
        navigate("/b2b-vendor-selection");
    };

    return (
        <div className="screen4-bg pf-page b2b-pf-page">
            {PopupComponent}

            <header className="pf-header">
                <img src={Logo} alt="logo" className="pf-header-logo" onClick={handleBack} />
                <h1 className="pf-header-title">{isStockOrder ? "B2B Stock Order" : isB2bGifting(location.state) ? "B2B Partner Gifting" : "B2B Order Form"}</h1>
                {/* Stock orders have no vendor — show the internal destination in the
                    badge slot instead, so the screen is never ambiguous about what
                    kind of order is being raised. */}
                {isStockOrder
                    ? <div className="b2b-vendor-badge"><span className="vendor-name">Internal Stock</span><span className="vendor-code">WH Delhi</span></div>
                    : vendor && <div className="b2b-vendor-badge"><span className="vendor-name">{vendor.store_brand_name}</span><span className="vendor-code">{vendor.vendor_code}</span></div>}
            </header>

            <div className="screen4-card">
                <div className="screen4-layout">
                    <div className="screen4-form">
                        <h4 className="product-title">Product</h4>

                        <div className="category-dropdown-container">
                            <select className="category-select" value={isKidsProduct ? "kids" : "women"} onChange={(e) => setIsKidsProduct(e.target.value === "kids")}><option value="women">Women</option><option value="kids">Kids</option></select>
                        </div>

                        {selectedProduct?.image_url && <div className="screen4-image-inline"><img src={selectedProduct.image_url} alt={selectedProduct.name} /></div>}

                        {orderItems.length > 0 && (
                            <div className="added-products-box added-products-top">
                                {orderItems.map((item, i) => {
                                    const expanded = !!expandedRowIds[item._id];
                                    const opts = getProductOptions(item.product_id);
                                    return (
                                        <div className="added-product-row" key={item._id}>
                                            <span className="product-info">{i + 1}. {item.product_name} | {getItemCategory(item)} | Size: {item.size} | Qty: {formatIndianNumber(item.quantity)} | ₹{formatIndianNumber(item.price)} | Delivery: {item.delivery_date ? formatDate(item.delivery_date) : "Not set"}</span>
                                            {item.extras && item.extras.length > 0 && (
                                                <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 4, paddingLeft: 16 }}>
                                                    {item.extras.map((extra, eidx) => (
                                                        <span key={eidx} style={{ background: "#fff5d9", border: "1px solid #d5b85a", borderRadius: 12, padding: "2px 10px", fontSize: 11, color: "#8b7240" }}>
                                                            {extra.name}{extra.color?.name ? ` (${extra.color.name})` : ""} - {"\u20B9"}{formatIndianNumber(extra.price)}{extrasQty(item) > 1 ? ` × ${extrasQty(item)}` : ""}
                                                        </span>
                                                    ))}
                                                </div>
                                            )}
                                            <div className="product-buttons"><button className="expand" onClick={() => toggleExpand(item._id)}>{expanded ? "−" : "✎"}</button><button className="delete" onClick={() => handleDelete(item._id)}>🗑</button></div>
                                            {expanded && (
                                                <div className="expand-panel full-edit">
                                                    <div className="row">
                                                        <div className="field"><label>Top</label><SearchableSelect options={toOptions(opts.tops)} value={item.top || ""} onChange={(v) => updateItem(item._id, { top: v })} placeholder="Select Top" /></div>
                                                        {item.top && <div className="field"><label>Top Color</label><SearchableSelect options={toColorOptions(colors)} value={item.top_color?.name || ""} onChange={(n) => updateItem(item._id, { top_color: colors.find(c => c.name === n) || { name: "", hex: "" } })} placeholder="Select Color" /></div>}
                                                        <div className="field"><label>Bottom</label><SearchableSelect options={toOptions(opts.bottoms)} value={item.bottom || ""} onChange={(v) => updateItem(item._id, { bottom: v })} placeholder="Select Bottom" /></div>
                                                        {item.bottom && <div className="field"><label>Bottom Color</label><SearchableSelect options={toColorOptions(colors)} value={item.bottom_color?.name || ""} onChange={(n) => updateItem(item._id, { bottom_color: colors.find(c => c.name === n) || { name: "", hex: "" } })} placeholder="Select Color" /></div>}
                                                        {/* Dupatta: capturable when adding the product, but the edit
                                                            panel had no field — so its colour could not be seen or
                                                            corrected afterwards. */}
                                                        {item.includes_dupatta && (
                                                            <div className="field">
                                                                <label>Dupatta Color</label>
                                                                <SearchableSelect
                                                                    options={toDupattaColorOptions(dupattaColors)}
                                                                    value={item.dupatta_color || ""}
                                                                    onChange={(v) => updateItem(item._id, { dupatta_color: v })}
                                                                    placeholder="Select Dupatta Color"
                                                                />
                                                            </div>
                                                        )}
                                                    </div>
                                                    {/* Extras */}
                                                    <div className="row">
                                                        <div className="field extras-field">
                                                            <label>Extras</label>
                                                            {item.extras && item.extras.length > 0 ? (
                                                                <div className="extras-list">
                                                                    {item.extras.map((extraItem, eidx) => (
                                                                        <div key={eidx} className="added-extra-item-edit">
                                                                            <span className="extra-name">{extraItem.name}</span>
                                                                            <SearchableSelect options={toColorOptions(colors)} value={extraItem.color?.name || ""} onChange={(colorName) => { const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" }; const newExtras = [...item.extras]; newExtras[eidx].color = colorObj; updateItem(item._id, { extras: newExtras }); }} placeholder="Color" />
                                                                            <span className="extra-price">{"\u20B9"}{formatIndianNumber(extraItem.price)}</span>
                                                                            <button className="remove-extra-btn" onClick={() => updateItem(item._id, { extras: item.extras.filter((_, ei) => ei !== eidx) })}>{"\u00D7"}</button>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            ) : (
                                                                <p className="muted" style={{ fontSize: 12, color: "#aaa", margin: "4px 0" }}>No extras added</p>
                                                            )}
                                                            <button className="add-extra-btn" style={{ background: "#d5b85a", border: "none", color: "white", borderRadius: "3px", cursor: "pointer", padding: "6px 14px", fontSize: "13px", marginTop: "8px" }} onClick={() => { setEditExtrasModalItemId(item._id); setEditExtraSelected(""); setEditExtraSelectedColor({ name: "", hex: "" }); }}>+ Add Extras</button>
                                                        </div>
                                                    </div>
                                                    <div className="size-box edit-size-box"><span className="size-label">Size:</span><div className="sizes">{(item.isKids ? KIDS_SIZE_OPTIONS : opts.sizes).map((s, idx) => <button key={idx} className={item.size === s ? "size-btn active" : "size-btn"} onClick={() => selectSizeForItem(item, s)}>{s}</button>)}<button className={item.size === CUSTOM_SIZE ? "size-btn active" : "size-btn"} onClick={() => selectCustomSizeForItem(item)}>{CUSTOM_SIZE}</button></div></div>
                                                    <div className="row"><div className="qty-field"><label>Qty</label><div className="qty-controls"><button onClick={() => updateItem(item._id, { quantity: Math.max(1, (item.quantity || 1) - 1) })}>−</button><span>{item.quantity || 1}</span><button onClick={() => updateItem(item._id, { quantity: (item.quantity || 1) + 1 })}>+</button></div></div><div className="field"><label>Delivery Date</label><input type="date" className="input-line" value={item.delivery_date || ""} min={new Date().toISOString().split("T")[0]} onChange={(e) => updateItem(item._id, { delivery_date: e.target.value })} /></div></div>
                                                    {/* Custom Measurements */}
                                                    <div className="measure-bar" onClick={() => setExpandedRowIds(prev => ({ ...prev, [`${item._id}_m`]: !prev[`${item._id}_m`] }))}><span>Custom Measurements</span><button className="plus-btn" type="button">{expandedRowIds[`${item._id}_m`] ? "\u2212" : "+"}</button></div>
                                                    {expandedRowIds[`${item._id}_m`] && (() => {
                                                        const ik = new Set(["Height"]);
                                                        if (item.top && CATEGORY_KEY_MAP[item.top]) ik.add(CATEGORY_KEY_MAP[item.top]);
                                                        if (item.bottom && CATEGORY_KEY_MAP[item.bottom]) ik.add(CATEGORY_KEY_MAP[item.bottom]);
                                                        const cats = ik.size === 1 ? ALL_MEASUREMENT_CATEGORIES : Array.from(ik).map(k => CATEGORY_DISPLAY_NAMES[k]);
                                                        const activeDn = expandedRowIds[`${item._id}_ac`] || cats[0];
                                                        const catKey = getCategoryKeyFromDisplayName(activeDn) || "Height";
                                                        const itemIsKids = item.isKids || false;
                                                        const mFields = itemIsKids ? (KIDS_MEASUREMENT_FIELDS[catKey] || []) : (measurementFields[catKey] || []);
                                                        return (
                                                            <div className="measure-container">
                                                                <div className="measure-menu">
                                                                    {cats.map(dn => <div key={dn} className={`measure-item break-words ${activeDn === dn ? "active" : ""}`} onClick={() => setExpandedRowIds(prev => ({ ...prev, [`${item._id}_ac`]: dn }))}>{dn}</div>)}
                                                                </div>
                                                                <div className="measure-fields">
                                                                    <h3 className="measure-title">Custom Measurements (in)</h3>
                                                                    <div className="measure-grid">
                                                                        {mFields.map(field => (
                                                                            <div className="measure-field" key={field}>
                                                                                <label>{field}</label>
                                                                                <input type="number" className="input-line" value={item.measurements?.[catKey]?.[field] || ""} onChange={(e) => {
                                                                                    const newM = { ...(item.measurements || {}) };
                                                                                    newM[catKey] = { ...(newM[catKey] || {}), [field]: e.target.value };
                                                                                    updateItem(item._id, { measurements: newM });
                                                                                }} />
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })()}
                                                    {/* Additional Customization */}
                                                    <div className="measure-bar" onClick={() => setExpandedRowIds(prev => ({ ...prev, [`${item._id}_add`]: !prev[`${item._id}_add`] }))}><span>Additional Customization</span><button className="plus-btn" type="button">{expandedRowIds[`${item._id}_add`] ? "\u2212" : "+"}</button></div>
                                                    {expandedRowIds[`${item._id}_add`] && (
                                                        <div className="additionals-container">
                                                            <div className="additionals-list">{(item.additionals || []).map((add, aidx) => <div key={aidx} className="additional-row"><input type="text" className="input-line additional-name" placeholder="Item name" value={add.name} onChange={(e) => { const n = [...(item.additionals || [])]; n[aidx] = { ...n[aidx], name: e.target.value }; updateItem(item._id, { additionals: n }); }} /><input type="number" className="input-line additional-price" placeholder="Price" min={0} value={add.price} onChange={(e) => { const n = [...(item.additionals || [])]; n[aidx] = { ...n[aidx], price: Number(e.target.value) || 0 }; updateItem(item._id, { additionals: n }); }} /><button className="remove-additional-btn" onClick={() => updateItem(item._id, { additionals: (item.additionals || []).filter((_, ai) => ai !== aidx) })}>\u00d7</button></div>)}</div>
                                                            <button className="add-additional-btn" onClick={() => updateItem(item._id, { additionals: [...(item.additionals || []), { name: "", price: "" }] })}>+ Add More</button>
                                                        </div>
                                                    )}
                                                    {/* Notes */}
                                                    <div className="row"><div className="field"><label>Notes</label><input type="text" className="input-line" placeholder="Product notes..." value={item.notes || ""} onChange={(e) => updateItem(item._id, { notes: e.target.value })} /></div></div>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        <div className="row">
                            <div className="flex items-center gap-2 pt-2 min-h-10 flex-1" style={{ borderBottom: "2px solid #D5B85A", margin: 0 }}>
                                <SearchableSelect options={products.map(p => ({ label: p.name, value: p.id }))} value={selectedProduct?.id || ""} onChange={(v) => setSelectedProduct(products.find(p => String(p.id) === String(v)) || null)} placeholder="Select Product" className="product-select" />
                                {selectedProduct && <p className="product-price">Price: <strong>₹{formatIndianNumber(getBasePrice())}</strong></p>}
                            </div>
                            <div className="qty-field"><label>Qty</label><div className="qty-controls"><button onClick={() => setQuantity(q => Math.max(1, q - 1))}>−</button><span>{quantity}</span><button onClick={() => setQuantity(q => q + 1)}>+</button></div></div>
                        </div>

                        <div className="row">
                            <div className="field"><SearchableSelect options={toOptions(tops)} value={selectedTop} onChange={setSelectedTop} placeholder="Select Top" /></div>
                            {selectedTop && <div className="field"><SearchableSelect options={selectedDesign ? designColourOptions(selectedDesign, colors) : toColorOptions(colors)} value={selectedTopColor.name} onChange={(n) => { if (selectedDesign && designColour(selectedDesign, n)) { onDesignChange({ colour: n }); return; } const obj = colors.find(c => c.name === n) || { name: "", hex: "" }; if (selectedDesign) { setDesignChoice((c) => ({ ...c, colour: "" })); if (obj.name) { setSelectedBottomColor(obj); setSelectedDupattaColor(obj.name); } } setSelectedTopColor(obj); }} placeholder="Select Top Color" /></div>}
                            <div className="field"><SearchableSelect options={toOptions(bottoms)} value={selectedBottom} onChange={setSelectedBottom} placeholder="Select Bottom" /></div>
                            {selectedBottom && <div className="field"><SearchableSelect options={toColorOptions(colors)} value={selectedBottomColor.name} onChange={(n) => setSelectedBottomColor(colors.find(c => c.name === n) || { name: "", hex: "" })} placeholder="Select Bottom Color" /></div>}

                            <div className="">
                                <button className="add-extra-btn" style={{ background: "#d5b85a", border: "none", color: "white", borderRadius: "3px", cursor: "pointer", padding: "8px 16px", fontSize: "13px" }} onClick={() => setShowExtrasModal(true)}>+ Add Extras</button>
                            </div>
                        </div>

                        {selectedExtrasWithColors.map((extra, idx) => <div key={idx} className="selected-extra-item"><span>{extra.name} ({"\u20B9"}{formatIndianNumber(extra.price)}){extra.color?.name && ` (${extra.color.name})`}</span><button onClick={() => handleRemoveExtra(idx)}>x</button></div>)}

                        {/* A design's dupatta (with its price) and fabric, in the normal fields. */}
                        {selectedDesign && (designChoiceLists(selectedDesign).dupattas.length > 0 || designChoiceLists(selectedDesign).fabrics.length > 1) && (
                            <div className="row" data-testid="design-fields">
                                {designChoiceLists(selectedDesign).dupattas.length > 0 && <div className="field" style={{ maxWidth: 300 }}><SearchableSelect options={designDupattaOptions(selectedDesign, currentDesignChoice())} value={designDupatta()} onChange={(v) => onDesignChange({ dupatta: v || NO_DUPATTA })} placeholder="Dupatta" /></div>}
                                {designChoiceLists(selectedDesign).fabrics.length > 1 && <div className="field" style={{ maxWidth: 300 }}><SearchableSelect options={designChoiceLists(selectedDesign).fabrics} value={designChoice.fabric || ""} onChange={(v) => onDesignChange({ fabric: v })} placeholder="Fabric" /></div>}
                            </div>
                        )}

                        {/* Dupatta driven by the product's has_dupatta flag (no toggle). */}
                        {includesDupatta && (
                            <div className="dupatta-box" style={{ margin: "10px 0" }}>
                                <span style={{ fontSize: "14px", fontWeight: 600 }}>Dupatta included — tracked as a separate piece with its own barcode</span>
                                <div className="field" style={{ marginTop: 8 }}>
                                    <SearchableSelect options={toDupattaColorOptions(dupattaColors)} value={selectedDupattaColor} onChange={setSelectedDupattaColor} placeholder="Select Dupatta Color" />
                                </div>
                            </div>
                        )}

                        <div className="size-box"><span className="size-label">Size:</span><div className="sizes">{availableSizes.map((s, i) => <button key={i} className={selectedSize === s ? "size-btn active" : "size-btn"} onClick={() => setSelectedSize(s)}>{s}</button>)}<button className={selectedSize === CUSTOM_SIZE ? "size-btn active" : "size-btn"} onClick={() => selectCustomSize()}>{CUSTOM_SIZE}</button></div></div>
                        {selectedDesign && <DesignSummary line={currentDesignLine()} />}

                        <div className="measure-bar"><span>Custom Measurements</span><button className="plus-btn" onClick={() => setShowMeasurements(!showMeasurements)}>{showMeasurements ? "−" : "+"}</button></div>
                        {showMeasurements && (
                            <div className="measure-container">
                                <div className="measure-menu">{getRelevantMeasurementCategories().map(dn => <div key={dn} className={getCategoryKeyFromDisplayName(activeCategory) === getCategoryKeyFromDisplayName(dn) || activeCategory === dn ? "measure-item active break-words" : "measure-item break-words"} onClick={() => setActiveCategory(dn)}>{dn}</div>)}</div>
                                <div className="measure-fields"><h3 className="measure-title">Custom Measurements (in)</h3><div className="measure-grid">{((isKidsProduct ? KIDS_MEASUREMENT_FIELDS : measurementFields)[getCategoryKeyFromDisplayName(activeCategory)] || []).map(field => <div className="measure-field" key={field}><label>{field}</label><input type="number" className="input-line" value={measurements[getCategoryKeyFromDisplayName(activeCategory)]?.[field] || ""} onChange={(e) => setMeasurements(prev => ({ ...prev, [getCategoryKeyFromDisplayName(activeCategory)]: { ...(prev[getCategoryKeyFromDisplayName(activeCategory)] || {}), [field]: e.target.value } }))} /></div>)}</div></div>
                            </div>
                        )}

                        <div className="measure-bar"><span>Additional Customization</span><button className="plus-btn" onClick={() => setShowAdditionals(!showAdditionals)}>{showAdditionals ? "−" : "+"}</button></div>
                        {showAdditionals && (
                            <div className="additionals-container">
                                <div className="additionals-list">{selectedAdditionals.map((item, idx) => <div key={idx} className="additional-row"><input type="text" className="input-line additional-name" placeholder="Item name" value={item.name} onChange={(e) => { const n = [...selectedAdditionals]; n[idx].name = e.target.value; setSelectedAdditionals(n); }} /><input type="number" className="input-line additional-price" placeholder="Price" min={0} value={item.price} onChange={(e) => { const n = [...selectedAdditionals]; n[idx].price = Number(e.target.value) || 0; setSelectedAdditionals(n); }} /><button className="remove-additional-btn" onClick={() => setSelectedAdditionals(prev => prev.filter((_, i) => i !== idx))}>×</button></div>)}</div>
                                <button className="add-additional-btn" onClick={() => setSelectedAdditionals(prev => [...prev, { name: "", price: "" }])}>+ Add More</button>
                            </div>
                        )}

                        {/* Every field carries a label and a .field-control wrapper so the
                            labels, the controls and the gold underlines all line up across
                            both rows, regardless of whether the control is an input, a
                            SearchableSelect or the file-upload button. */}
                        <div className="row form-row-3">
                            <div className="field"><label>Delivery Date*</label><div className="field-control"><input type="date" className="input-line" value={deliveryDate} min={new Date().toISOString().split("T")[0]} onChange={(e) => setDeliveryDate(e.target.value)} /></div></div>
                            <div className="field"><label>Mode of Delivery</label><div className="field-control"><SearchableSelect options={[{ label: "B2B Store", value: "B2B Store" }]} value={modeOfDelivery} onChange={setModeOfDelivery} placeholder="Mode of Delivery" /></div></div>
                            <div className="field"><label>Order Flag</label><div className="field-control"><SearchableSelect options={[{ label: "Urgent", value: "Urgent" }, { label: "Normal", value: "Normal" }]} value={orderFlag} onChange={(v) => { if (v === "Urgent") setShowUrgentModal(true); else { setOrderFlag(v); setUrgentReason(""); } }} placeholder="Order Flag" /></div></div>
                        </div>

                        <div className="row form-row-3">
                            <div className="field field-span-2"><label>Notes</label><div className="field-control"><input className="input-line" placeholder="" value={comments} onChange={(e) => setComments(e.target.value)} /></div></div>
                            <div className="field"><label>Attachments</label><div className="field-control"><div className="custom-file-upload"><label className="upload-btn">Upload Files<input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx" multiple onChange={handleFileUpload} /></label></div></div>{attachments.length > 0 && <div className="attachment-preview">{attachments.map((url, idx) => <span key={idx} className="file-item">{url.split("/").pop()}<button type="button" className="remove-attachment-btn" onClick={() => setAttachments(prev => prev.filter((_, i) => i !== idx))}>×</button></span>)}</div>}</div>
                        </div>

                        {/* Stock orders carry no value, so the money lines would all read
                            ₹0.00 — show only the quantity that actually means something. */}
                        {isStockOrder ? (
                            <div className="summary-box-fixed"><h3>Order Summary</h3><p>Total Quantity: <strong>{formatIndianNumber(totalQty)}</strong></p><p className="grand-total">Internal Stock — no charge</p></div>
                        ) : (
                            <div className="summary-box-fixed"><h3>Order Summary</h3><p>Total Quantity: <strong>{formatIndianNumber(totalQty)}</strong></p><p>Subtotal: <strong>₹{formatIndianNumber(subtotal.toFixed(2))}</strong></p><p>Taxes (18%): <strong>₹{formatIndianNumber(taxes.toFixed(2))}</strong></p><p className="grand-total">Total: <strong>₹{formatIndianNumber(totalOrder.toFixed(2))}</strong></p></div>
                        )}

                        <div className="footer-btns"><button className="productBtn" onClick={handleAddProduct}>Add Product</button><button className="continueBtn" onClick={handleContinue}>Continue</button></div>
                    </div>

                    {selectedProduct?.image_url && <div className="screen4-image-fixed"><img src={selectedProduct.image_url} alt={selectedProduct.name} /></div>}
                </div>
            </div>

            {showUrgentModal && (
                <div className="modal-overlay"><div className="modal-box"><h3>Urgent Order</h3><label>Reason for Urgent</label><div style={{ border: "1px solid #D5B85A" }}><SearchableSelect options={[{ label: "Client Escalation", value: "Client Escalation" }, { label: "VIP Order", value: "VIP Order" }, { label: "Celebrity Order", value: "Celebrity Order" }, { label: "Others", value: "Others" }]} value={urgentReason} onChange={(v) => { setUrgentReason(v); if (v !== "Others") setOtherUrgentReason(""); }} placeholder="Select Urgent Reason" /></div>{urgentReason === "Others" && <textarea className="input-line" placeholder="Specify other reason..." value={otherUrgentReason} onChange={(e) => setOtherUrgentReason(e.target.value)} rows={2} style={{ marginTop: "20px", border: "1px solid #d5b85a" }} />}<div className="modal-actions"><button className="cancel-btn" onClick={() => { setShowUrgentModal(false); setOrderFlag("Normal"); setUrgentReason(""); setOtherUrgentReason(""); }}>Cancel</button><button className="confirm-btn" onClick={() => { const reason = urgentReason === "Others" ? otherUrgentReason : urgentReason; if (!reason.trim()) { showPopup({ title: "Reason Required", message: "Please select or enter a reason.", type: "warning" }); return; } setOrderFlag("Urgent"); setShowUrgentModal(false); }}>Confirm</button></div></div></div>
            )}

            <button className="back-btn" onClick={handleBack}>{"\u2190"}</button>

            {/* EXTRAS POPUP - New Product */}
            <ExtrasPopup isOpen={showExtrasModal} onClose={() => { setShowExtrasModal(false); setSelectedExtra(""); setSelectedExtraColor({ name: "", hex: "" }); }} title="Add Extras">
                <div className="ep-field">
                    <label className="ep-label">Select Extra</label>
                    <SearchableSelect options={toExtraOptions(globalExtras)} value={selectedExtra} onChange={setSelectedExtra} placeholder="Select Extra" />
                </div>
                {selectedExtra && (
                    <div className="ep-field">
                        <label className="ep-label">Select Color</label>
                        <SearchableSelect options={toColorOptions(colors)} value={selectedExtraColor.name} onChange={(colorName) => { const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" }; setSelectedExtraColor(colorObj); }} placeholder="Select Extra Color" />
                    </div>
                )}
                <div className="ep-field">
                    <button className="ep-add-btn" onClick={() => { if (!selectedExtra) { showPopup({ title: "Extra Required", message: "Please select an extra to add.", type: "warning" }); return; } handleAddExtra(); }}>+ Add Extra</button>
                </div>
                {selectedExtrasWithColors.length > 0 && (
                    <div className="ep-added-list">
                        <label className="ep-added-label">Added Extras:</label>
                        {selectedExtrasWithColors.map((extra, index) => (
                            <div key={index} className="ep-added-item">
                                <span>{extra.name} ({"\u20B9"}{formatIndianNumber(extra.price)}){extra.color?.name && ` \u2014 ${extra.color.name}`}</span>
                                <button onClick={() => handleRemoveExtra(index)}>{"\u00D7"}</button>
                            </div>
                        ))}
                    </div>
                )}
            </ExtrasPopup>

            {/* EXTRAS POPUP - Edit Mode (per cart item) */}
            <ExtrasPopup isOpen={!!editExtrasModalItemId} onClose={() => { setEditExtrasModalItemId(null); setEditExtraSelected(""); setEditExtraSelectedColor({ name: "", hex: "" }); }} title="Add Extras">
                <div className="ep-field">
                    <label className="ep-label">Select Extra</label>
                    <SearchableSelect options={globalExtras.map((e) => ({ label: `${e.name} (\u20B9${formatIndianNumber(e.price)})`, value: e.name }))} value={editExtraSelected} onChange={setEditExtraSelected} placeholder="Select Extra" />
                </div>
                {editExtraSelected && (
                    <div className="ep-field">
                        <label className="ep-label">Select Color</label>
                        <SearchableSelect options={toColorOptions(colors)} value={editExtraSelectedColor.name} onChange={(colorName) => { const colorObj = colors.find(c => c.name === colorName) || { name: "", hex: "" }; setEditExtraSelectedColor(colorObj); }} placeholder="Select Extra Color" />
                    </div>
                )}
                <div className="ep-field">
                    <button className="ep-add-btn" onClick={() => {
                        if (!editExtraSelected) { showPopup({ title: "Extra Required", message: "Please select an extra to add.", type: "warning" }); return; }
                        if (!editExtraSelectedColor.name) { showPopup({ title: "Color Required", message: "Please select a color for the extra.", type: "warning" }); return; }
                        handleAddExtraToItem(editExtrasModalItemId, editExtraSelected, editExtraSelectedColor);
                        setEditExtraSelected(""); setEditExtraSelectedColor({ name: "", hex: "" });
                    }}>+ Add Extra</button>
                </div>
                {(() => {
                    const currentItem = orderItems.find(it => it._id === editExtrasModalItemId);
                    if (currentItem?.extras?.length > 0) {
                        return (
                            <div className="ep-added-list">
                                <label className="ep-added-label">Current Extras:</label>
                                {currentItem.extras.map((extraItem, idx) => (
                                    <div key={idx} className="ep-added-item">
                                        <span>{extraItem.name} ({"\u20B9"}{formatIndianNumber(extraItem.price)}){extraItem.color?.name && ` \u2014 ${extraItem.color.name}`}</span>
                                        <button onClick={() => { const newExtras = currentItem.extras.filter((_, i) => i !== idx); updateItem(editExtrasModalItemId, { extras: newExtras }); }}>{"\u00D7"}</button>
                                    </div>
                                ))}
                            </div>
                        );
                    }
                    return null;
                })()}
            </ExtrasPopup>
        </div>
    );
}