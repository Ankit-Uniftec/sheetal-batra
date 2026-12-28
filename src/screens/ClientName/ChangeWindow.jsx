import React from "react";
import Reasons from "../OrderView/Reasons";
import "../OrderForm/orderForm.css";
import "../OrderView/windows.css";
import "./clientName.css";

const WHY = ["Spelling mistake", "Wrong details were entered", "Client asked for it"].map((v) => ({ value: v, label: v })).concat({ value: "other", label: "Other" });

/** The frame of both windows: loading, a refusal, the fields, the reason and the buttons. */
export default function ChangeWindow({ title, check, reason, note, error, warning, busy, ready, saveLabel, onSave, onClose, children }) {
  return (
    <div className="of ov-layer">
      <div className="of-veil is-centre" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
        <div className="of-ask ov-ask cn-window" role="dialog" aria-modal="true" aria-label={title}>
          <h2>{title}</h2>
          {!check && <p>Loading…</p>}
          {check && !check.success && <p role="alert">{check.message}</p>}
          {check?.success && (
            <>
              {children}
              <h3>Reason</h3>
              <Reasons options={WHY} value={reason.picked} onPick={reason.setPicked} other={reason.other} onOther={reason.setOther} />
              <p className="cn-note">{note}</p>
            </>
          )}
          {warning && <p className="cn-warn" role="alert">{warning}</p>}
          {error && <p className="cn-error" role="alert">{error}</p>}
          <div className="ov-ask-foot">
            <button type="button" className="of-btn" onClick={onClose} disabled={busy}>Close</button>
            {check?.success && <button type="button" className="of-btn is-primary" onClick={onSave} disabled={!ready || busy}>{busy ? "Saving" : saveLabel}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The picked reason, in words; empty until there is one. */
export function useReason() {
  const [picked, setPicked] = React.useState("");
  const [other, setOther] = React.useState("");
  return { picked, setPicked, other, setOther, text: picked === "other" ? other.trim() : picked };
}
