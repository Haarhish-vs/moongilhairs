"use client";

import { useSearchParams } from "next/navigation";
import OrderDetail from "./OrderDetail";

// Reads ?created / ?updated (set after saving an edit) so a confirmation banner can be shown once.
export default function OrderDetailPage({ id }) {
  const params = useSearchParams();
  return <OrderDetail id={id} notice={params.get("updated") ? "Order updated successfully." : ""} />;
}
