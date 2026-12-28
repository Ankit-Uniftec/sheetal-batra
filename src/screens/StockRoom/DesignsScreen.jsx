import React, { useCallback, useEffect, useState } from "react";
import { Topline, Badge } from "./StockRoomUi";
import { formatIndianNumber } from "../../utils/formatIndianNumber";
import { catalogueTablesReady, listDesigns } from "../../utils/catalogue/designData";
import { loadCatalogueSettings, saveCatalogueSettings } from "../../utils/catalogue/catalogueSettings";
import { listingName } from "../../utils/storeCategory";

// ============================================================
// Stock Room — new-style designs (catalogue upgrade, step 3).
//
// Lists designs built the new way (colours, options, price rules) and holds the
// catalogue setting for the minimum advance. Designs here are drafts: the order
// form does not offer them until new-style designs go on sale (steps 4 and 5).
// The old Products screen and every old product are unchanged.
// ============================================================

/** Roles that may change the default advance percentages (matches r40_01 is_catalogue_manager). */
export const SETTINGS_ROLES = ["admin", "gm", "coo", "ceo"];

export function AdvanceSettingsCard({ user, canSave }) {
  const [s, setS] = useState(null);
  const [form, setForm] = useState({ standard: "", custom: "" });
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);
  const canEdit = canSave && SETTINGS_ROLES.includes(user?.role);

  useEffect(() => {
    loadCatalogueSettings().then((row) => {
      setS(row);
      setForm({ standard: String(row.advance_standard_pct), custom: String(row.advance_custom_pct) });
    });
  }, []);

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const r = await saveCatalogueSettings({ standard: form.standard, custom: form.custom }, user?.email);
    setSaving(false);
    if (!r.ok) { setMsg({ tone: "crit", text: r.error }); return; }
    const row = await loadCatalogueSettings();
    setS(row);
    setMsg({ tone: "ok", text: "Saved. Designs without their own percentages now use these." });
  };

  if (!s) return null;
  return (
    <div className="sr-card" style={{ padding: 16, marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <strong>Minimum advance: setting for all designs</strong>
        <span className="sr-help">
          {s.fallback ? "Setting not created yet (run r40_01): using 25 / 50." : s.updated_by ? `Last changed by ${s.updated_by}` : "Default"}
        </span>
      </div>
      <p className="sr-help" style={{ margin: "6px 0 10px" }}>
        Standard applies to a combination the design is listed in; custom to anything else a client asks for (a colour change never counts).
        A design can have its own percentages in its editor.
      </p>
      <div style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
        <label className="sr-field" style={{ width: 160 }}>
          <span className="sr-field-label">Standard %</span>
          <input className="sr-input" type="number" min="0" max="100" value={form.standard} disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, standard: e.target.value }))} />
        </label>
        <label className="sr-field" style={{ width: 160 }}>
          <span className="sr-field-label">Custom %</span>
          <input className="sr-input" type="number" min="0" max="100" value={form.custom} disabled={!canEdit}
            onChange={(e) => setForm((f) => ({ ...f, custom: e.target.value }))} />
        </label>
        {canEdit && (
          <button type="button" className="sr-btn sr-btn-primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save setting"}</button>
        )}
        {!canEdit && <span className="sr-help">{canSave ? "Admin, GM, COO or CEO can change this." : "Read only on this copy of the app."}</span>}
      </div>
      {msg && <p className={msg.tone === "ok" ? "sr-help is-ok" : "sr-error"} style={{ marginTop: 8 }}>{msg.text}</p>}
    </div>
  );
}

export default function DesignsScreen({ user, canEditProducts, openDesign, reloadKey }) {
  const [ready, setReady] = useState(null);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const ok = await catalogueTablesReady();
      setReady(ok);
      if (ok) setRows(await listDesigns());
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => { load(); }, [load, reloadKey]);

  return (
    <div className="sr-body">
      <Topline title="Designs (new style)" sub="One design, many colours and options, priced by rules. Drafts until new-style designs go on sale.">
        {ready && (
          <button type="button" className="sr-btn sr-btn-primary" onClick={() => openDesign(null)}
            title={canEditProducts ? undefined : "Saving is switched off on this copy: the editor opens as a preview."}>
            ＋ New design{canEditProducts ? "" : " (preview)"}
          </button>
        )}
      </Topline>
      {error && <p className="sr-error">{error}</p>}
      {ready === false && (
        <p className="sr-error">The catalogue tables are not on this database yet. Run db/meeting_points/r40_01_catalogue_foundation.sql.</p>
      )}
      {ready && <AdvanceSettingsCard user={user} canSave={canEditProducts} />}
      {ready && rows && (
        rows.length === 0 ? (
          <p className="sr-help">No new-style designs yet. Old products are on the Products screen and keep working as before.</p>
        ) : (
          <div className="sr-card" style={{ overflow: "auto" }}>
            <table className="sr-table">
              <thead><tr><th>Design</th><th>SKU</th><th>Store listing</th><th>Colours</th><th style={{ textAlign: "right" }}>Starting price</th><th>Status</th></tr></thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} style={{ cursor: "pointer" }} onClick={() => openDesign(d.id)} tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter") openDesign(d.id); }}>
                    <td><strong>{d.name}</strong></td>
                    <td>{d.sku_id}</td>
                    <td>{listingName(d.store_category)}</td>
                    <td>{d.colourCount}</td>
                    <td style={{ textAlign: "right" }}>₹{formatIndianNumber(Math.round(Number(d.base_price) || 0))}</td>
                    <td>{d.is_archived ? <Badge tone="plain">Archived</Badge> : d.is_draft ? <Badge tone="gold">Draft</Badge> : <Badge tone="ok">On sale</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  );
}
