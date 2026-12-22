import { NextResponse } from "next/server";
import { getAdminSupabase } from "@/lib/supabase/server";
import { route } from "@/lib/api";
import { readExportQuery } from "@/lib/reports/request";
import { getSalesReport, getPaymentsReport, getOutstandingReport, getOrdersReport, getProductsReport, getShipmentsReport } from "@/lib/reports/service";
import { buildExportTable, exportFilename } from "@/lib/reports/export.js";
import { reportToCsv } from "@/lib/reports/csv.js";
import { generateReportPdf } from "@/lib/reports/pdf.js";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Exports contain the FULL filtered result (not just the visible page) and only the columns defined in export.js.
export const GET = route(async (request) => {
  const supabase = await getAdminSupabase();
  const { query, range } = await readExportQuery(request);
  const all = { ...query, page: 1, pageSize: 1000000 };
  const runners = {
    sales: () => getSalesReport(supabase, range, all),
    payments: () => getPaymentsReport(supabase, range, range.today, all),
    outstanding: () => getOutstandingReport(supabase, range.today, all),
    orders: () => getOrdersReport(supabase, range, all),
    products: () => getProductsReport(supabase, range),
    shipments: () => getShipmentsReport(supabase, range, range.today, all),
  };
  const table = buildExportTable(query.report, await runners[query.report](), range);
  const csv = query.format === "csv";
  const body = csv ? reportToCsv(table) : generateReportPdf(table);
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": csv ? "text/csv; charset=utf-8" : "application/pdf",
      "Content-Disposition": `attachment; filename="${exportFilename(query.report, range, csv ? "csv" : "pdf")}"`,
      "Cache-Control": "no-store",
    },
  });
});
