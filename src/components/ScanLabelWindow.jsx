import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CameraScanner from "./CameraScanner";
import { suggestPieces } from "../utils/stockPieces";
import "../screens/OrderForm/orderForm.css";

// ============================================================
// "Scan label" (order form and both inventory pages): the camera is on from
// the first moment and stays on until the piece is found, so a wrong label is
// simply followed by the next one. The code can also be typed, with matching
// labels offered while typing. The scanner gun works too (the page listens).
// The page looks the code up; this window only reads it.
// ============================================================

/**
 * @param {object} p
 * @param {(code: string) => void} p.onCode a label was read, typed or picked
 * @param {() => void} p.onClose
 * @param {boolean} [p.busy] the code is being looked up
 * @param {{title?: string, message: string}|null} [p.problem] why the last label was not taken
 * @param {string} [p.action] text of the button
 */
export default function ScanLabelWindow({ onCode, onClose, busy, problem, action = "Find piece" }) {
  const [text, setText] = useState("");
  const [matches, setMatches] = useState([]);
  // The camera must not restart when the page redraws: it gets one fixed function.
  const now = useRef({});
  now.current = { onCode, busy };
  const onCamera = useRef((code) => { if (!now.current.busy) now.current.onCode(code); }).current;

  useEffect(() => {
    let off = false;
    if (text.trim().length < 3) { setMatches([]); return undefined; }
    const t = setTimeout(() => suggestPieces(text).then((m) => { if (!off) setMatches(m); }), 250);
    return () => { off = true; clearTimeout(t); };
  }, [text]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="of ov-layer">
      <div className="of-veil is-centre" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        <form className="of-scan" role="dialog" aria-modal="true" aria-label="Scan label"
          onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) onCode(text); }}>
          <div className="of-scan-head">
            <h2>Scan label</h2>
            <button type="button" className="of-x" aria-label="Close" onClick={onClose}>×</button>
          </div>
          <CameraScanner onDetected={onCamera} continuous />
          <div className="of-scan-state" role="status" aria-live="polite">
            {busy ? <p>Checking the label</p>
              : problem && <p className="is-problem">{problem.title && <b>{problem.title}. </b>}{problem.message}</p>}
          </div>
          <label className="of-label" htmlFor="scan-code">Or type the code under the barcode</label>
          <div className="of-scan-type">
            <input id="scan-code" className="of-input" value={text} placeholder="e.g. NAS-ST-L-001" autoComplete="off" autoCapitalize="characters" spellCheck={false}
              onChange={(e) => setText(e.target.value.toUpperCase())} />
            <button type="submit" className="of-btn is-primary" disabled={!text.trim() || busy}>{action}</button>
          </div>
          {matches.length > 0 && (
            <ul className="of-scan-list" aria-label="Matching labels">
              {matches.map((m) => (
                <li key={m.code}>
                  <button type="button" disabled={busy} onClick={() => { setText(m.code); onCode(m.code); }}>
                    <b>{m.code}</b><span>{[m.colour, m.size && `Size ${m.size}`].filter(Boolean).join(", ")}</span>{!m.free && <i>Held</i>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </form>
      </div>
    </div>, document.body,
  );
}
