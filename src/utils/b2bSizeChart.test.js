import { SIZE_CHART_US, chartValueSet, measurementsForSize, withoutChartValues, standardSizeMeasurementsByCategory } from "./b2bSizeChart";

const FIELDS = { KurtaChogaKaftan: ["Bust", "Waist", "Hip", "Length"], SalwarDhoti: ["Waist", "Hip", "Length"] };
const VALUES = chartValueSet(SIZE_CHART_US);
const KEYS = ["KurtaChogaKaftan", "SalwarDhoti"];

test("switching an item from 3XL to M re-fills the M row", () => {
    const at3xl = measurementsForSize({}, SIZE_CHART_US["3XL"], KEYS, FIELDS, VALUES);
    expect(at3xl.KurtaChogaKaftan).toEqual({ Bust: 44, Waist: 38, Hip: 48 });

    const atM = measurementsForSize(at3xl, SIZE_CHART_US.M, KEYS, FIELDS, VALUES);
    expect(atM.KurtaChogaKaftan).toEqual({ Bust: 36, Waist: 30, Hip: 40 });
    expect(atM.SalwarDhoti).toEqual({ Waist: 30, Hip: 40 });
});

test("hand-typed values and other categories survive a size change", () => {
    const prev = { KurtaChogaKaftan: { Bust: 37.5, Waist: 38, Length: 44 }, Height: { Height: 64 } };
    const next = measurementsForSize(prev, SIZE_CHART_US.M, ["KurtaChogaKaftan"], FIELDS, VALUES);
    expect(next.KurtaChogaKaftan).toEqual({ Bust: 37.5, Waist: 30, Hip: 40, Length: 44 });
    expect(next.Height).toEqual({ Height: 64 });
});

// 144 catalogue products spell this bottom "Garara" (Gharara on 811, Sharara on 968).
test("all three spellings of the bottom get the same measurements", () => {
  const sharara = standardSizeMeasurementsByCategory({ size: "M", bottom: "Sharara" });
  expect(sharara.ShararaGharara).toBeDefined();
  expect(standardSizeMeasurementsByCategory({ size: "M", bottom: "Gharara" })).toEqual(sharara);
  expect(standardSizeMeasurementsByCategory({ size: "M", bottom: "Garara" })).toEqual(sharara);
});

test("standard measurements follow the order form's garment groups and fields", () => {
  // Garments the old list missed: Long / Short Anarkali, Jacket, Dress, Skirt.
  expect(standardSizeMeasurementsByCategory({ size: "M", top: "Long Anarkali", bottom: "Churidar" })).toEqual({
    Anarkali: { Bust: 36, Waist: 30 },
    ChuridaarTrouserPantsPlazo: { Waist: 30, Hip: 40 },
  });
  expect(standardSizeMeasurementsByCategory({ size: "2XL", top: "Jacket", bottom: "Pants" })).toEqual({
    KurtaChogaKaftan: { Bust: 42, Waist: 36, Hip: 46 },
    ChuridaarTrouserPantsPlazo: { Waist: 36, Hip: 46 },
  });
  expect(standardSizeMeasurementsByCategory({ size: "S", top: "Dress", bottom: "Skirt" })).toEqual({
    KurtaChogaKaftan: { Bust: 34, Waist: 28, Hip: 38 },
    Lehenga: { Waist: 28, Hip: 38 },
  });
  // Same shape the order form saves for a standard M Kurta + Salwar.
  expect(standardSizeMeasurementsByCategory({ size: "M", top: "Kurta", bottom: "Salwar" })).toEqual({
    KurtaChogaKaftan: { Bust: 36, Waist: 30, Hip: 40 },
    SalwarDhoti: { Waist: 30, Hip: 40 },
  });
  expect(standardSizeMeasurementsByCategory({ size: "Custom", top: "Kurta" })).toEqual({});
});

test("clearing the size drops the chart numbers and keeps what was typed", () => {
  const m = { KurtaChogaKaftan: { Bust: 36, Waist: 30, Hip: 40.75, Sleeves: "" }, Height: { Height: 163.5 } };
  expect(withoutChartValues(m, VALUES)).toEqual({ KurtaChogaKaftan: { Bust: "", Waist: "", Hip: 40.75, Sleeves: "" }, Height: { Height: 163.5 } });
  expect(withoutChartValues(undefined, VALUES)).toEqual({});
});
