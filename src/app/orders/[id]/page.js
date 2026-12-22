import { Suspense } from "react";
import OrderDetailPage from "@/components/orders/OrderDetailPage";

export const metadata = { title: "Order · MOONGILHAIRS" };

export default async function OrderPage({ params }) {
  const { id } = await params;
  return (
    <Suspense>
      <OrderDetailPage id={id} />
    </Suspense>
  );
}
