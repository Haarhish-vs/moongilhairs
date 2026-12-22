// CSV building for report exports. Pure module.
// Cells starting with = + - @ (or tab / CR) are prefixed with an apostrophe so spreadsheet apps never run
// customer-supplied text as a formula ("CSV injection"). Money cells are written as plain USD numbers
// (e.g. 1234.50) with a "(USD)" column heading so they sort and sum correctly in Excel / Sheets.

export function csvCell(value) {
  let s = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const csvLine = (cells) => cells.map(csvCell).join(",");

/**
 * table: { title, basis, rangeText, summary: [[label, text]], columns: [{ key, label, type }], rows: [{...}], totals?: {...} }
 * Money columns (type "usd") are written as numbers; the heading carries "(USD)".
 */
export function reportToCsv(table) {
  const lines = [csvLine(["MOONGILHAIRS"]), csvLine([table.title]), csvLine(["Period", table.rangeText]), csvLine(["Based on", table.basis])];
  for (const [label, value] of table.summary ?? []) lines.push(csvLine([label, value]));
  lines.push("");
  lines.push(csvLine(table.columns.map((c) => (c.type === "usd" ? `${c.label} (USD)` : c.label))));
  const cell = (c, v) => (c.type === "usd" && v !== null && v !== undefined && v !== "" ? Number(v).toFixed(2) : v);
  for (const row of table.rows) lines.push(csvLine(table.columns.map((c) => cell(c, row[c.key]))));
  if (table.totals) lines.push(csvLine(table.columns.map((c, i) => (i === 0 ? "TOTAL" : cell(c, table.totals[c.key]) ?? ""))));
  return "\uFEFF" + lines.join("\r\n") + "\r\n"; // BOM so Excel reads UTF-8
}
