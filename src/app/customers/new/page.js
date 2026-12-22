import CustomerForm from "@/components/customers/CustomerForm";
import { PageHeader } from "@/components/customers/ui";

export const metadata = { title: "Add Customer · MOONGILHAIRS" };

export default function NewCustomerPage() {
  return (
    <div>
      <PageHeader title="Add Customer" back={{ href: "/customers", label: "Customers" }} />
      <CustomerForm mode="create" />
    </div>
  );
}
