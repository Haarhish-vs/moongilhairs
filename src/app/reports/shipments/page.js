import { Suspense } from "react";
import { ShipmentsView } from "@/components/reports/views";

export const metadata = { title: "Shipment report · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ShipmentsView />
    </Suspense>
  );
}
