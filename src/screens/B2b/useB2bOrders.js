import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { B2B_ORDER_COLUMNS, isRejected } from "./b2bModel";

/**
 * Rejecting an order used to save the reason only in the approval record, not on
 * the order. For those orders, take it from there; if it can't be read the
 * order still shows, only with no reason.
 */
export async function withRejectionReasons(orders) {
  const missing = orders.filter((o) => isRejected(o) && !o.rejection_reason).map((o) => o.id);
  if (!missing.length) return orders;
  const notes = {};
  for (let i = 0; i < missing.length; i += 150) {
    const { data } = await supabase.from("b2b_approvals").select("order_id, notes").eq("status", "rejected").in("order_id", missing.slice(i, i + 150));
    (data || []).forEach((r) => { if (r.notes) notes[r.order_id] = r.notes; });
  }
  return orders.map((o) => (notes[o.id] ? { ...o, rejection_reason: notes[o.id] } : o));
}

/** Every B2B order `narrow` lets through, newest first, with their partners by id. */
async function loadB2bOrders(narrow = (q) => q) {
  // Paged past Supabase's 1000-row limit; the id settles orders saved in the same moment.
  const { data, error } = await fetchAllRows("orders", (q) => narrow(q.select(B2B_ORDER_COLUMNS).eq("is_b2b", true))
    .order("created_at", { ascending: false }).order("id", { ascending: true }));
  if (error) throw error;
  const orders = data || [];
  const ids = [...new Set(orders.map((o) => o.vendor_id).filter(Boolean))];
  const partners = {};
  // In groups: a few hundred ids in one address would be refused.
  for (let i = 0; i < ids.length; i += 150) {
    const { data: rows, error: e } = await supabase.from("vendors").select("id, store_brand_name, vendor_code, location").in("id", ids.slice(i, i + 150));
    if (e) throw e;
    (rows || []).forEach((p) => { partners[p.id] = p; });
  }
  return { orders: await withRejectionReasons(orders), partners };
}

/** The same, for a page. `key` null waits; a new key loads again. A failed refresh keeps what is on screen. */
export default function useB2bOrders(key, narrow) {
  const [state, setState] = useState({ loading: true, error: "", orders: [], partners: {} });
  const load = useCallback(async () => {
    if (!key) return;
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const found = await loadB2bOrders(narrow);
      setState({ loading: false, error: "", ...found });
    } catch (e) {
      console.error("B2B orders not loaded:", e);
      setState((s) => ({ ...s, loading: false, error: "The orders could not be loaded. Please try again." }));
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  return { ...state, load };
}
