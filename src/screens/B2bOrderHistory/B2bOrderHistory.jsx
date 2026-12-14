import React from "react";
import { usePopup } from "../../components/Popup";
import { canSeeOrderMoney } from "../../utils/productionPrivacy";
import { PageHead } from "../CeoDashboard/CeoUi";
import B2bFrame, { OFFLINE, useB2bGate, useB2bPanels, useGoBack } from "../B2b/B2bFrame";
import B2bOrders from "../B2b/B2bOrders";
import useB2bOrders from "../B2b/useB2bOrders";

// Every B2B order, whoever placed it, on a page of its own.
export default function B2bOrderHistory() {
  const { showPopup, PopupComponent } = usePopup();
  const gate = useB2bGate();
  const goBack = useGoBack("/b2b-executive-dashboard");
  const { loading, error, orders, partners, load } = useB2bOrders(gate.status === "ok" ? "all" : null);
  const { openOrder, panel } = useB2bPanels({ partners, role: gate.role, showPopup });
  const offline = gate.status === "offline";
  return (
    <>
      {PopupComponent}
      <B2bFrame title="B2B Orders" onBack={goBack} loading={loading} problem={offline ? OFFLINE : error} onRetry={offline ? gate.check : load}>
        <PageHead title="All B2B Orders" desc="Every B2B order, whoever placed it. Tap one for its details." />
        <B2bOrders orders={orders} partners={partners} title="all_orders" onOpen={openOrder} forProduction={!canSeeOrderMoney(gate.role)} />
      </B2bFrame>
      {panel}
    </>
  );
}
