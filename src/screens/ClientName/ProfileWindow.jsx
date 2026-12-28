import React, { useEffect, useState } from "react";
import { checkProfile, updateProfile } from "../../utils/clientName";
import formatPhoneNumber from "../../utils/formatPhoneNumber";
import ChangeWindow, { useReason } from "./ChangeWindow";

const GENDERS = ["Female", "Male", "Others"];
const pad = (n) => String(n).padStart(2, "0");
/** The latest date of birth allowed: 10 years ago. Order dates were sometimes saved as birthdays. */
export const latestDob = (now = new Date()) => `${now.getFullYear() - 10}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const tidy = (v) => String(v || "").trim().replace(/\s+/g, " ");
const many = (n) => `${n} old ${n === 1 ? "order" : "orders"}`;

/**
 * Update a client's name, date of birth, gender and email. The phone number is
 * shown but locked. A new name or email can go to the old orders as well.
 * @param {(saved: object) => void} p.onDone what the database saved
 */
export default function ProfileWindow({ profileId, onClose, onDone }) {
  const [check, setCheck] = useState(null);
  const [f, setF] = useState({ name: "", email: "", gender: "", dob: "" });
  const [old, setOld] = useState(null); // null = not chosen yet
  const [shared, setShared] = useState(""); // the email another client has, once warned about
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reason = useReason();

  useEffect(() => {
    let alive = true;
    checkProfile(profileId).then((r) => {
      if (!alive) return;
      setCheck(r);
      if (r.success) setF({ name: r.name || "", email: r.email || "", gender: r.gender || "", dob: r.dob || "" });
    });
    return () => { alive = false; };
  }, [profileId]);

  const put = (k, v) => { setF((p) => ({ ...p, [k]: v })); setError(""); };
  const now = { name: tidy(f.name), email: f.email.trim().toLowerCase(), gender: f.gender, dob: f.dob };
  const was = check?.success ? check : {};
  const changed = {
    name: now.name !== (was.name || ""), email: now.email !== (was.email || "").toLowerCase(), gender: now.gender !== (was.gender || ""), dob: now.dob !== (was.dob || ""),
  };
  const any = Object.values(changed).some(Boolean);
  const onOrders = changed.name || changed.email;
  const n = was.orders || {};
  // Nothing changed, but old orders were left with an earlier name or email: they can still be brought along.
  const behind = !any && n.behind > 0;
  const which = behind ? "behind" : changed.name && changed.email ? "both" : changed.name ? "name" : "email";
  const count = n[which] || 0; const others = n[`${which}_others`] || 0;
  const what = changed.name && changed.email ? "name or email" : changed.name ? "name" : "email";

  const problem = changed.name && now.name.length < 2 ? "Please enter the full name."
    : changed.email && now.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(now.email) ? "Please enter a valid email address."
      : changed.dob && now.dob && (now.dob > latestDob() || now.dob < "1900-01-01") ? "Please check the date of birth: the client must be at least 10 years old." : "";
  const ready = !!reason.text && !problem && (onOrders ? old !== null : any || (behind && old === true));

  const save = async () => {
    setBusy(true); setError("");
    if (changed.email && now.email && shared !== now.email) {
      const r = await checkProfile(profileId, now.email);
      if (!r.success || r.email_used) {
        setBusy(false);
        if (r.success) setShared(now.email); else setError(r.message);
        return;
      }
    }
    // Saved exactly as it was unless changed, so an old spelling is not "corrected" on the side.
    const details = { name: changed.name ? now.name : was.name, email: changed.email ? now.email : was.email, gender: now.gender, dob: now.dob };
    const r = await updateProfile({ profileId, details, reason: reason.text, oldOrders: (onOrders || behind) && old });
    setBusy(false);
    if (r.success) onDone(r); else setError(r.message);
  };

  const warned = changed.email && !!now.email && shared === now.email;
  return (
    <ChangeWindow title="Update profile" check={check} reason={reason} error={error} warning={warned && "Another client already has this email. Save it only if they really share it."} busy={busy} ready={ready} saveLabel={warned ? "Save anyway" : "Save profile"} onSave={save} onClose={onClose}
      note="The old details are kept in the profile history. The client gets no message.">
      <div className="cn-grid">
        <label className="of-field is-wide"><span>Name</span>
          <input className="of-input" value={f.name} maxLength={120} onChange={(e) => put("name", e.target.value)} disabled={busy} />
        </label>
        <div className="of-field is-wide"><span id="cn-gender">Gender</span>
          <div className="cn-pick" role="radiogroup" aria-labelledby="cn-gender">
            {GENDERS.map((g) => <button key={g} type="button" role="radio" aria-checked={f.gender === g} onClick={() => put("gender", g)} disabled={busy}>{g}</button>)}
          </div>
        </div>
        <label className="of-field"><span>Date of birth</span>
          <input className="of-input" type="date" value={f.dob} min="1900-01-01" max={latestDob()} onChange={(e) => put("dob", e.target.value)} disabled={busy} />
        </label>
        <label className="of-field"><span>Phone (can't be changed)</span>
          <input className="of-input" value={was.phone ? formatPhoneNumber(was.phone) : "Not given"} disabled readOnly />
        </label>
        <label className="of-field is-wide"><span>Email</span>
          <input className="of-input" type="email" inputMode="email" autoCapitalize="none" value={f.email} onChange={(e) => put("email", e.target.value)} disabled={busy} placeholder="name@example.com" />
        </label>
      </div>
      {problem && <p className="cn-error" role="alert">{problem}</p>}
      {(onOrders || behind) && (
        <>
          <h3>{behind ? "Old orders" : `Where should the new ${changed.name && changed.email ? "name and email" : what} go?`}</h3>
          <div className="ov-reasons" role="radiogroup" aria-label="Old orders">
            {!behind && <button type="button" role="radio" aria-checked={old === false} onClick={() => setOld(false)}><span>Future orders only<small>Old orders stay as they are</small></span></button>}
            <button type="button" role="radio" aria-checked={old === true} onClick={() => setOld(behind && old ? null : true)}>
              {behind ? <span>Update old orders too<small>{many(count)} still {count === 1 ? "has" : "have"} an earlier name or email</small></span>
                : <span>Future and old orders<small>{count ? `${many(count)} with this client's ${what} will change too` : `No old order carries this client's ${what}`}</small></span>}
            </button>
          </div>
          {old && count > 0 && (
            <p className="cn-note">{others > 0 && `${others} of these ${others === 1 ? "is" : "are"} by another sales associate. `}Delivered orders are included. Orders under a different name, cancelled and revoked orders stay as they are.</p>
          )}
        </>
      )}
    </ChangeWindow>
  );
}
