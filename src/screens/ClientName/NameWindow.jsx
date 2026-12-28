import React, { useEffect, useState } from "react";
import { changeOrderName, checkOrderName } from "../../utils/clientName";
import ChangeWindow, { useReason } from "./ChangeWindow";

/**
 * Change the client's name on one order. The database decides who may; its
 * answer is shown when it says no. @param {(saved: object) => void} p.onDone
 */
export default function NameWindow({ order, onClose, onDone }) {
  const [check, setCheck] = useState(null);
  const [name, setName] = useState(order.delivery_name || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reason = useReason();

  useEffect(() => {
    let alive = true;
    checkOrderName(order.id).then((r) => { if (alive) { setCheck(r); if (r.success) setName(r.name || ""); } });
    return () => { alive = false; };
  }, [order.id]);

  const clean = name.trim().replace(/\s+/g, " ");
  const save = async () => {
    setBusy(true); setError("");
    const r = await changeOrderName({ orderId: order.id, name: clean, reason: reason.text });
    setBusy(false);
    if (r.success) onDone(r); else setError(r.message);
  };

  return (
    <ChangeWindow title="Change client name" check={check} reason={reason} error={error} busy={busy} saveLabel="Change name" onSave={save} onClose={onClose}
      ready={clean.length > 1 && clean !== (check?.name || "") && !!reason.text} note="The old name is kept in the name history. The client gets no message.">
      <p>Only order {order.order_no} changes. The client's profile and other orders keep their name.</p>
      <label className="of-field"><span>New name</span>
        <input className="of-input" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} disabled={busy} autoFocus />
      </label>
    </ChangeWindow>
  );
}
