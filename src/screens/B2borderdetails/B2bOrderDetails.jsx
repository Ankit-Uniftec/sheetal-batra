import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { B2B_EDIT_KEY, isB2bStockOrder, B2B_STOCK_DELIVERY, isB2bGifting } from "../../utils/b2bStockOrder";
import { STOCK_HEAD_OPTIONS } from "../../utils/stockProductionHead";
import { CREDIT_COLUMNS, paidOn, creditCounted } from "../../utils/partnerCredit";
import { b2bPricing } from "../../utils/b2bPricing";
import { Section, Field, Fact, FlowItems } from "../OrderForm/OrderFormUi";
import { SearchableSelect } from "../OrderForm/OrderSelect";
import { ActionsTotal, B2bTop, B2bTotals, ForWhom, rupees, useLeaveB2b } from "../B2b/B2bFormBits";
import useOrderStep from "../../hooks/useOrderStep";
import { storeNameOf } from "../../utils/stores";

const VENDOR_SESSION_KEY = "b2bVendorData";
const PRODUCT_SESSION_KEY = "b2bProductFormData";
const DETAILS_SESSION_KEY = "b2bOrderDetailsData";

export default function B2bOrderDetails() {
    const navigate = useNavigate();
    const location = useLocation();
    const { showPopup, PopupComponent } = usePopup();

    // B2B STOCK ORDER: no vendor, no pricing. The vendor-data guards below must
    // not fire, and the delivery destination is the fixed internal one rather
    // than a vendor's shipping address. See src/utils/b2bStockOrder.js.
    const isStockOrder = isB2bStockOrder(location.state);
    const orderStep = useOrderStep("b2b", 3);
    // Partner Gifting: no charge and no partner credit (total is ₹0).
    const isGifting = isB2bGifting(location.state);

    const [vendorData, setVendorData] = useState(null);
    const [productData, setProductData] = useState(null);
    const [orderNotes, setOrderNotes] = useState("");
    const [savedAddress, setSavedAddress] = useState(null); // edits only: { text, partnerId }
    // Stock orders only: the Production Head this order is assigned to,
    // independent of channel. Blank = channel default (the B2B head). Picking
    // the Offline head ADDS it to their queue without removing it from here.
    // See utils/stockProductionHead.js.
    const [productionHead, setProductionHead] = useState("");
    const [loaded, setLoaded] = useState(false);

    // Load data from session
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

            // Load session data
            const vendorSaved = sessionStorage.getItem(VENDOR_SESSION_KEY);
            if (vendorSaved) {
                try { setVendorData(JSON.parse(vendorSaved)); } catch (e) { console.error("Error loading vendor data:", e); }
            }

            const productSaved = sessionStorage.getItem(PRODUCT_SESSION_KEY);
            if (productSaved) {
                try { setProductData(JSON.parse(productSaved)); } catch (e) { console.error("Error loading product data:", e); }
            }

            const detailsSaved = sessionStorage.getItem(DETAILS_SESSION_KEY);
            if (detailsSaved) {
                try {
                    const data = JSON.parse(detailsSaved);
                    if (data.orderNotes) setOrderNotes(data.orderNotes);
                    if (data.savedAddress) setSavedAddress(data.savedAddress);
                    if (data.productionHead) setProductionHead(data.productionHead);
                } catch (e) { console.error("Error loading details data:", e); }
            }

            setLoaded(true);

            // A stock order has no vendor step, so only the product data is
            // required; missing products sends it back to the product form
            // rather than to vendor selection it never visited.
            if (isStockOrder) {
                if (!productSaved) {
                    showPopup({ title: "Missing Data", message: "Please add products first.", type: "warning" });
                    setTimeout(() => navigate("/b2b-product-form"), 1500);
                }
            } else if (!vendorSaved || !productSaved) {
                showPopup({ title: "Missing Data", message: "Please complete previous steps first.", type: "warning" });
                setTimeout(() => navigate("/b2b-vendor-selection"), 1500);
            }
        };

        checkAuthAndLoad();
    }, [navigate]);

    // The partner's address; an edited order keeps the one saved on it.
    const vendor = vendorData?.vendor;
    const partnerAddress = vendor?.shipping_address || vendor?.location || "N/A";
    const keepsSaved = !!savedAddress?.text && savedAddress.partnerId === vendor?.id;
    const deliveryAddress = isStockOrder ? B2B_STOCK_DELIVERY.delivery_address : keepsSaved ? savedAddress.text : partnerAddress;

    // Save to session, but only after the saved details were read: saving the
    // empty first screen over them lost the delivery note on every edit.
    useEffect(() => {
        if (!loaded) return;
        sessionStorage.setItem(DETAILS_SESSION_KEY, JSON.stringify({ deliveryAddress, savedAddress, orderNotes, productionHead }));
    }, [loaded, deliveryAddress, savedAddress, orderNotes, productionHead]);

    // Editing an approved order: what it already counts in the partner's credit.
    const [savedOrder, setSavedOrder] = useState(null);
    useEffect(() => {
        const id = sessionStorage.getItem(B2B_EDIT_KEY);
        if (!id) return;
        supabase.from("orders").select(CREDIT_COLUMNS).eq("id", id).single().then(({ data }) => { if (data) setSavedOrder(data); });
    }, []);

    // Derived data
    const items = productData?.orderItems || [];
    const subtotal = productData?.subtotal || 0;
    const taxes = productData?.taxes || 0;
    const grandTotal = productData?.grandTotal || 0;
    const totalQuantity = productData?.totalQuantity || 0;

    const discountPercent = vendorData?.discountPercent || 0;
    const collectorDiscount = vendorData?.collectorDiscount || 0;
    // Collector code applies to the POST-markdown price, not MRP. See b2bPricing.js.
    const { finalTotal } =
        b2bPricing(grandTotal, discountPercent, collectorDiscount);

    const availableCredit = vendorData?.availableCredit || 0;
    const orderType = vendorData?.orderType || "Buyout";
    const alreadyCounted = savedOrder?.vendor_id === vendor?.id ? creditCounted(savedOrder) : 0;
    const projectedCredit = (vendor?.current_credit_used || 0) - alreadyCounted + (orderType === "Buyout" ? Math.max(0, finalTotal - paidOn(savedOrder)) : 0);
    const creditLimit = vendor?.credit_limit || 0;
    // Stock orders draw against no vendor credit at all. Without this guard the
    // check would compare against creditLimit 0 (no vendor row) and warn on any
    // non-zero total — it only stays quiet today because stock totals are zeroed.
    const exceedsCredit = !isStockOrder && !isGifting && orderType === "Buyout" && projectedCredit > creditLimit;

    const handleContinue = () => {
        const detailsData = { deliveryAddress, savedAddress, orderNotes, productionHead };
        sessionStorage.setItem(DETAILS_SESSION_KEY, JSON.stringify(detailsData));
        orderStep.finish();
        navigate("/b2b-review-order");
    };

    const handleBack = () => navigate("/b2b-product-form");

    const askLeave = useLeaveB2b(showPopup);
    const title = isStockOrder ? "Stock Order" : isGifting ? "Partner Gift" : "Order Details";

    // PopupComponent renders even while data is missing: the "Missing Data"
    // warning of the mount effect shows exactly then. A stock order has no
    // vendorData at all, so only its product data is required.
    if (!productData || (!isStockOrder && !vendorData)) {
        return <div className="of of-b2b">{PopupComponent}<p className="of-loading" role="status">Loading the order</p></div>;
    }

    return (
        <div className="of of-b2b">
            {PopupComponent}
            <B2bTop title={title} step={2} stock={isStockOrder} onBack={handleBack} onLogo={askLeave} />

            <div className="of-body">
                <div className="of-head"><ForWhom vendorData={vendorData} stock={isStockOrder} /></div>
                <main className="of-main">
                    <Section title="Delivery">
                        <dl className="of-facts">
                            <Fact label="Delivery address">{deliveryAddress === "N/A" ? "Not added for this partner" : deliveryAddress}</Fact>
                            <Fact label="Mode of delivery">{isStockOrder ? B2B_STOCK_DELIVERY.mode_of_delivery : (storeNameOf(productData.modeOfDelivery) || "B2B Store")}</Fact>
                        </dl>
                        {!isStockOrder && keepsSaved && partnerAddress !== "N/A" && partnerAddress !== savedAddress.text && (
                            <div className="of-note b2bf-address" role="status">
                                <span><b>The partner's address is different now:</b> {partnerAddress}</span>
                                <button type="button" className="of-btn" onClick={() => setSavedAddress(null)}>Use this address</button>
                            </div>
                        )}
                        <div className="of-grid of-after-facts">
                            {/* Stock orders only: a Production Head regardless of channel. Empty keeps it
                                with the B2B head only. See utils/stockProductionHead.js. */}
                            {isStockOrder && (
                                <Field label="Production head" wide>
                                    <SearchableSelect options={STOCK_HEAD_OPTIONS.map((h) => ({ value: h.designation, label: `${h.name} (${h.designation})` }))}
                                        value={productionHead} onChange={setProductionHead} placeholder="Default (by channel)" />
                                </Field>
                            )}
                            <Field label="Delivery notes" wide>
                                <textarea className="of-input" rows={2} aria-label="Delivery notes" placeholder="Special delivery instructions, if any" value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} />
                            </Field>
                        </div>
                    </Section>

                    {!isStockOrder && (
                        <Section title={isGifting ? "Gift" : "Order"}>
                            <dl className="of-facts">
                                <Fact label="Merchandiser">{vendorData.merchandiser}</Fact>
                                {isGifting ? (
                                    <>
                                        <Fact label="Recipient">{vendorData.recipientName}</Fact>
                                        <Fact label="Phone">{vendorData.recipientContact}</Fact>
                                        <Fact label="Purpose">{vendorData.finalPurpose}</Fact>
                                    </>
                                ) : (
                                    <>
                                        <Fact label="PO number">{vendorData.poNumber}</Fact>
                                        <Fact label="Order type">{orderType}</Fact>
                                        <Fact label="Markdown">{`${discountPercent}%`}</Fact>
                                    </>
                                )}
                            </dl>
                        </Section>
                    )}

                    <Section title={`Products (${items.length})`}>
                        <FlowItems items={items} showPrices={!isStockOrder} />
                    </Section>
                </main>

                <aside className="of-side">
                    <section className="of-card of-summary">
                        <div className="of-card-head"><div><h2>Order summary</h2></div></div>
                        <B2bTotals amounts={{ subtotal, taxes, grandTotal, pieces: totalQuantity }} vendorData={vendorData} stock={isStockOrder} gifting={isGifting} items={items} />
                        {!isStockOrder && !isGifting && orderType === "Buyout" && <p className="of-balance">Partner's available credit: <b>{rupees(availableCredit)}</b></p>}
                        {exceedsCredit && (
                            <div className="of-note" role="status"><span><b>Over the credit limit.</b> This order takes the partner past the limit.</span></div>
                        )}
                    </section>
                    <div className="of-actions">
                        <ActionsTotal grandTotal={grandTotal} vendorData={vendorData} stock={isStockOrder} gifting={isGifting} pieces={totalQuantity} items={items} />
                        <button type="button" className="of-btn is-primary" onClick={handleContinue}>Review Order</button>
                    </div>
                </aside>
            </div>
        </div>
    );
}
