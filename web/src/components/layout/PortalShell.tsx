'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Building2,
  Store,
  Warehouse,
  Users,
  ReceiptIndianRupee,
  Wallet,
  CreditCard,
  ShieldCheck,
  Wrench,
  TrendingDown,
  BarChart3,
  MessageSquare,
  Bell,
  Sparkles,
  Settings,
  LogOut,
  Menu,
  X,
  FileText,
  LifeBuoy,
  ScrollText,
  Sliders,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { API_BASE_URL } from '@/lib/apiClient';
import { useAuth } from '@/components/providers/AppProviders';
import type { UserRole } from '@/types/api';
import { Badge } from '@/components/ui/badge';

export interface NavItem {
  label: string;
  href: string;
  iconName:
    | 'dashboard'
    | 'building'
    | 'store'
    | 'warehouse'
    | 'users'
    | 'receipt'
    | 'wallet'
    | 'card'
    | 'shield'
    | 'wrench'
    | 'expense'
    | 'chart'
    | 'message'
    | 'bell'
    | 'sparkles'
    | 'settings'
    | 'file'
    | 'support'
    | 'logs'
    | 'sliders';
}

const iconMap = {
  dashboard: LayoutDashboard,
  building: Building2,
  store: Store,
  warehouse: Warehouse,
  users: Users,
  receipt: ReceiptIndianRupee,
  wallet: Wallet,
  card: CreditCard,
  shield: ShieldCheck,
  wrench: Wrench,
  expense: TrendingDown,
  chart: BarChart3,
  message: MessageSquare,
  bell: Bell,
  sparkles: Sparkles,
  settings: Settings,
  file: FileText,
  support: LifeBuoy,
  logs: ScrollText,
  sliders: Sliders,
};

export interface PortalShellProps {
  requiredRole: UserRole;
  portalLabel: string;
  navItems: NavItem[];
  children: React.ReactNode;
}

export function PortalShell({ requiredRole, portalLabel, navItems, children }: PortalShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { user, isLoading, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    if (!user || user.role !== requiredRole || typeof EventSource === 'undefined') return;
    const source = new EventSource(`${API_BASE_URL}/sync/stream`, { withCredentials: true });
    const handleSync = () => {
      qc.invalidateQueries({ queryKey: [requiredRole.toLowerCase()] });
    };
    source.addEventListener('sync', handleSync);
    return () => {
      source.removeEventListener('sync', handleSync);
      source.close();
    };
  }, [user, requiredRole, qc]);

  React.useEffect(() => {
    if (isLoading) return;
    if (!user) {
      router.replace(requiredRole === 'SUPER_ADMIN' ? '/admin-login' : '/login');
      return;
    }
    if (user.role !== requiredRole) {
      if (user.role === 'OWNER') router.replace('/owner');
      else if (user.role === 'TENANT') router.replace('/tenant');
      else router.replace('/admin');
    }
  }, [user, isLoading, requiredRole, router]);

  if (isLoading || !user || user.role !== requiredRole) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] px-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-6 py-4 text-sm text-[#475569]">
          Verifying authenticated session…
        </div>
      </div>
    );
  }

  const handleLogout = async () => {
    await logout();
    router.push(requiredRole === 'SUPER_ADMIN' ? '/admin-login' : '/login');
  };

  const renderLinks = (onNavigate?: () => void) => (
    <nav aria-label={portalLabel} className="space-y-1 px-3 py-4">
      {navItems.map((item) => {
        const Icon = iconMap[item.iconName];
        const baseHref = item.href.split('?')[0];
        const isActive =
          baseHref === '/owner' || baseHref === '/tenant' || baseHref === '/admin'
            ? pathname === baseHref
            : pathname === baseHref || pathname.startsWith(`${baseHref}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            className={cn(
              'flex min-h-[40px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive
                ? 'bg-[#F0FDFA] text-[#0F766E]'
                : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]',
            )}
          >
            <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-[#0D9488]' : 'text-[#64748B]')} />
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#111827]">
      {/* Fixed top bar */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-16 items-center justify-between border-b border-[#E2E8F0] bg-white px-4 lg:pl-64 lg:pr-8">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#E2E8F0] text-[#111827] lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="text-sm font-semibold text-[#111827] lg:hidden">Aashrya Hub</span>
          <Badge variant="teal">{portalLabel}</Badge>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-sm font-medium text-[#111827] leading-tight">{user.fullName}</p>
            <p className="text-xs text-[#475569]">{user.email || user.phone}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-sm font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-[#E2E8F0] bg-white lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-[#E2E8F0] px-5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#111827] text-xs font-semibold text-white">
              AH
            </span>
            <span className="text-base font-semibold tracking-tight text-[#111827]">Aashrya Hub</span>
          </Link>
        </div>
        <div className="flex-1 overflow-y-auto">{renderLinks()}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-[#111827]/40" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-[#E2E8F0] px-5">
              <span className="text-base font-semibold text-[#111827]">Aashrya Hub</span>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-[#E2E8F0]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderLinks(() => setMobileOpen(false))}</div>
          </aside>
        </div>
      )}

      {/* Main page content */}
      <main className="min-h-screen pt-16 lg:pl-64">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
