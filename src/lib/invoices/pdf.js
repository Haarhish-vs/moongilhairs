// Invoice PDF (A4) laid out like the supplied reference invoice: logo + business details top-left, large blue
// INVOICE heading top-right, grey divider, BILL TO / invoice meta, blue-header items table with pale-blue
// alternating rows, right-aligned totals with a blue Balance Due bar, and Terms or Notes at the bottom-left.
// USD only: every amount is formatted as US dollars; nothing is ever converted.
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { INVOICE_LOGO_JPEG_BASE64 } from "./logo-data.js";
import { unitLabel } from "../catalogue/units.js";

const BLUE = [59, 114, 240];
const PALE = [232, 240, 254];
const LINE = [184, 202, 245];
const RULE = [205, 205, 205];
const INK = [22, 22, 22];
const MUTED = [95, 95, 95];

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const pdfMoney = (n) => money.format(Number(n ?? 0));

/** 2025-11-15 -> 15/11/25 (same day/month/year order as the reference invoice) */
export function pdfDate(ymd) {
  if (!ymd) return "";
  const [y, m, d] = String(ymd).split("-");
  return `${d}/${m}/${y.slice(2)}`;
}

/** Quantity as shown in the table: 3 -> "3", 1.5 -> "1.5", 1.125 -> "1.125" */
export const pdfQty = (q) => String(Number(Number(q).toFixed(3)));

/** Total Quantity row, two decimals like the reference ("3.00"), more only when needed. */
export function pdfTotalQty(quantities) {
  const milli = quantities.reduce((s, q) => s + Math.round(Number(q) * 1000), 0);
  const v = milli / 1000;
  return Number.isInteger(milli / 10) ? v.toFixed(2) : String(v);
}

export function itemDescription(i) {
  const style = i.style || i.subtype || "";
  const len = i.length ? ` ${i.length}"` : "";
  const unit = i.unit ? ` (${unitLabel(i.unit)})` : "";
  return `${i.category} - ${style}${len}${unit}`;
}

const lines = (text) => String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

/**
 * invoice: view model from getInvoice(); business: business_settings row (or null).
 * Returns a Buffer containing the PDF.
 */
export function generateInvoicePdf(invoice, business) {
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: false });
  const W = 210, H = 297, M = 14, R = W - M;
  doc.setProperties({ title: `Invoice ${invoice.invoiceNumber}`, subject: "Invoice (USD)", creator: "MOONGILHAIRS" });
  doc.setTextColor(...INK);

  // ---------- header: logo + business details (only values that are configured) ----------
  // Uploaded logo (business.logoImage = { base64, format }) or the built-in one.
  const logo = business?.logoImage ?? { base64: INVOICE_LOGO_JPEG_BASE64, format: "JPEG" };
  doc.addImage(`data:image/${logo.format.toLowerCase()};base64,${logo.base64}`, logo.format, M, 12, 28, 28);
  const tx = M + 33;
  let ty = 17;
  doc.setFont("helvetica", "bold").setFontSize(11);
  doc.text(business?.business_name || "Moongil Hair Enterprises", tx, ty);
  ty += 5;
  doc.setFont("helvetica", "normal").setFontSize(8.5);
  const bizLines = [
    ...lines(business?.address).flatMap((l) => doc.splitTextToSize(l, 80)),
    ...(business?.phone ? [business.phone] : []),
    ...(business?.email ? [business.email] : []),
  ];
  for (const l of bizLines) { doc.text(l, tx, ty); ty += 4.2; }
  if (business?.website) {
    doc.setTextColor(...BLUE);
    doc.text(business.website, tx, ty);
    doc.setTextColor(...INK);
    ty += 4.2;
  }

  doc.setFont("helvetica", "bold").setFontSize(30).setTextColor(...BLUE);
  doc.text("INVOICE", R, 28, { align: "right" });
  doc.setTextColor(...INK);

  const dividerY = Math.max(44, ty + 2);
  doc.setDrawColor(...RULE).setLineWidth(0.3).line(M, dividerY, R, dividerY);

  // ---------- bill to (left) / invoice meta (right) ----------
  let ly = dividerY + 9;
  doc.setFont("helvetica", "bold").setFontSize(10).text("BILL TO", M, ly);
  ly += 5;
  const c = invoice.customer;
  doc.setFontSize(9).text(c?.name ?? "", M, ly);
  ly += 4.6;
  doc.setFont("helvetica", "normal").setFontSize(8.5);
  const billLines = [
    ...lines(c?.address).flatMap((l) => doc.splitTextToSize(l, 85)),
    ...(c?.country ? [c.country] : []),
    ...(c?.phone ? [c.phone] : []),
    ...(c?.email ? [c.email] : []),
  ];
  for (const l of billLines) { doc.text(l, M, ly); ly += 4.2; }

  let ry = dividerY + 9;
  const meta = [["INVOICE #", invoice.invoiceNumber], ["DATE", pdfDate(invoice.issueDate)], ["DUE DATE", pdfDate(invoice.dueDate)]];
  for (const [label, value] of meta) {
    doc.setFont("helvetica", "bold").setFontSize(10).text(label, 112, ry);
    doc.setFont("helvetica", "normal").setFontSize(8.5).text(String(value ?? ""), R, ry, { align: "right" });
    ry += 5.2;
  }

  // ---------- items table ----------
  const body = invoice.items.map((i) => [itemDescription(i), pdfQty(i.quantity), pdfMoney(i.unitPrice), pdfMoney(i.lineTotal)]);
  autoTable(doc, {
    startY: Math.max(ly, ry) + 7,
    margin: { left: M, right: M, top: 14, bottom: 18 },
    head: [[
      { content: "Description", styles: { halign: "left" } },
      { content: "QTY", styles: { halign: "center" } },
      { content: "Price", styles: { halign: "right" } },
      { content: "Amount", styles: { halign: "right" } },
    ]],
    body,
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: 8.5, cellPadding: { top: 3, bottom: 3, left: 3, right: 3 }, textColor: INK, lineColor: LINE, lineWidth: 0.25, valign: "middle", overflow: "linebreak" },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: "bold", lineColor: BLUE },
    // first row white, second pale blue, and so on (as in the reference)
    didParseCell: (d) => {
      if (d.section === "body") d.cell.styles.fillColor = d.row.index % 2 === 1 ? PALE : [255, 255, 255];
    },
    columnStyles: { 0: { cellWidth: "auto", halign: "left" }, 1: { cellWidth: 20, halign: "center" }, 2: { cellWidth: 32, halign: "right" }, 3: { cellWidth: 32, halign: "right" } },
  });

  // ---------- totals (right) ----------
  const x0 = 111, tw = R - x0, rowH = 7, barH = 10.5;
  let y = doc.lastAutoTable.finalY + 6;
  if (y + 5 * rowH + barH + 6 > H - 16) { doc.addPage(); y = M + 2; }
  const rows = [
    ["Total Quantity", pdfTotalQty(invoice.items.map((i) => i.quantity))],
    ["Subtotal", pdfMoney(invoice.subtotal)],
    ["Shipping", pdfMoney(invoice.shipping)],
    ["Total", pdfMoney(invoice.total)],
    ["Paid", pdfMoney(invoice.paid)],
  ];
  doc.setDrawColor(...LINE).setLineWidth(0.25);
  for (const [label, value] of rows) {
    doc.setFont("helvetica", "bold").setFontSize(8.5).text(label, x0 + 2, y + 4.7);
    doc.setFont("helvetica", label === "Total" ? "bold" : "normal").text(value, R - 2, y + 4.7, { align: "right" });
    y += rowH;
    doc.line(x0, y, R, y);
  }
  doc.setFillColor(...BLUE).rect(x0, y + 1.5, tw, barH, "F");
  doc.setTextColor(255, 255, 255).setFont("helvetica", "bold").setFontSize(10.5);
  doc.text("Balance Due", x0 + 3, y + 1.5 + 6.8);
  doc.text(pdfMoney(invoice.balance), R - 3, y + 1.5 + 6.8, { align: "right" });
  doc.setTextColor(...INK);
  y += 1.5 + barH;

  // ---------- terms or notes (bottom-left) ----------
  const terms = lines(invoice.termsAndNotes || business?.invoice_terms);
  if (terms.length) {
    const wrapped = terms.flatMap((l) => doc.splitTextToSize(l, 110));
    const need = 7 + wrapped.length * 4.2;
    let ty2 = Math.max(y + 14, H - 14 - need);
    if (ty2 + need > H - 10) { doc.addPage(); ty2 = M + 4; }
    doc.setFont("helvetica", "bold").setFontSize(9.5).text("Terms or Notes", M, ty2);
    doc.setFont("helvetica", "normal").setFontSize(8.5);
    wrapped.forEach((l, i) => doc.text(l, M, ty2 + 5.2 + i * 4.2));
  }

  // ---------- footer message (Invoice settings -> footer), centred at the bottom of the last page ----------
  if (business?.invoice_footer) {
    doc.setPage(doc.getNumberOfPages());
    doc.setFont("helvetica", "italic").setFontSize(8.5).setTextColor(...MUTED);
    doc.text(doc.splitTextToSize(String(business.invoice_footer), W - 2 * M), W / 2, H - 14, { align: "center" });
    doc.setTextColor(...INK);
  }

  // ---------- page numbers (only when the invoice runs onto more pages) ----------
  const pages = doc.getNumberOfPages();
  if (pages > 1) {
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p);
      doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(...MUTED);
      doc.text(`${invoice.invoiceNumber}  |  Page ${p} of ${pages}`, W / 2, H - 7, { align: "center" });
    }
  }
  return Buffer.from(doc.output("arraybuffer"));
}
