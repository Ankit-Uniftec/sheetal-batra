import { believableDob, birthdayCodeProblem, birthdayDate, birthdayList, birthdayMessage, birthdayWhen, greetingName, isBirthdayMonth, upcomingBirthday, whatsappLink } from "./birthdays";

jest.mock("../lib/supabaseClient", () => ({ supabase: {} }));
const now = new Date(2026, 11, 28, 15, 0);

describe("client birthdays", () => {
  test("SBBIRTHDAY works on any day of the birthday month, and only then", () => {
    expect(isBirthdayMonth("1990-12-01", now)).toBe(true);
    expect(isBirthdayMonth("1990-12-31", now)).toBe(true);
    expect(isBirthdayMonth("1990-01-02", now)).toBe(false);
    expect(birthdayCodeProblem({ dob: "1990-12-05" }, now)).toBe("");
    expect(birthdayCodeProblem({ dob: "1990-01-02" }, now)).toMatch(/birthday is 2 Jan/);
    expect(birthdayCodeProblem({ dob: null }, now)).toMatch(/no correct date of birth/);
    expect(birthdayCodeProblem({ dob: "2026-12-05" }, now)).toMatch(/no correct date of birth/);
    expect(birthdayCodeProblem(null, now)).toMatch(/could not be checked/);
  });

  test("today, the next seven days and over the new year", () => {
    expect(upcomingBirthday("1990-12-28", now)).toBe(0);
    expect(upcomingBirthday("1990-12-31", now)).toBe(3);
    expect(upcomingBirthday("1990-01-04", now)).toBe(7);
    expect(upcomingBirthday("1990-01-05", now)).toBeNull();
    expect(upcomingBirthday("1990-12-27", now)).toBeNull();
    expect(upcomingBirthday(null, now)).toBeNull();
  });
  test("29 February is marked on 1 March when there is no 29th", () => {
    expect(upcomingBirthday("1992-02-29", new Date(2027, 2, 1))).toBe(0);
  });
  test("the order day saved as the date of birth is not a birthday", () => {
    expect(believableDob("2026-12-28", now)).toBe(false);
    expect(believableDob("2017-12-28", now)).toBe(false);
    expect(believableDob("2016-12-28", now)).toBe(true);
    expect(believableDob(null, now)).toBe(false);
  });
  test("the year is never shown", () => {
    expect(birthdayDate("1990-12-31")).toBe("31 Dec");
    expect(birthdayDate("")).toBe("");
    expect([0, 1, 3].map(birthdayWhen)).toEqual(["today", "tomorrow", "in 3 days"]);
  });
  test("the wish uses first names, but keeps titles with the full name", () => {
    expect(greetingName("priya  shah")).toBe("priya");
    expect(greetingName("Dr. Priya Shah")).toBe("Dr. Priya Shah");
    expect(greetingName("Mrs Shah")).toBe("Mrs Shah");
    expect(birthdayMessage("Priya Shah", "Asha Rao")).toBe("Dear Priya, wishing you a very happy birthday from all of us at Sheetal Batra! May the year ahead be filled with joy and celebration. Warm regards, Asha");
  });
  test("WhatsApp link", () => {
    expect(whatsappLink("98000 00000")).toBe("https://wa.me/919800000000");
    expect(whatsappLink("+44 7000 000000", "a b")).toBe("https://wa.me/447000000000?text=a%20b");
    expect(whatsappLink("")).toBe("");
  });
  test("cancelled-only and draft-only clients are left out, soonest first", () => {
    const c = (id, orders) => ({ user_id: id, name: id, orders });
    const list = birthdayList(
      [c("later", [{}]), c("today", [{}]), c("cancelled", [{ x: 1 }]), c("draft", []), c("none", [{}])],
      { later: "1990-12-30", today: "1980-12-28", cancelled: "1980-12-28", draft: "1980-12-28" },
      { isCancelled: (o) => !!o.x, now });
    expect(list.map((b) => [b.client.user_id, b.days])).toEqual([["today", 0], ["later", 2]]);
  });
});
