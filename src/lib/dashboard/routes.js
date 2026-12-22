// Destinations the dashboard links to. Set `available: true` when that module is built;
// until then the dashboard shows a disabled "Coming soon" state instead of a dead link.
export const DASHBOARD_LINKS = {
  customers: { href: "/customers", available: true },
  orders: { href: "/orders", available: false },
  addCustomer: { href: "/customers/new", available: true },
  createOrder: { href: "/orders/new", available: false },
  invoices: { href: "/invoices", available: false },
};
