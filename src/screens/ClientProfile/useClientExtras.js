import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { defaultCfg, loadClientDetail, loadMe, loadSettings, loadTiers } from "../../utils/loyalty";

/**
 * What staff see besides the orders: later payments, the store credit history,
 * Collectors Circle and store visits. undefined = loading, null = could not be
 * read (the tab says so; the rest of the page still works).
 */
export default function useClientExtras({ staff, clientId, phone, orderIds, paidKey, creditKey }) {
  const [payments, setPayments] = useState(undefined);
  const [ledger, setLedger] = useState(undefined);
  const [circle, setCircle] = useState(undefined);
  const [visits, setVisits] = useState([]);
  const ids = orderIds.join(",");

  useEffect(() => {
    if (!staff) return undefined;
    let alive = true;
    (async () => {
      const list = ids ? ids.split(",") : [];
      const parts = [];
      for (let i = 0; i < list.length; i += 100) parts.push(list.slice(i, i + 100));
      const got = await Promise.all(parts.map((p) => supabase.from("order_payments").select("id, order_id, payment_mode, amount, paid_at").in("order_id", p)));
      if (alive) setPayments(got.some((g) => g.error) ? null : got.flatMap((g) => g.data || []));
    })().catch(() => { if (alive) setPayments(null); });
    return () => { alive = false; };
  }, [staff, ids, paidKey]);

  useEffect(() => {
    if (!staff || !clientId) { setLedger(clientId ? undefined : []); return undefined; }
    let alive = true;
    (async () => {
      const { data, error } = await supabase.from("store_credit_ledger").select("id, order_id, order_no, kind, amount, balance_after, created_at")
        .eq("profile_id", clientId).order("created_at", { ascending: false });
      if (alive) setLedger(error ? null : data || []);
    })().catch(() => { if (alive) setLedger(null); });
    return () => { alive = false; };
  }, [staff, clientId, creditKey]);

  useEffect(() => {
    if (!staff) return undefined;
    if (!clientId) { setCircle(null); return undefined; }
    let alive = true;
    setCircle(undefined);
    Promise.all([loadClientDetail(clientId), loadSettings(), loadTiers(), loadMe()])
      .then(([d, s, tiers, me]) => { if (alive) setCircle(d.error || !d.data ? null : { data: d.data, cfg: s.cfg || defaultCfg(), tiers, me }); })
      .catch(() => { if (alive) setCircle(null); });
    return () => { alive = false; };
  }, [staff, clientId]);

  const digits = String(phone || "").replace(/\D/g, "").slice(-10);
  useEffect(() => {
    if (!staff || digits.length < 10) { setVisits([]); return undefined; }
    let alive = true;
    supabase.from("walkins").select("id, created_at, source, sa_email").eq("phone", digits).order("created_at", { ascending: false })
      .then(({ data }) => { if (alive) setVisits(data || []); }, () => { /* no visits shown */ });
    return () => { alive = false; };
  }, [staff, digits]);

  return { payments, ledger, circle, visits };
}
