import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";

/**
 * The pages of one order are filled in turn. After Back, the browser's Forward
 * button opened the next page with the order as it was BEFORE the change, and
 * it could be placed like that. A page now opens only when the one before it
 * was finished with its own button; otherwise it returns to the page before.
 *
 * Kept per tab. With nothing kept (an order open since before this was added),
 * the page opens as it always did.
 *
 * @param {string} flow "store" | "b2b"
 * @param {number} step this page's place in the order, from 1
 * @param {boolean} [first] the order starts on this page (it always opens)
 * @returns {{ stale: boolean, finish: (next?: number) => void }}
 */
const keyOf = (flow) => `sb-order-step-${flow}`;

export function openStep(flow, step, first = step === 1) {
  const open = Number(sessionStorage.getItem(keyOf(flow))) || 0;
  if (!first && open && open < step) return false;
  sessionStorage.setItem(keyOf(flow), String(step));
  return true;
}

export default function useOrderStep(flow, step, first) {
  const navigate = useNavigate();
  const [stale] = useState(() => !openStep(flow, step, first));
  useEffect(() => { if (stale) navigate(-1); }, [stale, navigate]);
  const finish = useCallback((next = step + 1) => sessionStorage.setItem(keyOf(flow), String(next)), [flow, step]);
  return { stale, finish };
}
