import React, { useEffect, useState } from "react";
import formatDate from "../../utils/formatDate";
import { changeLines, changeScope, fetchNameChanges } from "../../utils/clientName";
import "./clientName.css";

/** Recorded changes of a client or of one order. undefined = loading, null = could not be read. */
export function useNameChanges({ profileId, orderId, refresh }) {
  const [rows, setRows] = useState(undefined);
  useEffect(() => {
    if (!profileId && !orderId) { setRows([]); return undefined; }
    let alive = true;
    fetchNameChanges({ profileId, orderId }).then((r) => { if (alive) setRows(r); }, () => { if (alive) setRows(null); });
    return () => { alive = false; };
  }, [profileId, orderId, refresh]);
  return rows;
}

const FIRST = 3;

/** `forOrder`: show what that order had, not the profile. `card`: in a white card, for the side panels. `date`: how the caller writes dates. */
export default function NameHistory({ rows, forOrder, card, date = formatDate }) {
  const body = <HistoryList rows={rows} forOrder={forOrder} date={date} />;
  return card ? <div className="cn-card">{body}</div> : body;
}

function HistoryList({ rows, forOrder, date }) {
  const [all, setAll] = useState(false);
  if (rows === undefined) return <p className="of-muted">Loading…</p>;
  if (rows === null) return <p className="of-muted">The history could not be loaded.</p>;
  if (!rows.length) return <p className="of-muted">Nothing has been changed.</p>;
  return (
    <>
    <ul className="cn-history">
      {(all ? rows : rows.slice(0, FIRST)).map((r) => (
        <li key={r.id}>
          {changeLines(r, forOrder).map((l) => <b key={l.label}>{l.label && <em>{l.label}</em>}{l.text}</b>)}
          <small>{changeScope(r)}. {r.reason}.</small>
          <small>{[date(r.created_at), r.changed_by_name || r.changed_by].filter(Boolean).join(", ")}</small>
        </li>
      ))}
    </ul>
    {rows.length > FIRST && <button type="button" className="cn-more" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : `Show all ${rows.length} changes`}</button>}
    </>
  );
}
