import { PortalShell, type NavItem } from '@/components/layout/PortalShell';

const tenantNav: NavItem[] = [
  { label: 'Overview', href: '/tenant', iconName: 'dashboard' },
  { label: 'Join via Invitation', href: '/tenant/join', iconName: 'building' },
  { label: 'Bills & Pay Rent', href: '/tenant/bills', iconName: 'receipt' },
  { label: 'Payment History', href: '/tenant/payments', iconName: 'wallet' },
  { label: 'Security Deposit', href: '/tenant/deposit', iconName: 'shield' },
  { label: 'Documents', href: '/tenant/documents', iconName: 'file' },
  { label: 'Maintenance', href: '/tenant/maintenance', iconName: 'wrench' },
  { label: 'Messages', href: '/tenant/messages', iconName: 'message' },
  { label: 'Notifications', href: '/tenant/notifications', iconName: 'bell' },
  { label: 'Profile & Support', href: '/tenant/profile', iconName: 'settings' },
];

export default function TenantLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalShell requiredRole="TENANT" portalLabel="Tenant Portal" navItems={tenantNav}>
      {children}
    </PortalShell>
  );
}
