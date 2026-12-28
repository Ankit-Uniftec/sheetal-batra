import React from "react";

/** One reason out of a few, one tap. */
export default function Reasons({ options, value, onPick, other, onOther }) {
  return (
    <>
      <div className="ov-reasons" role="radiogroup" aria-label="Reason">
        {options.map((r) => (
          <button key={r.value} type="button" role="radio" aria-checked={value === r.value} onClick={() => onPick(r.value)}>{r.label}</button>
        ))}
      </div>
      {value === "other" && (
        <textarea className="of-input" value={other} onChange={(e) => onOther(e.target.value)} placeholder="What is the reason?" aria-label="Reason in words" autoFocus />
      )}
    </>
  );
}
