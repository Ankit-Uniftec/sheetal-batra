import React, { useState } from "react";
import TierBadge from "../TierBadge";
import ClientCircleDrawer from "./ClientCircleDrawer";
import { loadSettings, loadTiers, loadMe, defaultCfg } from "../../utils/loyalty";
import "./CollectorsCircle.css";

// A client's tier badge that opens their Collectors Circle details (orders,
// points, ledger, adjustment requests). For screens outside the Collectors
// Circle panel, e.g. the sales associate's Client Book: any staff member can
// file an adjustment request (policy section 7).
export default function ClientCircleButton({ profileId, tier }) {
  const [open, setOpen] = useState(false);
  const [ctx, setCtx] = useState(null);

  const show = async () => {
    setOpen(true);
    if (ctx) return;
    const [s, t, me] = await Promise.all([loadSettings(), loadTiers(), loadMe()]);
    setCtx({ cfg: s.cfg || defaultCfg(), tiers: t, me });
  };

  return (
    <>
      <button type="button" className="cc-badge-btn" onClick={show} title="Open Collectors Circle details">
        <TierBadge tier={tier} short />
      </button>
      {open && ctx && (
        <ClientCircleDrawer profileId={profileId} onClose={() => setOpen(false)} cfg={ctx.cfg} tiers={ctx.tiers} me={ctx.me} />
      )}
    </>
  );
}
