import React from "react";
import Logo from "../../images/logo.png";
import "./saFlow.css";

// ============================================================
// SA journey frame (Release 39, stage 1): staff sign-in and the customer
// steps of an order (mobile → verify → details). Same brand language as the
// redesigned dashboards: cream / gold, Marcellus headings, Jost text, 48 px
// touch targets for the store tablets.
// ============================================================

export const ORDER_STEPS = ["Mobile", "Verify", "Details", "Products", "Payment", "Review"];

export function SafSteps({ current, steps = ORDER_STEPS }) {
  return (
    <ol className="saf-steps" aria-label="Order steps">
      {steps.map((s, i) => (
        <li key={s} className={i < current ? "is-done" : i === current ? "is-now" : ""} aria-current={i === current ? "step" : undefined}>
          <span className="saf-step-dot">{i < current ? "✓" : i + 1}</span>
          <span className="saf-step-name">{s}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * @param {object} p
 * @param {number} [p.step] index in ORDER_STEPS (omit on the sign-in screen)
 * @param {Function} [p.onBack] shows a Back button
 * @param {Function} [p.onLogo] logo click
 */
export default function SafShell({ step, onBack, onLogo, title, subtitle, wide = false, children, footer }) {
  return (
    <div className="saf">
      <div className="saf-top">
        {onBack ? (
          <button type="button" className="saf-back" onClick={onBack} aria-label="Back">
            <span aria-hidden="true">←</span> Back
          </button>
        ) : <span />}
      </div>
      <main className={`saf-card ${wide ? "is-wide" : ""}`}>
        <img src={Logo} alt="Sheetal Batra" className="saf-logo" onClick={onLogo} style={onLogo ? { cursor: "pointer" } : undefined} />
        {typeof step === "number" && <SafSteps current={step} />}
        {title && <h1 className="saf-title">{title}</h1>}
        {subtitle && <p className="saf-sub">{subtitle}</p>}
        {children}
      </main>
      {footer && <div className="saf-footer">{footer}</div>}
    </div>
  );
}
