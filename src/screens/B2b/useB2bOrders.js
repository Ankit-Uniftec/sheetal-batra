import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { addReturned, fetchReturned } from "../../utils/partnerCredit";
import { B2B_ORDER_COLUMNS } from "./b2bModel";

/** Every B2B order `narrow` lets through, newest first, with their partners by id. */
async function loadB2bOrders(narrow = (q) => q, columns = B2B_ORDER_COLUMNS) {
  // Paged past Supabase's 1000-row limit; the id settles orders saved in the same moment.
  const { data, error } = await fetchAllRows("orders", (q) => narrow(q.select(columns).eq("is_b2b", true))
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
  return { orders: addReturned(orders, await fetchReturned()), partners };
}

/**
 * The same, for a page. `key` null waits; a new key loads again. A failed refresh keeps what is on screen.
 * @param {string} [more]  extra order columns this page needs
 */
export default function useB2bOrders(key, narrow, more) {
  const columns = more ? `${B2B_ORDER_COLUMNS}, ${more}` : B2B_ORDER_COLUMNS;
  const [state, setState] = useState({ loading: true, error: "", orders: [], partners: {} });
  const load = useCallback(async () => {
    if (!key) return;
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const found = await loadB2bOrders(narrow, columns);
      setState({ loading: false, error: "", ...found });
    } catch (e) {
      console.error("B2B orders not loaded:", e);
      setState((s) => ({ ...s, loading: false, error: "The orders could not be loaded. Please try again." }));
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  /** Read one order again after something was done to it. */
  const refresh = useCallback(async (id) => {
    const [{ data }, returned] = await Promise.all([supabase.from("orders").select(columns).eq("id", id).maybeSingle(), fetchReturned(id)]);
    if (!data) return;
    const [row] = addReturned([data], returned);
    setState((s) => ({ ...s, orders: s.orders.map((o) => (o.id === id ? row : o)) }));
  }, [columns]);
  return { ...state, load, refresh };
}
