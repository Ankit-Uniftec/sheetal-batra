import React from "react";
import { birthdayDate, birthdayMessage, birthdayWhen, upcomingBirthday, whatsappLink } from "../../utils/birthdays";
import { Card, Icon } from "../CeoDashboard/CeoUi";
import { fmtDate, plural } from "./saModel";

/** "Birthday today" / "Birthday in 3 days". `detail` adds the date. Nothing when it is more than a week away. */
export function BirthdayBadge({ dob, detail = false }) {
  const days = upcomingBirthday(dob);
  if (days === null) return null;
  const text = detail && days > 0 ? `Birthday on ${birthdayDate(dob)}, ${birthdayWhen(days)}` : `Birthday ${birthdayWhen(days)}`;
  return <i className={`sa-pill sa-bday${days === 0 ? " is-today" : ""}`} title={`Birthday on ${birthdayDate(dob)}`}>{text}</i>;
}

/** WhatsApp with the wish typed in; the SA reads it and sends it. */
export function WishButton({ client, saName }) {
  const href = whatsappLink(client.phone, birthdayMessage(client.name, saName));
  if (!href) return null;
  return <a className="ceo-btn is-primary" href={href} target="_blank" rel="noreferrer"><Icon name="doc" />Send Wishes</a>;
}

/** Today page: birthdays today, then the next seven days. */
export function BirthdaysCard({ ctx }) {
  const list = ctx.birthdays;
  if (!list.length) return null;
  const today = list.filter((b) => b.days === 0);
  const next = list.filter((b) => b.days > 0);
  return (
    <Card span={12} title="Client Birthdays"
      sub={[today.length && `${today.length} today`, next.length && `${next.length} in the next 7 days`].filter(Boolean).join(" · ")}
      info="Clients you have placed an order for, with a birthday today or in the next 7 days. Only clients who gave their date of birth can appear.">
      <div className="sa-bdays">
        {list.map(({ client: c, dob, days }) => (
          <div key={c.user_id} className={`sa-bday-row${days === 0 ? " is-today" : ""}`}>
            <button type="button" className="sa-bday-who" onClick={() => ctx.openClient(c)}>
              <span className="sa-bday-date"><b>{birthdayDate(dob).split(" ")[0]}</b><small>{birthdayDate(dob).split(" ")[1]}</small></span>
              <span className="sa-attn-text">
                <b>{c.name || c.phone || "Client"}</b>
                <small className="sa-keep"><span>{plural(c.orders.length, "order")}{c.last ? "," : ""}</span> {c.last && <span>last {fmtDate(c.last)}</span>}</small>
              </span>
              <BirthdayBadge dob={dob} />
            </button>
            {days === 0 && c.phone && (
              <span className="sa-bday-btns">
                <WishButton client={c} saName={ctx.sp?.saleperson} />
                <a className="ceo-btn" href={`tel:${c.phone}`}><Icon name="bell" />Call</a>
              </span>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
