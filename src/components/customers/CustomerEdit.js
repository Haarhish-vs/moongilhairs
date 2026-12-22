"use client";

import Link from "next/link";
import { useCustomer } from "@/hooks/useCustomer";
import { Skeleton } from "@/components/dashboard/parts";
import { card, btnPrimary, PageHeader, ErrorBox } from "./ui";
import CustomerForm from "./CustomerForm";

export default function CustomerEdit({ id }) {
  const { data, error, retry } = useCustomer(id);
  const customer = data?.customer;

  if (error?.notFound) {
    return (
      <div className={`${card} p-8 text-center`}>
        <p className="text-xl font-semibold text-ink">Customer not found</p>
        <Link href="/customers" className={`${btnPrimary} mt-4`}>Back to Customers</Link>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Edit Customer" back={{ href: `/customers/${id}`, label: "Customer" }} />
      {error ? <ErrorBox message={error.message} onRetry={retry} />
        : !customer ? <Skeleton className="h-96 w-full" />
        : <CustomerForm mode="edit" customer={customer} />}
    </div>
  );
}
