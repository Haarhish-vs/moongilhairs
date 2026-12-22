import CustomerEdit from "@/components/customers/CustomerEdit";

export const metadata = { title: "Edit Customer · MOONGILHAIRS" };

export default async function EditCustomerPage({ params }) {
  const { id } = await params;
  return <CustomerEdit id={id} />;
}
