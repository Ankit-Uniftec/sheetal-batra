import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { restoreAssociateSession } from "../../utils/restoreAssociateSession";
import { orderStarted, removeOrderDraft, saveOrderDraft } from "../../utils/orderDraft";

// ============================================================
// Leaving an order. Nothing is thrown away without asking: the SA stays, leaves
// and keeps the draft, or deletes it. Used by the products, payment and review
// screens (the logo, the back arrow of the first screen, and the tablet's own
// back button there).
// ============================================================

/**
 * @param {object} p
 * @param {string} [p.customerId]
 * @param {boolean} [p.canDraft] customer orders only
 * @param {boolean} [p.guardBack] also catch the browser / tablet back button
 * @param {() => void} [p.onDiscard] stops the auto save before the draft is deleted
 */
export default function useLeaveOrder({ customerId, canDraft = false, guardBack = false, onDiscard }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(""); // "keep" | "discard"
  const [error, setError] = useState("");
  const leaving = useRef(false);

  const go = useCallback(async () => {
    leaving.current = true;
    await restoreAssociateSession(navigate);
  }, [navigate]);

  const askLeave = useCallback(() => {
    if (leaving.current) return;
    setError("");
    if (orderStarted()) setOpen(true);
    else { onDiscard?.(); removeOrderDraft().then(go); } // everything was taken out again: no empty draft stays behind
  }, [go, onDiscard]);

  const keepAndLeave = useCallback(async () => {
    setBusy("keep");
    setError("");
    try {
      await saveOrderDraft(customerId);
    } catch (e) {
      console.error("Save draft error:", e);
      setBusy("");
      setError("The draft could not be saved. Check the internet and try again. Your order is still here.");
      setOpen(true);
      return;
    }
    onDiscard?.(); // it is saved: nothing more to save
    await go();
  }, [customerId, go, onDiscard]);

  const discard = useCallback(async () => {
    setBusy("discard");
    onDiscard?.();
    if (canDraft) await removeOrderDraft();
    await go();
  }, [canDraft, go, onDiscard]);

  // The back button of the browser or tablet: one extra history entry is kept
  // on this page, so "back" lands here and asks instead of leaving.
  useEffect(() => {
    if (!guardBack) return undefined;
    const hold = () => window.history.pushState({ ...window.history.state, orderGuard: true }, "");
    if (!window.history.state?.orderGuard) hold();
    const onPop = () => {
      if (leaving.current || window.history.state?.orderGuard) return;
      hold();
      askLeave();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [guardBack, askLeave]);

  const leaveDialog = open && (
    <div className="of-veil is-centre" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) setOpen(false); }}>
      <div className="of-ask" role="alertdialog" aria-modal="true" aria-labelledby="of-leave-title">
        <h2 id="of-leave-title">Leave this order?</h2>
        <p>{canDraft ? "Keep it and you can continue any time from Drafts on your dashboard." : "The products and details entered so far will be lost."}</p>
        {error && <p className="of-missing" role="alert">{error}</p>}
        <div className="of-ask-btns">
          <button type="button" className="of-btn is-primary" autoFocus onClick={() => setOpen(false)} disabled={!!busy}>Stay on this order</button>
          {canDraft && <button type="button" className="of-btn is-strong" onClick={keepAndLeave} disabled={!!busy}>{busy === "keep" ? "Saving the draft" : "Leave and keep the draft"}</button>}
          <button type="button" className="of-btn is-danger" onClick={discard} disabled={!!busy}>{busy === "discard" ? "Leaving" : canDraft ? "Delete the draft and leave" : "Discard and leave"}</button>
        </div>
      </div>
    </div>
  );

  return { askLeave, keepAndLeave, leaving: busy, leaveDialog };
}
