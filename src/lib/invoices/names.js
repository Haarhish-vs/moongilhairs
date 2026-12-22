/** Download / share file name, e.g. INV00067-MOONGILHAIRS.pdf */
export const invoicePdfFilename = (invoiceNumber) => `${String(invoiceNumber).replace(/[^A-Za-z0-9._-]/g, "_")}-MOONGILHAIRS.pdf`;
