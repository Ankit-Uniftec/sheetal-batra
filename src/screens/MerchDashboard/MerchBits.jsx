import React from "react";
import downloadCsv from "../../utils/downloadCsv";
import { slug } from "../CeoDashboard/dashKit";
import { inr } from "../SaDashboard/SaCommon";
import { creditOf } from "./merchModel";

// ============================================================
// Small parts the Merchandiser pages share: form fields, the credit bar, the
// message under a form and the CSV export.
// ============================================================

/** A labelled control. `full` takes the whole row. */
export const Field = ({ label, need, full, children }) => (
  <label className={`pmx-field pmo-field${full ? " is-full" : ""}`}><span>{label}{need ? " *" : ""}</span>{children}</label>
);
/** The same for our own dropdown, which is a button and can't sit inside a label. */
export const Pick = ({ label, need, full, children }) => (
  <div className={`pmx-field pmo-field${full ? " is-full" : ""}`}><span>{label}{need ? " *" : ""}</span>{children}</div>
);

export const Problem = ({ children }) => (children ? <div className="pmo-note is-err" role="alert">{children}</div> : null);

/** How much of a partner's credit is in use. */
export function CreditBar({ vendor }) {
  const c = creditOf(vendor);
  if (!c.limit) return <span className="mer-credit"><small>{c.used > 0 ? `${inr(c.used)} used, no limit set` : "No limit set"}</small></span>;
  return (
    <span className="mer-credit">
      <small><b>{inr(c.used)}</b> of {inr(c.limit)}</small>
      <i className={c.pct > 100 ? "is-over" : c.pct >= 80 ? "is-near" : undefined}><em style={{ width: `${Math.min(100, Math.max(0, c.pct))}%` }} /></i>
      <small>{c.left < 0 ? `Over by ${inr(-c.left)}` : `${inr(c.left)} left · ${c.pct}% used`}</small>
    </span>
  );
}

/** Save a list as CSV. `cols`: [heading, (row) => value]. */
export const saveCsv = (name, cols, rows) => downloadCsv({ filename: `b2b_${slug(name)}`, headers: cols.map((c) => c[0]), rows: rows.map((r) => cols.map((c) => c[1](r) ?? "")) });

/** A yes/no question asked in our own window; true when the person agrees. */
export const ask = (showPopup, title, message, yes) => new Promise((resolve) => {
  showPopup({ type: "confirm", title, message, confirmText: yes, cancelText: "Go back", onConfirm: () => resolve(true), onCancel: () => resolve(false) });
});
