import React, { useEffect, useState, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import "../Screen4.css";
import "./B2bVendorSelection.css";
import Logo from "../../images/logo.png";
import formatIndianNumber from "../../utils/formatIndianNumber";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { isEditingB2bOrder, isB2bGifting, PARTNER_GIFTING_TYPE, PARTNER_GIFTING_PURPOSES } from "../../utils/b2bStockOrder";
import { cleanMerchandiserName } from "../../utils/merchandiserName";

const SESSION_KEY = "b2bVendorData";

function SearchableSelect({ options, value, onChange, placeholder = "Select\u2026", disabled = false, className = "" }) {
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
                {current && <button className="ss-clear" title="Clear" onClick={clear}>{"\u00D7"}</button>}
            </div>
            {open && (
                <div className="ss-menu" role="listbox">
                    {filtered.length === 0 ? <div className="ss-empty">No matches</div> : (
                        <ul ref={listRef} className="ss-list">
                            {filtered.map((opt, idx) => (
                                <li key={String(opt.value)} data-idx={idx} className={`ss-option ${String(opt.value) === String(value) ? "is-selected" : ""} ${idx === focusIdx ? "is-focused" : ""}`} onMouseEnter={() => setFocusIdx(idx)} onMouseDown={(e) => e.preventDefault()} onClick={() => handleSelect(opt)} role="option" aria-selected={String(opt.value) === String(value)}>
                                    {opt.label}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </div>
    );
}

export default function B2bVendorSelection() {
    const navigate = useNavigate();
    const { showPopup, PopupComponent } = usePopup();

    const [vendors, setVendors] = useState([]);
    const [vendorsLoading, setVendorsLoading] = useState(true);
    const [selectedVendorId, setSelectedVendorId] = useState("");
    const [selectedVendor, setSelectedVendor] = useState(null);
    const [vendorContacts, setVendorContacts] = useState([]);
    const [userRole, setUserRole] = useState(null);

    const [poNumber, setPoNumber] = useState("");
    // Editing an existing order: its PO number is fixed. A different PO is a
    // different order and must be created as a new order.
    const [editingOrder] = useState(() => isEditingB2bOrder());
    // An order being edited keeps its partner, even one made inactive since.
    // Read before the first save below overwrites it.
    const [ownId] = useState(() => {
        if (!editingOrder) return "";
        try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || "{}").selectedVendorId || ""; } catch { return ""; }
    });
    const [merchandiser, setMerchandiser] = useState("");
    const [orderType, setOrderType] = useState("");
    const [discountPercent, setDiscountPercent] = useState(0);
    const [collectorDiscount, setCollectorDiscount] = useState(0);
    const [collectorCode, setCollectorCode] = useState("");
    const [collectorApplied, setCollectorApplied] = useState(false);
    const [remarks, setRemarks] = useState("");

    // B2B Partner Gifting (Release 24): a gift to the selected partner. No PO,
    // order type, markdown or collector code — the order total is ₹0 — but who
    // receives it and why are required. See utils/b2bStockOrder.js.
    const [isGifting] = useState(() => isB2bGifting());
    const [recipientName, setRecipientName] = useState("");
    const [recipientContact, setRecipientContact] = useState("");
    const [recipientEmail, setRecipientEmail] = useState("");
    const [pocName, setPocName] = useState("");
    const [purpose, setPurpose] = useState("");
    const [purposeOther, setPurposeOther] = useState("");

    const [merchandisers, setMerchandisers] = useState([]);
    // The partner whose markdown was already agreed (an edit, or Back from a later step).
    const agreedFor = useRef(null);

    // Fetch user role
    useEffect(() => {
        const fetchRole = async () => {
            // ✅ Only allow B2B roles. A failed role read is "couldn't check",
            // not "denied" — see utils/b2bRoleGuard.js.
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

            setUserRole(gate.role);
        };
        fetchRole();
    }, [navigate]);

    // Restore from session
    useEffect(() => {
        const saved = sessionStorage.getItem(SESSION_KEY);
        if (saved) {
            try {
                const data = JSON.parse(saved);
                if (data.selectedVendorId) setSelectedVendorId(data.selectedVendorId);
                if (data.poNumber) setPoNumber(data.poNumber);
                if (data.merchandiser) setMerchandiser(cleanMerchandiserName(data.merchandiser));
                if (data.orderType) setOrderType(data.orderType);
                if (data.discountPercent !== undefined) {
                    setDiscountPercent(data.discountPercent);
                    if (data.selectedVendorId) agreedFor.current = data.selectedVendorId;
                }
                if (data.collectorDiscount !== undefined) setCollectorDiscount(data.collectorDiscount);
                if (data.collectorCode) setCollectorCode(data.collectorCode);
                if (data.collectorApplied) setCollectorApplied(data.collectorApplied);
                if (data.remarks) setRemarks(data.remarks);
                if (data.recipientName) setRecipientName(data.recipientName);
                if (data.recipientContact) setRecipientContact(data.recipientContact);
                if (data.recipientEmail) setRecipientEmail(data.recipientEmail);
                if (data.pocName) setPocName(data.pocName);
                if (data.purpose) setPurpose(data.purpose);
                if (data.purposeOther) setPurposeOther(data.purposeOther);
            } catch (e) {
                console.error("Error restoring vendor data:", e);
            }
        }
    }, []);

    // Fetch merchandisers from salesperson table
    useEffect(() => {
        const fetchMerchandisers = async () => {
            const { data } = await supabase.from("salesperson").select("saleperson, role");
            if (data) {
                const list = data.filter(s => s.role === "merchandiser").map(s => ({ label: cleanMerchandiserName(s.saleperson), value: cleanMerchandiserName(s.saleperson) }));
                setMerchandisers(list);
            }
        };
        fetchMerchandisers();
    }, []);

    // Save to session
    useEffect(() => {
        const data = { selectedVendorId, selectedVendor, vendorContacts, poNumber, merchandiser, orderType, discountPercent, collectorDiscount, collectorCode, collectorApplied, remarks, recipientName, recipientContact, recipientEmail, pocName, purpose, purposeOther };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
    }, [selectedVendorId, selectedVendor, vendorContacts, poNumber, merchandiser, orderType, discountPercent, collectorDiscount, collectorCode, collectorApplied, remarks, recipientName, recipientContact, recipientEmail, pocName, purpose, purposeOther]);

    // Fetch vendors
    useEffect(() => {
        const fetchVendors = async () => {
            setVendorsLoading(true);
            try {
                const query = supabase
                    .from("vendors")
                    .select(`*, vendor_contacts (*), size_charts:size_chart_id ( chart )`);
                const { data, error } = await (ownId ? query.or(`is_active.eq.true,id.eq.${ownId}`) : query.eq("is_active", true))
                    .order("store_brand_name", { ascending: true });
                if (error) throw error;
                setVendors(data || []);
            } catch (err) {
                console.error("Error fetching vendors:", err);
                showPopup({ title: "Error", message: "Failed to load vendors: " + err.message, type: "error" });
            } finally {
                setVendorsLoading(false);
            }
        };
        fetchVendors();
    }, []);

    // Vendor change - includes default orderType/markdown from vendor
    useEffect(() => {
        if (!selectedVendorId) { setSelectedVendor(null); setVendorContacts([]); return; }
        const vendor = vendors.find((v) => v.id === selectedVendorId);
        if (vendor) {
            setSelectedVendor(vendor);
            setVendorContacts(vendor.vendor_contacts || []);
            if (!orderType) setOrderType(vendor.default_order_type || "Buyout");
            // The partner's usual markdown is for a partner just chosen. It must not
            // replace the markdown already agreed on this order.
            if (agreedFor.current !== vendor.id) {
                agreedFor.current = null;
                setDiscountPercent(vendor.default_markdown_percent || 0);
            }
        }
    }, [selectedVendorId, vendors]);

    const vendorOptions = useMemo(() => vendors.map((v) => ({
        label: `${v.store_brand_name}${v.location ? ` - ${v.location}` : ""} (${v.vendor_code})`,
        value: v.id,
    })), [vendors]);

    const availableCredit = useMemo(() =>
        selectedVendor ? (selectedVendor.credit_limit || 0) - (selectedVendor.current_credit_used || 0) : 0,
        [selectedVendor]);

    const primaryContact = useMemo(() =>
        vendorContacts.find((c) => c.is_primary) || vendorContacts[0] || null,
        [vendorContacts]);

    const handleApplyCollectorCode = async () => {
        const code = collectorCode.trim().toUpperCase();
        if (!code) {
            showPopup({ title: "Invalid Code", message: "Please enter a valid collector code.", type: "warning" });
            return;
        }
        try {
            const { data, error } = await supabase
                .from("discount")
                .select("code, percent")
                .ilike("code", code)
                .limit(1)
                .maybeSingle();
            if (error || !data) {
                showPopup({ title: "Invalid Code", message: "Invalid or expired discount code.", type: "error" });
                return;
            }
            const pct = Number(data.percent) || 0;
            setCollectorDiscount(pct);
            setCollectorCode(data.code.toUpperCase());
            setCollectorApplied(true);
            showPopup({ title: "Discount Applied! ✅", message: `Collector code "${data.code.toUpperCase()}" — ${pct}% discount applied!`, type: "success" });
        } catch (err) {
            console.error("Collector code error:", err);
            showPopup({ title: "Error", message: "Failed to apply collector code.", type: "error" });
        }
    };

    const handleRemoveCollectorCode = () => {
        setCollectorDiscount(0);
        setCollectorCode("");
        setCollectorApplied(false);
    };

    const handleContinue = () => {
        if (isGifting) {
            if (!selectedVendor) { showPopup({ title: "Partner Required", message: "Please select the partner this gift is for.", type: "warning" }); return; }
            if (!merchandiser) { showPopup({ title: "Merchandiser Required", message: "Please select a merchandiser for this order.", type: "warning" }); return; }
            if (!recipientName.trim()) { showPopup({ title: "Recipient Required", message: "Please enter who receives the gift.", type: "warning" }); return; }
            if (!/^\+?\d[\d\s-]{7,}$/.test(recipientContact.trim())) { showPopup({ title: "Contact Required", message: "Please enter the recipient's phone number.", type: "warning" }); return; }
            const finalPurpose = purpose === "Other" ? purposeOther.trim() : purpose;
            if (!finalPurpose) { showPopup({ title: "Purpose Required", message: "Please choose the purpose of the gift.", type: "warning" }); return; }
            const giftData = {
                selectedVendorId, vendor: selectedVendor, vendorContacts, primaryContact,
                poNumber: "", merchandiser, orderType: PARTNER_GIFTING_TYPE,
                discountPercent: 0, collectorDiscount: 0, collectorCode: "", collectorApplied: false,
                remarks, availableCredit,
                isGifting: true,
                recipientName: recipientName.trim(), recipientContact: recipientContact.trim(),
                recipientEmail: recipientEmail.trim(), pocName: pocName.trim(),
                purpose, purposeOther: purposeOther.trim(), finalPurpose,
            };
            sessionStorage.setItem(SESSION_KEY, JSON.stringify(giftData));
            navigate("/b2b-product-form");
            return;
        }
        if (!selectedVendor) { showPopup({ title: "Vendor Required", message: "Please select a vendor to continue.", type: "warning" }); return; }
        if (!poNumber.trim()) { showPopup({ title: "PO Number Required", message: "Please enter the Purchase Order (PO) number.", type: "warning" }); return; }
        if (!merchandiser) { showPopup({ title: "Merchandiser Required", message: "Please select a merchandiser for this order.", type: "warning" }); return; }
        if (!orderType) { showPopup({ title: "Order Type Required", message: "Please select an order type (Buyout/Consignment).", type: "warning" }); return; }

        const b2bData = {
            selectedVendorId, vendor: selectedVendor, vendorContacts, primaryContact,
            poNumber: poNumber.trim(), merchandiser, orderType, discountPercent, collectorDiscount, collectorCode, collectorApplied, remarks, availableCredit,
        };
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(b2bData));
        navigate("/b2b-product-form");
    };

    const handleBack = () => {
        const r = userRole?.toLowerCase() || "";
        const dash = r.includes("merchandiser") ? "/b2b-merchandiser-dashboard" : r.includes("production") ? "/b2b-production-dashboard" : "/b2b-executive-dashboard";
        navigate(dash);
    };

    return (
        <div className="screen4-bg b2b-vs-page">
            {PopupComponent}

            <header className="pf-header">
                <img src={Logo} alt="logo" className="pf-header-logo" onClick={handleBack} />
                <h1 className="pf-header-title">{isGifting ? "B2B Partner Gifting" : "B2B Vendor Selection"}</h1>
                <div></div>
            </header>

            <div className="screen4-card">
                <div className="screen4-layout">
                    <div className="screen4-form">

                        <h4 className="product-title">{isGifting ? "Select Partner" : "Select Vendor"}</h4>

                        <div className="row">
                            <div className="flex items-center gap-2 pt-2 min-h-10 flex-1" style={{ borderBottom: "2px solid #D5B85A", margin: 0 }}>
                                <SearchableSelect
                                    options={vendorOptions}
                                    value={selectedVendorId}
                                    onChange={setSelectedVendorId}
                                    placeholder={vendorsLoading ? "Loading vendors..." : "Search vendor by name, location or code..."}
                                    disabled={vendorsLoading}
                                    className="product-select"
                                />
                            </div>
                        </div>

                        {/* Vendor Info Card */}
                        {selectedVendor && (
                            <div className="vs-vendor-card">
                                <div className="vs-vendor-top">
                                    <div className="vs-avatar">{selectedVendor.store_brand_name?.charAt(0) || "V"}</div>
                                    <div>
                                        <h3 className="vs-name">{selectedVendor.store_brand_name}</h3>
                                        <span className="vs-code">{selectedVendor.vendor_code}</span>
                                        {selectedVendor.location && <span className="vs-loc">{"\uD83D\uDCCD"} {selectedVendor.location}</span>}
                                    </div>
                                </div>

                                <div className="vs-grid">
                                    <div className="vs-col">
                                        <h5>Legal Information</h5>
                                        <div className="vs-row"><span>Legal Name</span><span>{selectedVendor.legal_name || "N/A"}</span></div>
                                        <div className="vs-row"><span>GST Number</span><span>{selectedVendor.gst_number || "N/A"}</span></div>
                                        <div className="vs-row"><span>Payment Terms</span><span>{selectedVendor.payment_terms || "N/A"}</span></div>
                                    </div>
                                    <div className="vs-col">
                                        <h5>Primary Contact</h5>
                                        {primaryContact ? (
                                            <>
                                                <div className="vs-row"><span>Name</span><span>{primaryContact.contact_name || "N/A"}</span></div>
                                                <div className="vs-row"><span>Email</span><span>{primaryContact.contact_email || "N/A"}</span></div>
                                                <div className="vs-row"><span>Phone</span><span>{primaryContact.contact_phone || "N/A"}</span></div>
                                            </>
                                        ) : <p style={{ color: "#aaa", fontStyle: "italic", fontSize: 13 }}>No contact info</p>}
                                    </div>
                                    <div className="vs-col vs-credit-box">
                                        <h5>Credit Information</h5>
                                        <div className="vs-credits">
                                            <div className="vs-credit-item"><span className="vs-credit-val">{"\u20B9"}{formatIndianNumber(selectedVendor.credit_limit || 0)}</span><span className="vs-credit-lbl">Limit</span></div>
                                            <div className="vs-credit-item"><span className="vs-credit-val">{"\u20B9"}{formatIndianNumber(selectedVendor.current_credit_used || 0)}</span><span className="vs-credit-lbl">Used</span></div>
                                            <div className="vs-credit-item"><span className={`vs-credit-val ${availableCredit <= 0 ? "negative" : "positive"}`}>{"\u20B9"}{formatIndianNumber(availableCredit)}</span><span className="vs-credit-lbl">Available</span></div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Gifting Details — replaces the commercial order details */}
                        {selectedVendor && isGifting && (
                            <>
                                <h4 className="product-title" style={{ marginTop: 30 }}>Gifting Details</h4>
                                <div className="row">
                                    <div className="field"><label>Recipient Name *</label><input type="text" className="input-line" placeholder="Who receives the gift" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} /></div>
                                    <div className="field"><label>Recipient Contact *</label><input type="tel" className="input-line" placeholder="Phone number" value={recipientContact} onChange={(e) => setRecipientContact(e.target.value)} /></div>
                                </div>
                                <div className="row">
                                    <div className="field"><label>Recipient Email</label><input type="email" className="input-line" placeholder="Optional" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} /></div>
                                    <div className="field"><label>POC Name</label><input type="text" className="input-line" placeholder="Our point of contact (optional)" value={pocName} onChange={(e) => setPocName(e.target.value)} /></div>
                                </div>
                                <div className="row">
                                    <div className="field"><label>Purpose *</label><SearchableSelect options={PARTNER_GIFTING_PURPOSES} value={purpose} onChange={setPurpose} placeholder="Select purpose" /></div>
                                    {purpose === "Other" ? (
                                        <div className="field"><label>Purpose (Other) *</label><input type="text" className="input-line" placeholder="Describe the purpose" value={purposeOther} onChange={(e) => setPurposeOther(e.target.value)} /></div>
                                    ) : (
                                        <div className="field"><label>Merchandiser *</label><SearchableSelect options={merchandisers} value={merchandiser} onChange={setMerchandiser} placeholder="Select Merchandiser" /></div>
                                    )}
                                </div>
                                {purpose === "Other" && (
                                    <div className="row">
                                        <div className="field"><label>Merchandiser *</label><SearchableSelect options={merchandisers} value={merchandiser} onChange={setMerchandiser} placeholder="Select Merchandiser" /></div>
                                    </div>
                                )}
                                <div className="row">
                                    <div className="field"><label>Remarks (Optional)</label><input type="text" className="input-line" placeholder="Any special instructions or notes..." value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
                                </div>
                                <p style={{ fontSize: 13, color: "#6b5842", margin: "8px 0 0" }}>
                                    {"\uD83C\uDF81"} A gift: products keep their prices for the record, but the order total is ₹0 — no charge and no partner credit used.
                                </p>
                                <div className="footer-btns">
                                    <button className="draftBtn" onClick={handleBack}> Cancel</button>
                                    <button className="continueBtn" onClick={handleContinue}>Continue to Products</button>
                                </div>
                            </>
                        )}

                        {/* Order Details */}
                        {selectedVendor && !isGifting && (
                            <>
                                <h4 className="product-title" style={{ marginTop: 30 }}>Order Details</h4>

                                <div className="row">
                                    <div className="field"><label>PO Number *</label><input type="text" className="input-line" placeholder="Enter Purchase Order Number" value={poNumber} onChange={(e) => { if (!editingOrder) setPoNumber(e.target.value); }} readOnly={editingOrder} disabled={editingOrder} title={editingOrder ? "The PO number can't be changed on an existing order" : undefined} />
                                        {editingOrder && <small style={{ color: "#8a6d3b", fontSize: 12 }}>The PO number can't be changed while editing. For a different PO, create a new order.</small>}</div>
                                    <div className="field"><label>Merchandiser *</label><SearchableSelect options={merchandisers} value={merchandiser} onChange={setMerchandiser} placeholder="Select Merchandiser" /></div>
                                </div>

                                <div className="row">
                                    <div className="field">
                                        <label>Order Type *</label>
                                        <div className="vs-type-btns">
                                            <button className={`vs-type-btn ${orderType === "Buyout" ? "active" : ""}`} onClick={() => setOrderType("Buyout")}>Buyout</button>
                                            <button className={`vs-type-btn ${orderType === "Consignment" ? "active" : ""}`} onClick={() => setOrderType("Consignment")}>Consignment</button>
                                            <button className={`vs-type-btn ${orderType === "Client Order" ? "active" : ""}`} onClick={() => setOrderType("Client Order")}>Client Order</button>
                                        </div>
                                    </div>
                                    <div className="field">
                                        <label>Markdown %</label>
                                        <input type="number" className="input-line" placeholder="0" min={0} max={100} value={discountPercent} onChange={(e) => setDiscountPercent(Number(e.target.value) || 0)} disabled={userRole?.toLowerCase() === "executive"} style={userRole?.toLowerCase() === "executive" ? { background: "#f0f0f0", cursor: "not-allowed" } : {}} />
                                        {userRole?.toLowerCase() === "executive" && <span style={{ fontSize: 11, color: "#999", marginTop: 4 }}>Only merchandisers can edit markdown</span>}
                                    </div>
                                </div>

                                <div className="row">
                                    <div className="field">
                                        <label>Collector Code</label>
                                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                            <input
                                                type="text"
                                                className="input-line"
                                                placeholder="Enter collector code"
                                                value={collectorCode}
                                                onChange={(e) => setCollectorCode(e.target.value.toUpperCase())}
                                                disabled={collectorApplied}
                                                style={collectorApplied ? { background: "#f0f0f0", flex: 1 } : { flex: 1 }}
                                            />
                                            {!collectorApplied ? (
                                                <button onClick={handleApplyCollectorCode} style={{ background: "#d5b85a", border: "none", color: "white", borderRadius: 5, padding: "8px 16px", fontWeight: 600, cursor: "pointer", fontSize: 13, whiteSpace: "nowrap" }}>
                                                    Apply
                                                </button>
                                            ) : (
                                                <button onClick={handleRemoveCollectorCode} style={{ background: "#e53935", border: "none", color: "white", borderRadius: 5, padding: "8px 12px", cursor: "pointer", fontSize: 12, whiteSpace: "nowrap" }}>
                                                    ✕ Remove
                                                </button>
                                            )}
                                        </div>
                                        {collectorApplied && (
                                            <span style={{ fontSize: 12, color: "#2e7d32", marginTop: 4, display: "block" }}>
                                                ✅ {collectorCode} — {collectorDiscount}% discount applied
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="row">
                                    <div className="field"><label>Remarks (Optional)</label><input type="text" className="input-line" placeholder="Any special instructions or notes..." value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
                                </div>

                                {availableCredit <= 0 && (
                                    <div className="vs-warning"><span>{"\u26A0\uFE0F"}</span><div><strong>Credit Limit Exceeded</strong><p>This vendor has no available credit. Order will require approval.</p></div></div>
                                )}

                                <div className="footer-btns">
                                    <button className="draftBtn" onClick={handleBack}> Cancel</button>
                                    <button className="continueBtn" onClick={handleContinue}>Continue to Products</button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>

            <button className="back-btn" onClick={handleBack}>{"\u2190"}</button>
        </div>
    );
}