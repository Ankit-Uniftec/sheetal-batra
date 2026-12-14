import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { newestLogin } from "../../lib/tabLogin";
import SafShell from "../../components/saFlow/SafShell";
import { usePopup } from "../../components/Popup";
import { startOrderMode } from "../../utils/orderMode";
import { forgetCustomerInsights } from "../../utils/customerInsights";
import "./OrderPlaced.css";

export default function OrderPlaced() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showPopup, PopupComponent } = usePopup();
  const order = location.state?.order;
  // Advance proof outcome (Release 12) — uploaded by ReviewDetail right after
  // the order was inserted. { saved, failed[] } or undefined when none picked.
  const advanceProof = location.state?.advanceProof;
  const [restoring, setRestoring] = useState(false);

  const handleBackToDashboard = async () => {
    if (restoring) return;
    setRestoring(true);

    // Strategy: switch the active Supabase session from the customer back to the SA/SM
    // by calling setSession() with the cached SA tokens (do NOT signOut() first —
    // that would fire SIGNED_OUT, set user=null in AuthContext, and PrivateRoute
    // would redirect us to /login before setSession() can restore).
    try {
      const raw = sessionStorage.getItem("associateSession");
      const saved = raw ? newestLogin(JSON.parse(raw)) : null;
      const expectedEmail = saved?.user?.email?.toLowerCase();
      const returnDashboard = sessionStorage.getItem("returnDashboard") || "/AssociateDashboard";

      // Helper: clear all order-flow session keys
      const clearOrderFlowKeys = () => {
        sessionStorage.removeItem("associateSession");
        sessionStorage.removeItem("returnToAssociate");
        sessionStorage.removeItem("returnDashboard");
        sessionStorage.removeItem("currentSalesperson");
        sessionStorage.removeItem("screen4FormData");
        sessionStorage.removeItem("screen6FormData");
      };

      if (saved?.access_token && saved?.refresh_token) {
        const { data, error } = await supabase.auth.setSession({
          access_token: saved.access_token,
          refresh_token: saved.refresh_token,
        });

        // Verify the swap actually happened — data.session should exist and the user
        // should match the saved associate (sanity check against stale tokens)
        const restoredEmail = data?.session?.user?.email?.toLowerCase();
        const swappedOk = !error && data?.session
          && (!expectedEmail || expectedEmail === restoredEmail);

        if (swappedOk) {
          // Success: navigate back to the SA's dashboard with their session restored
          sessionStorage.setItem("requirePasswordVerificationOnReturn", "true");
          sessionStorage.removeItem("associateSession");
          sessionStorage.removeItem("returnToAssociate");
          navigate(returnDashboard, { replace: true });
          return;
        }

        // Swap failed — log details so the underlying cause is visible in the console
        console.error("Failed to restore associate session:", {
          error,
          hadSession: !!data?.session,
          expectedEmail,
          restoredEmail,
        });
      } else {
        console.warn("No associateSession found in sessionStorage — cannot restore SA session.");
      }

      // Fallback: clean up everything, sign out, and tell the user clearly
      clearOrderFlowKeys();
      try { await supabase.auth.signOut(); } catch (_) { /* ignore */ }

      showPopup({
        title: "Order Placed",
        message: "Your order was saved successfully. Please log in again to return to the dashboard.",
        type: "info",
        confirmText: "Ok",
        onConfirm: () => navigate("/login", { replace: true }),
      });
    } catch (e) {
      console.error("Logout restore error", e);
      sessionStorage.removeItem("associateSession");
      sessionStorage.removeItem("returnToAssociate");
      sessionStorage.removeItem("returnDashboard");
      try { await supabase.auth.signOut(); } catch (_) { /* ignore */ }
      navigate("/login", { replace: true });
    } finally {
      setRestoring(false);
    }
  };

  const back = (
    <button type="button" className="saf-btn" onClick={handleBackToDashboard} disabled={restoring}>
      {restoring ? "Opening the dashboard" : "Return to dashboard"}
    </button>
  );

  if (!order) {
    return (
      <SafShell title="No order to show" subtitle="Open your dashboard to see your orders." onLogo={handleBackToDashboard}>
        {PopupComponent}
        {back}
      </SafShell>
    );
  }

  const failed = advanceProof?.failed || [];
  // Another order for the same client: they are still signed in, so it opens
  // straight on the products. Nothing of the last order is carried over.
  const stock = order.is_stock_order === true;
  const anotherOrder = () => {
    if (restoring) return;
    forgetCustomerInsights();
    if (stock) startOrderMode("stock");
    else if (location.state?.exhibition) startOrderMode("exhibition", location.state.exhibition);
    else startOrderMode("client");
    navigate("/product", { replace: true, state: stock ? { isStockOrder: true } : null });
  };
  const firstName = String(order.delivery_name || "").trim().split(/\s+/)[0];
  return (
    <SafShell
      title="Your order is confirmed"
      subtitle="Thank you for choosing Sheetal Batra. Your order has been placed and is being thoughtfully crafted."
      onLogo={handleBackToDashboard}
    >
      {PopupComponent}
      <div className="op-no">
        <span>Order number</span>
        <b>{order.order_no}</b>
      </div>
      {advanceProof?.saved > 0 && !failed.length && <p className="op-line">Advance payment proof saved.</p>}
      {failed.length > 0 && (
        <p className="op-line is-warn">Advance proof not saved: {failed.join(", ")}. Add it later from Update Payment or the order page.</p>
      )}
      <button type="button" className="saf-btn" onClick={anotherOrder} disabled={restoring}>
        {stock ? "Place another stock order" : firstName ? `New order for ${firstName}` : "New order for this client"}
      </button>
      <button type="button" className="saf-btn is-plain" onClick={handleBackToDashboard} disabled={restoring}>
        {restoring ? "Opening the dashboard" : "Return to dashboard"}
      </button>
    </SafShell>
  );
}
