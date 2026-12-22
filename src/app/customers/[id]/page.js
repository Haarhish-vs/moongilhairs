import { Suspense } from "react";
import CustomerDetail from "@/components/customers/CustomerDetail";

export const metadata = { title: "Customer · MOONGILHAIRS" };

export default async function CustomerPage({ params }) {
  const { id } = await params;
  return (
    <Suspense>
      <CustomerDetail id={id} />
    </Suspense>
  );
}
