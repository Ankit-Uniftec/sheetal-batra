import React, { useEffect, useMemo, useState } from "react";
import downloadCsv from "../../utils/downloadCsv";
import { loadSettingsLog, saveSetting, saveTierMin, dmy } from "../../utils/loyalty";
import { Dots, inr } from "./circleUi";

// ============================================================
// Collectors Circle settings. Only the Admin dashboard (Jahnavi) can change
// them (also enforced by the database); everyone else sees them read-only.
// Every change is written to the change log with who, when, old -> new and a note.
// ============================================================

export default function CircleSettings({ settingsRows, tiers, canEdit, onSaved }) {
  const [log, setLog] = useState(null);
  const [edit, setEdit] = useState(null); // { kind: 'setting'|'tier', key, label, value, note, unit }
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const refreshLog = () => loadSettingsLog().then(setLog);
  useEffect(() => { refreshLog(); }, []);

  const tierRows = useMemo(() => tiers.filter((t) => t.code !== "registered"), [tiers]);

  const save = async () => {
    if (String(edit.value).trim() === "") { setError("Enter a value."); return; }
    setSaving(true); setError("");
    const err = edit.kind === "tier" ? await saveTierMin(edit.key, edit.value, edit.note) : await saveSetting(edit.key, edit.value, edit.note);
    setSaving(false);
    if (err) { setError(err); return; }
    setMsg(`${edit.label} updated.`);
    setEdit(null);
    await onSaved();
    refreshLog();
  };

  const show = (r) => (r.kind === "date" ? dmy(r.value) : `${Number(r.value).toLocaleString("en-IN")}${r.unit ? ` ${r.unit}` : ""}`);
  const exportLog = () => downloadCsv({
    filename: "collectors_circle_settings_log",
    headers: ["Changed", "Setting", "Old value", "New value", "Note", "Changed by"],
    rows: (log || []).map((l) => [dmy(l.changed_at), l.label || l.key, l.old_value, l.new_value, l.note || "", l.changed_by]),
  });

  const editor = (
    <div className="cc-form">
      <h4>Change: {edit?.label}</h4>
      <div className="cc-form-row">
        <label className="cc-field"><span>New value{edit?.unit ? ` (${edit.unit})` : ""}</span>
          <input type={edit?.inputType || "number"} step="any" value={edit?.value ?? ""} onChange={(e) => setEdit({ ...edit, value: e.target.value })} />
        </label>
      </div>
      <label className="cc-field"><span>Note for the change log</span>
        <input type="text" value={edit?.note || ""} onChange={(e) => setEdit({ ...edit, note: e.target.value })} placeholder="Why it is changing, e.g. management decision of 30 Nov" />
      </label>
      <p className="cc-muted">Takes effect at once for every client: points, pending dates and tiers are worked out again from the orders.</p>
      {error && <p className="cc-error">{error}</p>}
      <div className="cc-form-actions">
        <button type="button" className="cc-btn" onClick={() => { setEdit(null); setError(""); }} disabled={saving}>Cancel</button>
        <button type="button" className="cc-btn is-dark" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save change"}</button>
      </div>
    </div>
  );

  return (
    <div className="cc-settings">
      <p className="cc-muted">
        {canEdit ? "You can change these numbers. Each change is logged below." : "Only the Admin dashboard (Jahnavi) can change these numbers. Each change is logged below."}
      </p>
      {msg && <p className="cc-ok">{msg}</p>}
      {edit && editor}

      <div className="cc-table-wrap">
        <table className="cc-table">
          <thead><tr><th>Setting</th><th>What it does</th><th className="r">Value</th><th>Last changed</th>{canEdit && <th />}</tr></thead>
          <tbody>
            {settingsRows.map((r) => (
              <tr key={r.key}>
                <td><b>{r.label}</b></td>
                <td className="wrap">{r.help}</td>
                <td className="r nw"><b>{show(r)}</b></td>
                <td className="nw">{r.updated_by ? <>{dmy(r.updated_at)}<small>{r.updated_by}</small></> : "Not changed yet"}</td>
                {canEdit && (
                  <td className="nw">
                    <button type="button" className="cc-btn is-sm" onClick={() => { setMsg(""); setError(""); setEdit({ kind: "setting", key: r.key, label: r.label, unit: r.unit, value: r.value, note: "", inputType: r.kind === "date" ? "date" : "number" }); }}>Change</button>
                  </td>
                )}
              </tr>
            ))}
            {tierRows.map((t) => (
              <tr key={t.code}>
                <td><b>{t.name} starts at</b></td>
                <td className="wrap">Eligible MRP spend over the last 12 months needed for {t.name}.</td>
                <td className="r nw"><b>{inr(t.min_spend)}</b></td>
                <td className="nw">—</td>
                {canEdit && (
                  <td className="nw">
                    <button type="button" className="cc-btn is-sm" onClick={() => { setMsg(""); setError(""); setEdit({ kind: "tier", key: t.code, label: `${t.name} starts at`, unit: "₹", value: String(t.min_spend), note: "" }); }}>Change</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="cc-row-between">
        <h4 style={{ margin: 0 }}>Change log</h4>
        <button type="button" className="cc-btn" onClick={exportLog} disabled={!log?.length}>Export CSV</button>
      </div>
      {!log ? <div className="cc-center"><Dots /></div> : (
        <div className="cc-table-wrap">
          <table className="cc-table">
            <thead><tr><th>Changed</th><th>Setting</th><th className="r">Old</th><th className="r">New</th><th>Note</th><th>By</th></tr></thead>
            <tbody>
              {log.map((l) => (
                <tr key={l.id}>
                  <td className="nw">{dmy(l.changed_at)}<small>{new Date(l.changed_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</small></td>
                  <td>{l.label || l.key}</td>
                  <td className="r nw">{l.old_value}</td>
                  <td className="r nw"><b>{l.new_value}</b></td>
                  <td className="wrap">{l.note || "—"}</td>
                  <td>{l.changed_by}</td>
                </tr>
              ))}
              {!log.length && <tr><td colSpan={6} className="cc-empty">No changes yet. The starting values follow the Nector programme.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
