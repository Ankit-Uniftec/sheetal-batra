import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { fetchAllRows } from "../../utils/fetchAllRows";
import { runLimited } from "../../utils/fetchAllRowsParallel";
import { fetchPostDispatchActions, groupActionsByOrder } from "../../utils/postDispatch";
import { isCancelled, normStatus } from "../SaDashboard/saModel";
import { approvalOf, awaitsApproval } from "../B2b/b2bModel";
import useB2bOrders from "../B2b/useB2bOrders";
import { loadPieces } from "./merchActions";

// ============================================================
// What the Merchandiser dashboard reads: every B2B order, the partners in
// full, the size charts, what was recorded after dispatch, and where the
// pieces of running orders are (for "late" and "can still be cancelled").
// ============================================================

// On top of what every B2B list reads.
const MORE = "legacy_order_no, delivery_name, order_notes, delivery_notes, markdown_percent, cancellation_reason, cancelled_at, dispatched_at, warehouse_stage_updated_at";
const LEFT = new Set(["delivered", "completed", "dispatched"]);
/** Only these can still be late or be stopped, so only their pieces matter. */
const isRunning = (o) => approvalOf(o) === "approved" && !isCancelled(o) && !LEFT.has(normStatus(o.status)) && o.warehouse_stage !== "dispatched";

async function readPieces(ids) {
  const groups = [];
  for (let i = 0; i < ids.length; i += 100) groups.push(ids.slice(i, i + 100));
  const found = await runLimited(groups.map((g) => () => fetchAllRows("order_components", (q) => q.select("id, order_id, current_stage, is_outside_wh").in("order_id", g).order("id"))), 4);
  const bad = found.find((r) => r.error);
  if (bad) throw bad.error;
  const by = {};
  found.flatMap((r) => r.data).forEach((c) => { (by[c.order_id] = by[c.order_id] || []).push(c); });
  return by;
}

/** The last rejection of each of these orders: they were corrected and sent again. */
async function readRejections(ids) {
  const groups = [];
  for (let i = 0; i < ids.length; i += 100) groups.push(ids.slice(i, i + 100));
  const found = await runLimited(groups.map((g) => () => fetchAllRows("b2b_approvals", (q) => q.select("id, order_id, reason, created_at").eq("action", "rejected").in("order_id", g).order("created_at").order("id"))), 4);
  const bad = found.find((r) => r.error);
  if (bad) throw bad.error;
  return Object.fromEntries(found.flatMap((r) => r.data).map((a) => [a.order_id, a]));
}

export default function useMerchData(enabled) {
  const base = useB2bOrders(enabled ? "all" : null, undefined, MORE);
  const { orders, load: loadOrders, refresh } = base;
  const [vendors, setVendors] = useState([]);
  const [charts, setCharts] = useState([]);
  const [actions, setActions] = useState([]);
  const [pieces, setPieces] = useState({});
  const [rejectedBefore, setRejectedBefore] = useState({});
  const [failed, setFailed] = useState("");
  const [version, setVersion] = useState(0);

  const loadPartners = useCallback(async () => {
    const [v, c] = await Promise.all([
      fetchAllRows("vendors", (q) => q.select("*").eq("is_active", true).order("store_brand_name", { ascending: true }).order("id")),
      supabase.from("size_charts").select("*").eq("is_active", true).order("name", { ascending: true }),
    ]);
    if (v.data) setVendors(v.data);
    if (c.data) setCharts(c.data);
    setFailed(v.error || c.error ? "The partners could not be loaded in full. Tap Refresh." : "");
  }, []);
  // Without this list the orders still show; only what was recorded after dispatch is missing.
  const loadActions = useCallback(() => fetchPostDispatchActions().then(setActions).catch((e) => console.warn("Post dispatch actions not loaded:", e.message)), []);
  useEffect(() => { if (enabled) { loadPartners(); loadActions(); } }, [enabled, loadPartners, loadActions]);

  // After the orders are on screen: a page never waits for the pieces.
  const running = useMemo(() => orders.filter(isRunning).map((o) => o.id).sort().join(","), [orders]);
  useEffect(() => {
    if (!running) return undefined;
    let off = false;
    readPieces(running.split(",")).then((by) => { if (!off) setPieces(by); }).catch((e) => console.warn("Pieces not loaded:", e.message));
    return () => { off = true; };
  }, [running, version]);

  const waiting = useMemo(() => orders.filter(awaitsApproval).map((o) => o.id).sort().join(","), [orders]);
  useEffect(() => {
    if (!waiting) return undefined;
    let off = false;
    readRejections(waiting.split(",")).then((by) => { if (!off) setRejectedBefore(by); }).catch((e) => console.warn("Earlier rejections not loaded:", e.message));
    return () => { off = true; };
  }, [waiting, version]);

  /** Something was done to this order: read it, its partner's credit and its pieces again. */
  const changed = useCallback(async (id, { actions: withActions } = {}) => {
    await Promise.all([refresh(id), loadPartners(), withActions && loadActions(), loadPieces(id).then((list) => setPieces((p) => ({ ...p, [id]: list }))).catch(() => {})]);
    setVersion((v) => v + 1);
  }, [refresh, loadPartners, loadActions]);
  const load = useCallback(() => { loadOrders(); loadPartners(); loadActions(); setVersion((v) => v + 1); }, [loadOrders, loadPartners, loadActions]);

  const byId = useMemo(() => Object.fromEntries(orders.map((o) => [o.id, o])), [orders]);
  const vendorsById = useMemo(() => Object.fromEntries(vendors.map((v) => [v.id, v])), [vendors]);
  const actionsByOrder = useMemo(() => groupActionsByOrder(actions), [actions]);
  return { ...base, failed, vendors, setVendors, vendorsById, charts, actions, actionsByOrder, pieces, rejectedBefore, byId, version, loadPartners, changed, load };
}

/** Units sent, sold, left and lost on consignment, for all partners together. */
export async function readConsignment() {
  const { data, error } = await fetchAllRows("consignment_inventory", (q) => q.select("quantity_sent, quantity_sold, quantity_remaining, quantity_lost"));
  if (error) throw error;
  const sum = (k) => data.reduce((s, c) => s + (c[k] || 0), 0);
  return { sent: sum("quantity_sent"), sold: sum("quantity_sold"), remaining: sum("quantity_remaining"), lost: sum("quantity_lost") };
}
