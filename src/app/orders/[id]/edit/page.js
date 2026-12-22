import OrderEdit from "@/components/orders/OrderEdit";

export const metadata = { title: "Edit Order · MOONGILHAIRS" };

export default async function EditOrderPage({ params }) {
  const { id } = await params;
  return <OrderEdit id={id} />;
}
