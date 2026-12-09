// Lazy facade over pdfUtils. pdfUtils statically pulls in the whole PDF stack
// (@react-pdf/renderer, pdf-lib, jsbarcode ≈ the heaviest deps in the app), so
// screens must import from THIS module instead — the stack then loads as a
// separate chunk on the first PDF action, not on every dashboard load.
// All wrapped functions were already async, so signatures are unchanged.

// After a new release the old PDF chunk is gone from the server, so a tab
// opened before the release cannot load it ("Loading chunk … failed"). Try
// once more (a network blip), then tell staff to refresh instead of the
// generic "try again", which can never work on a stale tab.
export const PDF_STALE_MESSAGE =
  "The app was updated. Please click \"Refresh now\" (or reload the page) and try the PDF again.";

const loadPdfUtils = async () => {
  try {
    return await import("./pdfUtils");
  } catch (first) {
    try {
      return await import("./pdfUtils");
    } catch (err) {
      console.error("PDF module failed to load:", err);
      const stale = new Error(PDF_STALE_MESSAGE);
      stale.cause = err;
      throw stale;
    }
  }
};

export const downloadCustomerPdf = async (...args) =>
  (await loadPdfUtils()).downloadCustomerPdf(...args);

export const downloadWarehousePdf = async (...args) =>
  (await loadPdfUtils()).downloadWarehousePdf(...args);

export const openPrivateWarehousePdf = async (...args) =>
  (await loadPdfUtils()).openPrivateWarehousePdf(...args);

export const downloadSingleWarehousePdf = async (...args) =>
  (await loadPdfUtils()).downloadSingleWarehousePdf(...args);

export const generateAllPdfs = async (...args) =>
  (await loadPdfUtils()).generateAllPdfs(...args);

export const clearPdfUrls = async (...args) =>
  (await loadPdfUtils()).clearPdfUrls(...args);

export const downloadSkuBarcodeSheet = async (...args) =>
  (await loadPdfUtils()).downloadSkuBarcodeSheet(...args);

export const openPieceLabels = async (...args) =>
  (await loadPdfUtils()).openPieceLabels(...args);
