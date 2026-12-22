import { Suspense } from "react";
import { ReportsHub } from "@/components/reports/views";

export const metadata = { title: "Reports · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <ReportsHub />
    </Suspense>
  );
}
