'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Building2, Users, IndianRupee, AlertTriangle, Plus, ArrowUpRight } from 'lucide-react';
import { apiRequest, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { PortfolioOverview } from '@/types/api';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Skeleton, EmptyState } from '@/components/ui/skeleton';
import { CountUp } from '@/components/react-bits/CountUp';
import { AnimatedList } from '@/components/react-bits/AnimatedList';

export default function OwnerOverviewPage() {
  const { data, isLoading, error } = useQuery({
    queryKey: ['owner', 'portfolio-overview'],
    queryFn: () => apiRequest<PortfolioOverview>('/properties/portfolio/overview'),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
          <Skeleton className="h-32" />
        </div>
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <EmptyState
        title="Unable to load portfolio overview"
        description="Verify your backend server is running and you are signed in as an Owner."
      />
    );
  }

  const totalBilledPaise = data.totalBilledPaise ?? data.financials?.totalBilledPaise ?? 0;
  const totalCollectedPaise = data.totalCollectedPaise ?? data.financials?.totalCollectedPaise ?? 0;
  const totalOutstandingPaise = data.totalOutstandingPaise ?? data.financials?.totalOutstandingPaise ?? 0;
  const overdueAmountPaise = data.overdueRentPaise ?? data.financials?.overdueAmountPaise ?? 0;
  const activeTenants = data.activeTenantsCount ?? data.activeTenants ?? 0;
  const expiringLeasesCount = data.upcomingLeaseExpiries?.length ?? data.expiringLeasesCount ?? 0;

  const chartData = [
    { name: 'Total Billed', amountRupees: Math.round(totalBilledPaise / 100) },
    { name: 'Collected', amountRupees: Math.round(totalCollectedPaise / 100) },
    { name: 'Outstanding', amountRupees: Math.round(totalOutstandingPaise / 100) },
    { name: 'Overdue', amountRupees: Math.round(overdueAmountPaise / 100) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">Portfolio Overview</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Live residential, commercial, and warehouse metrics from Turso.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/owner/properties"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-4 py-2 text-sm font-medium text-[#111827] hover:bg-[#F8FAFC]"
          >
            <Plus className="h-4 w-4" />
            Manage Properties
          </Link>
          <Link
            href="/owner/billing"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F766E]"
          >
            Generate Bills
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Total Properties</span>
            <Building2 className="h-4 w-4 text-[#0D9488]" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-[#111827]">
            <CountUp to={data.totalProperties} />
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            {data.byCategory
              ? `${data.byCategory.residential} Res · ${data.byCategory.commercial} Com · ${data.byCategory.warehouse} Wh`
              : `${data.occupiedUnits} occupied · ${data.vacantUnits} vacant`}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Occupancy</span>
            <Users className="h-4 w-4 text-[#0D9488]" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-[#111827]">
            <CountUp to={data.occupiedUnits} /> / <span className="text-[#475569]">{data.totalUnits}</span>
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            {data.vacantUnits} vacant units · {activeTenants} active tenants
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Total Collected</span>
            <IndianRupee className="h-4 w-4 text-[#16A34A]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#16A34A]">
            {formatInrFromPaise(totalCollectedPaise)}
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            Out of {formatInrFromPaise(totalBilledPaise)} billed
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Outstanding & Overdue</span>
            <AlertTriangle className="h-4 w-4 text-[#D97706]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#111827]">
            {formatInrFromPaise(totalOutstandingPaise)}
          </p>
          <p className="mt-1 text-xs text-[#DC2626]">
            {formatInrFromPaise(overdueAmountPaise)} overdue · {expiringLeasesCount} leases expiring soon
          </p>
        </Card>
      </div>

      {/* Charts + Recent Payments */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Billing vs Collection Summary</CardTitle>
            <CardDescription>Live totals in INR aggregated from authoritative backend bill records.</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fill: '#475569', fontSize: 12 }} />
                <YAxis tick={{ fill: '#475569', fontSize: 12 }} />
                <Tooltip
                  formatter={(val) => [`₹${Number(val).toLocaleString('en-IN')}`, 'Amount']}
                  contentStyle={{ borderRadius: '0.75rem', borderColor: '#E2E8F0' }}
                />
                <Bar dataKey="amountRupees" fill="#0D9488" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Recent Payments</CardTitle>
            <CardDescription>Verified gateway and approved offline payments.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentPayments && data.recentPayments.length > 0 ? (
              <AnimatedList
                items={data.recentPayments.slice(0, 6)}
                keyExtractor={(p) => p.id}
                renderItem={(p) => (
                  <div className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-[#111827]">
                        {p.tenantName || 'Tenant Payment'}
                      </p>
                      <p className="text-xs text-[#475569]">
                        {p.paymentMode} · {formatDateShort(p.paidAt || p.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold tabular-nums text-[#111827]">
                        {formatInrFromPaise(p.amountPaise)}
                      </p>
                      <Badge variant={statusBadgeVariant(p.verificationStatus || p.status)}>
                        {p.verificationStatus || p.status}
                      </Badge>
                    </div>
                  </div>
                )}
              />
            ) : (
              <p className="text-sm text-[#475569]">No verified rent payments recorded yet.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
