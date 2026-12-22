import { Suspense } from "react";
import { PaymentsView } from "@/components/reports/views";

export const metadata = { title: "Payment report · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PaymentsView />
    </Suspense>
  );
}
