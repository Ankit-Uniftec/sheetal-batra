import React from "react";
import { placeLabel } from "../../utils/stockPlaces";
import "./stockPlace.css";

// Small pills that say where a ready piece is. One look for the order form,
// the order screens and the inventory.

const line = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
const ICONS = {
  own: <svg {...line}><path d="M4 10v9.500h16V10M3 9.500 5 4.500h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM10 19.500v-5h4v5" /></svg>,
  move: <svg {...line}><path d="M4 8.500h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4" /></svg>,
  ask: <svg {...line}><path d="M12 21s-7-6-7-11.500a7 7 0 0 1 14 0C19 15 12 21 12 21Z" /><path d="M10.300 8.300a1.800 1.800 0 1 1 2.500 1.700c-.6.3-.8.6-.8 1.200M12 13.400v.1" /></svg>,
};
const kindOf = (p) => (!p.id ? "ask" : p.own ? "own" : "move");
const HELP = { own: "Your store", move: "Needs transfer", ask: "Location to confirm" };

/** Places to pick from: one tap. `value` = the chosen place (undefined = none yet). */
export function PlacePicker({ places, value, onPick, disabled, label }) {
  return (
    <span className="spl" role="group" aria-label={label}>
      {places.map((p) => {
        const k = kindOf(p);
        const name = p.id ? p.name : "To confirm";
        return (
          <button key={p.id || "ask"} type="button" className={`spl-pill is-${k}`} disabled={disabled} title={HELP[k]}
            aria-pressed={value !== undefined && (value?.id || null) === p.id} aria-label={`${label}: ${name}, ${p.qty} left, ${HELP[k].toLowerCase()}`} onClick={() => onPick(p)}>
            {ICONS[k]}{name} <b>{p.qty}</b>
          </button>
        );
      })}
    </span>
  );
}

/** What the three icons mean; only the ones on screen. */
export function PlaceKey({ places }) {
  const kinds = ["own", "move", "ask"].filter((k) => places.some((p) => kindOf(p) === k));
  return kinds.length ? <p className="spl-key">{kinds.map((k) => <span key={k}>{ICONS[k]}{HELP[k]}</span>)}</p> : null;
}

/** On a line of an order: "GK Delhi", "Transfer from Ludhiana" or "Location to confirm". Nothing for other lines. */
export function LinePlace({ item }) {
  const l = placeLabel(item);
  return l ? <span className={`spl-pill is-tag is-${l.kind}`}>{ICONS[l.kind]}{l.text}</span> : null;
}

/** In a table: places with their counts, no choice. */
export function PlaceTags({ places }) {
  return <span className="spl">{places.map((p) => <span key={p.id || "ask"} className={`spl-pill is-tag${p.id ? "" : " is-ask"}`}>{p.id ? p.name : "To confirm"} <b>{p.qty}</b></span>)}</span>;
}
