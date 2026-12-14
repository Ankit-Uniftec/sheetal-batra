import React from "react";
import { useParams } from "react-router-dom";
import { usePopup } from "../../components/Popup";
import { PageHead } from "../CeoDashboard/CeoUi";
import { fmtDate } from "../SaDashboard/saModel";
import { forWhom } from "../B2b/B2bBits";
import B2bFrame, { OFFLINE, useB2bGate, useGoBack } from "../B2b/B2bFrame";
import B2bOrderBody, { useB2bOrder } from "../B2b/B2bOrderBody";

// One B2B order on its own page. The Merchandiser, production and GM dashboards
// open it here; the Executive dashboard shows the same order in its side panel.
const HOME = { executive: "/b2b-executive-dashboard", merchandiser: "/b2b-merchandiser-dashboard", production: "/b2b-production-dashboard", gm: "/gm-dashboard" };

export default function B2bOrderView() {
  const { id } = useParams();
  const { showPopup, PopupComponent } = usePopup();
  // The GM opens B2B orders from their dashboard: view only.
  const gate = useB2bGate(["executive", "merchandiser", "production", "gm"]);
  const goBack = useGoBack(HOME[gate.role] || "/login");
  const { loading, error, order, partner, contacts } = useB2bOrder(id, gate.status === "ok");
  const offline = gate.status === "offline";
  return (
    <>
      {PopupComponent}
      <B2bFrame title="B2B Order" onBack={goBack} loading={loading} problem={offline ? OFFLINE : error} onRetry={offline ? gate.check : undefined}>
        {order && (
          <>
            <PageHead title={order.order_no} desc={`${forWhom(order, partner ? { [partner.id]: partner } : {})} · Ordered ${fmtDate(order.created_at)}`} />
            <B2bOrderBody order={order} partner={partner} contacts={contacts} role={gate.role} showPopup={showPopup} />
          </>
        )}
      </B2bFrame>
    </>
  );
}
