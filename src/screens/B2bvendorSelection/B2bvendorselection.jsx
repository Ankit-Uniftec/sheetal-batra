import React, { useEffect, useState, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { isEditingB2bOrder, isB2bGifting, PARTNER_GIFTING_TYPE, PARTNER_GIFTING_PURPOSES } from "../../utils/b2bStockOrder";
import { cleanMerchandiserName } from "../../utils/merchandiserName";
import { Section, Field, Seg, Fact } from "../OrderForm/OrderFormUi";
import { SearchableSelect } from "../OrderForm/OrderSelect";
import { B2bTop, rupees, useLeaveB2b } from "../B2b/B2bFormBits";
import useOrderStep from "../../hooks/useOrderStep";

const SESSION_KEY = "b2bVendorData";

export default function B2bVendorSelection() {
    const navigate = useNavigate();
    const orderStep = useOrderStep("b2b", 1);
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
        label: v.store_brand_name || v.vendor_code || "Partner",
        value: v.id,
        note: [v.location, v.vendor_code, v.is_active === false && "Inactive"].filter(Boolean).join(" · "),
        search: [v.location, v.vendor_code, v.legal_name].filter(Boolean).join(" "),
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
            orderStep.finish();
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
        orderStep.finish();
        navigate("/b2b-product-form");
    };

    const askLeave = useLeaveB2b(showPopup);
    const isExecutive = userRole?.toLowerCase() === "executive";
    const missing = isGifting
        ? [
            !merchandiser && "merchandiser", !recipientName.trim() && "recipient's name", !recipientContact.trim() && "recipient's phone",
            !(purpose === "Other" ? purposeOther.trim() : purpose) && "purpose",
        ].filter(Boolean)
        : [!poNumber.trim() && "PO number", !merchandiser && "merchandiser", !orderType && "order type"].filter(Boolean);

    const merchandiserField = (
        <Field label="Merchandiser" required>
            <SearchableSelect options={merchandisers} value={merchandiser} onChange={setMerchandiser} placeholder="Choose merchandiser" />
        </Field>
    );
    const remarksField = (
        <Field label="Remarks" wide>
            <textarea className="of-input" rows={2} aria-label="Remarks" placeholder="Special instructions or notes for this order" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
        </Field>
    );

    return (
        <div className="of of-b2b">
            {PopupComponent}
            <B2bTop title={editingOrder ? "Edit Order" : isGifting ? "Partner Gift" : "New B2B Order"} step={0} onBack={askLeave} onLogo={askLeave} />

            <div className="of-body">
                <div className="of-head">
                    {isGifting && (
                        <div className="of-note"><span><b>A gift to a partner.</b> Products keep their prices for the record, but the order total is ₹0: no charge and no partner credit used.</span></div>
                    )}
                </div>
                <main className="of-main">
                    <Section title="Partner">
                        <SearchableSelect
                            options={vendorOptions} value={selectedVendorId} onChange={setSelectedVendorId} disabled={vendorsLoading}
                            placeholder={vendorsLoading ? "Loading partners" : "Search a partner by name, city or code"} className="of-product-search" />
                        {selectedVendor && (
                            <dl className="of-facts of-partner-facts">
                                <Fact label="Partner code">{selectedVendor.vendor_code}</Fact>
                                <Fact label="Location">{selectedVendor.location}</Fact>
                                <Fact label="Legal name">{selectedVendor.legal_name}</Fact>
                                <Fact label="GST number">{selectedVendor.gst_number}</Fact>
                                <Fact label="Payment terms">{selectedVendor.payment_terms}</Fact>
                                <Fact label="Contact">{primaryContact?.contact_name}</Fact>
                                <Fact label="Phone">{primaryContact?.contact_phone}</Fact>
                                <Fact label="Email">{primaryContact?.contact_email}</Fact>
                                {!primaryContact && <Fact label="Contact">Not added yet</Fact>}
                            </dl>
                        )}
                    </Section>

                    {selectedVendor && isGifting && (
                        <Section title="Gift details">
                            <div className="of-grid">
                                <Field label="Recipient's name" required>
                                    <input type="text" className="of-input" aria-label="Recipient's name" placeholder="Who receives the gift" value={recipientName} onChange={(e) => setRecipientName(e.target.value)} />
                                </Field>
                                <Field label="Recipient's phone" required>
                                    <input type="tel" className="of-input" aria-label="Recipient's phone" placeholder="Phone number" value={recipientContact} onChange={(e) => setRecipientContact(e.target.value)} />
                                </Field>
                                <Field label="Recipient's email">
                                    <input type="email" className="of-input" aria-label="Recipient's email" placeholder="Optional" value={recipientEmail} onChange={(e) => setRecipientEmail(e.target.value)} />
                                </Field>
                                <Field label="Our point of contact">
                                    <input type="text" className="of-input" aria-label="Our point of contact" placeholder="Optional" value={pocName} onChange={(e) => setPocName(e.target.value)} />
                                </Field>
                                <Field label="Purpose" required>
                                    <SearchableSelect options={PARTNER_GIFTING_PURPOSES} value={purpose} onChange={setPurpose} placeholder="Choose the purpose" />
                                </Field>
                                {purpose === "Other" && (
                                    <Field label="Which purpose" required>
                                        <input type="text" className="of-input" aria-label="Which purpose" placeholder="Describe the purpose" value={purposeOther} onChange={(e) => setPurposeOther(e.target.value)} />
                                    </Field>
                                )}
                                {merchandiserField}
                                {remarksField}
                            </div>
                        </Section>
                    )}

                    {selectedVendor && !isGifting && (
                        <Section title="Order">
                            <div className="of-grid">
                                <Field label="Order type" required wide>
                                    <Seg label="Order type" value={orderType} onChange={setOrderType}
                                        options={["Buyout", "Consignment", "Client Order"].map((t) => ({ value: t, label: t }))} />
                                </Field>
                                <Field label="PO number" required>
                                    <input type="text" className="of-input" aria-label="PO number" placeholder="Purchase order number" value={poNumber} onChange={(e) => { if (!editingOrder) setPoNumber(e.target.value); }} disabled={editingOrder} />
                                    {editingOrder && <small>Fixed for this order. For a different PO, place a new order.</small>}
                                </Field>
                                {merchandiserField}
                                <Field label="Markdown (%)">
                                    <input type="number" className="of-input" aria-label="Markdown percent" inputMode="decimal" placeholder="0" min={0} max={100} value={discountPercent || ""} disabled={isExecutive}
                                        onChange={(e) => setDiscountPercent(Math.min(100, Math.max(0, Number(e.target.value) || 0)))} />
                                    {isExecutive && <small>Only merchandisers can change the markdown.</small>}
                                </Field>
                                <Field label="Collector code">
                                    <div className="of-code">
                                        <input type="text" className="of-input" aria-label="Collector code" placeholder="Optional" value={collectorCode} onChange={(e) => setCollectorCode(e.target.value.toUpperCase())} disabled={collectorApplied} />
                                        {collectorApplied
                                            ? <button type="button" className="of-btn" onClick={handleRemoveCollectorCode}>Remove</button>
                                            : <button type="button" className="of-btn is-strong" onClick={handleApplyCollectorCode} disabled={!collectorCode.trim()}>Apply</button>}
                                    </div>
                                    {collectorApplied && <small>{collectorDiscount}% off, after the markdown.</small>}
                                </Field>
                                {remarksField}
                            </div>
                        </Section>
                    )}
                </main>

                <aside className="of-side">
                    <section className="of-card">
                        <div className="of-card-head"><div><h2>Partner credit</h2></div></div>
                        {!selectedVendor ? <p className="of-muted">Choose a partner to see the credit and continue.</p> : (
                            <>
                                <dl className="of-totals">
                                    <div><dt>Limit</dt><dd>{rupees(selectedVendor.credit_limit)}</dd></div>
                                    <div><dt>Used</dt><dd>{rupees(selectedVendor.current_credit_used)}</dd></div>
                                    <div className="is-total"><dt>Available</dt><dd>{rupees(availableCredit)}</dd></div>
                                </dl>
                                {!isGifting && availableCredit <= 0 && (
                                    <div className="of-note" role="status"><span><b>No credit left.</b> This order goes over the partner's limit.</span></div>
                                )}
                            </>
                        )}
                    </section>
                    {selectedVendor && (
                        <div className="of-actions">
                            {missing.length > 0 && <p className="of-missing" role="status">Still needed: {missing.join(", ")}</p>}
                            <button type="button" className="of-btn is-primary" onClick={handleContinue}>Continue to Products</button>
                        </div>
                    )}
                </aside>
            </div>
        </div>
    );
}
