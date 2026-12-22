import InvoiceDetail from "@/components/invoices/InvoiceDetail";

export const metadata = { title: "Invoice · MOONGILHAIRS" };

export default async function InvoicePage({ params }) {
  const { id } = await params;
  return <InvoiceDetail id={id} />;
}
