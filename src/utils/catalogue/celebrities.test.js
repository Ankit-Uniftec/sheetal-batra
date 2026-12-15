import { celebsFor, allCelebs, wornByText, lookValue, lookOf, lookLabel } from "./celebrities";
import { comboKey } from "./designModel";

const chauga = { fabric: "", top: "Chauga", bottom: "Salwar", dupatta: "Without Dupatta", extra: "" };
const kurta = { fabric: "", top: "Kurta", bottom: "Palazzo", dupatta: "Light Dupatta", extra: "" };
const design = {
  celebs: [
    { name: "Deepti Dhillon", colour: null, combo_key: null },
    { name: "Aakriti Ahuja", colour: "Rose Pink", combo_key: comboKey(chauga) },
    { name: "Alisha Pekha", colour: "Rose Pink", combo_key: null },
    { name: "Kriti", colour: null, combo_key: comboKey(kurta) },
    { name: "aakriti ahuja", colour: null, combo_key: null },
  ],
};

test("names follow the look they were put on", () => {
  expect(celebsFor(design, { ...chauga, colour: "Rose Pink" })).toEqual(["Deepti Dhillon", "Aakriti Ahuja", "Alisha Pekha"]);
  expect(celebsFor(design, { ...chauga, colour: "rose pink" })).toContain("Alisha Pekha");
  expect(celebsFor(design, { ...chauga, colour: "Ivory" })).toEqual(["Deepti Dhillon", "aakriti ahuja"]);
  expect(celebsFor(design, { ...kurta, colour: "Ivory" })).toEqual(["Deepti Dhillon", "Kriti", "aakriti ahuja"]);
});

test("no names, nothing shown", () => {
  expect(celebsFor({}, chauga)).toEqual([]);
  expect(allCelebs(null)).toEqual([]);
  expect(wornByText([])).toBe("");
});

test("every name once", () => {
  expect(allCelebs(design)).toEqual(["Deepti Dhillon", "Aakriti Ahuja", "Alisha Pekha", "Kriti"]);
  expect(wornByText(["A", "B", "C", "D"])).toBe("Worn by A, B and 2 more");
});

test("a look as a pick-list value and back", () => {
  expect(lookValue("", "")).toBe("");
  expect(lookOf("")).toEqual({ colour: null, combo_key: null });
  expect(lookOf(lookValue("Rose Pink", comboKey(chauga)))).toEqual({ colour: "Rose Pink", combo_key: comboKey(chauga) });
  expect(lookLabel({ colour: "Rose Pink", combo_key: null })).toBe("Rose Pink, every combination");
  expect(lookLabel({ colour: null, combo_key: null })).toBe("Whole design");
  expect(lookLabel({ colour: null, combo_key: "x|y" })).toBe("a combination no longer listed, any colour");
});
