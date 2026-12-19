'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest, formatInrFromPaise } from '@/lib/apiClient';
import { Card } from '@/components/ui/card';
import { Skeleton, EmptyState } from '@/components/ui/skeleton';

interface AdminOverview {
  totalOwners: number;
  totalTenants: number;
  properties: {
    total: number;
    residential: number;
    commercial: number;
    warehouse: number;
  };
  totalUnits: number;
  activeSubscriptions: number;
  expiredSubscriptions: number;
  subscriptionRevenuePaise: number;
  openSupportTickets: number;
}

export default function AdminOverviewPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['admin', 'overview'],
    queryFn: () => apiRequest<AdminOverview>('/admin/reports/overview'),
  });

  if (isLoading) return <Skeleton className="h-72" />;
  if (error || !data) {
    return (
      <EmptyState
        title="Unable to load platform overview"
        description="Verify Super Admin authorization and backend availability."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Platform Operations Overview</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Global platform telemetry. Owner rent collections are never mixed into platform subscription revenue.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Owners & Tenants</p>
          <p className="mt-2 text-2xl font-semibold text-[#111827]">
            {data.totalOwners} Owners · {data.totalTenants} Tenants
          </p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Properties & Units</p>
          <p className="mt-2 text-2xl font-semibold text-[#111827]">
            {data.properties?.total ?? 0} ({data.totalUnits} units)
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            {data.properties?.residential ?? 0} Res · {data.properties?.commercial ?? 0} Com ·{' '}
            {data.properties?.warehouse ?? 0} Wh
          </p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Platform Subscription Revenue</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#0D9488]">
            {formatInrFromPaise(data.subscriptionRevenuePaise)}
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            {data.activeSubscriptions} active · {data.expiredSubscriptions} expired
          </p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Open Support Requests</p>
          <p className="mt-2 text-2xl font-semibold text-[#111827]">{data.openSupportTickets}</p>
        </Card>
      </div>
    </div>
  );
}
