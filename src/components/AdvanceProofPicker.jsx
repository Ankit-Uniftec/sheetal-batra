import React, { useState } from "react";
import formatIndianNumber from "../utils/formatIndianNumber";
import { PROOF_ACCEPT, validateProofFile } from "../utils/paymentProofs";
import { getPendingAdvanceProofs, setPendingAdvanceProof } from "../utils/pendingAdvanceProof";
import "./PaymentProofModal.css";

/**
 * "Advance payment proof (optional)" while PLACING an order (Release 12) — on
 * the payment screen under the advance amount, and again on the review screen.
 * One picker per non-cash part of the advance. Nothing uploads here: the file
 * is held (utils/pendingAdvanceProof) and uploaded right after Place Order.
 *
 * @param {object[]} parts  advanceProofParts(...) of the order being placed
 */
export default function AdvanceProofPicker({ parts }) {
  const [files, setFiles] = useState(getPendingAdvanceProofs);
  const [errors, setErrors] = useState({});
  if (!parts?.length) return null;

  const set = (key, file) => {
    setPendingAdvanceProof(key, file);
    setFiles(getPendingAdvanceProofs());
  };
  const pick = (key, file) => {
    if (!file) return;
    const problem = validateProofFile(file);
    setErrors((e) => ({ ...e, [key]: problem || "" }));
    if (!problem) set(key, file);
  };

  return (
    <div className="aproof">
      {parts.map((part) => {
        const file = files[part.key];
        const input = (
          <input type="file" accept={PROOF_ACCEPT} hidden
            onChange={(e) => { pick(part.key, e.target.files?.[0]); e.target.value = ""; }} />
        );
        return (
          <div key={part.key} className={`aproof-row${file ? " is-on" : ""}`}>
            <span className="aproof-text">
              <b>Payment proof, {part.mode} ₹{formatIndianNumber(part.amount)}</b>
              {errors[part.key]
                ? <small className="is-bad" role="alert">{errors[part.key]}</small>
                : <small title={file?.name}>{file ? file.name : "Optional. Photo or PDF, up to 5 MB."}</small>}
            </span>
            <label className="aproof-btn">{file ? "Change" : "Attach"}{input}</label>
            {file && <button type="button" className="aproof-x" aria-label="Remove the proof" onClick={() => set(part.key, null)}>×</button>}
          </div>
        );
      })}
    </div>
  );
}
