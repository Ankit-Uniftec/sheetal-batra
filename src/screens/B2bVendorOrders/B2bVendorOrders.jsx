import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabaseClient";
import { usePopup } from "../../components/Popup";
import { canSeeOrderMoney } from "../../utils/productionPrivacy";
import { startNewB2bOrder } from "../../utils/b2bStockOrder";
import { Icon, PageHead, Tile, num } from "../CeoDashboard/CeoUi";
import { inr } from "../SaDashboard/SaCommon";
import { plural } from "../SaDashboard/saModel";
import B2bFrame, { OFFLINE, useB2bGate, useB2bPanels, useGoBack } from "../B2b/B2bFrame";
import B2bOrders from "../B2b/B2bOrders";
import useB2bOrders from "../B2b/useB2bOrders";
import { awaitsApproval, isB2bConsignment, isB2bSale, sumOf } from "../B2b/b2bModel";

/** One partner's record: undefined while reading, null when there is none. */
function usePartner(id) {
  const [state, setState] = useState({});
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    let off = false;
    setState({});
    supabase.from("vendors").select("*").eq("id", id).maybeSingle()
      .then(({ data, error }) => { if (!off) setState({ partner: data || null, failed: !!error }); });
    return () => { off = true; };
  }, [id, tries]);
  return { ...state, again: () => setTries((n) => n + 1) };
}

// One partner: who they are, what they have bought, and every order of theirs.
export default function B2bVendorOrders() {
  const navigate = useNavigate();
  const { vendorId } = useParams();
  const { showPopup, PopupComponent } = usePopup();
  const gate = useB2bGate();
  const goBack = useGoBack("/b2b-order-history");
  const id = gate.status === "ok" ? vendorId : null;
  const { partner, failed, again } = usePartner(id);
  const { loading, error, orders, partners, load } = useB2bOrders(id, (q) => q.eq("vendor_id", vendorId));
  const { openOrder, openOrders, panel } = useB2bPanels({ partners, role: gate.role, showPopup });

  const sales = useMemo(() => orders.filter(isB2bSale), [orders]);
  const consigned = useMemo(() => orders.filter(isB2bConsignment), [orders]);
  const waiting = useMemo(() => orders.filter(awaitsApproval), [orders]);
  const value = sumOf(sales);
  const money = canSeeOrderMoney(gate.role);

  const newOrder = () => {
    // A NEW order: drop any unfinished order or edit first, then choose this partner.
    startNewB2bOrder();
    sessionStorage.setItem("b2bVendorData", JSON.stringify({ selectedVendorId: vendorId, vendor: partner }));
    navigate("/b2b-vendor-selection");
  };

  const offline = gate.status === "offline";
  const missing = partner === null && !failed;
  const problem = (offline && OFFLINE) || (failed && "The partner could not be loaded. Please try again.") || (missing && "This partner could not be found.") || error;
  const retry = offline ? gate.check : () => { again(); load(); };

  return (
    <>
      {PopupComponent}
      <B2bFrame
        title="B2B Partner" onBack={goBack} loading={loading || !partner} problem={problem} onRetry={missing ? undefined : retry}
        action={<button type="button" className="ceo-btn is-primary" onClick={newOrder}><Icon name="plus" />New Order</button>}
      >
        {partner && (
          <>
            <div>
              <PageHead title={partner.store_brand_name} />
              <p className="b2b-partner-facts">
                {partner.vendor_code && <span>{partner.vendor_code}</span>}
                {partner.location && <span>{partner.location}</span>}
                {partner.gst_number && <span>GST {partner.gst_number}</span>}
              </p>
            </div>
            <div className="ceo-tiles">
              <Tile label="Orders" icon="orders" value={num(orders.length)} note={consigned.length ? plural(consigned.length, "consignment") : undefined} info="Every order this partner has with us, of any type or status." />
              {money && (
                <>
                  <Tile
                    label="Sales" icon="inr" value={inr(value)} note={plural(sales.length, "order")} onClick={() => openOrders({ title: "Sales", sub: partner.store_brand_name, orders: sales })}
                    info="The value of this partner's orders. Cancelled and returned orders, gifts and consignment are left out."
                  />
                  <Tile label="Average Order" icon="trend" value={inr(sales.length ? value / sales.length : 0)} info="Sales divided by the number of those orders." />
                </>
              )}
              <Tile label="Awaiting Approval" icon="alert" tone={waiting.length ? "warn" : undefined} value={num(waiting.length)} info="Orders a merchandiser still has to approve." />
            </div>
            <B2bOrders orders={orders} partners={partners} title={partner.store_brand_name} onOpen={openOrder} forProduction={!money} hidePartner empty="No orders yet. Tap New Order to place the first one." />
          </>
        )}
      </B2bFrame>
      {panel}
    </>
  );
}
