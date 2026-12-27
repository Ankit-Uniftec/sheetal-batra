import React, { useMemo, useState } from "react";
import { Icon, PageHead } from "../CeoDashboard/CeoUi";
import { dayKey, isCancelled, isClosed, isOwn, plural, startOfDay } from "./saModel";

// ============================================================
// Calendar: deliveries by their delivery date, a month at a time. Tap a day
// for its orders. Nothing before December 2025 (no data before go-live).
// ============================================================

const MIN = new Date(2025, 11, 1);
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function CalendarPage({ ctx }) {
  const { shown, services, email } = ctx;
  const today = startOfDay();
  const [month, setMonth] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const [mineOnly, setMineOnly] = useState(true);

  const byDay = useMemo(() => {
    const m = new Map();
    shown.forEach((o) => {
      if (!o.delivery_date || isCancelled(o)) return;
      if (services && mineOnly && !isOwn(o, email)) return;
      const k = String(o.delivery_date).slice(0, 10);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(o);
    });
    return m;
  }, [shown, services, mineOnly, email]);

  const cells = useMemo(() => {
    const first = new Date(month);
    const lead = (first.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    const out = Array.from({ length: lead }, () => null);
    for (let d = 1; d <= days; d += 1) out.push(new Date(month.getFullYear(), month.getMonth(), d));
    while (out.length % 7) out.push(null);
    return out;
  }, [month]);

  const monthOrders = cells.filter(Boolean).flatMap((d) => byDay.get(dayKey(d)) || []);
  const isOpen = ctx.isOpen || ((o) => !isClosed(o)); // a dashboard may count "open" its own way
  const openCount = monthOrders.filter(isOpen).length;
  const canPrev = month > MIN;
  const shift = (n) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  const label = month.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  return (
    <div className="ceo-page">
      <PageHead title="Calendar" desc="Deliveries by their delivery date. Tap a day to see its orders." />
      <div className="sa-cal-bar">
        <button type="button" className="ceo-btn" onClick={() => shift(-1)} disabled={!canPrev} aria-label="Previous month"><Icon name="chevron" /></button>
        <div className="sa-cal-title"><b>{label}</b><small>{plural(monthOrders.length, "delivery", "deliveries")} · {openCount} still open</small></div>
        <button type="button" className="ceo-btn" onClick={() => shift(1)} aria-label="Next month"><Icon name="chevron" /></button>
        <button type="button" className="ceo-btn" onClick={() => setMonth(new Date(today.getFullYear(), today.getMonth(), 1))}>This month</button>
        {services && (
          <button type="button" className={`ceo-btn${mineOnly ? " is-primary" : ""}`} onClick={() => setMineOnly((v) => !v)}>
            {mineOnly ? "My orders" : "All store orders"}
          </button>
        )}
      </div>
      <div className="sa-cal" role="grid" aria-label={label}>
        {WEEK.map((w) => <span key={w} className="sa-cal-wd" role="columnheader">{w}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`x${i}`} className="sa-cal-cell is-blank" />;
          const list = byDay.get(dayKey(d)) || [];
          const open = list.filter(isOpen);
          const late = d < today && open.length > 0;
          const isToday = d.getTime() === today.getTime();
          const cls = ["sa-cal-cell", isToday && "is-today", late && "is-late", list.length && "has-orders", d < today && "is-past"].filter(Boolean).join(" ");
          return (
            <button
              key={dayKey(d)} type="button" className={cls} role="gridcell" disabled={!list.length}
              onClick={() => ctx.openOrders({ title: `Deliveries · ${d.toLocaleDateString("en-IN", { day: "numeric", month: "long" })}`, sub: `${plural(list.length, "order")}, ${open.length} open`, orders: list })}
              aria-label={`${d.toLocaleDateString("en-IN", { day: "numeric", month: "long" })}: ${plural(list.length, "delivery", "deliveries")}`}
            >
              <span className="sa-cal-n">{d.getDate()}</span>
              {list.length > 0 && (
                <span className="sa-cal-count">
                  <b>{list.length}</b>
                  <small>{late ? `${open.length} late` : open.length ? `${open.length} open` : "done"}</small>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="sa-cal-key">
        <span><i className="is-today" />Today</span>
        <span><i className="has-orders" />Deliveries</span>
        <span><i className="is-late" />Past date, still open</span>
      </div>
    </div>
  );
}
