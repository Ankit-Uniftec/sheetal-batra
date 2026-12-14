import { useCallback, useEffect, useRef, useState } from "react";
import { orderStarted, saveOrderDraft } from "../utils/orderDraft";

const WAIT = 2500; // after the last change
const MAX_WAIT = 15000; // while the SA keeps typing

/**
 * Saves the order as a draft by itself. Call `touch()` after every change; the
 * save runs a moment later, and at once when the screen is left or hidden.
 * Failing never disturbs the SA: the order is still in this tab, and the next
 * change tries again.
 * @returns {{ touch: () => void, status: ""|"saving"|"saved"|"failed" }}
 */
export default function useAutoDraft({ customerId, enabled }) {
  const [status, setStatus] = useState("");
  const timer = useRef(null);
  const since = useRef(0);
  const alive = useRef(true);
  const args = useRef({});
  const stopped = useRef(false); // the order is being left: nothing more is saved
  args.current = { customerId, enabled: enabled && !stopped.current };

  const run = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = null;
    since.current = 0;
    const { customerId: id, enabled: on } = args.current;
    if (!on || !id || !orderStarted()) return;
    const show = (s) => { if (alive.current) setStatus(s); };
    show("saving");
    try { await saveOrderDraft(id); show("saved"); } catch (e) { console.warn("Auto save failed:", e.message); show("failed"); }
  }, []);

  const touch = useCallback(() => {
    if (!args.current.enabled) return;
    const now = Date.now();
    if (!since.current) since.current = now;
    clearTimeout(timer.current);
    timer.current = setTimeout(run, Math.max(0, Math.min(WAIT, since.current + MAX_WAIT - now)));
  }, [run]);

  useEffect(() => {
    alive.current = true;
    const onHide = () => { if (document.visibilityState === "hidden" && timer.current) run(); };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      alive.current = false;
      document.removeEventListener("visibilitychange", onHide);
      if (timer.current) run();
    };
  }, [run]);

  /** The order is being thrown away: forget the waiting save. */
  const stop = useCallback(() => { clearTimeout(timer.current); timer.current = null; stopped.current = true; args.current = { enabled: false }; }, []);

  return { touch, stop, status };
}
