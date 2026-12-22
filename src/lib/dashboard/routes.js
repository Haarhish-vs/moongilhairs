// Destinations the dashboard links to. Set `available: true` when that module is built;
// until then the dashboard shows a disabled "Coming soon" state instead of a dead link.
export const DASHBOARD_LINKS = {
  customers: { href: "/customers", available: true },
  orders: { href: "/orders", available: true },
  addCustomer: { href: "/customers/new", available: true },
  createOrder: { href: "/orders/new", available: true },
  orderDetail: { href: "/orders", available: true },
  invoices: { href: "/invoices", available: true },
  reports: { href: "/reports", available: true },
};
