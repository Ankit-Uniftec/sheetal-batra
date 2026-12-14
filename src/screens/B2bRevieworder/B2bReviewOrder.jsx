import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import "../Screen4.css";
import "./B2bReviewOrder.css";
import Logo from "../../images/logo.png";
import formatIndianNumber from "../../utils/formatIndianNumber";
import formatDate from "../../utils/formatDate";
import { usePopup } from "../../components/Popup";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { NOTIFICATION_TYPES, sendNotification } from "../../utils/notificationService";
import { isB2bStockOrder, clearB2bStockOrder, B2B_STOCK_DELIVERY, isB2bGifting, B2B_GIFTING_FLAG, PARTNER_GIFTING_TYPE, partnerGiftingNote } from "../../utils/b2bStockOrder";
import { isValidStockHeadDesignation } from "../../utils/stockProductionHead";
import { b2bPricing } from "../../utils/b2bPricing";
import { CREDIT_COLUMNS, creditCounted, updatePartnerCredit } from "../../utils/partnerCredit";
import { lineTotalOf, extrasQty } from "../../utils/orderLine";
import { cleanMerchandiserName } from "../../utils/merchandiserName";
import { fetchLinePieces } from "../../utils/breakdownChangeApi";
import { planPieceSync, planToRpcArgs } from "../../utils/orderPieceEdit";

const VENDOR_SESSION_KEY = "b2bVendorData";
const PRODUCT_SESSION_KEY = "b2bProductFormData";
const DETAILS_SESSION_KEY = "b2bOrderDetailsData";

function ColorDotDisplay({ colorObject }) {
    if (!colorObject) return null;
    let displayColorName = "";
    let displayColorHex = "#000000";
    if (typeof colorObject === "string") {
        // A bare name with no hex (dupatta_colors stores names only): show the
        // name, no swatch. Painting it grey invented a colour that isn't real.
        displayColorName = colorObject;
        displayColorHex = colorObject.startsWith("#") ? colorObject : "";
    } else if (typeof colorObject === "object" && colorObject !== null) {
        displayColorName = colorObject.name || "";
        displayColorHex = colorObject.hex || "";
    }
    return (
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            {displayColorHex && <div style={{ background: displayColorHex, height: "14px", width: "28px", borderRadius: "8px", border: "1px solid #ccc" }} />}
            <span>{displayColorName}</span>
        </div>
    );
}

export default function B2bReviewOrder() {
    const navigate = useNavigate();
    const location = useLocation();
    const { showPopup, PopupComponent } = usePopup();

    // B2B STOCK ORDER: internal inventory — no vendor, no customer, no pricing,
    // no approval counterparty. Gets the SB-B2BSTOCK-… order number (so the
    // barcode identifies the channel) and is auto-approved regardless of role.
    // See src/utils/b2bStockOrder.js and db/barcode_system/v2/54_b2b_stock_orders.sql.
    const isStockOrder = isB2bStockOrder(location.state);
    // B2B PARTNER GIFTING: a gift to the selected partner. Items keep their
    // prices (the gift's value on record, like Comms gifting) but every
    // order-level amount is 0 — no charge, no partner credit, not a sale.
    // Approval as for any B2B order. See utils/b2bStockOrder.js.
    const isGifting = !isStockOrder && isB2bGifting(location.state);

    const [user, setUser] = useState(null);
    const [userRole, setUserRole] = useState(null);
    const [salespersonStore, setSalespersonStore] = useState("");
    const [salespersonName, setSalespersonName] = useState("");
    const [salespersonPhone, setSalespersonPhone] = useState("");
    const [vendorData, setVendorData] = useState(null);
    const [productData, setProductData] = useState(null);
    const [detailsData, setDetailsData] = useState(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [editingOrderId] = useState(() => sessionStorage.getItem("b2bEditingOrderId") || null);

    useEffect(() => {
        const fetchUser = async () => {
            // ✅ Block non-B2B users from B2B review. A failed role read is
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
            const currentUser = gate.user;

            // Profile fields (store/name/phone) for the order payload. Read
            // errors here are non-fatal: handleSubmit refuses to write without
            // a resolved store rather than guessing one.
            const { data: spData2 } = await supabase
                .from("salesperson")
                .select("role, store_name, saleperson, phone")
                .eq("email", currentUser.email?.toLowerCase())
                .maybeSingle();

            setUser(currentUser);
            setUserRole(gate.role);
            if (spData2?.saleperson) setSalespersonName(spData2.saleperson);
            if (spData2?.phone) setSalespersonPhone(spData2.phone);

            // gate.role is authoritative — checkB2bRole already proved this
            // user holds one of the three B2B roles, so everyone reaching here
            // is B2B and the B2C fallbacks below are dead for them. Deriving
            // this from spData2 again meant a failed second read silently
            // dropped the user into the B2C store lookup.
            setSalespersonStore(spData2?.store_name || "B2B");
        };
        fetchUser();
    }, []);

    useEffect(() => {
        const vendorSaved = sessionStorage.getItem(VENDOR_SESSION_KEY);
        const productSaved = sessionStorage.getItem(PRODUCT_SESSION_KEY);
        const detailsSaved = sessionStorage.getItem(DETAILS_SESSION_KEY);

        // A stock order skipped vendor selection, so vendorSaved is legitimately
        // absent — require only the product and details steps, and send an
        // incomplete one back to the product form instead of vendor selection.
        if (isStockOrder ? (!productSaved || !detailsSaved) : (!vendorSaved || !productSaved || !detailsSaved)) {
            showPopup({ title: "Missing Data", message: "Please complete all steps first.", type: "warning" });
            setTimeout(() => navigate(isStockOrder ? "/b2b-product-form" : "/b2b-vendor-selection"), 1500);
            return;
        }

        try {
            if (vendorSaved) setVendorData(JSON.parse(vendorSaved));
            setProductData(JSON.parse(productSaved));
            setDetailsData(JSON.parse(detailsSaved));
        } catch (e) {
            console.error("Error loading session data:", e);
            showPopup({ title: "Error", message: "Failed to load order data.", type: "error" });
        }
    }, [navigate]);

    // Derived data
    const vendor = vendorData?.vendor;
    const items = productData?.orderItems || [];

    // Editing: a dupatta or extra taken off the order must come off the floor
    // too. ensureOrderComponents only ever adds (point #9).
    const [pieceSync, setPieceSync] = useState(null);
    // The order as it is saved now: what it already counts in the partner's credit.
    const [savedOrder, setSavedOrder] = useState(null);
    const [pieceReason, setPieceReason] = useState("");
    useEffect(() => {
        if (!editingOrderId || !productData) return;
        let cancelled = false;
        (async () => {
            try {
                const { data: existing, error } = await supabase
                    .from("orders").select(`id, order_no, items, ${CREDIT_COLUMNS}`).eq("id", editingOrderId).single();
                if (error) throw error;
                if (!cancelled) setSavedOrder(existing);
                const { components, packedIds } = await fetchLinePieces(editingOrderId);
                if (!cancelled) setPieceSync(planPieceSync(existing, productData.orderItems || [], components, packedIds));
            } catch (err) {
                console.warn("B2B piece check skipped:", err.message);
            }
        })();
        return () => { cancelled = true; };
    }, [editingOrderId, productData]);
    const piecesLeaving = !!pieceSync && pieceSync.remove.length + pieceSync.relabel.length > 0;
    const subtotal = productData?.subtotal || 0;
    const taxes = productData?.taxes || 0;
    const grandTotal = productData?.grandTotal || 0;
    const totalQuantity = productData?.totalQuantity || 0;

    const poNumber = vendorData?.poNumber || "";
    const merchandiser = vendorData?.merchandiser || "";
    const orderType = vendorData?.orderType || "Buyout";
    const discountPercent = vendorData?.discountPercent || 0;
    const collectorDiscount = vendorData?.collectorDiscount || 0;
    const collectorCode = vendorData?.collectorCode || "";
    const remarks = vendorData?.remarks || "";
    const availableCredit = vendorData?.availableCredit || 0;

    const deliveryAddress = detailsData?.deliveryAddress || "";
    const orderNotes = detailsData?.orderNotes || "";

    // Collector code applies to the POST-markdown price, not MRP. See b2bPricing.js.
    const { markdownAmount, collectorDiscountAmount, finalTotal } =
        b2bPricing(grandTotal, discountPercent, collectorDiscount);

    const alreadyCounted = savedOrder?.vendor_id === vendor?.id ? creditCounted(savedOrder) : 0;
    const projectedCredit = (vendor?.current_credit_used || 0) - alreadyCounted + (orderType === "Buyout" ? finalTotal : 0);
    const creditLimit = vendor?.credit_limit || 0;
    // Stock orders draw against no vendor credit — see the same guard in
    // B2bOrderDetails.jsx. Without it, creditLimit 0 (no vendor) would flag them.
    const exceedsCredit = !isStockOrder && !isGifting && orderType === "Buyout" && projectedCredit > creditLimit;

    // Submit Order (INSERT for new, UPDATE for edit)
    const handleSubmit = async () => {
        if (isSubmitting) return;

        if (pieceSync?.blocked.length) {
            showPopup({
                title: "Can't Save This Edit",
                message: pieceSync.blocked.map((b) => `${b.barcode} ${b.why}`).join(". "),
                type: "error",
            });
            return;
        }
        if (piecesLeaving && !pieceReason.trim()) {
            showPopup({ title: "Reason Required", message: "Please say why pieces are being removed or changed.", type: "warning" });
            return;
        }

        // Hard requirement: must have a resolved store. The 4 lookups at mount
        // time (sessionStorage → currentSalesperson → salesperson DB → vendor
        // default) populate salespersonStore. If none succeeded, refuse to
        // write — a "Delhi Store" default would silently mis-attribute Ludhiana
        // (or any other store's) B2B orders and corrupt store-wise reports.
        if (!salespersonStore || !salespersonStore.trim()) {
            showPopup({
                title: "Salesperson Store Missing",
                message: "Could not determine the salesperson's store. Please reload and try again. If this persists, contact admin to verify the salesperson profile has a store assigned.",
                type: "error",
                confirmText: "Ok",
            });
            return;
        }

        setIsSubmitting(true);

        try {
            const deliveryDates = items.map(item => item.delivery_date).filter(Boolean).sort();
            const earliestDeliveryDate = deliveryDates[0] || null;

            const isMerchandiser = userRole?.toLowerCase().includes("merchandiser");

            // Internal stock has no counterparty to approve against, so it is
            // always auto-approved and never creates a b2b_approvals row —
            // otherwise every stock order would sit in the merchandiser's own
            // approval queue waiting for them to approve their own order.
            const autoApprove = isMerchandiser || isStockOrder;

            const orderPayload = {
                // Set explicitly: omitting it let the DB column default write
                // "Pending" — a legacy duplicate of order_received that every
                // dashboard then had to normalise on display (594 rows on prod,
                // still growing). Retail and Comms placement already do this.
                status: "order_received",
                // Stock orders have no vendor, no PO and no commercial type
                // (Buyout/Consignment/Client Order are all vendor-facing). Write
                // NULL rather than a misleading default — a "Buyout" stock order
                // would be counted as vendor business by the dashboards.
                vendor_id: isStockOrder ? null : vendor?.id,
                po_number: isStockOrder ? null : poNumber,
                b2b_order_type: isStockOrder ? null : orderType,
                merchandiser_name: cleanMerchandiserName(merchandiser),
                salesperson_store: salespersonStore,
                salesperson: salespersonName || "",
                salesperson_email: user?.email || "",
                salesperson_phone: salespersonPhone || "",
                // Money: forced to 0 for stock orders. The item prices are already
                // zeroed in the product form, so these all compute to 0 anyway —
                // setting them explicitly means a stock order can never carry a
                // value into revenue reporting even if an upstream step changes.
                markdown_percent: isStockOrder ? 0 : discountPercent,
                markdown_amount: isStockOrder ? 0 : markdownAmount,
                discount_percent: isStockOrder ? 0 : collectorDiscount,
                discount_amount: isStockOrder ? 0 : Math.round(collectorDiscountAmount),
                discount_code: isStockOrder ? null : (collectorCode || null),
                grand_total_after_discount: isStockOrder ? 0 : Math.round(finalTotal),
                delivery_date: earliestDeliveryDate,
                delivery_address: deliveryAddress,
                items: items,
                comments: [
                    isGifting ? partnerGiftingNote(vendorData?.finalPurpose, vendorData?.pocName) : "",
                    remarks, orderNotes,
                ].filter(Boolean).join("\n\n"),
                delivery_notes: orderNotes || "",
                subtotal: isStockOrder ? 0 : subtotal,
                taxes: isStockOrder ? 0 : taxes,
                grand_total: isStockOrder ? 0 : grandTotal,
                total_quantity: totalQuantity,
                mode_of_delivery: isStockOrder ? B2B_STOCK_DELIVERY.mode_of_delivery : (productData?.modeOfDelivery || "B2B Store"),
                order_flag: productData?.orderFlag || "Normal",
                urgent_reason: productData?.urgentReason || null,
                attachments: productData?.attachments || [],
                credit_exceeded: exceedsCredit || false,
                updated_at: new Date().toISOString(),
            };

            // Partner Gifting: who receives it, and every order-level amount 0.
            // Applied to both new orders and edits, so an edit keeps it a gift.
            if (isGifting) {
                Object.assign(orderPayload, {
                    po_number: null,
                    b2b_order_type: PARTNER_GIFTING_TYPE,
                    is_gifting: true,
                    gift_recipient_name: vendorData?.recipientName || null,
                    gift_recipient_contact: vendorData?.recipientContact || null,
                    delivery_name: vendorData?.recipientName || null,
                    delivery_phone: vendorData?.recipientContact || null,
                    delivery_email: vendorData?.recipientEmail || null,
                    markdown_percent: 0,
                    markdown_amount: 0,
                    discount_percent: 0,
                    discount_amount: 0,
                    discount_code: null,
                    subtotal: 0,
                    taxes: 0,
                    grand_total: 0,
                    grand_total_after_discount: 0,
                    net_total: 0,
                    advance_payment: 0,
                    remaining_payment: 0,
                    credit_exceeded: false,
                });
            }

            let resultOrderNo;
            let insertedOrderId  = null;

            let pieceWarning = "";
            let creditWarning = "";
            if (editingOrderId) {
                // ===== EDIT MODE: UPDATE existing order =====
                // The PO number of an existing order never changes: a different
                // PO is a different order (create a new one). Not sent at all,
                // so the stored PO stays exactly as it was.
                delete orderPayload.po_number;
                // Nor does an edit move the order: where it stands in production and
                // whose order it is stay as they were, whoever makes the change.
                ["status", "salesperson", "salesperson_email", "salesperson_phone", "salesperson_store"].forEach((k) => delete orderPayload[k]);
                // autoApprove (not isMerchandiser) so that if stock orders ever
                // become editable they don't fall into the re-approval branch.
                if (autoApprove) {
                    // Merchandiser edits skip re-approval
                    orderPayload.approval_status = "approved";
                } else {
                    // Executive edits require re-approval
                    orderPayload.approval_status = "pending";
                    orderPayload.submitted_for_approval_at = new Date().toISOString();
                    orderPayload.rejection_reason = null;
                }

                // Read before the update: the credit it counted until now.
                const { data: orderBefore, error: beforeError } = await supabase
                    .from("orders").select(CREDIT_COLUMNS).eq("id", editingOrderId).single();
                if (beforeError) throw beforeError;

                const { data: updatedOrder, error: updateError } = await supabase
                    .from("orders")
                    .update(orderPayload)
                    .eq("id", editingOrderId)
                    .select(`order_no, ${CREDIT_COLUMNS}`)
                    .single();
                if (updateError) throw updateError;
                creditWarning = await updatePartnerCredit(orderBefore, updatedOrder);

                resultOrderNo = updatedOrder.order_no;

                // The order is saved; a failure here is reported, not thrown.
                if (piecesLeaving) {
                    const { data: pieceResult, error: pieceError } = await supabase.rpc("edit_order_pieces", {
                        p_order_id: editingOrderId,
                        p_items: null,
                        ...planToRpcArgs({ ...pieceSync, add: [] }),
                        p_reason: pieceReason.trim(),
                        p_by: user?.email || null,
                        p_source: "b2b",
                    });
                    if (pieceError || !pieceResult?.success) {
                        pieceWarning = ` But its pieces could not be updated: ${pieceError?.message || pieceResult?.message}`;
                    }
                }

                // Barcodes belong to the order, not to its approval state, so an
                // executive edit that resets the order to "pending" keeps them
                // too. Idempotent: a no-op if they were already generated, which
                // is the normal case here since placement mints them.
                // Non-blocking.
                try {
                    const { ensureOrderComponents } = await import("../../utils/barcodeService");
                    await ensureOrderComponents({
                        id: editingOrderId,
                        order_no: updatedOrder.order_no,
                        items: orderPayload.items,
                    });
                } catch (compErr) {
                    console.warn("B2B barcode generation skipped:", compErr.message);
                }

                // Update approval record if executive re-submits
                if (!autoApprove) {
                    await supabase.from("b2b_approvals").upsert([{
                        order_id: editingOrderId,
                        status: "pending",
                        submitted_by: user?.email || "unknown",
                        submitted_at: new Date().toISOString(),
                    }], { onConflict: "order_id" }).then(({ error }) => {
                    });
                }
            } else {
                // ===== NEW ORDER: INSERT =====
                // salespersonStore is guaranteed non-empty by the guard at handleSubmit entry.
                //
                // A stock order asks the RPC for the 'B2B Internal' namespace,
                // which returns SB-B2BSTOCK-MMYY-NNNNNN directly (see migration
                // 54). Everything else keeps the existing behaviour.
                const { data: orderNo, error: orderNoError } = await supabase.rpc(
                    "generate_order_no",
                    { p_store: isStockOrder ? "B2B Internal" : salespersonStore }
                );
                if (orderNoError) throw orderNoError;
                if (!orderNo) throw new Error("Failed to generate order number.");

                // The DLC->B2B rewrite is only for the normal path (where the RPC
                // is asked for the user's STORE and the number has to be moved
                // into the B2B namespace). A stock number already carries the
                // right prefix, and running the replace on it would be a
                // confusing no-op.
                // The store code may be DLC (before Dec 2026) or GK2 (GK Delhi
                // Store after the rename); either moves to B2B.
                const finalOrderNo = isStockOrder ? orderNo : orderNo.replace(/^SB-(DLC|GK2)-/, "SB-B2B-");

                orderPayload.order_no = finalOrderNo;
                orderPayload.user_id = user?.id;
                orderPayload.is_b2b = true;

                // Both flags: is_b2b keeps it in the B2B dashboards, is_stock_order
                // gives it stock semantics (and is what getOrderChannelKey reads
                // first). The internal delivery fields mirror what the retail stock
                // flow writes, so both kinds of stock land in one place for the
                // warehouse.
                if (isStockOrder) {
                    orderPayload.is_stock_order = true;
                    // The head the merchandiser explicitly assigned on the
                    // details step, or null to derive from channel. Validated
                    // rather than passed through: the column carries a CHECK
                    // constraint, so a stale session value naming a designation
                    // no longer offered would fail the insert outright.
                    orderPayload.production_head_designation =
                        isValidStockHeadDesignation(detailsData?.productionHead)
                            ? detailsData.productionHead
                            : null;
                    orderPayload.delivery_name = B2B_STOCK_DELIVERY.delivery_name;
                    orderPayload.advance_payment = 0;
                    orderPayload.remaining_payment = 0;
                    orderPayload.net_total = 0;
                }

                orderPayload.submitted_for_approval_at = new Date().toISOString();

                // Merchandiser-created orders — and all stock orders — skip approval.
                if (autoApprove) {
                    orderPayload.approval_status = "approved";
                    orderPayload.approved_by = user?.email || "unknown";
                    orderPayload.approved_at = new Date().toISOString();
                } else {
                    orderPayload.approval_status = "pending";
                }

                const { data: insertedOrderData, error: orderError } = await supabase
                    .from("orders")
                    .insert([orderPayload])
                    .select()
                    .single();
                if (orderError) throw orderError;
                insertedOrderId = insertedOrderData.id;
                creditWarning = await updatePartnerCredit(null, insertedOrderData);

                // Every B2B order mints its barcode components at placement time,
                // approval-pending included. The barcode identifies the physical
                // garment and is derived purely from order_no + items, both of
                // which are final at this point — waiting for approval only meant
                // a warehouse PDF pulled in between came out silently barcode-less.
                // Stock components mint as B2BSTOCK-NNNNNN-TOP etc., derived from
                // the new order-number prefix. Non-blocking: a barcode failure must
                // not stop order placement.
                try {
                    const { ensureOrderComponents } = await import("../../utils/barcodeService");
                    await ensureOrderComponents(insertedOrderData);
                } catch (compErr) {
                    console.warn("B2B barcode generation skipped:", compErr.message);
                }

                resultOrderNo = finalOrderNo;

                if (!autoApprove) {
                    const { error: approvalError } = await supabase
                        .from("b2b_approvals")
                        .insert([{
                            order_id: insertedOrderData.id,
                            status: "pending",
                            submitted_by: user?.email || "unknown",
                            submitted_at: new Date().toISOString(),
                        }]);
                }
            }

            // Send notification for approval awaited (non-merchandiser orders).
            // Stock orders are auto-approved, so there is nothing to await.
            if (!autoApprove) {
                const notifOrderId = editingOrderId || insertedOrderId;
                if (notifOrderId) {
                    sendNotification(NOTIFICATION_TYPES.B2B_APPROVAL_AWAITED, {
                        orderId: notifOrderId,
                        orderNo: resultOrderNo,
                        metadata: {
                            vendor_name: vendor?.store_brand_name,
                            submitted_by: user?.email,
                            is_edit: !!editingOrderId,
                        },
                    });
                }
            }

            const isEdit = !!editingOrderId;
            const dashboardPath = isMerchandiser ? "/b2b-merchandiser-dashboard" : userRole?.toLowerCase().includes("production") ? "/b2b-production-dashboard" : "/b2b-executive-dashboard";

            showPopup({
                title: isEdit ? "Order Updated!" : isStockOrder ? "Stock Order Created!" : isGifting ? "Partner Gifting Order Submitted!" : "Order Submitted!",
                message: (isEdit
                    ? `Order #${resultOrderNo} has been updated${autoApprove ? "." : " and resubmitted for approval."}${pieceWarning}`
                    : isStockOrder
                        ? `Stock order #${resultOrderNo} has been created.`
                        : autoApprove
                            ? `Order #${resultOrderNo} has been created and auto-approved.`
                            : `Order #${resultOrderNo} has been submitted for approval.`) + (creditWarning ? ` But ${creditWarning.charAt(0).toLowerCase()}${creditWarning.slice(1)}` : ""),
                type: creditWarning ? "warning" : "success",
                onConfirm: () => {
                    // Clear session ONLY on the way out. Clearing it before the
                    // popup rendered wiped isStockOrder, and the render gate
                    // below (which needs it, since a stock order has no
                    // vendorData) then short-circuited to "Loading..." — taking
                    // PopupComponent down with it. The success dialog could
                    // never mount, so this navigate never fired and the screen
                    // hung forever on an order that had actually been created.
                    sessionStorage.removeItem(VENDOR_SESSION_KEY);
                    sessionStorage.removeItem(PRODUCT_SESSION_KEY);
                    sessionStorage.removeItem(DETAILS_SESSION_KEY);
                    sessionStorage.removeItem("b2bEditingOrderId");
                    clearB2bStockOrder();
                    sessionStorage.removeItem(B2B_GIFTING_FLAG);
                    navigate(dashboardPath);
                },
            });
        } catch (err) {
            console.error("Order submission error:", err);
            showPopup({ title: "Submission Failed", message: err.message || "Failed to submit order.", type: "error" });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleBack = () => navigate("/b2b-order-details");

    // A stock order has no vendorData at all, so gating the render on it would
    // hang on "Loading..." forever.
    //
    // PopupComponent renders even while gated: this screen's success and error
    // dialogs are what tell the user an order was placed and what navigates
    // away afterwards. Returning without it once meant a submit that had
    // already written the order could strand the user on "Loading..." with no
    // dialog and no way forward.
    if (!productData || !detailsData || (!isStockOrder && !vendorData)) {
        return (
            <>
                {PopupComponent}
                <div className="b2b-ro-loading">Loading...</div>
            </>
        );
    }

    return (
        <div className="screen4-bg">
            {PopupComponent}

            {isSubmitting && (
                <div className="b2b-ro-loader">
                    <img src={Logo} alt="Loading" className="b2b-ro-loader-logo" />
                    <p>Submitting order...</p>
                </div>
            )}

            <header className="pf-header">
                <img src={Logo} alt="logo" className="pf-header-logo" onClick={handleBack} />
                <h1 className="pf-header-title">{isStockOrder ? "Review Stock Order" : isGifting ? "Review Partner Gifting" : "Review Order"}</h1>
                {isStockOrder ? (
                    <div className="b2b-vendor-badge">
                        <span className="vendor-name">Internal Stock</span>
                        <span className="vendor-code">{B2B_STOCK_DELIVERY.delivery_address}</span>
                    </div>
                ) : vendor && (
                    <div className="b2b-vendor-badge">
                        <span className="vendor-name">{vendor.store_brand_name}</span>
                        <span className="vendor-code">{vendor.vendor_code}</span>
                    </div>
                )}
            </header>

            <div className="b2b-ro-container">
                {/* Editing Banner */}
                {editingOrderId && (
                    <div style={{ background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 8, padding: "10px 16px", marginBottom: 16, textAlign: "center", fontSize: 14, color: "#f57f17", fontWeight: 500 }}>
                        {"\u270E"} Editing existing order {!userRole?.toLowerCase().includes("merchandiser") ? "\u2014 will be resubmitted for approval" : ""}
                    </div>
                )}

                {pieceSync?.blocked.length > 0 && (
                    <div style={{ background: "#ffebee", border: "1px solid #ef9a9a", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13 }}>
                        This edit can't be saved: {pieceSync.blocked.map((b) => `${b.barcode} ${b.why}`).join(". ")}.
                    </div>
                )}
                {piecesLeaving && (
                    <div style={{ background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13 }}>
                        {pieceSync.remove.length > 0 && <div>Removes: {pieceSync.remove.map((c) => c.barcode).join(", ")}</div>}
                        {pieceSync.relabel.length > 0 && <div>Renames: {pieceSync.relabel.map((r) => r.label).join(", ")}</div>}
                        <label style={{ display: "block", marginTop: 8, fontWeight: 600 }}>Reason for this change *</label>
                        <input type="text" className="input-line" value={pieceReason} onChange={(e) => setPieceReason(e.target.value)} placeholder="Why are these pieces changing?" />
                    </div>
                )}

                {/* Vendor Details — omitted for stock orders: there is no vendor,
                    and a section of "N/A" rows only invites the question. */}
                {!isStockOrder && (
                <div className="b2b-ro-section">
                    <h3>{isGifting ? "Partner Details" : "Vendor Details"}</h3>
                    <div className="b2b-ro-row3">
                        <div className="b2b-ro-field"><label>Vendor:</label><span>{vendor?.store_brand_name}</span></div>
                        <div className="b2b-ro-field"><label>Vendor Code:</label><span>{vendor?.vendor_code}</span></div>
                        <div className="b2b-ro-field"><label>Location:</label><span>{vendor?.location || "N/A"}</span></div>
                    </div>
                    <div className="b2b-ro-row3">
                        <div className="b2b-ro-field"><label>GST Number:</label><span>{vendor?.gst_number || "N/A"}</span></div>
                        <div className="b2b-ro-field"><label>Payment Terms:</label><span>{vendor?.payment_terms || "N/A"}</span></div>
                    </div>
                </div>
                )}

                {/* Order Information */}
                <div className="b2b-ro-section">
                    <h3>Order Information</h3>
                    {isStockOrder ? (
                        <div className="b2b-ro-row3">
                            <div className="b2b-ro-field"><label>Order For:</label><span>Internal Stock</span></div>
                            <div className="b2b-ro-field"><label>Raised By:</label><span>{salespersonName || user?.email}</span></div>
                            <div className="b2b-ro-field"><label>Mode of Delivery:</label><span>{B2B_STOCK_DELIVERY.mode_of_delivery}</span></div>
                        </div>
                    ) : isGifting ? (
                    <>
                    <div className="b2b-ro-row3">
                        <div className="b2b-ro-field"><label>Order Type:</label><span className="b2b-ro-badge badge-blue">Partner Gifting</span></div>
                        <div className="b2b-ro-field"><label>Merchandiser:</label><span>{merchandiser}</span></div>
                        <div className="b2b-ro-field"><label>Mode of Delivery:</label><span>{productData?.modeOfDelivery || "B2B Store"}</span></div>
                    </div>
                    <div className="b2b-ro-row3">
                        <div className="b2b-ro-field"><label>Recipient:</label><span>{vendorData?.recipientName}</span></div>
                        <div className="b2b-ro-field"><label>Contact:</label><span>{vendorData?.recipientContact}{vendorData?.recipientEmail ? ` · ${vendorData.recipientEmail}` : ""}</span></div>
                        <div className="b2b-ro-field"><label>Purpose:</label><span>{vendorData?.finalPurpose}{vendorData?.pocName ? ` · POC: ${vendorData.pocName}` : ""}</span></div>
                    </div>
                    </>
                    ) : (
                    <>
                    <div className="b2b-ro-row3">
                        <div className="b2b-ro-field"><label>PO Number:</label><span>{poNumber}</span></div>
                        <div className="b2b-ro-field">
                            <label>Order Type:</label>
                            <span className={`b2b-ro-badge ${orderType === "Consignment" ? "badge-purple" : "badge-blue"}`}>{orderType}</span>
                        </div>
                        <div className="b2b-ro-field"><label>Merchandiser:</label><span>{merchandiser}</span></div>
                    </div>
                    <div className="b2b-ro-row3">
                        <div className="b2b-ro-field"><label>Markdown:</label><span>{discountPercent}%</span></div>
                        {collectorDiscount > 0 && (
                            <div className="b2b-ro-field"><label>Collector Code:</label><span>{collectorCode} ({collectorDiscount}%)</span></div>
                        )}
                        <div className="b2b-ro-field"><label>Mode of Delivery:</label><span>{productData?.modeOfDelivery || "B2B Store"}</span></div>
                    </div>
                    </>
                    )}
                    {deliveryAddress && (
                        <div className="b2b-ro-field b2b-ro-field-wide" style={{ marginTop: 12 }}>
                            <label>Delivery Address:</label>
                            <span>{deliveryAddress}</span>
                        </div>
                    )}
                    {!isStockOrder && vendorData?.primaryContact && (
                        <div className="b2b-ro-field b2b-ro-field-wide" style={{ marginTop: 8 }}>
                            <label>Vendor Contact:</label>
                            <span>
                                {vendorData.primaryContact.contact_name || ""}
                                {vendorData.primaryContact.contact_phone && ` \u2022 ${vendorData.primaryContact.contact_phone}`}
                                {vendorData.primaryContact.contact_email && ` \u2022 ${vendorData.primaryContact.contact_email}`}
                            </span>
                        </div>
                    )}
                </div>

                {/* Product Details */}
                <div className="b2b-ro-section">
                    <h3>Product Details ({items.length} items, {totalQuantity} units)</h3>
                    {items.map((item, i) => (
                        <div key={item._id || i} className="b2b-ro-product-box">
                            {item.image_url && <img src={item.image_url} className="b2b-ro-prod-img" alt="" />}
                            <div className="b2b-ro-product-fields">
                                <div className="b2b-ro-field b2b-ro-field-wide">
                                    <label>Product Name:</label>
                                    <span>{item.product_name}</span>
                                </div>
                                <div className="b2b-ro-product-grid">
                                    <div className="b2b-ro-field">
                                        <label>Top:</label>
                                        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                            <span>{item.top || "—"}</span>
                                            {item.top_color && <ColorDotDisplay colorObject={item.top_color} />}
                                        </div>
                                    </div>
                                    <div className="b2b-ro-field">
                                        <label>Bottom:</label>
                                        <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                            <span>{item.bottom || "—"}</span>
                                            {item.bottom_color && <ColorDotDisplay colorObject={item.bottom_color} />}
                                        </div>
                                    </div>
                                    {/* Dupatta is its own tracked piece (own barcode) — it was
                                        captured on the form but never shown back here, so the
                                        reviewer could not check the colour before placing. */}
                                    {item.includes_dupatta && (
                                        <div className="b2b-ro-field">
                                            <label>Dupatta:</label>
                                            <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                                                <span>Included</span>
                                                {item.dupatta_color && <ColorDotDisplay colorObject={item.dupatta_color} />}
                                            </div>
                                        </div>
                                    )}
                                    <div className="b2b-ro-field"><label>Size:</label><span>{item.size}</span></div>
                                    <div className="b2b-ro-field"><label>Qty:</label><span>{item.quantity || 1}</span></div>
                                    <div className="b2b-ro-field"><label>Unit Price:</label><span>{"\u20B9"}{formatIndianNumber(item.price)}</span></div>
                                    <div className="b2b-ro-field"><label>Total:</label><span style={{ fontWeight: 600 }}>{"\u20B9"}{formatIndianNumber(lineTotalOf(item))}</span></div>
                                    {item.delivery_date && (
                                        <div className="b2b-ro-field"><label>Delivery:</label><span>{formatDate(item.delivery_date)}</span></div>
                                    )}
                                </div>
                                {Array.isArray(item.extras) && item.extras.length > 0 && (
                                    <div className="b2b-ro-field b2b-ro-field-wide">
                                        <label>Extras:</label>
                                        <div className="b2b-ro-extras">
                                            {item.extras.map((extra, idx) => (
                                                <div key={idx} className="b2b-ro-extra-item">
                                                    <span>{extra.name}{!isStockOrder && ` (\u20B9${formatIndianNumber(extra.price || 0)}${extrasQty(item) > 1 ? ` × ${extrasQty(item)}` : ""})`}</span>
                                                    {extra.color && extra.color.name && <ColorDotDisplay colorObject={extra.color} />}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Payment Details \u2014 a stock order is not a sale: no charge, no
                    GST, no vendor credit. Showing a column of zeros here reads as
                    a pricing bug, so the block is omitted entirely. */}
                {isStockOrder ? (
                    <div className="b2b-ro-section">
                        <h3>Payment Details</h3>
                        <div className="b2b-ro-payment-rows">
                            <div className="b2b-ro-field-inline"><label>Internal Stock</label><span>No charge</span></div>
                        </div>
                    </div>
                ) : isGifting ? (
                    <div className="b2b-ro-section">
                        <h3>Payment Details</h3>
                        <div className="b2b-ro-payment-rows">
                            <div className="b2b-ro-field-inline"><label>Gift value (for the record):</label><span>{"\u20B9"}{formatIndianNumber(Math.round(grandTotal))}</span></div>
                            <div className="b2b-ro-field-inline"><label>Partner Gifting</label><span>No charge · Order total ₹0</span></div>
                        </div>
                    </div>
                ) : (
                <div className="b2b-ro-section">
                    <h3>Payment Details</h3>
                    <div className="b2b-ro-payment-rows">
                        <div className="b2b-ro-field-inline"><label>Subtotal:</label><span>{"\u20B9"}{formatIndianNumber(Math.round(subtotal))}</span></div>
                        <div className="b2b-ro-field-inline"><label>GST (18%):</label><span>{"\u20B9"}{formatIndianNumber(Math.round(taxes))}</span></div>
                        <div className="b2b-ro-field-inline"><label>Gross Total:</label><span>{"\u20B9"}{formatIndianNumber(Math.round(grandTotal))}</span></div>
                        {discountPercent > 0 && (
                            <div className="b2b-ro-field-inline"><label>Markdown ({discountPercent}%):</label><span style={{ color: "#4caf50" }}>- {"\u20B9"}{formatIndianNumber(Math.round(markdownAmount))}</span></div>
                        )}
                        {collectorDiscount > 0 && (
                            <div className="b2b-ro-field-inline"><label>Collector Code ({collectorDiscount}%):</label><span style={{ color: "#4caf50" }}>- {"\u20B9"}{formatIndianNumber(Math.round(collectorDiscountAmount))}</span></div>
                        )}
                        <div className="b2b-ro-final-total-inline"><label>Final Total:</label><span>{"\u20B9"}{formatIndianNumber(Math.round(finalTotal))}</span></div>
                    </div>
                </div>
                )}

                {/* Notes */}
                {(remarks || orderNotes) && (
                    <div className="b2b-ro-section">
                        <h3>Notes & Remarks</h3>
                        {remarks && (
                            <div className="b2b-ro-field b2b-ro-field-wide" style={{ marginBottom: 12 }}>
                                <label>Order Remarks:</label>
                                <span>{remarks}</span>
                            </div>
                        )}
                        {orderNotes && (
                            <div className="b2b-ro-field b2b-ro-field-wide">
                                <label>Delivery Notes:</label>
                                <span>{orderNotes}</span>
                            </div>
                        )}
                    </div>
                )}

                {/* Credit Warning */}
                {exceedsCredit && (
                    <div className="b2b-ro-warning">
                        <span>{"⚠️"}</span>
                        <div>
                            <strong>Credit Limit Warning</strong>
                            <p>This order exceeds the vendor's available credit and will require approval.</p>
                        </div>
                    </div>
                )}

                {/* Approval Notice — internal stock has no counterparty to approve
                    against, so it goes straight into production. */}
                <div className="b2b-ro-approval-notice">
                    <span>ℹ️</span>
                    {isStockOrder ? (
                        <div>
                            <strong>Internal Stock Order</strong>
                            <p>This stock order needs no approval and goes straight into production. Barcodes are generated on submit.</p>
                        </div>
                    ) : userRole?.toLowerCase().includes("merchandiser") ? (
                        <div>
                            <strong>No Approval Needed</strong>
                            <p>An order saved by a merchandiser is approved straight away.</p>
                        </div>
                    ) : (
                        <div>
                            <strong>Approval Required</strong>
                            <p>This order will be submitted for approval. You will be notified once it's approved.</p>
                        </div>
                    )}
                </div>

                {/* Action Buttons */}
                <div className="footer-btns">
                    <button className="draftBtn" onClick={handleBack} disabled={isSubmitting}>Back to Edit</button>
                    <button className="continueBtn" onClick={handleSubmit} disabled={isSubmitting} style={{ background: isSubmitting ? "#ccc" : "#4caf50" }}>
                        {isSubmitting ? "Submitting..." : isStockOrder ? "Create Stock Order" : editingOrderId ? (userRole?.toLowerCase().includes("merchandiser") ? "Update Order" : "Resubmit for Approval") : (userRole?.toLowerCase().includes("merchandiser") ? "Create Order (Auto-Approved)" : "Submit for Approval")}
                    </button>
                </div>
            </div>

            <button className="back-btn" onClick={handleBack} disabled={isSubmitting}>←</button>
        </div>
    );
}