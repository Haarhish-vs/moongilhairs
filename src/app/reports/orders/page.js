import { Suspense } from "react";
import { OrdersView } from "@/components/reports/views";

export const metadata = { title: "Order report · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <OrdersView />
    </Suspense>
  );
}
