import { supabase } from "../../lib/supabaseClient";
import { beginB2bEdit, giftingSessionFields, isPartnerGiftingRow } from "../../utils/b2bStockOrder";
import { STORES } from "../../utils/stores";
import { canEditB2b, remarksWithoutNotes } from "./b2bModel";

/** Everything the order form needs to reopen a saved order, as its three steps keep it. */
export function editSessionOf(order, partner) {
  const notes = order.delivery_notes || "";
  const gift = isPartnerGiftingRow(order) ? giftingSessionFields(order) : {};
  return {
    b2bVendorData: {
      selectedVendorId: partner.id,
      vendor: partner,
      vendorContacts: [],
      primaryContact: null,
      poNumber: order.po_number || "",
      merchandiser: order.merchandiser_name || "",
      orderType: order.b2b_order_type || "Buyout",
      discountPercent: order.markdown_percent || 0,
      // The collector code must come along, or saving the edit would remove the discount.
      collectorDiscount: order.discount_percent || 0,
      collectorCode: order.discount_code || "",
      collectorApplied: (order.discount_percent || 0) > 0,
      availableCredit: (partner.credit_limit || 0) - (partner.current_credit_used || 0),
      ...gift,
      remarks: remarksWithoutNotes(gift.remarks ?? order.comments, notes),
    },
    b2bProductFormData: {
      orderItems: order.items || [],
      deliveryDate: order.delivery_date || "",
      modeOfDelivery: order.mode_of_delivery || STORES[0].pickup,
      orderFlag: order.order_flag || "Normal",
      comments: "", // the next product's own note; the order's remarks are kept above
      attachments: order.attachments || [],
      urgentReason: order.urgent_reason || "",
      subtotal: order.subtotal || 0,
      taxes: order.taxes || 0,
      grandTotal: order.grand_total || 0,
      totalQuantity: order.total_quantity || 0,
    },
    // The address saved on the order stays, as long as the order stays with this partner.
    b2bOrderDetailsData: { deliveryAddress: order.delivery_address || "", savedAddress: { text: order.delivery_address || "", partnerId: partner.id }, orderNotes: notes },
  };
}

/**
 * Open a saved order in the order form. The order is read again first, so an
 * order approved or changed a minute ago is never edited from an old copy.
 */
export async function openB2bEdit(orderId, role, navigate) {
  const { data: order, error } = await supabase.from("orders").select("*").eq("id", orderId).single();
  if (error) throw new Error("The order could not be loaded. Please try again.");
  if (!canEditB2b(order, role)) throw new Error("This order has changed and can no longer be edited. Refresh to see where it stands.");
  const { data: partner, error: partnerError } = await supabase.from("vendors").select("*").eq("id", order.vendor_id).single();
  if (partnerError || !partner) throw new Error("The partner of this order could not be loaded. Please try again.");
  beginB2bEdit(order.id, order);
  Object.entries(editSessionOf(order, partner)).forEach(([k, v]) => sessionStorage.setItem(k, JSON.stringify(v)));
  navigate("/b2b-vendor-selection");
}
