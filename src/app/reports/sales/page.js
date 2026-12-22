import { Suspense } from "react";
import { SalesView } from "@/components/reports/views";

export const metadata = { title: "Sales report · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SalesView />
    </Suspense>
  );
}
