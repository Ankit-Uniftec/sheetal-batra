import React, { useEffect, useMemo, useRef, useState } from "react";
import { getItemCategory, KIDS_SIZE_OPTIONS } from "../../utils/itemCategory";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import formatDate from "../../utils/formatDate";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { B2B_SIZE_OPTIONS, SIZE_CHART_US, resolveSizeChart, chartValueSet, measurementsForSize } from "../../utils/b2bSizeChart";
import { isB2bStockOrder, isB2bGifting, isEditingB2bOrder } from "../../utils/b2bStockOrder";
import { DesignSummary, DesignLineEditor, designColourOptions, designDupattaOptions } from "../../components/DesignPicker";
import { loadSellableDesigns } from "../../utils/catalogue/designData";
import { accessoriesOf, accessoryStyles, addLine, alreadyHas, isAccessory, onlySize, settleLinks, sizeText, styleOf } from "../../utils/catalogue/accessories";
import { accessoryChoice, accessoryLine } from "../../utils/catalogue/accessoryLine";
import AccessoryWindow from "../OrderForm/AccessoryWindow";
import { loadCatalogueSettings } from "../../utils/catalogue/catalogueSettings";
import { lineTotalOf, patchB2bLine } from "../../utils/orderLine";
import { designLineFields, repriceDesignLine, designColour, isDesignLine, designChoiceLists, defaultDesignColour, designPhoto, choiceOfLine } from "../../utils/catalogue/designOrderLine";
import { combinationExtra, extraStillNeeded, extrasOnOffer, startingExtras } from "../../utils/catalogue/productExtras";
import { isPausedChoice, pausedProductIds, PAUSED_MESSAGE } from "../../utils/catalogue/salePause";
import { allCelebs, wornByText } from "../../utils/catalogue/celebrities";
import { hasDupatta } from "../../utils/catalogue/designPrice";
import { NO_DUPATTA } from "../../utils/catalogue/designModel";
import { Section, Fold, Field, Seg, Qty, SizeChips, MeasureGrid, MeasureTabs, ExtraWork, countMeasurements, dateIn } from "../OrderForm/OrderFormUi";
import { SearchableSelect } from "../OrderForm/OrderSelect";
import ScanLabelWindow from "../../components/ScanLabelWindow";
import useB2bLabelScan, { labelOutfit, sizeOnOffer } from "../B2b/useB2bLabelScan";
import ExtrasPicker, { extraWithoutColour } from "../OrderForm/ExtrasPicker";
import { ActionsTotal, B2bTop, B2bTotals, ForWhom, rupees, useLeaveB2b } from "../B2b/B2bFormBits";
import useOrderStep from "../../hooks/useOrderStep";

/**
 * Session Storage Keys
 */
const VENDOR_SESSION_KEY = "b2bVendorData";
const PRODUCT_SESSION_KEY = "b2bProductFormData";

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

const measuredFor = (id, kids, size, top, bottom) => [id, !!kids, size || "", top || "", bottom || ""].join("|");

const makeId = () => `${Date.now()}_${Math.random().toString(16).slice(2)}`;

export default function B2bProductForm() {
    const navigate = useNavigate();
    const location = useLocation();
    const { showPopup, PopupComponent } = usePopup();

    // B2B STOCK ORDER: internal inventory, no vendor and no pricing. Reached
    // from the merchandiser dashboard's "B2B Stock Order" item, which skips
    // vendor selection — so the vendor guard below must not bounce it back, and
    // every monetary field is zeroed. See src/utils/b2bStockOrder.js.
    const isStockOrder = isB2bStockOrder(location.state);
    const orderStep = useOrderStep("b2b", 2, isStockOrder); // a stock order starts here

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
    const [designsLoaded, setDesignsLoaded] = useState(false);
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
    const [selectedExtrasWithColors, setSelectedExtrasWithColors] = useState([]);
    const [selectedAdditionals, setSelectedAdditionals] = useState([]);
    const [workOpen, setWorkOpen] = useState(false);

    // Size & Quantity
    const [selectedSize, setSelectedSize] = useState(""); // always chosen, never filled in
    const [quantity, setQuantity] = useState(1);
    const [scannedLabel, setScannedLabel] = useState(null); // { code, productId }
    // Pre-filled from the product's has_dupatta; captured on the item as
    // includes_dupatta so the warehouse generates a separate dupatta barcode.
    const [includesDupatta, setIncludesDupatta] = useState(false);
    const [selectedDupattaColor, setSelectedDupattaColor] = useState("");
    const [availableSizes, setAvailableSizes] = useState(SIZE_OPTIONS);

    const [isKidsProduct, setIsKidsProduct] = useState(false);
    // Accessories (r62_01) are added with a product. The line of the product still
    // in the form gets this id, so its accessories can already point at it.
    const [formLineId, setFormLineId] = useState(() => makeId());
    const [accessoryFor, setAccessoryFor] = useState(null); // the open window: { id, name } of the product, or { id: null } = on its own
    const accessoryPicked = isAccessory(selectedProduct);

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
    const [editId, setEditId] = useState(null); // the added product open in the side panel
    const [editGroup, setEditGroup] = useState(""); // its measurement group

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

    const isRestoredRef = useRef(false); // what was kept in this tab is being put back
    const setupRef = useRef({ id: null }); // the product whose usual choices were filled in
    const pickerRef = useRef(null);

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

    // ==================== KEEP THE FORM IN THIS TAB ====================
    // Back, a refresh and the next pages lose nothing: everything entered is kept
    // in this tab on every change, the product being filled in included.
    const keptMeasuresRef = useRef(null); // the outfit whose measurements were put back
    useEffect(() => {
        let data = null;
        try { data = JSON.parse(sessionStorage.getItem(PRODUCT_SESSION_KEY) || "null"); } catch (e) { console.error("Error restoring product form data:", e); }
        if (!data) return;
        const put = (key, set) => { if (data[key] !== undefined && data[key] !== null) set(data[key]); };
        if (data.selectedProduct) {
            isRestoredRef.current = true;
            setupRef.current = { id: data.selectedProduct.id, kids: !!data.isKidsProduct, done: true };
            keptMeasuresRef.current = measuredFor(data.selectedProduct.id, data.isKidsProduct, data.selectedSize, data.selectedTop, data.selectedBottom);
        }
        put("selectedProduct", setSelectedProduct); put("isKidsProduct", setIsKidsProduct); put("designChoice", setDesignChoice); put("scannedLabel", setScannedLabel);
        put("selectedTop", setSelectedTop); put("selectedBottom", setSelectedBottom);
        put("selectedTopColor", setSelectedTopColor); put("selectedBottomColor", setSelectedBottomColor);
        put("includesDupatta", setIncludesDupatta); put("selectedDupattaColor", setSelectedDupattaColor);
        put("selectedExtrasWithColors", setSelectedExtrasWithColors); put("selectedAdditionals", setSelectedAdditionals); put("workOpen", setWorkOpen);
        put("tops", setTops); put("bottoms", setBottoms); put("availableSizes", setAvailableSizes);
        put("selectedSize", setSelectedSize); put("quantity", setQuantity);
        put("measurements", setMeasurements); put("showMeasurements", setShowMeasurements); put("activeCategory", setActiveCategory);
        put("orderItems", setOrderItems); put("formLineId", setFormLineId); put("deliveryDate", setDeliveryDate); put("modeOfDelivery", setModeOfDelivery); put("orderFlag", setOrderFlag);
        put("comments", setComments); put("attachments", setAttachments); put("urgentReason", setUrgentReason); put("chosenReason", setUrgentReason); put("otherUrgentReason", setOtherUrgentReason);
    }, []);

    const firstKeepRef = useRef(true);
    useEffect(() => {
        // The first run is the empty form, before what was kept is put back.
        if (firstKeepRef.current) {
            firstKeepRef.current = false;
            if (sessionStorage.getItem(PRODUCT_SESSION_KEY)) return;
        }
        sessionStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify({
            selectedProduct, isKidsProduct, designChoice, scannedLabel, selectedTop, selectedBottom, selectedTopColor, selectedBottomColor,
            includesDupatta, selectedDupattaColor, selectedExtrasWithColors, selectedAdditionals, workOpen, tops, bottoms, availableSizes,
            selectedSize, quantity, measurements, showMeasurements, activeCategory,
            orderItems, formLineId, deliveryDate, modeOfDelivery, orderFlag, comments, attachments, urgentReason, otherUrgentReason,
        }));
    }, [selectedProduct, isKidsProduct, designChoice, scannedLabel, selectedTop, selectedBottom, selectedTopColor, selectedBottomColor,
        includesDupatta, selectedDupattaColor, selectedExtrasWithColors, selectedAdditionals, workOpen, tops, bottoms, availableSizes,
        selectedSize, quantity, measurements, showMeasurements, activeCategory,
        orderItems, formLineId, deliveryDate, modeOfDelivery, orderFlag, comments, attachments, urgentReason, otherUrgentReason]);

    // ==================== FETCH DATA ====================
    useEffect(() => {
        // Paginate past the 1000-row cap so the full catalog (1000+ products)
        // shows in the dropdown, not just the first 1000 (late-alphabet
        // products were silently dropping off).
        // products_live excludes reserved-but-unfilled barcode rows (name IS NULL)
        // so they can't be picked as a blank, priceless line. See v2/74.
        Promise.all([fetchAllRows("products_live", (q) => q.select("*, product_extra_prices (*)").order("name")), pausedProductIds()])
            .then(([{ data }, paused]) => setProducts((data || []).filter((p) => !paused.has(String(p.id)))));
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
        readDesigns();
    }, []);

    // Designs: read on opening and again when the user comes back to this tab (at
    // most once a minute), so a combination or extra just added in the Stock Room shows.
    const designsReadAt = useRef(0);
    const readDesigns = () => {
        designsReadAt.current = Date.now();
        Promise.all([loadSellableDesigns(), loadCatalogueSettings()]).then(([d, settings]) => {
            setDesigns(d);
            setCatalogueSettings(settings);
            const extra = Object.values(d).map((x) => x.product);
            if (extra.length) setProducts((prev) => {
                const keep = prev.filter((x) => !d[x.id]);
                return [...keep, ...extra].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
            });
        }).catch((e) => console.warn("Designs not loaded:", e.message)).finally(() => setDesignsLoaded(true));
    };
    useEffect(() => {
        const onBack = () => { if (document.visibilityState === "visible" && Date.now() - designsReadAt.current > 60000) readDesigns(); };
        document.addEventListener("visibilitychange", onBack);
        return () => document.removeEventListener("visibilitychange", onBack);
        // eslint-disable-next-line react-hooks/exhaustive-deps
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
        return { ...choice, extra: combinationExtra(selectedDesign, choice, selectedExtrasWithColors) };
    };
    // Stock carries no value, so its extras show and save without a price.
    const extrasFor = (product, design, choice = {}) => extrasOnOffer({ product, design, all: globalExtras, choice, noPrice: isStockOrder });
    const outfitColour = (d, name) => {
        const row = designColour(d, name);
        return row?.top_color?.name ? row.top_color : findNamedColour(name);
    };
    const currentDesignLine = () => (selectedDesign
        ? designLineFields(selectedDesign, currentDesignChoice(), catalogueSettings, {
            kidsPct: isKidsProduct ? kidsPctFor(selectedSize) : 0,
            additionals: selectedAdditionals,
            sizeChart: b2bSizeChart(selectedSize, isKidsProduct),
            measurements,
            extras: selectedExtrasWithColors,
        })
        : null);
    const accessoryNoColour = accessoryPicked && !!selectedDesign && !currentDesignChoice().colour;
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
        return { ...dl, design_extra: currentDesignChoice().extra || null, color: findNamedColour(colour), ...(isStockOrder ? { price: 0 } : {}) };
    };

    // Product change
    useEffect(() => {
        if (isRestoredRef.current) { isRestoredRef.current = false; return; }
        if (!selectedProduct) {
            setupRef.current = { id: null };
            setTops([]); setBottoms([]); setAvailableSizes(SIZE_OPTIONS); setSelectedSize("");
            setSelectedTop(""); setSelectedBottom(""); setSelectedTopColor({ name: "", hex: "" }); setSelectedBottomColor({ name: "", hex: "" });
            setSelectedExtrasWithColors([]); setSelectedAdditionals([]); setQuantity(1); setMeasurements({});
            setIncludesDupatta(false);
            setSelectedDupattaColor("");
            return;
        }
        // The usual choices belong to a newly picked product (or Women / Kids switched).
        // The same one again (Back, refresh, lists loaded later) keeps what was chosen.
        const isNew = setupRef.current.id !== selectedProduct.id;
        const again = !isNew && setupRef.current.kids === isKidsProduct;
        setTops(selectedProduct.top_options || []);
        setBottoms([...(selectedProduct.bottom_options || [])].sort((a, b) => String(a).localeCompare(String(b))));
        const sizes = isKidsProduct ? KIDS_SIZE_OPTIONS : (selectedProduct.available_size?.length > 0 ? selectedProduct.available_size : SIZE_OPTIONS);
        setAvailableSizes((cur) => (again && cur.length >= sizes.length ? cur : sizes));
        if (again && setupRef.current.done) return;
        setupRef.current = { id: selectedProduct.id, kids: isKidsProduct, done: colors.length > 0 && globalExtras.length > 0 };
        if (isNew) setQuantity(1);
        const defaultTop = selectedProduct.default_top || selectedProduct.top_options?.[0] || "";
        const defaultBottom = selectedProduct.default_bottom || selectedProduct.bottom_options?.[0] || "";
        const defaultColorName = selectedProduct.default_color || "";
        const defaultColor = colors.find(c => c.name === defaultColorName) || { name: "", hex: "" };
        setSelectedTop(defaultTop);
        setSelectedTopColor(defaultTop ? defaultColor : { name: "", hex: "" });
        setSelectedBottom(defaultBottom);
        setSelectedBottomColor(defaultBottom ? defaultColor : { name: "", hex: "" });
        // The size is always chosen: a new product starts with none, and a size the list does not have is cleared.
        setSelectedSize((cur) => (!isNew && (cur === CUSTOM_SIZE || sizes.includes(cur)) ? cur : onlySize(selectedProduct)));
        if (selectedProduct.default_extra) {
            const extra = globalExtras.find(e => e.name === selectedProduct.default_extra);
            if (extra) setSelectedExtrasWithColors([{ name: selectedProduct.default_extra, color: defaultColor, price: extra.price || 0 }]);
        } else if (isNew) setSelectedExtrasWithColors([]);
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
        if (!selectedDesign) return;
        if (designChoice.productId === selectedProduct.id) return;
        const d = selectedDesign;
        const first = d.variations.find((v) => v.top === selectedProduct.default_top && v.bottom === selectedProduct.default_bottom) || d.variations[0] || {};
        const colour = defaultDesignColour(d);
        setDesignChoice({ productId: selectedProduct.id, colour, fabric: first.fabric || "", dupatta: first.dupatta || "", extra: first.extra || "" });
        setSelectedExtrasWithColors(startingExtras(d, first, extrasFor(selectedProduct, d, first), outfitColour(d, colour)));
        if (first.top) setSelectedTop(first.top);
        if (first.bottom) setSelectedBottom(first.bottom);
        setIncludesDupatta(hasDupatta(first.dupatta));
        if (colour) applyDesignColour(d, colour);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedDesign, selectedProduct?.id, colors]);

    // A scanned label (see useB2bLabelScan). Placed after the two setups above, so
    // the label's choices win over the product's usual ones.
    const pendingLabelRef = useRef(null);
    useEffect(() => {
        const piece = pendingLabelRef.current;
        if (!piece || !selectedProduct || selectedProduct.id !== piece.product_id) return;
        pendingLabelRef.current = null;
        const { size: labelSize, colour, choice } = labelOutfit(piece, selectedDesign);
        const sizes = isKidsProduct ? KIDS_SIZE_OPTIONS : (selectedProduct.available_size?.length > 0 ? selectedProduct.available_size : SIZE_OPTIONS);
        const size = labelSize ? sizeOnOffer(sizes, labelSize) : "";
        if (size === CUSTOM_SIZE) selectCustomSize();
        else if (size) {
            if (!sizes.includes(size)) setAvailableSizes([...sizes, size]);
            setSelectedSize(size);
        }
        if (choice) {
            setDesignChoice({ productId: selectedProduct.id, colour, fabric: choice.fabric || "", dupatta: choice.dupatta || "", extra: choice.extra || "" });
            setSelectedExtrasWithColors(startingExtras(selectedDesign, choice, extrasFor(selectedProduct, selectedDesign, choice), outfitColour(selectedDesign, colour), true));
            if (choice.top) setSelectedTop(choice.top);
            if (choice.bottom) setSelectedBottom(choice.bottom);
            setIncludesDupatta(hasDupatta(choice.dupatta));
        } else if (selectedDesign && colour) setDesignChoice((c) => ({ ...c, productId: selectedProduct.id, colour }));
        if (!colour) return;
        if (selectedDesign) applyDesignColour(selectedDesign, colour);
        else {
            const named = findNamedColour(colour);
            if (selectedProduct.top_options?.length || selectedProduct.default_top) setSelectedTopColor(named);
            if (selectedProduct.bottom_options?.length || selectedProduct.default_bottom) setSelectedBottomColor(named);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedProduct, scannedLabel]);
    const label = useB2bLabelScan({
        products, showPopup,
        ready: designsLoaded && products.length > 0 && colors.length > 0,
        paused: !!editId || showUrgentModal,
        onFound: (product, piece) => {
            pendingLabelRef.current = piece;
            setIsKidsProduct(KIDS_SIZE_OPTIONS.includes(piece.size));
            setSelectedProduct(product);
            setScannedLabel({ code: piece.code, productId: product.id });
        },
    });

    useEffect(() => {
        if (!selectedSize || !selectedProduct) return;
        // Back or a refresh: the measurements were put back as they were entered.
        if (keptMeasuresRef.current === measuredFor(selectedProduct.id, isKidsProduct, selectedSize, selectedTop, selectedBottom)) return;
        keptMeasuresRef.current = null;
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
        selectedAdditionals.forEach(a => { if (a.name?.trim()) price += Number(a.price || 0); });
        return Math.round(price);
    };
    const handleDelete = (item) => showPopup({
        title: "Remove this product?", message: `${item.product_name || "The product"} is taken off this order.`,
        type: "confirm", confirmText: "Remove", cancelText: "Keep", onConfirm: () => {
            setOrderItems(prev => prev.filter(it => it._id !== item._id));
            setTimeout(() => askAboutAccessories(item._id, nameOfLine(item)), 0); // after this question has closed
        },
    });
    // ── Accessories added with a product, or on their own ──
    const hasAccessories = products.some(isAccessory);
    const formLine = selectedProduct ? { _id: formLineId, product_name: selectedProduct.name, extras: selectedExtrasWithColors, includes_dupatta: includesDupatta } : null;
    const productOf = (id) => (id === formLineId ? formLine : orderItems.find((it) => it._id === id)) || null;
    const nameOfLine = (line) => line?.design_name || line?.product_name || "";
    const askAboutAccessories = (id, name) => {
        const own = accessoriesOf(orderItems, id);
        if (!own.length) return;
        showPopup({
            title: own.length === 1 ? "Remove its accessory too?" : "Remove its accessories too?", type: "confirm", confirmText: own.length === 1 ? "Remove it too" : "Remove them too", cancelText: own.length === 1 ? "Keep it" : "Keep them",
            message: `${name} was removed. ${own.map((it) => it.product_name).join(", ")} ${own.length === 1 ? "was" : "were"} added with it and can stay on ${own.length === 1 ? "its" : "their"} own.`,
            onConfirm: () => setOrderItems((prev) => prev.filter((it) => it.goes_with?.id !== id)),
        });
    };
    const addAccessory = async ({ product, design, colour, style, size, quantity: qty, deliveryDate: date }) => {
        if (design && isPausedChoice(design, accessoryChoice({ product, colour, style, size }))) return "This colour is switched off in the Stock Room, so it can't be ordered. Choose another one.";
        const parent = productOf(accessoryFor.id);
        const line = accessoryLine({
            id: makeId(), product, design, colour, style, size, quantity: qty, settings: catalogueSettings, colors, deliveryDate: date, noPrice: isStockOrder,
            goesWith: parent ? { id: accessoryFor.id, name: nameOfLine(parent) } : null,
        });
        setOrderItems((prev) => addLine(prev, line));
        setAccessoryFor(null);
        return null;
    };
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

    /** The product being filled in, as an order line. */
    const buildLine = () => ({
        _id: formLineId, product_id: selectedProduct.id, product_name: selectedProduct.name, sku_id: selectedProduct.sku_id,
        top: selectedTop, top_color: selectedTopColor, bottom: selectedBottom, bottom_color: selectedBottomColor,
        includes_dupatta: includesDupatta,
        dupatta_color: includesDupatta ? (selectedDupattaColor || null) : null,
        extras: selectedExtrasWithColors, extras_per_piece: true, additionals: selectedAdditionals.filter(a => a.name?.trim()), size: selectedSize, quantity,
        price: getBasePrice(), measurements: accessoryPicked ? {} : getRelevantMeasurements(), image_url: selectedProduct.image_url, notes: comments, delivery_date: deliveryDate,
        isKids: isKidsProduct, category: isKidsProduct ? "Kids" : "Women",
        ...(accessoryPicked ? { accessory_type: selectedProduct.accessory_type } : {}),
        ...designFieldsForNewLine(),
    });

    const unnamedWork = (rows) => (rows || []).some((a) => Number(a.price) > 0 && !a.name?.trim());
    /** What stops the product being filled in from joining the order, or null. */
    const lineProblem = () => {
        if (!designsLoaded) return { title: "One Moment", message: "The catalogue is still loading. Please try again." };
        if (!selectedSize) return { title: "Size Required", message: "Please select a size for this product." };
        if (accessoryNoColour) return { title: "Colour Required", message: "Please choose the colour." };
        if (!deliveryDate) return { title: "Delivery Date Required", message: "Please select a delivery date." };
        if (deliveryDate < dateIn(0)) return { title: "Delivery Date Has Passed", message: "Please select a new delivery date for this product." };
        if (selectedDesign && isPausedChoice(selectedDesign, currentDesignChoice())) return PAUSED_MESSAGE;
        const noColour = extraWithoutColour(selectedExtrasWithColors);
        if (noColour) return { title: "Colour Required", message: `Please choose a colour for the extra "${noColour.name.trim()}", or remove it.` };
        if (unnamedWork(selectedAdditionals)) return { title: "Customisation Not Named", message: "Please write what is changed or added, or remove its price." };
        return null;
    };

    // Add Product
    const handleAddProduct = () => {
        if (!selectedProduct) { showPopup({ title: "Product Required", message: "Please select a product.", type: "warning" }); return; }
        const problem = lineProblem();
        if (problem) { showPopup({ ...problem, type: "warning" }); return; }
        const line = buildLine();
        setOrderItems(prev => addLine(prev, line));
        setFormLineId(makeId());
        setSelectedProduct(null); setSelectedTop(""); setSelectedBottom(""); setSelectedTopColor({ name: "", hex: "" }); setSelectedBottomColor({ name: "", hex: "" }); setIncludesDupatta(false); setSelectedDupattaColor("");
        setSelectedExtrasWithColors([]); setSelectedAdditionals([]); setWorkOpen(false); setShowMeasurements(false);
        setSelectedSize(""); setQuantity(1); setMeasurements({}); setComments("");
        pickerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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
            const problem = lineProblem();
            if (problem) { showPopup({ ...problem, type: "warning" }); return; }
            finalItems = addLine(finalItems, buildLine());
        }
        finalItems = settleLinks(finalItems);
        if (finalItems.length === 0) { showPopup({ title: "No Products", message: "Please add at least one product.", type: "warning" }); return; }
        const undated = finalItems.find((it) => !it.delivery_date);
        if (undated) { showPopup({ title: "Delivery Date Required", message: `Please choose the delivery date of ${undated.product_name}, with Edit in the order summary.`, type: "warning" }); return; }
        const unnamed = finalItems.find((it) => unnamedWork(it.additionals));
        if (unnamed) { showPopup({ title: "Customisation Not Named", message: `Please write what is changed or added on ${unnamed.product_name}, or remove its price.`, type: "warning" }); return; }
        // A row opened and left empty is not a customisation.
        finalItems = finalItems.map((it) => (it.additionals?.some((a) => !a.name?.trim()) ? { ...it, additionals: it.additionals.filter((a) => a.name?.trim()) } : it));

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
            deliveryDate,
            modeOfDelivery,
            orderFlag,
            urgentReason: orderFlag === "Urgent" ? (urgentReason === "Others" ? otherUrgentReason : urgentReason) : null,
            attachments,
            chosenReason: urgentReason, otherUrgentReason, // for the form, when it is opened again
        };
        sessionStorage.setItem(PRODUCT_SESSION_KEY, JSON.stringify(productData));

        orderStep.finish();
        navigate("/b2b-order-details");
    };

    // A stock order never visited vendor selection, so its first step is this
    // one: Back leaves the order (after asking) and clears the stock flag.
    const askLeave = useLeaveB2b(showPopup, !!selectedProduct);
    const handleBack = () => { if (isStockOrder) askLeave(); else navigate("/b2b-vendor-selection"); };

    // ==================== SCREEN ====================
    // Layout only: prices, checks and saving come from the functions above.
    const isGifting = !isStockOrder && isB2bGifting(location.state);
    const colourNamed = (n) => colors.find((c) => c.name === n) || { name: "", hex: "" };
    const pickTopColour = (name) => {
        if (selectedDesign && designColour(selectedDesign, name)) { onDesignChange({ colour: name }); return; }
        const obj = colourNamed(name);
        if (selectedDesign) {
            setDesignChoice((c) => ({ ...c, colour: "" }));
            if (obj.name) { setSelectedBottomColor(obj); setSelectedDupattaColor(obj.name); }
        }
        setSelectedTopColor(obj);
    };
    const onDesignLineChange = (item, patch) => {
        const d = designs[item.design_id];
        const p = { ...patch };
        if (patch.design_colour !== undefined) {
            const row = designColour(d, patch.design_colour);
            p.color = findNamedColour(patch.design_colour);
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
    const confirmUrgent = () => {
        const reason = urgentReason === "Others" ? otherUrgentReason : urgentReason;
        if (!reason?.trim()) { showPopup({ title: "Reason Required", message: "Please select or enter a reason for urgent order.", type: "warning" }); return; }
        setOrderFlag("Urgent");
        setShowUrgentModal(false);
    };
    const choiceLists = selectedDesign ? designChoiceLists(selectedDesign) : { dupattas: [], fabrics: [] };
    const photo = (selectedDesign && designPhoto(selectedDesign, currentDesignChoice())) || selectedProduct?.image_url || null;
    const styles = accessoryStyles(selectedDesign);
    const pickStyle = (v) => {
        const s = styles.find((x) => x.value === v);
        if (!s) return;
        onDesignChange({ fabric: s.fabric });
        setSelectedTop(s.top);
    };
    // One product of the order summary; an accessory stands under the product it goes with.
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
                    {item.extras?.length > 0 && <small>With {item.extras.map((x) => x.name.trim()).join(", ")}</small>}
                    {parent && <small>With {nameOfLine(parent)}</small>}
                    {twice && <small className="of-twice">{nameOfLine(parent)} already has {twice}</small>}
                    <span className="of-cart-foot">
                        <button type="button" onClick={() => openEdit(item._id)}>Edit</button>
                        <button type="button" onClick={() => handleDelete(item)}>Remove</button>
                        {!isStockOrder && <b>{rupees(lineTotalOf(item))}</b>}
                    </span>
                    {hasAccessories && !item.accessory_type && <button type="button" className="of-link" onClick={() => setAccessoryFor({ id: item._id, name: nameOfLine(item) })}>+ Add accessory</button>}
                </div>
            </li>
        );
    };
    // Accessories are added with "+ Add accessory"; everything else is listed as before.
    const productOptions = products.filter((p) => p.id === selectedProduct?.id || !isAccessory(p)).map((p) => ({
        label: p.name, value: p.id, search: `${p.sku_id || ""} ${allCelebs(designs[p.id]).join(" ")}`, image: p.image_url || "",
        note: allCelebs(designs[p.id]).length ? `${p.sku_id || ""} · ${wornByText(allCelebs(designs[p.id]))}` : p.sku_id || "",
        meta: isStockOrder || !Number(p.base_price) ? "" : rupees(p.base_price), badge: allCelebs(designs[p.id]).length ? "★ CELEB" : p.new_catalogue ? "NEW" : null,
    }));
    const groupNames = getRelevantMeasurementCategories();
    const groupName = groupNames.includes(activeCategory) ? activeCategory : groupNames[1] || groupNames[0];
    const groupKey = getCategoryKeyFromDisplayName(groupName);
    const measureCount = countMeasurements(getRelevantMeasurements());
    const namedWork = selectedAdditionals.filter((a) => a.name?.trim());
    const toggleWork = () => {
        if (!workOpen && selectedAdditionals.length === 0) setSelectedAdditionals([{ name: "", price: "" }]);
        setWorkOpen(!workOpen);
    };
    const missing = !selectedProduct ? [] : [
        accessoryNoColour && "colour",
        !selectedSize && "size",
        extraWithoutColour(selectedExtrasWithColors) && "colour of an extra",
        !deliveryDate && "delivery date",
    ].filter(Boolean);
    const anything = hasLiveProduct || orderItems.length > 0;
    const editing = orderItems.find((it) => it._id === editId) || null;
    const openEdit = (id) => { setEditGroup(""); setEditId(id); };
    const title = isStockOrder ? "Stock Order" : isGifting ? "Partner Gift" : isEditingB2bOrder() ? "Edit Order" : "New B2B Order";

    return (
        <div className="of of-b2b">
            {PopupComponent}
            {label.open && <ScanLabelWindow onCode={label.scan} onClose={label.close} busy={label.busy} problem={label.problem} action="Use this label" />}
            <B2bTop title={title} step={1} stock={isStockOrder} onBack={handleBack} onLogo={askLeave} />

            <div className="of-body">
                <div className="of-head"><ForWhom vendorData={vendorData} stock={isStockOrder} /></div>
                <main className="of-main">
                    <div ref={pickerRef} className="of-anchor" />
                    <Section title={orderItems.length ? "Add another product" : "Product"}
                        action={(
                            <button type="button" className="of-btn" onClick={label.start} disabled={label.busy} title="Scan a piece label with the scanner gun or camera, or type its code">
                                {label.busy ? "Checking" : "Scan label"}
                            </button>
                        )}>
                        <div className="of-modes">
                            <Seg label="For" value={isKidsProduct ? "kids" : "women"} onChange={(v) => setIsKidsProduct(v === "kids")}
                                options={[{ value: "women", label: "Women" }, { value: "kids", label: "Kids" }]} />
                        </div>
                        <SearchableSelect options={productOptions} value={selectedProduct?.id || ""} onChange={(v) => {
                            if (!v && selectedProduct) askAboutAccessories(formLineId, selectedProduct.name);
                            setScannedLabel(null); setSelectedProduct(products.find((p) => String(p.id) === String(v)) || null);
                        }}
                            placeholder={products.length ? "Search a product by name or SKU" : "Loading products"} className="of-product-search" />
                        {hasAccessories && !selectedProduct && (
                            <p className="of-only-acc">Only an accessory? <button type="button" className="of-link" onClick={() => setAccessoryFor({ id: null })}>Add it on its own</button></p>
                        )}
                        {selectedProduct && (
                            <div className="of-product">
                                {photo ? <img src={photo} alt={selectedProduct.name} /> : <span className="of-nophoto">No photo</span>}
                                <div className="of-product-info">
                                    <h3>{selectedProduct.name}</h3>
                                    <p className="of-tags">
                                        {selectedProduct.sku_id && <span>{selectedProduct.sku_id}</span>}
                                        {selectedProduct.new_catalogue && <i>New</i>}
                                        {isGifting && <i>Gift</i>}
                                    </p>
                                    {!isStockOrder && <p className="of-price">{rupees(getBasePrice())}</p>}
                                    {hasAccessories && !accessoryPicked && <button type="button" className="of-link" onClick={() => setAccessoryFor({ id: formLineId, name: selectedProduct.name })}>+ Add accessory</button>}
                                </div>
                                <div className="of-product-qty">
                                    <span className="of-label">Quantity</span>
                                    <Qty value={quantity} onMinus={() => setQuantity((q) => Math.max(1, q - 1))} onPlus={() => setQuantity((q) => q + 1)} />
                                </div>
                            </div>
                        )}
                        {selectedProduct && scannedLabel?.productId === selectedProduct.id && (
                            <div className="of-note" role="status">
                                <span>Filled in from label <b>{scannedLabel.code}</b>. Please check the details. A new piece is made for this order; the scanned one stays in stock.</span>
                            </div>
                        )}
                    </Section>

                    {selectedProduct && (
                        <>
                            {accessoryPicked ? (
                                <Section title="Colour">
                                    {selectedDesign ? (
                                        <div className="of-grid of-stack">
                                            <Field label="Colour">
                                                <SearchableSelect options={designColourOptions(selectedDesign, colors)} value={selectedTopColor.name} onChange={pickTopColour} placeholder="Choose colour" />
                                            </Field>
                                            {styles.length > 0 && (
                                                <Field label="Style">
                                                    <SearchableSelect options={styles} value={styleOf({ fabric: designChoice.fabric, top: selectedTop })} onChange={pickStyle} placeholder="Choose style" />
                                                </Field>
                                            )}
                                        </div>
                                    ) : <p className="of-muted">{designsLoaded ? "A one-off piece, sold as it is." : "Loading the colours"}</p>}
                                    {selectedDesign && !isStockOrder && availableSizes.length === 1 && <DesignSummary line={currentDesignLine()} off={isPausedChoice(selectedDesign, currentDesignChoice())} />}
                                </Section>
                            ) : (
                            <Section title="Outfit">
                                <div className="of-grid">
                                    <Field label="Top">
                                        <SearchableSelect options={toOptions(tops)} value={selectedTop} onChange={setSelectedTop} placeholder="Choose top" />
                                    </Field>
                                    <Field label="Top colour">
                                        <SearchableSelect options={selectedDesign ? designColourOptions(selectedDesign, colors) : toColorOptions(colors)} value={selectedTop ? selectedTopColor.name : ""} onChange={pickTopColour}
                                            placeholder={selectedTop ? "Choose colour" : "Choose a top first"} disabled={!selectedTop} />
                                    </Field>
                                    <Field label="Bottom">
                                        <SearchableSelect options={toOptions(bottoms)} value={selectedBottom} onChange={setSelectedBottom} placeholder="Choose bottom" />
                                    </Field>
                                    <Field label="Bottom colour">
                                        <SearchableSelect options={toColorOptions(colors)} value={selectedBottom ? selectedBottomColor.name : ""} onChange={(n) => setSelectedBottomColor(colourNamed(n))}
                                            placeholder={selectedBottom ? "Choose colour" : "Choose a bottom first"} disabled={!selectedBottom} />
                                    </Field>
                                    {choiceLists.dupattas.length > 0 && (
                                        <Field label="Dupatta">
                                            <SearchableSelect options={designDupattaOptions(selectedDesign, currentDesignChoice())} value={designDupatta()} onChange={(v) => onDesignChange({ dupatta: v || NO_DUPATTA })} placeholder="Choose dupatta" />
                                        </Field>
                                    )}
                                    {/* The dupatta is its own piece with its own barcode, so it has its own colour. */}
                                    {includesDupatta && (
                                        <Field label={choiceLists.dupattas.length > 0 ? "Dupatta colour" : "Dupatta colour (included)"}>
                                            <SearchableSelect options={toDupattaColorOptions(dupattaColors)} value={selectedDupattaColor} onChange={setSelectedDupattaColor} placeholder="Choose colour" />
                                        </Field>
                                    )}
                                    {choiceLists.fabrics.length > 1 && (
                                        <Field label="Fabric">
                                            <SearchableSelect options={choiceLists.fabrics} value={designChoice.fabric || ""} onChange={(v) => onDesignChange({ fabric: v })} placeholder="Choose fabric" />
                                        </Field>
                                    )}
                                </div>
                                <p className="of-label of-xp-title">Extras <span>one tap adds it, in the outfit's colour</span></p>
                                <ExtrasPicker all={extrasFor(selectedProduct, selectedDesign, currentDesignChoice())} value={selectedExtrasWithColors} onChange={setSelectedExtrasWithColors}
                                    needed={extraStillNeeded(selectedDesign, currentDesignChoice(), selectedExtrasWithColors)}
                                    colours={colors} defaultColour={selectedTopColor?.name ? selectedTopColor : selectedBottomColor} />
                            </Section>
                            )}

                            {!(accessoryPicked && availableSizes.length === 1) && <Section title="Size">
                                <SizeChips sizes={availableSizes} value={selectedSize} onPick={setSelectedSize} customLabel={CUSTOM_SIZE} onCustom={accessoryPicked ? null : selectCustomSize} />
                                {selectedDesign && !isStockOrder && <DesignSummary line={currentDesignLine()} off={isPausedChoice(selectedDesign, currentDesignChoice())} />}
                            </Section>}

                            {!accessoryPicked && <Fold title="Measurements" testId="measurements" open={showMeasurements} onToggle={() => setShowMeasurements(!showMeasurements)}
                                summary={measureCount ? `${measureCount} filled${selectedSize && selectedSize !== CUSTOM_SIZE ? ` (size ${selectedSize})` : ""}. Open to check or change.` : selectedSize === CUSTOM_SIZE ? "A custom size needs its own measurements. Open to enter them in inches." : "Optional. Open to enter them in inches."}>
                                <MeasureTabs names={groupNames} isActive={(n) => n === groupName} onPick={setActiveCategory} />
                                <MeasureGrid fields={(isKidsProduct ? KIDS_MEASUREMENT_FIELDS : measurementFields)[groupKey] || []} chart={b2bSizeChart(selectedSize, isKidsProduct) || {}} values={measurements[groupKey]}
                                    onChange={(field, v) => setMeasurements((prev) => ({ ...prev, [groupKey]: { ...(prev[groupKey] || {}), [field]: v } }))} />
                            </Fold>}

                            <Fold title="Customisation" testId="customisation" open={workOpen} onToggle={toggleWork}
                                summary={namedWork.length
                                    ? `${namedWork.map((a) => a.name.trim()).join(", ")}${isStockOrder ? "" : ` · ${rupees(namedWork.reduce((n, a) => n + Number(a.price || 0), 0))}`}`
                                    : `Optional. Anything changed or added${isStockOrder ? "" : ", with its price"}.`}>
                                <ExtraWork rows={selectedAdditionals} onChange={setSelectedAdditionals} noPrice={isStockOrder} />
                            </Fold>
                        </>
                    )}

                    {anything && (
                        <Section title="Delivery and notes">
                            <div className="of-grid">
                                {selectedProduct && (
                                    <Field label="Delivery date" required wide>
                                        <div className="of-date">
                                            <input type="date" className="of-input" aria-label="Delivery date" value={deliveryDate} min={dateIn(0)} onChange={(e) => setDeliveryDate(e.target.value)} />
                                            {[2, 3, 4].map((w) => (
                                                <button key={w} type="button" className="of-btn" aria-pressed={deliveryDate === dateIn(w * 7)} onClick={() => setDeliveryDate(dateIn(w * 7))}>{w} weeks</button>
                                            ))}
                                        </div>
                                    </Field>
                                )}
                                {selectedProduct && (
                                    <Field label="Notes for this product" wide>
                                        <textarea className="of-input" rows={2} aria-label="Notes for this product" placeholder="Anything the workshop should know" value={comments} onChange={(e) => setComments(e.target.value)} />
                                    </Field>
                                )}
                                <Field label="Priority of the order">
                                    <Seg label="Priority" value={orderFlag} options={[{ value: "Normal", label: "Normal" }, { value: "Urgent", label: "Urgent" }]}
                                        onChange={(v) => { if (v === "Urgent") setShowUrgentModal(true); else { setOrderFlag(v); setUrgentReason(""); } }} />
                                    {orderFlag === "Urgent" && urgentReason && <small>{urgentReason === "Others" ? otherUrgentReason : urgentReason}</small>}
                                </Field>
                                <Field label="Attachments">
                                    <div className="of-extras">
                                        {attachments.map((url, idx) => (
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

                <aside className="of-side">
                    <section className="of-card of-summary">
                        <div className="of-card-head"><div><h2>Order summary</h2></div></div>
                        {!anything && <p className="of-muted">Nothing added yet. Search a product or scan its label to start.</p>}
                        {orderItems.length > 0 && (
                            <ul className="of-cart">
                                {orderItems.filter((it) => !formLine || it.goes_with?.id !== formLineId).map(cartLine)}
                            </ul>
                        )}
                        {selectedProduct && (
                            <div className="of-now"><b>{selectedProduct.name}</b><small>Being added{selectedSize ? ` · ${sizeText(selectedSize)}` : ""} · Qty {quantity}</small></div>
                        )}
                        {formLine && accessoriesOf(orderItems, formLineId).length > 0 && <ul className="of-cart">{accessoriesOf(orderItems, formLineId).map(cartLine)}</ul>}
                        {anything && (
                            <B2bTotals amounts={{ subtotal, taxes, grandTotal: totalOrder, pieces: totalQty }} vendorData={vendorData} stock={isStockOrder} gifting={isGifting} />
                        )}
                    </section>
                    {anything && (
                        <div className="of-actions">
                            {missing.length > 0 && <p className="of-missing" role="status">Still needed: {missing.join(", ")}</p>}
                            <ActionsTotal grandTotal={totalOrder} vendorData={vendorData} stock={isStockOrder} gifting={isGifting} pieces={totalQty} />
                            <button type="button" className="of-btn is-primary" onClick={handleContinue}>Continue</button>
                            {selectedProduct && <button type="button" className="of-btn is-strong" onClick={handleAddProduct}>Add and choose another</button>}
                        </div>
                    )}
                </aside>
            </div>

            {accessoryFor && (
                <AccessoryWindow products={products} designs={designs} designsLoaded={designsLoaded} colors={colors} settings={catalogueSettings}
                    forLine={accessoryFor.id && productOf(accessoryFor.id) ? { ...productOf(accessoryFor.id), name: accessoryFor.name } : null}
                    deliveryDate={(accessoryFor.id !== formLineId && productOf(accessoryFor.id)?.delivery_date) || deliveryDate} dateLater={accessoryFor.id === formLineId && !!formLine} noPrice={isStockOrder}
                    onAdd={addAccessory} onClose={() => setAccessoryFor(null)} />
            )}

            {/* ---------- edit a product already in the order ---------- */}
            {editing && (() => {
                const item = editing;
                const opts = getProductOptions(item.product_id);
                const design = isDesignLine(item) ? designs[item.design_id] : null;
                const kids = item.isKids || false;
                const accessory = !!item.accessory_type;
                const lineStyles = accessoryStyles(design);
                const keys = new Set(["Height"]);
                [item.top, item.bottom].forEach((g) => { if (g && CATEGORY_KEY_MAP[g]) keys.add(CATEGORY_KEY_MAP[g]); });
                const names = keys.size > 1 ? [...keys].map((k) => CATEGORY_DISPLAY_NAMES[k]) : ALL_MEASUREMENT_CATEGORIES;
                const name = names.includes(editGroup) ? editGroup : names[1] || names[0];
                const key = getCategoryKeyFromDisplayName(name);
                const set = (patch) => updateItem(item._id, patch);
                const close = () => setEditId(null);
                return (
                    <div className="of-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
                        <div className="of-drawer" role="dialog" aria-modal="true" aria-label={`Edit ${item.product_name}`}>
                            <div className="of-drawer-head">
                                <div><h2>{item.product_name}</h2>{!isStockOrder && <small>{rupees(item.price)} each</small>}</div>
                                <button type="button" className="of-btn is-primary" onClick={close}>Done</button>
                            </div>
                            <div className="of-drawer-body">
                                {isDesignLine(item) && designsLoaded && !(accessory && design) && <DesignLineEditor design={design} item={item} onChange={(patch) => onDesignLineChange(item, patch)} hideColour />}
                                {accessory ? design && (
                                    <div className="of-grid of-stack">
                                        <Field label="Colour">
                                            <SearchableSelect options={designColourOptions(design, colors)} value={item.design_colour || ""} onChange={(n) => { if (n) onDesignLineChange(item, { design_colour: n }); }} placeholder="Choose colour" />
                                        </Field>
                                        {lineStyles.length > 0 && (
                                            <Field label="Style">
                                                <SearchableSelect options={lineStyles} value={styleOf(item)} placeholder="Choose style"
                                                    onChange={(v) => { const s = lineStyles.find((x) => x.value === v); if (s) onDesignLineChange(item, { fabric: s.fabric, top: s.top }); }} />
                                            </Field>
                                        )}
                                    </div>
                                ) : (
                                <div className="of-grid">
                                    <Field label="Top"><SearchableSelect options={toOptions(opts.tops)} value={item.top || ""} onChange={(v) => set({ top: v })} placeholder="Choose top" /></Field>
                                    <Field label="Top colour">
                                        {/* A design's top colour is its colour: the name, the other colours and the price follow it. */}
                                        {design
                                            ? <SearchableSelect options={designColourOptions(design, colors)} value={item.design_colour || item.top_color?.name || ""} onChange={(n) => { if (n) onDesignLineChange(item, { design_colour: n }); }} placeholder="Choose colour" />
                                            : <SearchableSelect options={toColorOptions(colors)} value={item.top_color?.name || ""} onChange={(n) => set({ top_color: colourNamed(n) })} placeholder="Choose colour" disabled={!item.top} />}
                                    </Field>
                                    <Field label="Bottom"><SearchableSelect options={toOptions(opts.bottoms)} value={item.bottom || ""} onChange={(v) => set({ bottom: v })} placeholder="Choose bottom" /></Field>
                                    <Field label="Bottom colour"><SearchableSelect options={toColorOptions(colors)} value={item.bottom_color?.name || ""} onChange={(n) => set({ bottom_color: colourNamed(n) })} placeholder="Choose colour" disabled={!item.bottom} /></Field>
                                    {item.includes_dupatta && (
                                        <Field label="Dupatta colour"><SearchableSelect options={toDupattaColorOptions(dupattaColors)} value={item.dupatta_color || ""} onChange={(v) => set({ dupatta_color: v })} placeholder="Choose colour" /></Field>
                                    )}
                                </div>
                                )}

                                {!(accessory && opts.sizes.length <= 1) && <><h3>Size</h3>
                                <SizeChips sizes={kids ? KIDS_SIZE_OPTIONS : opts.sizes} value={item.size} onPick={(v) => selectSizeForItem(item, v)} customLabel={CUSTOM_SIZE} onCustom={accessory ? null : () => selectCustomSizeForItem(item)} /></>}

                                {!accessory && <><h3>Extras</h3>
                                <ExtrasPicker all={extrasFor(products.find((p) => p.id === item.product_id), design, design ? choiceOfLine(item) : {})} value={item.extras || []} onChange={(extras) => set(design ? { extras, design_extra: "" } : { extras })}
                                    needed={design ? extraStillNeeded(design, choiceOfLine(item), item.extras) : ""} colours={colors} defaultColour={item.top_color?.name ? item.top_color : item.bottom_color} /></>}

                                <h3>Customisation</h3>
                                <ExtraWork rows={item.additionals || []} onChange={(rows) => set({ additionals: rows })} addLabel="Add customisation" noPrice={isStockOrder} />

                                {!accessory && <><h3>Measurements (inches)</h3>
                                <MeasureTabs names={names} isActive={(n) => n === name} onPick={setEditGroup} />
                                <MeasureGrid fields={(kids ? KIDS_MEASUREMENT_FIELDS : measurementFields)[key] || []} chart={b2bSizeChart(item.size, kids) || {}} values={item.measurements?.[key]}
                                    onChange={(field, v) => set({ measurements: { ...(item.measurements || {}), [key]: { ...(item.measurements?.[key] || {}), [field]: v } } })} /></>}

                                <h3>Quantity and delivery</h3>
                                <div className="of-grid">
                                    <Field label="Quantity">
                                        <Qty value={item.quantity || 1} onMinus={() => set({ quantity: Math.max(1, (item.quantity || 1) - 1) })} onPlus={() => set({ quantity: (item.quantity || 1) + 1 })} />
                                    </Field>
                                    <Field label="Delivery date" required>
                                        <input type="date" className="of-input" aria-label="Delivery date" value={item.delivery_date || ""} min={dateIn(0)} onChange={(e) => set({ delivery_date: e.target.value })} />
                                    </Field>
                                    <Field label="Notes" wide>
                                        <textarea className="of-input" rows={2} aria-label="Notes" placeholder="Notes for this product" value={item.notes || ""} onChange={(e) => set({ notes: e.target.value })} />
                                    </Field>
                                </div>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {showUrgentModal && (
                <div className="of-veil is-centre">
                    <div className="of-ask" role="dialog" aria-modal="true" aria-label="Urgent order">
                        <h2>Urgent order</h2>
                        <p>Why is it urgent?</p>
                        <div className="of-ask-btns">
                            {["Client Escalation", "VIP Order", "Celebrity Order", "Others"].map((r) => (
                                <button key={r} type="button" className="of-btn" aria-pressed={urgentReason === r} onClick={() => { setUrgentReason(r); if (r !== "Others") setOtherUrgentReason(""); }}>{r === "Others" ? "Other reason" : r}</button>
                            ))}
                            {urgentReason === "Others" && (
                                <textarea className="of-input" rows={2} aria-label="Other reason" placeholder="Write the reason" value={otherUrgentReason} onChange={(e) => setOtherUrgentReason(e.target.value)} />
                            )}
                        </div>
                        <div className="of-ask-btns">
                            <button type="button" className="of-btn is-primary" onClick={confirmUrgent}>Mark as Urgent</button>
                            <button type="button" className="of-btn" onClick={() => { setShowUrgentModal(false); setOrderFlag("Normal"); setUrgentReason(""); setOtherUrgentReason(""); }}>Cancel</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
