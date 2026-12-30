import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import { STORE_LABELS, storeNameOf } from "../../utils/stores";
import { shortInr } from "./ceoInsights";
import { Chips, Drawer, Empty, FilterGroup, InfoTip, SearchBox } from "./CeoUi";

// ============================================================
// Set Targets: the month's target for each store and each person who sells.
// Saved in the same two tables Admin and the Retail Manager use, so every
// dashboard shows the same number (writing needs db r63_01). An empty box saves
// nothing: a person's latest earlier target stays in force.
// ============================================================

const digits = (v) => String(v || "").replace(/[^\d]/g, "").slice(0, 10);
const grouped = (v) => (v === "" ? "" : Number(v).toLocaleString("en-IN"));
const stampOf = (r) => r.year * 12 + r.month;
const nameOf = (stamp) => new Date(Math.floor((stamp - 1) / 12), (stamp - 1) % 12, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });

/** What to write: changed boxes are saved, emptied ones removed. */
export function targetChanges(saved, typed) {
  const save = [];
  const remove = [];
  Object.entries(typed).forEach(([k, v]) => {
    const before = saved[k] == null ? "" : String(saved[k]);
    if (v === before) return;
    if (v === "") remove.push(k); else save.push([k, Number(v)]);
  });
  return { save, remove, count: save.length + remove.length };
}

function Box({ name, note, value, hint, onChange }) {
  return (
    <label className="ceo-target">
      <span><b>{name}</b><small>{note}</small></span>
      <span className="ceo-target-box"><i>₹</i>
        <input type="text" inputMode="numeric" value={grouped(value)} placeholder={hint ? grouped(String(hint)) : "Not set"} onChange={(e) => onChange(digits(e.target.value))} aria-label={`Target for ${name}`} />
        <em>{value !== "" ? shortInr(Number(value)) : ""}</em>
      </span>
    </label>
  );
}

export function TargetsDrawer({ team, roleName, email, onClose, onSaved, showPopup }) {
  const now = new Date();
  const thisMonth = now.getFullYear() * 12 + now.getMonth() + 1;
  const [stamp, setStamp] = useState(thisMonth);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState("");
  const [typed, setTyped] = useState({});
  const [words, setWords] = useState("");
  const [saving, setSaving] = useState(false);
  const year = Math.floor((stamp - 1) / 12);
  const month = ((stamp - 1) % 12) + 1;

  const load = async () => {
    const [sa, st] = await Promise.all([
      supabase.from("sa_monthly_targets").select("salesperson_email, target_amount, year, month"),
      supabase.from("store_monthly_targets").select("store_name, target_amount, year, month"),
    ]);
    if (sa.error || st.error) throw (sa.error || st.error);
    return { sa: sa.data || [], st: st.data || [] };
  };
  useEffect(() => {
    let dead = false;
    load().then((d) => { if (!dead) setRows(d); }).catch((e) => { if (!dead) setFailed(e.message || "Could not load"); });
    return () => { dead = true; };
  }, []);

  // One key for both kinds: "p:" a person's email, "s:" a store.
  const people = useMemo(() => { const seen = new Set(); return team.filter((p) => p.email && !seen.has(p.email) && seen.add(p.email)); }, [team]);
  const { saved, earlier, storeRowName } = useMemo(() => {
    const out = { saved: {}, earlier: {}, storeRowName: {} };
    const add = (key, r) => {
      const s = stampOf(r);
      if (s === stamp) out.saved[key] = Number(r.target_amount) || 0;
      else if (s < stamp && (!out.earlier[key] || s > out.earlier[key].stamp)) out.earlier[key] = { stamp: s, amount: Number(r.target_amount) };
    };
    (rows?.sa || []).forEach((r) => add(`p:${String(r.salesperson_email).toLowerCase()}`, r));
    (rows?.st || []).forEach((r) => { const label = storeNameOf(r.store_name); add(`s:${label}`, r); if (stampOf(r) === stamp) out.storeRowName[label] = r.store_name; });
    return out;
  }, [rows, stamp]);
  const valueOf = (k) => typed[k] ?? (saved[k] == null ? "" : String(saved[k]));
  const set = (k) => (v) => setTyped((t) => ({ ...t, [k]: v }));
  const changes = targetChanges(saved, typed);
  const keys = [...STORE_LABELS.map((s) => `s:${s}`), ...people.map((p) => `p:${p.email}`)];
  const canCopy = keys.filter((k) => valueOf(k) === "" && earlier[k]?.amount > 0);
  const byStore = useMemo(() => {
    const q = words.trim().toLowerCase();
    const map = {};
    people.filter((p) => !q || `${p.name} ${p.store}`.toLowerCase().includes(q)).forEach((p) => { (map[p.store || "Other"] || (map[p.store || "Other"] = [])).push(p); });
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [people, words]);
  const inForce = (k) => (valueOf(k) !== "" ? Number(valueOf(k)) : earlier[k]?.amount || 0);
  const sumOf = (store) => people.filter((p) => p.store === store).reduce((s, p) => s + inForce(`p:${p.email}`), 0);
  const months = [0, 1, 2].map((n) => ({ value: String(thisMonth + n), label: nameOf(thisMonth + n) }));

  const save = async () => {
    setSaving(true);
    try {
      const pick = (list, kind) => list.filter((x) => (Array.isArray(x) ? x[0] : x).startsWith(kind));
      const at = { year, month, set_by: email };
      const sa = pick(changes.save, "p:").map(([k, v]) => ({ ...at, salesperson_email: k.slice(2), target_amount: v }));
      const st = pick(changes.save, "s:").map(([k, v]) => ({ ...at, store_name: storeRowName[k.slice(2)] || k.slice(2), target_amount: v, updated_at: new Date().toISOString() }));
      const jobs = [];
      if (sa.length) jobs.push([sa.length, supabase.from("sa_monthly_targets").upsert(sa, { onConflict: "salesperson_email,year,month" }).select("salesperson_email")]);
      if (st.length) jobs.push([st.length, supabase.from("store_monthly_targets").upsert(st, { onConflict: "store_name,year,month" }).select("store_name")]);
      const goneSa = pick(changes.remove, "p:").map((k) => k.slice(2));
      const goneSt = pick(changes.remove, "s:").map((k) => storeRowName[k.slice(2)] || k.slice(2));
      if (goneSa.length) jobs.push([goneSa.length, supabase.from("sa_monthly_targets").delete().in("salesperson_email", goneSa).eq("year", year).eq("month", month).select("salesperson_email")]);
      if (goneSt.length) jobs.push([goneSt.length, supabase.from("store_monthly_targets").delete().in("store_name", goneSt).eq("year", year).eq("month", month).select("store_name")]);
      const results = await Promise.all(jobs.map(([, q]) => q));
      const fresh = await load();
      setRows(fresh);
      onSaved(fresh);
      // A write the database refuses can come back as "no error, no rows".
      const bad = results.find((r, i) => r.error || (r.data || []).length < jobs[i][0]);
      if (bad) {
        showPopup({ title: "Not Everything Was Saved", message: /policy|permission/i.test(bad.error?.message || "policy") ? "This login is not allowed to change some of these targets yet. The boxes still show what you typed." : bad.error.message, type: "error", confirmText: "OK" });
      } else {
        setTyped({});
        showPopup({ title: "Targets Saved", message: `${changes.count} ${changes.count === 1 ? "target" : "targets"} saved for ${nameOf(stamp)}.`, type: "success", confirmText: "OK" });
      }
    } catch (e) {
      showPopup({ title: "Targets Not Saved", message: e.message || "Please check the connection and try again.", type: "error", confirmText: "OK" });
    }
    setSaving(false);
  };

  return (
    <Drawer wide sticky={changes.count > 0} title="Set Targets" sub="Monthly sales targets, before the month or during it" onClose={onClose}
      footer={(
        <>
          <button type="button" className="ceo-btn" onClick={onClose} disabled={saving}>{changes.count ? "Discard Changes" : "Close"}</button>
          <button type="button" className="ceo-btn is-primary" onClick={save} disabled={!changes.count || saving}>{saving ? "Saving…" : changes.count ? `Save ${changes.count} ${changes.count === 1 ? "Target" : "Targets"}` : "Save"}</button>
        </>
      )}>
      <FilterGroup label="Month"><Chips options={changes.count ? months.filter((m) => m.value === String(stamp)) : months} value={String(stamp)} onChange={(v) => setStamp(Number(v || stamp))} /></FilterGroup>
      {changes.count > 0 && <p className="ceo-foot">Save or discard these changes to choose another month.</p>}
      {failed ? <Empty text={`Targets could not be loaded: ${failed}`} /> : !rows ? <Empty text="Loading targets…" /> : (
        <>
          <div className="ceo-dblock">
            <span className="ceo-label"><InfoTip text="The target for the whole store. When it is not set, the dashboard adds up the targets of the store's people.">Stores</InfoTip></span>
            {STORE_LABELS.map((s) => <Box key={s} name={s} note={`Its people add up to ${shortInr(sumOf(s))}`} value={valueOf(`s:${s}`)} onChange={set(`s:${s}`)} />)}
          </div>
          <div className="ceo-tools">
            <SearchBox value={words} onChange={setWords} placeholder="Search a name or store" />
            <button type="button" className="ceo-btn" disabled={!canCopy.length} onClick={() => setTyped((t) => ({ ...t, ...Object.fromEntries(canCopy.map((k) => [k, String(earlier[k].amount)])) }))}>Copy Last Set Targets</button>
          </div>
          <p className="ceo-foot">A grey number is the last target set. It stays in force until you type a new one.</p>
          {byStore.length === 0 && <Empty text="Nobody matches." />}
          {byStore.map(([store, list]) => (
            <div className="ceo-dblock" key={store}>
              <span className="ceo-label">{store}</span>
              {list.map((p) => {
                const k = `p:${p.email}`;
                return <Box key={k} name={p.name} hint={earlier[k]?.amount} value={valueOf(k)} onChange={set(k)}
                  note={[roleName(p), valueOf(k) === "" && earlier[k]?.amount > 0 && `last set in ${nameOf(earlier[k].stamp)}`].filter(Boolean).join(", ")} />;
              })}
            </div>
          ))}
        </>
      )}
    </Drawer>
  );
}
