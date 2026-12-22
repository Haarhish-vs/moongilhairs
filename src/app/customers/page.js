import { Suspense } from "react";
import CustomerList from "@/components/customers/CustomerList";

export const metadata = { title: "Customers · MOONGILHAIRS" };

export default function CustomersPage() {
  return (
    <Suspense>
      <CustomerList />
    </Suspense>
  );
}
