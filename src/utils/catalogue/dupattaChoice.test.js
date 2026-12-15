import { designChoiceLists } from "./designOrderLine";

const design = (rows) => ({ variations: rows.map((r, i) => ({ id: i, fabric: "", top: "Kurta", bottom: "Salwar", extra: "", active: true, ...r })) });

test("a design sold with and without a dupatta offers Without Dupatta, even when saved as empty", () => {
  expect(designChoiceLists(design([{ dupatta: "" }, { dupatta: "Light Dupatta" }])).dupattas).toEqual(["Without Dupatta", "Light Dupatta"]);
  expect(designChoiceLists(design([{ dupatta: "Dupatta" }, { dupatta: "Without Dupatta" }, { dupatta: "" }])).dupattas).toEqual(["Dupatta", "Without Dupatta"]);
});

test("no dupatta choice for a design that never has one; no Without for one that always has one", () => {
  expect(designChoiceLists(design([{ dupatta: "" }])).dupattas).toEqual([]);
  expect(designChoiceLists(design([{ dupatta: "Dupatta" }, { dupatta: "", active: false }])).dupattas).toEqual(["Dupatta"]);
});
