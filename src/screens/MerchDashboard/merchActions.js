// ============================================================
// B2B Merchandiser dashboard: everything that changes an order, its approval
// or a warehouse. Each step reads the record again first, so a decision is
// never made from an old copy, and throws a message a person can read.
// ============================================================
import { supabase } from "../../lib/supabaseClient";
import { logB2bApproval } from "../../utils/b2bApprovalLog";
import { enrichComponentsWithMovements } from "../../utils/barcodeService";
import { checkB2bRole } from "../../utils/b2bRoleGuard";
import { cancelOrder } from "../../utils/cancelOrder";
import { NOTIFICATION_TYPES, sendNotification } from "../../utils/notificationService";
import { updatePartnerCredit } from "../../utils/partnerCredit";
import { revokeBlock } from "../../utils/postDispatch";
import { approvalOf, isFinished } from "../B2b/b2bModel";
import { cancelBlock } from "./merchModel";

const PIECE_COLUMNS = "id, order_id, barcode, component_type, component_label, current_stage, previous_stage, item_index, is_outside_wh, re_journey_count, stage_pass_counts";
const PIECE_ORDER = { top: 0, bottom: 1, dupatta: 2, extra: 3 };

/** One order's pieces, by product, then top, bottom, dupatta, extras. */
export async function loadPieces(orderId) {
  const { data, error } = await supabase.from("order_components").select(PIECE_COLUMNS).eq("order_id", orderId);
  if (error) throw error;
  return (await enrichComponentsWithMovements(data || []))
    .sort((a, b) => (a.item_index ?? 0) - (b.item_index ?? 0) || (PIECE_ORDER[a.component_type] ?? 9) - (PIECE_ORDER[b.component_type] ?? 9));
}

async function readOrder(id) {
  const { data, error } = await supabase.from("orders").select("*").eq("id", id).single();
  if (error || !data) throw new Error("The order could not be read. Please try again.");
  return data;
}

/**
 * Approve or reject an order.
 * @returns {Promise<{ already?: string, warning?: string }>} `already`: someone decided it first; nothing was saved
 */
export async function decideOrder(orderId, approve, reason, email) {
  if (!(await checkB2bRole(["merchandiser"])).ok) throw new Error("Only a merchandiser can approve or reject an order.");
  const now = await readOrder(orderId);
  // Another merchandiser may have decided, or the order may be cancelled: never decide (or count credit) twice.
  if (approvalOf(now) !== "pending") return { already: approvalOf(now) };
  if (isFinished(now)) return { already: String(now.status || "").toLowerCase() };
  const approval_status = approve ? "approved" : "rejected";
  const note = reason.trim();
  const { data: saved, error } = await supabase.from("orders").update({
    approval_status, approved_by: email || "unknown", approved_at: new Date().toISOString(),
    // The person who placed the order reads this on their dashboard.
    rejection_reason: approve ? null : note,
  }).eq("id", orderId).select("id");
  if (error) throw error;
  if (!saved?.length) throw new Error("The order was not changed. Please refresh and try again.");

  await logB2bApproval(orderId, approval_status, email, note);
  const warning = await updatePartnerCredit(now, { ...now, approval_status });
  if (approve) {
    // The order enters production: make its barcodes. Safe to run twice, and never undoes the approval.
    try {
      const { ensureOrderComponents } = await import("../../utils/barcodeService");
      await ensureOrderComponents(now);
    } catch (e) { console.warn("B2B barcodes not made yet:", e.message); }
  } else {
    sendNotification(NOTIFICATION_TYPES.B2B_ORDER_REJECTED, { orderId, orderNo: now.order_no, metadata: { client_name: now.delivery_name, rejected_by: email } });
  }
  return { warning };
}

/** Cancel or revoke an order. The rule is checked again on the order as it is now. */
export async function stopOrder(orderId, { revoke, reason, anytime, by, email }) {
  const [now, pieces] = await Promise.all([readOrder(orderId), loadPieces(orderId)]);
  const blocked = revoke ? revokeBlock(now) : cancelBlock(now, pieces, anytime);
  if (blocked) throw new Error(blocked.message);
  return cancelOrder(now, reason.trim(), { status: revoke ? "revoked" : "cancelled", cancelledBy: by || "", email: email || "" });
}

// ------------------------------------------------------------ WAREHOUSES
const must = ({ error, data }) => { if (error) throw error; return data; };
const stamp = () => new Date().toISOString();

/**
 * Save a warehouse and its stock.
 * @param {object|null} before  the warehouse being changed, with `lines` (its stock rows) as they were
 * @param {{ id?: string, product_id: string, quantity: number }[]} lines
 */
export async function saveWarehouse(before, { name, location }, lines) {
  const row = { name: name.trim(), location: location.trim() };
  if (!before) {
    const wh = must(await supabase.from("warehouses").insert(row).select().single());
    if (lines.length) must(await supabase.from("warehouse_stock").insert(lines.map((l) => ({ warehouse_id: wh.id, product_id: l.product_id, quantity: l.quantity }))));
    return wh;
  }
  must(await supabase.from("warehouses").update(row).eq("id", before.id));
  const kept = new Set(lines.map((l) => l.id).filter(Boolean));
  const gone = before.lines.filter((l) => !kept.has(l.id)).map((l) => l.id);
  if (gone.length) must(await supabase.from("warehouse_stock").delete().in("id", gone));
  for (const l of lines) {
    const old = before.lines.find((x) => x.id === l.id);
    // Only what was changed here: a count someone else changed meanwhile stays theirs.
    if (old && Number(old.quantity) === l.quantity) continue;
    // eslint-disable-next-line no-await-in-loop
    must(old
      ? await supabase.from("warehouse_stock").update({ quantity: l.quantity, updated_at: stamp() }).eq("id", l.id)
      : await supabase.from("warehouse_stock").insert({ warehouse_id: before.id, product_id: l.product_id, quantity: l.quantity }));
  }
  return { ...before, ...row };
}

/** Move stock from one warehouse to another and record the transfer. */
export async function transferStock({ from, to, lines, notes, email }) {
  // The counts as they are now, before anything is written.
  const rows = must(await supabase.from("warehouse_stock").select("id, warehouse_id, product_id, quantity")
    .in("warehouse_id", [from, to]).in("product_id", lines.map((l) => l.product_id)));
  const at = (wh, product) => rows.find((r) => r.warehouse_id === wh && r.product_id === product);
  const short = lines.find((l) => (at(from, l.product_id)?.quantity || 0) < l.quantity);
  if (short) throw new Error(`"${short.name}" has only ${at(from, short.product_id)?.quantity || 0} in stock there now.`);

  const rec = must(await supabase.from("stock_exchanges")
    .insert({ from_warehouse_id: from, to_warehouse_id: to, created_by: email || "unknown", notes: notes.trim() || null, status: "completed" }).select().single());
  must(await supabase.from("stock_exchange_items").insert(lines.map((l) => ({ exchange_id: rec.id, product_id: l.product_id, quantity: l.quantity }))));
  for (const l of lines) {
    const src = at(from, l.product_id);
    const dst = at(to, l.product_id);
    /* eslint-disable no-await-in-loop */
    must(await supabase.from("warehouse_stock").update({ quantity: src.quantity - l.quantity, updated_at: stamp() }).eq("id", src.id));
    must(dst
      ? await supabase.from("warehouse_stock").update({ quantity: dst.quantity + l.quantity, updated_at: stamp() }).eq("id", dst.id)
      : await supabase.from("warehouse_stock").insert({ warehouse_id: to, product_id: l.product_id, quantity: l.quantity }));
    /* eslint-enable no-await-in-loop */
  }
}
