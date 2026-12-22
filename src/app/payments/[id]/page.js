import PaymentDetail from "@/components/payments/PaymentDetail";

export const metadata = { title: "Payment · MOONGILHAIRS" };

export default async function PaymentPage({ params }) {
  const { id } = await params;
  return <PaymentDetail id={id} />;
}
