import { supabase } from "../lib/supabaseClient";

/**
 * The history of a B2B order's approval: one row for each step, never changed.
 * The order itself holds where it stands now (approval_status, approved_by,
 * rejection_reason), so a row that can't be saved never stops the order.
 * @param {"submitted"|"resubmitted"|"approved"|"rejected"} action
 */
export async function logB2bApproval(orderId, action, email, reason) {
  const by = email || "unknown";
  const { error } = await supabase.from("b2b_approvals").insert([{ order_id: orderId, action, action_by: by, action_by_email: by, reason: reason || null }]);
  if (error) console.warn("Approval history not saved:", error.message);
}
