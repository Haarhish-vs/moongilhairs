import { Suspense } from "react";
import { ProductsView } from "@/components/reports/views";

export const metadata = { title: "Hair product report · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ProductsView />
    </Suspense>
  );
}
