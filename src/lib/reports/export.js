// Turns a computed report into a flat export table (title, period, basis, summary lines, columns, rows, totals).
// Pure module: used by both the CSV and PDF exporters and unit tested. Exports contain only the columns listed
// here (no emails, addresses or notes) and respect the same filters as the on-screen report.
import { cents, usd, qtyText } from "./aggregate.js";

export const REPORT_TITLES = {
  sales: "Sales Report", payments: "Payments Report", outstanding: "Outstanding Invoices Report",
  orders: "Orders Report", products: "Hair Products Report", shipments: "Shipments Report",
};
export const REPORT_BASIS = {
  sales: "Invoice date (invoices.issue_date); cancelled invoices and orders excluded",
  payments: "Payment date (payments.payment_date); payments on cancelled invoices excluded",
  outstanding: "Invoice balances today; cancelled invoices excluded; overdue = due date before today with a balance",
  orders: "Order date (orders.order_date)",
  products: "Order date; saved order item prices (historical snapshots); cancelled orders excluded",
  shipments: "Shipping date (shipments.shipping_date)",
};
const money = (n) => `$${Number(n ?? 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const label = (s) => String(s ?? "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const sumCol = (rows, key) => usd(rows.reduce((s, r) => s + cents(r[key]), 0));

/** report: one of sales|payments|outstanding|orders|products|shipments; data: that report's result with ALL rows in data.list.rows */
export function buildExportTable(report, data, range) {
  const base = { title: REPORT_TITLES[report], basis: REPORT_BASIS[report], rangeText: report === "outstanding" ? `As of ${range.today}` : range.text };
  switch (report) {
    case "sales": {
      const rows = data.list.rows;
      return {
        ...base,
        summary: [["Orders", data.summary.orders], ["Total sales (USD)", money(data.summary.sales)], ["Shipping charges (USD)", money(data.summary.shipping)], ["Average order value (USD)", money(data.summary.averageOrderValue)]],
        columns: [{ key: "invoiceNumber", label: "Invoice" }, { key: "orderNumber", label: "Order" }, { key: "issueDate", label: "Invoice date" }, { key: "customerName", label: "Customer" }, { key: "subtotal", label: "Subtotal", type: "usd" }, { key: "shipping", label: "Shipping", type: "usd" }, { key: "total", label: "Total", type: "usd" }],
        rows, totals: { subtotal: sumCol(rows, "subtotal"), shipping: sumCol(rows, "shipping"), total: sumCol(rows, "total") },
      };
    }
    case "payments": {
      const rows = data.list.rows;
      return {
        ...base,
        summary: [["Payments received (USD)", money(data.summary.total)], ["Number of payments", data.summary.count]],
        columns: [{ key: "reference", label: "Payment" }, { key: "date", label: "Payment date" }, { key: "invoiceNumber", label: "Invoice" }, { key: "customerName", label: "Customer" }, { key: "method", label: "Method" }, { key: "transactionReference", label: "Reference" }, { key: "amount", label: "Amount", type: "usd" }],
        rows: rows.map((r) => ({ ...r, method: r.method ?? "Not specified" })), totals: { amount: sumCol(rows, "amount") },
      };
    }
    case "outstanding": {
      const rows = data.list.rows.map((r) => ({ ...r, statusText: r.overdue ? `${label(r.status)} - overdue ${r.daysOverdue}d` : label(r.status) }));
      return {
        ...base,
        summary: [["Invoices listed", data.summary.count], ["Total outstanding (USD)", money(data.summary.outstanding)], ["Total overdue (USD)", money(data.summary.overdue)]],
        columns: [{ key: "invoiceNumber", label: "Invoice" }, { key: "customerName", label: "Customer" }, { key: "issueDate", label: "Invoice date" }, { key: "dueDate", label: "Due date" }, { key: "total", label: "Total", type: "usd" }, { key: "paid", label: "Paid", type: "usd" }, { key: "balance", label: "Balance", type: "usd" }, { key: "statusText", label: "Status" }],
        rows, totals: { total: sumCol(rows, "total"), paid: sumCol(rows, "paid"), balance: sumCol(rows, "balance") },
      };
    }
    case "orders": {
      const rows = data.list.rows;
      const valued = rows.filter((r) => r.invoiceTotal !== null);
      return {
        ...base,
        summary: [["Orders", data.summary.total], ...data.summary.byStatus.map((s) => [label(s.status), s.count]), ["Average order value (USD)", money(data.summary.averageOrderValue)]],
        columns: [{ key: "orderNumber", label: "Order" }, { key: "orderDate", label: "Order date" }, { key: "customerName", label: "Customer" }, { key: "statusText", label: "Status" }, { key: "invoiceTotal", label: "Invoice total", type: "usd" }],
        rows: rows.map((r) => ({ ...r, statusText: label(r.status) })), totals: { invoiceTotal: sumCol(valued, "invoiceTotal") },
      };
    }
    case "products": {
      const rows = data.combos.map((r) => ({ ...r, quantityText: qtyText(r.quantity, r.unit) }));
      return {
        ...base,
        summary: [["Order lines", data.summary.lines], ["Orders", data.summary.orders], ["Sales value (USD)", money(data.summary.value)]],
        columns: [{ key: "category", label: "Category" }, { key: "subtype", label: "Style" }, { key: "length", label: "Length" }, { key: "quantityText", label: "Quantity" }, { key: "orders", label: "Orders" }, { key: "value", label: "Value", type: "usd" }],
        rows, totals: { value: sumCol(rows, "value") },
      };
    }
    case "shipments": {
      const rows = data.list.rows.map((r) => ({ ...r, statusText: label(r.status) + (r.late && r.status !== "delayed" ? " (past expected date)" : "") }));
      return {
        ...base,
        summary: [["Shipments", data.summary.total], ["Delivered", data.summary.delivered], ["In transit", data.summary.inTransit], ["Delayed", data.summary.delayed], ["Returned", data.summary.returned]],
        columns: [{ key: "shipmentNumber", label: "Shipment" }, { key: "orderNumber", label: "Order" }, { key: "customerName", label: "Customer" }, { key: "courier", label: "Courier" }, { key: "trackingNumber", label: "Tracking" }, { key: "shippingDate", label: "Shipped" }, { key: "expectedDate", label: "Expected" }, { key: "actualDate", label: "Delivered" }, { key: "statusText", label: "Status" }],
        rows,
      };
    }
    default:
      throw new Error("Unknown report");
  }
}

export function exportFilename(report, range, ext) {
  const part = range.from ? (range.from === range.to ? range.from : `${range.from}_to_${range.to}`) : report === "outstanding" ? range.today : "all-time";
  return `MOONGILHAIRS-${report}-report-${part}.${ext}`;
}
