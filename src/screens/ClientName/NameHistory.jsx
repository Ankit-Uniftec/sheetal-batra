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

/** `forOrder`: show what that order had, not the profile. */
export default function NameHistory({ rows, forOrder }) {
  if (rows === undefined) return <p className="of-muted">Loading…</p>;
  if (rows === null) return <p className="of-muted">The history could not be loaded.</p>;
  if (!rows.length) return <p className="of-muted">Nothing has been changed.</p>;
  return (
    <ul className="cn-history">
      {rows.map((r) => (
        <li key={r.id}>
          {changeLines(r, forOrder).map((l) => <b key={l.label}>{l.label && <em>{l.label}</em>}{l.text}</b>)}
          <small>{changeScope(r)}. {r.reason}.</small>
          <small>{[formatDate(r.created_at), r.changed_by_name || r.changed_by].filter(Boolean).join(", ")}</small>
        </li>
      ))}
    </ul>
  );
}
