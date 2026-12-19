'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Building2, ReceiptIndianRupee, ShieldCheck, ArrowRight } from 'lucide-react';
import { apiRequest, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { BillRecord, PaymentRecord, TenancyRecord } from '@/types/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

export default function TenantOverviewPage() {
  const { data: tenanciesData, isLoading: tLoading } = useQuery({
    queryKey: ['tenant', 'my-tenancies'],
    queryFn: () => apiRequest<{ tenancies: TenancyRecord[] }>('/tenancies/my'),
  });

  const { data: billsData } = useQuery({
    queryKey: ['tenant', 'my-bills'],
    queryFn: () => apiRequest<{ bills: BillRecord[] }>('/bills/my'),
  });

  const { data: paymentsData } = useQuery({
    queryKey: ['tenant', 'my-payments'],
    queryFn: () => apiRequest<{ payments: PaymentRecord[] }>('/payments/my'),
  });

  if (tLoading) return <Skeleton className="h-72" />;

  const tenancies = tenanciesData?.tenancies || [];
  const activeTenancy = tenancies.find((t) => t.status === 'ACTIVE') || tenancies[0];
  const bills = billsData?.bills || [];
  const outstandingTotalPaise = bills.reduce((sum, b) => sum + (b.outstandingAmountPaise || 0), 0);
  const recentPayments = (paymentsData?.payments || []).slice(0, 5);

  if (!activeTenancy) {
    return (
      <EmptyState
        title="No active tenancy linked yet"
        description="Have an Owner-provided Invitation ID? Submit your joining request to connect your room, shop, or warehouse unit."
        action={
          <Link
            href="/tenant/join"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F766E]"
          >
            Join Using Invitation ID
            <ArrowRight className="h-4 w-4" />
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">My Tenancy Overview</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Official balances and payment receipts verified by the backend ledger.
          </p>
        </div>
        <Link
          href="/tenant/bills"
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0D9488] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F766E]"
        >
          View Bills & Pay Rent
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Property & Unit</span>
            <Building2 className="h-4 w-4 text-[#0D9488]" />
          </div>
          <p className="mt-2 text-base font-semibold text-[#111827]">{activeTenancy.propertyName}</p>
          <p className="mt-0.5 text-xs text-[#475569]">
            Unit {activeTenancy.unitNumber} · <Badge variant={statusBadgeVariant(activeTenancy.status)}>{activeTenancy.status}</Badge>
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Monthly Rent</span>
            <ReceiptIndianRupee className="h-4 w-4 text-[#0D9488]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#111827]">
            {formatInrFromPaise(activeTenancy.monthlyRentPaise)}
          </p>
          <p className="mt-1 text-xs text-[#475569]">Next Due: {formatDateShort(activeTenancy.nextDueDate)}</p>
        </Card>

        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Current Outstanding</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#D97706]">
            {formatInrFromPaise(outstandingTotalPaise)}
          </p>
          <p className="mt-1 text-xs text-[#475569]">Across {bills.filter((b) => b.outstandingAmountPaise > 0).length} open bill(s)</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#475569]">
            <span>Security Deposit</span>
            <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-[#111827]">
            {formatInrFromPaise(activeTenancy.securityDepositPaise)}
          </p>
          <Link href="/tenant/deposit" className="mt-1 inline-block text-xs font-medium text-[#0D9488] hover:underline">
            View deposit ledger
          </Link>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent Payments</CardTitle>
        </CardHeader>
        <CardContent>
          {recentPayments.length === 0 ? (
            <p className="text-sm text-[#475569]">No payments recorded yet.</p>
          ) : (
            <div className="space-y-2.5">
              {recentPayments.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-[#111827]">
                      {p.billNumber || p.billId} · {p.paymentMode}
                    </p>
                    <p className="text-xs text-[#475569]">{formatDateShort(p.paidAt || p.createdAt)}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold tabular-nums text-[#111827]">{formatInrFromPaise(p.amountPaise)}</p>
                    <Badge variant={statusBadgeVariant(p.verificationStatus)}>{p.verificationStatus}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
