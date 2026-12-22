import { Suspense } from "react";
import { OutstandingView } from "@/components/reports/views";

export const metadata = { title: "Outstanding report · MOONGILHAIRS" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <OutstandingView />
    </Suspense>
  );
}
