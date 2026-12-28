import { designColour, designLineFields } from "./designOrderLine";

const named = (colors, n) => (colors || []).find((c) => String(c.name).toLowerCase() === String(n || "").toLowerCase()) || { name: n || "", hex: "" };

/** The choice of an accessory as the design rules read it. */
export const accessoryChoice = ({ product, colour = "", style = null, size = "" }) => ({
  colour, size, fabric: style?.fabric || "", top: style?.top || product?.default_top || "", bottom: "", dupatta: "", extra: "",
});

/**
 * An accessory as an order line, for the retail and the B2B form.
 * @param design null for a one-off piece, which is sold as it is
 * @param goesWith { id, name } of the product it is added with, or null
 */
export function accessoryLine({ id, product, design, colour, style, size, quantity, ready = false, place, settings, colors, deliveryDate, goesWith = null, noPrice = false }) {
  const choice = accessoryChoice({ product, colour, style, size });
  const shown = colour || (design ? "" : product.default_color || "");
  const own = named(colors, shown);
  const row = design ? designColour(design, colour) : null;
  const fields = design ? designLineFields(design, choice, settings, { ready }) : {};
  return {
    _id: id, product_id: product.id, product_name: product.name, sku_id: product.sku_id,
    color: own, top: choice.top, top_color: row?.top_color?.name ? row.top_color : own,
    bottom: "", bottom_color: { name: "", hex: "" }, includes_dupatta: false, dupatta_color: null,
    extras: [], extras_per_piece: true, additionals: [], size, quantity,
    price: Math.round(Number(product.base_price) || 0), discount_exempt: Number(product.discount_exempt_amount) || 0,
    measurements: {}, image_url: product.image_url || null, notes: "",
    isKids: false, category: "Women", is_custom_piece: product.is_custom_piece === true,
    accessory_type: product.accessory_type, delivery_date: deliveryDate,
    order_type: "Standard", payment_order_type: "Standard",
    sync_enabled: false, shopify_product_id: product.shopify_product_id || null,
    ...fields,
    ...(design ? { design_extra: null, order_type: fields.payment_order_type } : {}),
    ...(place !== undefined ? { stock_place: place } : {}),
    ...(goesWith ? { goes_with: goesWith } : {}),
    ...(noPrice ? { price: 0 } : {}),
  };
}
