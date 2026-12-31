import React, { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { placedAs, rememberPlaced } from "../../utils/placedOnce";
import { linesOffSale, offSaleMessage } from "../../utils/catalogue/salePause";
import LogoLoader from "../../components/LogoLoader";
import { usePopup } from "../../components/Popup";
import { checkB2bRole, skipsApproval } from "../../utils/b2bRoleGuard";
import { NOTIFICATION_TYPES, sendNotification } from "../../utils/notificationService";
import { isB2bStockOrder, clearB2bStockOrder, B2B_STOCK_DELIVERY, isB2bGifting, B2B_GIFTING_FLAG, PARTNER_GIFTING_TYPE, partnerGiftingNote } from "../../utils/b2bStockOrder";
import { isValidStockHeadDesignation } from "../../utils/stockProductionHead";
import { withCodeLines, b2bStartSkip, codeReach, codeLines } from "../../utils/codeScope";
import CodeProducts, { codesProblem, noLines, shareNote } from "../OrderForm/CodeProducts";
import { logB2bApproval } from "../../utils/b2bApprovalLog";
import { CREDIT_COLUMNS, paidOn, creditCounted, updatePartnerCredit } from "../../utils/partnerCredit";
import { cleanMerchandiserName } from "../../utils/merchandiserName";
import { fetchLinePieces } from "../../utils/breakdownChangeApi";
import { planPieceSync, planToRpcArgs } from "../../utils/orderPieceEdit";
import { canEditB2b } from "../B2b/b2bModel";
import { Section, Field, Fact } from "../OrderForm/OrderFormUi";
import { PreviewItems } from "../OrderForm/OrderPreview";
import { ActionsTotal, B2bTop, B2bTotals, ForWhom, useLeaveB2b, b2bMoney } from "../B2b/B2bFormBits";
import useOrderStep from "../../hooks/useOrderStep";
import { storeNameOf } from "../../utils/stores";

const VENDOR_SESSION_KEY = "b2bVendorData";
const PRODUCT_SESSION_KEY = "b2bProductFormData";
const DETAILS_SESSION_KEY = "b2bOrderDetailsData";

export default function B2bReviewOrder() {
    const navigate = useNavigate();
    const location = useLocation();
    const { showPopup, PopupComponent } = usePopup();

    // B2B STOCK ORDER: internal inventory — no vendor, no customer, no pricing,
    // no approval counterparty. Gets the SB-B2BSTOCK-… order number (so the
    // barcode identifies the channel) and is auto-approved regardless of role.
    // See src/utils/b2bStockOrder.js and db/barcode_system/v2/54_b2b_stock_orders.sql.
    const isStockOrder = isB2bStockOrder(location.state);
    useOrderStep("b2b", 4);
    // B2B PARTNER GIFTING: a gift to the selected partner. Items keep their
    // prices (the gift's value on record, like Comms gifting) but every
    // order-level amount is 0 — no charge, no partner credit, not a sale.
    // Approval as for any B2B order. See utils/b2bStockOrder.js.
    const isGifting = !isStockOrder && isB2bGifting(location.state);

    const [user, setUser] = useState(null);
    const [userRole, setUserRole] = useState(null);
    const [senior, setSenior] = useState(false);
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
            setSenior(!!gate.senior);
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
                    .from("orders").select(`id, order_no, items, discount_code, ${CREDIT_COLUMNS}`).eq("id", editingOrderId).single();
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
    const approvesItself = skipsApproval({ role: userRole, senior, stock: isStockOrder, editing: !!editingOrderId, items: productData?.orderItems });

    const poNumber = vendorData?.poNumber || "";
    const merchandiser = vendorData?.merchandiser || "";
    const orderType = vendorData?.orderType || "Buyout";
    const discountPercent = vendorData?.discountPercent || 0;
    const collectorDiscount = vendorData?.collectorDiscount || 0;
    const collectorCode = vendorData?.collectorCode || "";
    const remarks = vendorData?.remarks || "";

    const deliveryAddress = detailsData?.deliveryAddress || "";
    const orderNotes = detailsData?.orderNotes || "";

    // Which products the collector code is on (utils/codeScope.js). Staff
    // choose them here: a new order starts on no product (owner, 17 Dec 2026);
    // an edited order keeps the choice saved on its lines,
    // or every product when it was placed before codes were per product.
    const codeCanPick = collectorDiscount > 0 && !!collectorCode && !isStockOrder && !isGifting && codeLines(items).length > 1;
    const [codeSkip, setCodeSkip] = useState(null);
    const [codeDrawer, setCodeDrawer] = useState(false);
    const skip = codeSkip || (codeCanPick ? b2bStartSkip(items, collectorCode, savedOrder?.discount_code) : {});
    const reach = codeReach(items, skip, collectorCode);
    const codesBlock = codeCanPick ? codesProblem(items, [{ code: collectorCode }], skip, null, 0) : "";

    // Collector code applies to the POST-markdown price, not MRP. See b2bPricing.js.
    const { markdownAmount, collectorDiscountAmount, finalTotal, split: codeSplit } =
        b2bMoney(grandTotal, vendorData, items, skip);

    const alreadyCounted = savedOrder?.vendor_id === vendor?.id ? creditCounted(savedOrder) : 0;
    const projectedCredit = (vendor?.current_credit_used || 0) - alreadyCounted + (orderType === "Buyout" ? Math.max(0, finalTotal - paidOn(savedOrder)) : 0);
    const creditLimit = vendor?.credit_limit || 0;
    // Stock orders draw against no vendor credit — see the same guard in
    // B2bOrderDetails.jsx. Without it, creditLimit 0 (no vendor) would flag them.
    const exceedsCredit = !isStockOrder && !isGifting && orderType === "Buyout" && projectedCredit > creditLimit;

    // Submit Order (INSERT for new, UPDATE for edit)
    const handleSubmit = async () => {
        if (isSubmitting) return;
        if (codesBlock) { setCodeDrawer(true); return; }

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
            const autoApprove = approvesItself;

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
                // Each line carries what the collector code took off it (code_discount, codes).
                items: isStockOrder || isGifting ? items : withCodeLines(items, codeSplit),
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
                    .from("orders").select("*").eq("id", editingOrderId).single();
                if (beforeError) throw beforeError;
                // Approved, cancelled or sent while it was being edited? The time limit is not
                // checked again: it was open when the edit began.
                if (!canEditB2b(orderBefore, isMerchandiser ? "merchandiser" : "executive", 0)) {
                    throw new Error("This order was approved, cancelled or sent while you were editing it, so these changes were not saved. Open the order again to see where it stands.");
                }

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

                if (!autoApprove) await logB2bApproval(editingOrderId, "resubmitted", user?.email);
            } else {
                // ===== NEW ORDER: INSERT =====
                const alreadyNo = placedAs(orderPayload.items);
                if (alreadyNo) throw new Error(`This order was already placed as ${alreadyNo}. It was not saved a second time.`);
                const offSale = await linesOffSale(orderPayload.items);
                if (offSale.length) throw new Error(offSaleMessage(offSale));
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
                rememberPlaced(orderPayload.items, finalOrderNo);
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

                if (!autoApprove) await logB2bApproval(insertedOrderData.id, "submitted", user?.email);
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
                title: isEdit ? "Order Updated!" : isStockOrder ? "Stock Order Created!" : isGifting ? (autoApprove ? "Partner Gift Created!" : "Partner Gift Submitted!") : autoApprove ? "Order Created!" : "Order Submitted!",
                message: (isEdit
                    ? `Order #${resultOrderNo} has been updated${autoApprove ? "." : " and resubmitted for approval."}${pieceWarning}`
                    : isStockOrder
                        ? `Stock order #${resultOrderNo} has been created.`
                        : autoApprove
                            ? `Order #${resultOrderNo} has been created. No approval is needed.`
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
            showPopup({ title: "Order Not Saved", message: err.message || "Failed to submit order.", type: "error" });
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleBack = () => navigate("/b2b-order-details");

    const askLeave = useLeaveB2b(showPopup);

    // PopupComponent renders even while data is missing: the success and error
    // messages are what tell the user an order was placed, and what navigates
    // away afterwards. A stock order has no vendorData at all.
    if (!productData || !detailsData || (!isStockOrder && !vendorData)) {
        return <div className="of of-b2b">{PopupComponent}<p className="of-loading" role="status">Loading the order</p></div>;
    }

    const contact = vendorData?.primaryContact;
    const submitText = isSubmitting ? "Saving the order"
        : isStockOrder ? "Create Stock Order"
            : editingOrderId ? (approvesItself ? "Update Order" : "Resubmit for Approval")
                : approvesItself ? "Create Order" : "Submit for Approval";

    return (
        <div className="of of-b2b">
            {PopupComponent}
            {codeCanPick && (
                <CodeProducts open={codeDrawer} codes={[{ code: collectorCode, label: `${collectorCode} · ${collectorDiscount}% off, after the markdown` }]}
                    items={items} skip={skip} problem={codesBlock} split={codeSplit?.lines || []}
                    figures={[
                        { label: "Total at MRP", amount: grandTotal },
                        markdownAmount > 0 && { label: "Markdown", amount: markdownAmount, note: `${discountPercent}% on every product` },
                        { label: "Collector code", amount: collectorDiscountAmount, note: shareNote(collectorDiscountAmount, grandTotal) },
                        { label: "Order total", amount: finalTotal, main: true },
                    ].filter(Boolean)}
                    onToggle={(code, index) => { const off = skip[code] || []; setCodeSkip({ ...skip, [code]: off.includes(index) ? off.filter((i) => i !== index) : [...off, index] }); }}
                    onAll={(code, on) => setCodeSkip({ ...skip, [code]: on ? [] : noLines(items) })}
                    onClose={() => { if (!codesBlock) setCodeDrawer(false); }} />
            )}
            {isSubmitting && (
                <div className="of-veil is-centre"><div className="of-busy" role="status"><LogoLoader /><p>Saving the order</p></div></div>
            )}
            <B2bTop title={isStockOrder ? "Review Stock Order" : isGifting ? "Review Gift" : "Review Order"} step={3} stock={isStockOrder}
                onBack={isSubmitting ? undefined : handleBack} onLogo={isSubmitting ? undefined : askLeave} />

            <div className="of-body">
                <div className="of-head">
                    <ForWhom vendorData={vendorData} stock={isStockOrder} />
                    {editingOrderId && (
                        <div className="of-note"><span><b>Editing {savedOrder?.order_no || "a saved order"}.</b> {approvesItself ? "Your changes are approved straight away." : "It goes back for approval when you save."}</span></div>
                    )}
                    {pieceSync?.blocked.length > 0 && (
                        <div className="of-note is-problem" role="alert"><span><b>This edit can't be saved.</b> {pieceSync.blocked.map((b) => `${b.barcode} ${b.why}`).join(". ")}.</span></div>
                    )}
                </div>
                <main className="of-main">
                    {piecesLeaving && (
                        <Section title="Pieces that change" hint="These pieces already have barcodes, so a reason is kept with the change.">
                            <dl className="of-facts of-leaving">
                                <Fact label="Removed">{pieceSync.remove.map((x) => x.barcode).join(", ")}</Fact>
                                <Fact label="Renamed">{pieceSync.relabel.map((r) => r.label).join(", ")}</Fact>
                            </dl>
                            <Field label="Reason for this change" required>
                                <input type="text" className="of-input" aria-label="Reason for this change" value={pieceReason} onChange={(e) => setPieceReason(e.target.value)} placeholder="Why are these pieces changing?" />
                            </Field>
                        </Section>
                    )}

                    <Section title={`Products (${items.length})`}>
                        <PreviewItems items={items} showPrices={!isStockOrder} showEach />
                    </Section>

                    <Section title={isGifting ? "Gift and delivery" : "Order and delivery"}>
                        <dl className="of-facts">
                            {isStockOrder ? <Fact label="Raised by">{salespersonName || user?.email}</Fact> : <Fact label="Merchandiser">{merchandiser}</Fact>}
                            {!isStockOrder && !isGifting && (
                                <>
                                    <Fact label="PO number">{poNumber}</Fact>
                                    <Fact label="Order type">{orderType}</Fact>
                                    <Fact label="Markdown">{`${discountPercent}%`}</Fact>
                                    <Fact label="Collector code">{collectorDiscount > 0 ? (
                                        <>
                                            {`${collectorCode} (${collectorDiscount}%)`}
                                            {codeCanPick && <> · <button type="button" className="of-link" onClick={() => setCodeDrawer(true)}>{reach.on === reach.of ? "on all products" : reach.on === 0 ? "choose products" : `on ${reach.on} of ${reach.of} products`}</button></>}
                                        </>
                                    ) : null}</Fact>
                                </>
                            )}
                            {isGifting && (
                                <>
                                    <Fact label="Recipient">{vendorData.recipientName}</Fact>
                                    <Fact label="Recipient's phone">{vendorData.recipientContact}</Fact>
                                    <Fact label="Recipient's email">{vendorData.recipientEmail}</Fact>
                                    <Fact label="Purpose">{vendorData.finalPurpose}</Fact>
                                    <Fact label="Our point of contact">{vendorData.pocName}</Fact>
                                </>
                            )}
                            <Fact label="Mode of delivery">{isStockOrder ? B2B_STOCK_DELIVERY.mode_of_delivery : (storeNameOf(productData.modeOfDelivery) || "B2B Store")}</Fact>
                            <Fact label="Delivery address">{deliveryAddress === "N/A" ? "Not added for this partner" : deliveryAddress}</Fact>
                            <Fact label="Priority">{productData.orderFlag === "Urgent" ? `Urgent${productData.urgentReason ? `: ${productData.urgentReason}` : ""}` : null}</Fact>
                            <Fact label="Attachments">{productData.attachments?.length || null}</Fact>
                            {remarks && <div className="is-wide"><dt>Remarks</dt><dd>{remarks}</dd></div>}
                            {orderNotes && <div className="is-wide"><dt>Delivery notes</dt><dd>{orderNotes}</dd></div>}
                        </dl>
                    </Section>

                    {!isStockOrder && (
                        <Section title="Partner">
                            <dl className="of-facts">
                                <Fact label="Name">{vendor?.store_brand_name}</Fact>
                                <Fact label="Code">{vendor?.vendor_code}</Fact>
                                <Fact label="Location">{vendor?.location}</Fact>
                                <Fact label="GST number">{vendor?.gst_number}</Fact>
                                <Fact label="Payment terms">{vendor?.payment_terms}</Fact>
                                <Fact label="Contact">{contact && [contact.contact_name, contact.contact_phone, contact.contact_email].filter(Boolean).join(" · ")}</Fact>
                            </dl>
                        </Section>
                    )}
                </main>

                <aside className="of-side">
                    <section className="of-card of-summary">
                        <div className="of-card-head"><div><h2>Order summary</h2></div></div>
                        <B2bTotals amounts={{ subtotal, taxes, grandTotal, pieces: totalQuantity }} vendorData={vendorData} stock={isStockOrder} gifting={isGifting} items={items} skip={skip} />
                        {exceedsCredit && (
                            <div className="of-note" role="status"><span><b>Over the credit limit.</b> This order takes the partner past the limit{approvesItself ? "." : " and will need approval."}</span></div>
                        )}
                        <p className="of-balance">
                            {isStockOrder ? "No approval needed. It goes straight into production and its barcodes are made when you save."
                                : approvesItself ? (senior ? "No approval needed: an order of a single piece is approved straight away." : "No approval needed: an order saved by a merchandiser is approved straight away.")
                                    : "A merchandiser approves this order. You are told when it is approved."}
                        </p>
                    </section>
                    <div className="of-actions">
                        <ActionsTotal grandTotal={grandTotal} vendorData={vendorData} stock={isStockOrder} gifting={isGifting} pieces={totalQuantity} items={items} skip={skip} />
                        <button type="button" className="of-btn is-primary" onClick={handleSubmit} disabled={isSubmitting}>{submitText}</button>
                    </div>
                </aside>
            </div>
        </div>
    );
}
