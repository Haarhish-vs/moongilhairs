// Printable report PDF (A4). Simple, clean table layout in the app's gold and cream colours.
// USD only. Table headers repeat on every page; page numbers in the footer.
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

const GOLD = [176, 138, 50];
const CREAM = [247, 242, 232];
const INK = [37, 37, 37];
const MUTED = [129, 116, 94];
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const dateish = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8)}/${v.slice(5, 7)}/${v.slice(2, 4)}` : v);

export function generateReportPdf(table) {
  const wide = table.columns.length > 6;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: wide ? "landscape" : "portrait" });
  const w = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(...GOLD).text("MOONGILHAIRS", 14, 16);
  doc.setFontSize(13).setTextColor(...INK).text(table.title, 14, 24);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...MUTED);
  doc.text(`Period: ${table.rangeText}`, 14, 30);
  doc.text(`Based on: ${table.basis}`, 14, 34.5, { maxWidth: w - 28 });
  let y = 42;
  doc.setTextColor(...INK).setFontSize(9.5);
  for (const [k, v] of table.summary ?? []) {
    doc.setFont("helvetica", "normal").text(`${k}:`, 14, y);
    doc.setFont("helvetica", "bold").text(String(v), 70, y);
    y += 5;
  }
  const cell = (c, v) => (c.type === "usd" ? (v === null || v === undefined || v === "" ? "" : money.format(Number(v))) : dateish(v ?? ""));
  const body = table.rows.map((r) => table.columns.map((c) => cell(c, r[c.key])));
  const foot = table.totals ? [table.columns.map((c, i) => (i === 0 ? "TOTAL" : table.totals[c.key] !== undefined ? cell(c, table.totals[c.key]) : ""))] : undefined;
  autoTable(doc, {
    startY: y + 2, head: [table.columns.map((c) => c.label)], body, foot, showFoot: "lastPage",
    styles: { font: "helvetica", fontSize: 8, cellPadding: 1.8, textColor: INK, lineColor: [232, 222, 200], lineWidth: 0.1 },
    headStyles: { fillColor: GOLD, textColor: 255, fontStyle: "bold" },
    footStyles: { fillColor: CREAM, textColor: INK, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [252, 250, 244] },
    columnStyles: Object.fromEntries(table.columns.map((c, i) => [i, c.type === "usd" ? { halign: "right" } : {}])),
    margin: { left: 14, right: 14, bottom: 16 },
    rowPageBreak: "avoid",
    didDrawPage: () => {
      doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED);
      doc.text(`Page ${doc.getNumberOfPages()}`, w - 14, doc.internal.pageSize.getHeight() - 8, { align: "right" });
    },
  });
  if (!table.rows.length) {
    doc.setFont("helvetica", "italic").setFontSize(10).setTextColor(...MUTED).text("No records for this period.", 14, doc.lastAutoTable.finalY + 8);
  }
  return Buffer.from(doc.output("arraybuffer"));
}
