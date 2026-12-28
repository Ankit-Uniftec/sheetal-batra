import React, { useState } from "react";
import { measurementGroups } from "../OrderView/OrderBits";
import { fmtDate } from "./saModel";

const FIRST = 3;

/** Saved measurements, newest first; orders with exactly the same ones share an entry. */
export function sameMeasurements(rows) {
  const byKey = new Map();
  (rows || []).forEach((m) => {
    const groups = measurementGroups(m.measurements);
    if (!groups.length) return;
    // The order in which garments and fields were typed does not matter.
    const key = JSON.stringify(groups.map(([g, f]) => [g, f.map(([k, v]) => [k, String(v)]).sort()]).sort());
    const from = { id: m.id, date: m.created_at, order: m.orders?.order_no || "" };
    if (byKey.has(key)) byKey.get(key).also.push(from); else byKey.set(key, { ...from, groups, also: [] });
  });
  return [...byKey.values()];
}

const nameOf = (m) => [m.order || "Saved without an order", fmtDate(m.date)].join(", ");

export default function SaMeasurements({ rows }) {
  const [all, setAll] = useState(false);
  const list = sameMeasurements(rows);
  if (!list.length) return <div className="cn-card"><p className="pm-muted">No saved measurements.</p></div>;
  return (
    <div className="sa-measures">
      {(all ? list : list.slice(0, FIRST)).map((m, i) => (
        <div key={m.id}>
          <div className="sa-measures-head"><b>{nameOf(m)}</b>{i === 0 && <i className="sa-pill is-waiting">Latest</i>}</div>
          {m.also.length > 0 && <small>Same for {m.also.map(nameOf).join("; ")}</small>}
          <dl>
            {m.groups.map(([group, fields]) => (
              <React.Fragment key={group}>
                <dt>{group}</dt>
                <dd>{fields.map(([f, v]) => <span key={f}>{f} <b>{v}</b></span>)}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      ))}
      {list.length > FIRST && <button type="button" className="cn-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${list.length} sets of measurements`}</button>}
    </div>
  );
}
