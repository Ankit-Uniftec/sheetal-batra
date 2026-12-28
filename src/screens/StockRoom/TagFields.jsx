import React, { useState } from "react";
import { FieldRow, MultiSelect } from "./ProductFormUi";
import { Modal } from "./StockRoomUi";
import { checkStockRoomLogin } from "./stockRoomData";
import { cleanTags, genderOptions } from "../../utils/catalogue/productTags";
import { renameCategory, saveCategoryNames } from "../../utils/catalogue/productTagsData";

const key = (v) => String(v).trim().toLowerCase();

/** Gender and Category on the product forms: both optional, more than one allowed (r60_01). */
export function TagFields({ id, listed, genders, categories, onChange, genderHelp }) {
  const create = (typed) => {
    const [name] = cleanTags([typed]);
    if (!name) return;
    // The list's own spelling wins over what was typed.
    const known = [...listed, ...categories].find((c) => key(c) === key(name)) || name;
    onChange({ categories: cleanTags([...categories, known]) });
  };
  return (
    <FieldRow>
      <MultiSelect id={`${id}-gender`} label="Gender (optional)" placeholder="Not set" options={genderOptions}
        values={genders} onChange={(v) => onChange({ genders: v })}
        help={genderHelp || (genders.length ? `The order form lists it under ${genders.join(", ")} only.` : "Not set: the order form lists it under Women and Kids, as before.")} />
      <MultiSelect id={`${id}-category`} label="Category (optional)" placeholder="Not set" options={listed.map((c) => ({ value: c, label: c }))}
        values={categories} onChange={(v) => onChange({ categories: v })} createLabel="Create category" onCreate={create}
        help={listed.length ? "A product can have more than one." : "The list is empty. Type a name to create the first category."} />
    </FieldRow>
  );
}

/** The category list: add a name, or rename one on every product that has it. */
export function CategoriesWindow({ view, user, canEdit, onClose, onChanged }) {
  const [names, setNames] = useState(view.tags.categories);
  const [counts, setCounts] = useState(() => {
    const out = {};
    const add = (p) => (p.categories || []).forEach((c) => { out[key(c)] = (out[key(c)] || 0) + 1; });
    view.rowsGrouped.forEach((r) => add(r.product));
    return out;
  });
  const [typed, setTyped] = useState("");
  const [editing, setEditing] = useState(null); // { from, to }
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [changed, setChanged] = useState(false);

  const close = () => (changed ? onChanged({ text: "Categories saved.", tone: "ok" }) : onClose());
  const run = async (work) => {
    setBusy(true);
    setMsg(null);
    try {
      await checkStockRoomLogin(user?.email);
      setMsg({ ok: true, text: await work() });
      setChanged(true);
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const sorted = (list) => cleanTags(list).sort((a, b) => a.localeCompare(b));

  const add = (e) => {
    e.preventDefault();
    const [name] = cleanTags([typed]);
    if (!name) return;
    if (names.some((n) => key(n) === key(name))) { setMsg({ ok: false, text: `"${name}" is already in the list.` }); return; }
    run(async () => {
      await saveCategoryNames([name]);
      setNames((l) => sorted([...l, name]));
      setTyped("");
      return `${name} added.`;
    });
  };
  const rename = (e) => {
    e.preventDefault();
    const { from } = editing;
    const [to] = cleanTags([editing.to]);
    if (!to || to === from) { setEditing(null); return; }
    run(async () => {
      const n = await renameCategory(from, to);
      setNames((l) => sorted(l.map((x) => (x === from ? to : x))));
      setCounts((c) => { const next = { ...c, [key(to)]: c[key(from)] || 0 }; if (key(to) !== key(from)) delete next[key(from)]; return next; });
      setEditing(null);
      return `${from} is now ${to}${n ? `, on ${n} product${n === 1 ? "" : "s"}` : ""}.`;
    });
  };

  return (
    <Modal title="Categories" onClose={close}>
      <p className="sr-help" style={{ margin: "0 0 14px" }}>The names offered on the product forms. Renaming one changes it on every product that has it.</p>
      {canEdit && (
        <form className="sr-cat-form" onSubmit={add}>
          <input className="sr-input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="New category name" aria-label="New category name" maxLength={60} />
          <button type="submit" className="sr-btn sr-btn-primary" disabled={busy || !typed.trim()}>Add</button>
        </form>
      )}
      {msg && <p className={msg.ok ? "sr-help is-ok" : "sr-error"} role="status" style={{ margin: "0 0 10px" }}>{msg.text}</p>}
      {names.length ? (
        <ul className="sr-cat-list">
          {names.map((n) => (
            <li key={n}>
              {editing?.from === n ? (
                <form className="sr-cat-form" onSubmit={rename}>
                  <input className="sr-input" value={editing.to} autoFocus maxLength={60} aria-label={`New name for ${n}`} onChange={(e) => setEditing({ from: n, to: e.target.value })} />
                  <button type="submit" className="sr-btn sr-btn-primary" disabled={busy}>Save</button>
                  <button type="button" className="sr-btn" onClick={() => setEditing(null)} disabled={busy}>Cancel</button>
                </form>
              ) : (
                <>
                  <b>{n}</b>
                  <span className="sr-muted">{counts[key(n)] ? `${counts[key(n)]} product${counts[key(n)] === 1 ? "" : "s"}` : "No products yet"}</span>
                  {canEdit && <button type="button" className="sr-btn" onClick={() => { setMsg(null); setEditing({ from: n, to: n }); }} disabled={busy}>Rename</button>}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="sr-empty">No categories yet. {canEdit ? "Add the first one above, or while adding a product." : ""}</p>}
    </Modal>
  );
}
