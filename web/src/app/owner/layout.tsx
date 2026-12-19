import { PortalShell, type NavItem } from '@/components/layout/PortalShell';

const ownerNav: NavItem[] = [
  { label: 'Overview', href: '/owner', iconName: 'dashboard' },
  { label: 'All Properties', href: '/owner/properties', iconName: 'building' },
  { label: 'Residential', href: '/owner/properties?category=RESIDENTIAL', iconName: 'building' },
  { label: 'Commercial Shops', href: '/owner/properties?category=COMMERCIAL', iconName: 'store' },
  { label: 'Warehouses', href: '/owner/properties?category=WAREHOUSE', iconName: 'warehouse' },
  { label: 'Tenants & Leases', href: '/owner/tenants', iconName: 'users' },
  { label: 'Monthly Billing', href: '/owner/billing', iconName: 'receipt' },
  { label: 'Payments & Collection', href: '/owner/payments', iconName: 'wallet' },
  { label: 'Subscriptions', href: '/owner/subscriptions', iconName: 'card' },
  { label: 'Deposits & Documents', href: '/owner/deposits', iconName: 'shield' },
  { label: 'Maintenance', href: '/owner/maintenance', iconName: 'wrench' },
  { label: 'Expenses', href: '/owner/expenses', iconName: 'expense' },
  { label: 'Financial Reports', href: '/owner/reports', iconName: 'chart' },
  { label: 'Rent Reminders', href: '/owner/notifications', iconName: 'bell' },
  { label: 'Messages', href: '/owner/messages', iconName: 'message' },
  { label: 'AI Assistant', href: '/owner/ai', iconName: 'sparkles' },
  { label: 'Settings & Support', href: '/owner/settings', iconName: 'settings' },
];

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalShell requiredRole="OWNER" portalLabel="Owner Console" navItems={ownerNav}>
      {children}
    </PortalShell>
  );
}
