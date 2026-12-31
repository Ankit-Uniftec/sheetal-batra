import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Logo from "../../images/logo.png";
import { supabase } from "../../lib/supabaseClient";
import { B2B_ROLES, checkB2bRole } from "../../utils/b2bRoleGuard";
import { Drawer } from "../CeoDashboard/CeoUi";
import { Loading } from "../ProductionManager/PmCommon";
import "../CeoDashboard/CeoMakeover.css";
import "../GMDashboard/GmMakeover.css";
import "../ProductionManager/PmMakeover.css";
import "../SaDashboard/SaMakeover.css";
import "./b2b.css";
import { B2bShortList } from "./B2bOrders";
import { B2bOrderDrawer } from "./B2bOrderBody";

export const OFFLINE = "Your access could not be checked. Check the connection and try again.";

/**
 * Who is here, and may they be? A check that could not be completed (no
 * connection) shows "Try again"; only a real "no" signs the person out.
 */
export function useB2bGate(roles = B2B_ROLES) {
  const navigate = useNavigate();
  const [gate, setGate] = useState({ status: "checking" });
  const check = useCallback(async () => {
    setGate({ status: "checking" });
    const r = await checkB2bRole(roles);
    if (r.ok) { setGate({ status: "ok", user: r.user, role: r.role, senior: r.senior }); return; }
    if (r.reason === "unavailable") { setGate({ status: "offline" }); return; }
    if (r.reason === "denied") await supabase.auth.signOut();
    navigate("/login", { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { check(); }, [check]);
  return { ...gate, check };
}

/** Back walks to the screen the person came from; `fallback` is for an address opened directly. */
export function useGoBack(fallback) {
  const navigate = useNavigate();
  return () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(fallback));
}

/** A B2B page of its own, without the dashboard's menu: Back, the logo and a title. */
export default function B2bFrame({ title, onBack, action, loading, problem, onRetry, children }) {
  return (
    <div className="ceo gm pm sa b2b is-solo">
      <main className="ceo-main">
        <div className="ceo-top">
          <button type="button" className="ceo-btn" onClick={onBack}><span aria-hidden="true">←</span> Back</button>
          <img src={Logo} alt="Sheetal Batra" className="b2b-logo" />
          <span className="b2b-top-title">{title}</span>
          <div className="ceo-top-end">{!loading && !problem && action}</div>
        </div>
        <div className="ceo-scroll">
          {problem ? (
            <div className="ceo-empty b2b-problem"><p>{problem}</p>{onRetry && <button type="button" className="ceo-btn is-primary" onClick={onRetry}>Try again</button>}</div>
          ) : loading ? <Loading /> : <div className="ceo-page">{children}</div>}
        </div>
      </main>
    </div>
  );
}

/**
 * Side panels on top of a page: a short list of orders, one order, and what a
 * dashboard adds of its own (`renderPanel(panel, { close, back })`, opened with openPanel).
 * @param {object}   [byId]      the orders as they are now, so an open list never shows an old state
 * @param {Function} [orderTools] what the dashboard adds to an order (see B2bOrderBody)
 * @param {number}   [version]   a new number reads the open order again
 */
export function useB2bPanels({ partners, role, showPopup, byId, orderTools, version, renderPanel }) {
  const [stack, setStack] = useState([]);
  const close = useCallback(() => setStack([]), []);
  const openOrder = useCallback((o) => setStack((s) => [...s, { id: o.id, seed: o }]), []);
  const openOrders = useCallback((list) => setStack((s) => [...s, { list }]), []);
  const openPanel = useCallback((extra) => setStack((s) => [...s, { extra }]), []);
  const stepBack = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const top = stack[stack.length - 1];
  const back = stack.length > 1 ? stepBack : undefined;
  let panel = null;
  if (top?.extra) {
    panel = renderPanel(top.extra, { close, back, done: stepBack });
  } else if (top?.list) {
    panel = (
      <Drawer wide title={top.list.title} sub={top.list.sub} onClose={close} onBack={back}>
        <B2bShortList orders={byId ? top.list.orders.map((o) => byId[o.id] || o) : top.list.orders} partners={partners} title={top.list.title} onOpen={openOrder} />
      </Drawer>
    );
  } else if (top) {
    panel = <B2bOrderDrawer key={top.id} id={top.id} seed={top.seed} role={role} showPopup={showPopup} tools={orderTools} version={version} onClose={close} onBack={back} />;
  }
  return { openOrder, openOrders, openPanel, stepBack, close, panel };
}
