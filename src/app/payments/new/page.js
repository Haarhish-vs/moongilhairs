import { Suspense } from "react";
import RecordPaymentForm from "@/components/payments/RecordPaymentForm";

export const metadata = { title: "Record Payment · MOONGILHAIRS" };

export default function NewPaymentPage() {
  return (
    <Suspense fallback={null}>
      <RecordPaymentForm />
    </Suspense>
  );
}
