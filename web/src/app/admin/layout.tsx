import { PortalShell, type NavItem } from '@/components/layout/PortalShell';

const adminNav: NavItem[] = [
  { label: 'Platform Overview', href: '/admin', iconName: 'dashboard' },
  { label: 'Owners Management', href: '/admin/owners', iconName: 'users' },
  { label: 'Subscription Plans', href: '/admin/plans', iconName: 'card' },
  { label: 'Webhook Monitor', href: '/admin/webhooks', iconName: 'shield' },
  { label: 'Support Tickets', href: '/admin/support', iconName: 'support' },
  { label: 'Audit Logs', href: '/admin/audit-logs', iconName: 'logs' },
  { label: 'Platform Settings', href: '/admin/settings', iconName: 'sliders' },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <PortalShell requiredRole="SUPER_ADMIN" portalLabel="Private Super Admin" navItems={adminNav}>
      {children}
    </PortalShell>
  );
}
