import PriceCatalogue from "@/components/catalogue/PriceCatalogue";

export const metadata = { title: "Prices · MOONGILHAIRS" };

export default async function CategoryPricesPage({ params }) {
  const { categoryId } = await params;
  return <PriceCatalogue categoryId={categoryId} />;
}
