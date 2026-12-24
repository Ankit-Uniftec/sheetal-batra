// Helpers for splitting an order's gross/discount/final amounts across line items.
// The order-level `discount_amount` belongs to the WHOLE order, not any single item,
// so per-product reports must allocate it proportionally to each item's gross value.
//
// Important — both `item.price` and `discount_amount` are GST-inclusive numbers
// (item.price is the MRP, discount_amount is what we knocked off the MRP). The
// allocation basis must be on the SAME basis (item gross sum), not on the
// GST-stripped `subtotal` column — otherwise the ratio comes out > 1 and the
// discount gets inflated by the GST rate.
//
// ── EXTRAS AND ADDITIONALS COUNT TOWARD THE ITEM ──────────────────────────────
// `item.price` is deliberately the BASE price with extras excluded
// (ProductForm.js:2077 "Use base price without extras"); each extra/additional
// carries its own `price`. But `orders.grand_total` INCLUDES them — OrderDetails.js
// subtracts `extrasTotal` only to derive the discount base, because discount does
// not apply to extras.
//
// So an item's worth is (price × qty) + its extras + its additionals. Counting only
// price × qty silently drops real money: a ₹20,000 dupatta booked as an additional
// was invisible, and per-item finals did not sum to the order total. Anything that
// COLLECTS money per product (per-shipment balances) must not under-count, so the
// gross includes them.
//
// The DISCOUNT RATIO still uses the extras-free product subtotal, matching how the
// discount was actually calculated at order time.
//
// Example: a ₹10,000 kurta and a ₹5,000 saree on one order with ₹3,000 off.
//   - basis    = 15,000  (sum of item.price * quantity)
//   - kurta:    gross 10000, ratio 0.667, discount 2000, final 8000
//   - saree:    gross  5000, ratio 0.333, discount 1000, final 4000
//   - totals:   gross 15000, discount 3000, final 12000 (matches order.grand_total - discount)
//
// Use itemAmounts() for tables/CSVs that want all three numbers per item.
// Use itemFinalAmount() for charts that only need the one net number.

import { extrasTotalOf, lineTotalOf } from "./orderLine";

const sumPrices = (list) =>
    (list || []).reduce((s, x) => s + (Number(x?.price) || 0), 0);

// Extras count per piece, or once on lines from before that rule (orderLine.js).
// Additionals are priced per line.
export const itemExtrasTotal = (item) =>
    extrasTotalOf(item) + sumPrices(item?.additionals);

// The bare garment: what the order-level discount was calculated against.
const productOnlyOf = (item) =>
    Number(item?.price || 0) * Number(item?.quantity || 1);

const grossOf = (item) => productOnlyOf(item) + itemExtrasTotal(item);

export const orderItemsGross = (order) =>
    (order?.items || []).reduce((s, it) => s + grossOf(it), 0);

// Discount-allocation basis: extras-free, because discount never applied to extras.
const orderProductOnlyGross = (order) =>
    (order?.items || []).reduce((s, it) => s + productOnlyOf(it), 0);

/**
 * A B2B order: markdown and collector code come off the whole order, extras
 * included, and customisations are already inside `price`. So each line is worth
 * its share of what the partner pays.
 */
/**
 * A line's own collector-code discount, when the order saved one per line
 * (codes on chosen products, utils/codeScope.js). null on older orders.
 */
const ownCodeDiscount = (order, item) =>
    (order?.items || []).some((it) => it && it.code_discount != null) ? Math.max(0, Number(item?.code_discount) || 0) : null;

// B2B: a line's weight is what is left of it after the markdown and its own code.
// Older orders (no per-line code) share out by the line's full value, as before.
const b2bWeight = (order, item) => {
    const own = ownCodeDiscount(order, item);
    const gross = lineTotalOf(item);
    if (own == null) return gross;
    return Math.max(0, gross * (1 - (Number(order?.markdown_percent) || 0) / 100) - own);
};

const b2bItemAmounts = (order, item) => {
    const gross = lineTotalOf(item);
    const all = (order.items || []).reduce((s, it) => s + b2bWeight(order, it), 0);
    const net = order.net_total ?? order.grand_total_after_discount ?? order.grand_total;
    if (net == null) return { gross, discount: 0, final: gross };
    const final = all > 0 ? (b2bWeight(order, item) / all) * Math.max(0, Number(net) || 0) : 0;
    return { gross, discount: Math.max(0, gross - final), final };
};

export const itemAmounts = (order, item) => {
    if (order?.is_b2b === true) return b2bItemAmounts(order, item);
    const gross = grossOf(item);
    // Codes on chosen products: the line says exactly what came off it.
    const own = ownCodeDiscount(order, item);
    if (own != null) {
        const discount = Math.min(productOnlyOf(item), own);
        return { gross, discount, final: Math.max(0, gross - discount) };
    }
    const basis = orderProductOnlyGross(order);
    const orderDiscount = Number(order?.discount_amount || 0);
    const ratio = basis > 0 ? productOnlyOf(item) / basis : 0;
    // Cap at the garment's own price: a discount can wipe out the outfit but never
    // eats into the extras, which were never discounted in the first place.
    const discount = Math.min(productOnlyOf(item), orderDiscount * ratio);
    const final = Math.max(0, gross - discount);
    return { gross, discount, final };
};

export const itemFinalAmount = (order, item) => itemAmounts(order, item).final;

// Sum of every item's final — what the per-item numbers claim the order is worth.
// Compare against net_total before trusting a per-item split of money.
export const orderItemsFinal = (order) =>
    (order?.items || []).reduce((s, it) => s + itemAmounts(order, it).final, 0);
