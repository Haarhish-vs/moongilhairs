import "server-only";
import { ApiError } from "@/lib/api";
import { fieldErrors } from "@/lib/customers/schema";
import { reportQuerySchema, exportQuerySchema } from "./schema.js";
import { rangeFromQuery, assertStatus } from "./service.js";
import { getBusinessTimezone } from "@/lib/settings/timezone";

function parse(schema, request) {
  const raw = Object.fromEntries(new URL(request.url).searchParams.entries());
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, "VALIDATION_ERROR", "Please check the report filters", fieldErrors(r.error));
  return r.data;
}

/** Validated query + resolved date range (+ status filter checked against the report it belongs to). */
export async function readReportQuery(request, report) {
  const query = parse(reportQuerySchema, request);
  assertStatus(report, query.status);
  return { query, range: rangeFromQuery(query, await getBusinessTimezone()) };
}

export async function readExportQuery(request) {
  const query = parse(exportQuerySchema, request);
  assertStatus(query.report, query.status);
  return { query, range: rangeFromQuery(query, await getBusinessTimezone()) };
}
