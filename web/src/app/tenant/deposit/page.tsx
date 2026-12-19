'use client';

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { apiRequest, downloadProtectedFile, formatInrFromPaise } from '@/lib/apiClient';
import type { DepositRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

export default function TenantDepositPage() {
  const { pushToast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ['tenant', 'my-deposits'],
    queryFn: () => apiRequest<{ deposits: DepositRecord[] }>('/deposits/my'),
  });

  const deposits = data?.deposits || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Security Deposit Accounting</h1>
        <p className="mt-1 text-sm text-[#475569]">Auditable liability balance showing held amount, deductions, and refunds.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-56" />
      ) : deposits.length === 0 ? (
        <EmptyState title="No deposit accounts" description="Your security deposit statement will appear here once active." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {deposits.map((d) => (
            <Card key={d.id} className="p-6">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[#111827]">{d.propertyName}</h2>
                  <p className="text-xs text-[#475569]">Unit {d.unitNumber}</p>
                </div>
                <Badge variant={statusBadgeVariant(d.status)}>{d.status}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#F8FAFC] p-4 text-sm">
                <div>
                  <p className="text-xs text-[#475569]">Expected Deposit</p>
                  <p className="font-semibold tabular-nums">{formatInrFromPaise(d.expectedAmountPaise)}</p>
                </div>
                <div>
                  <p className="text-xs text-[#475569]">Held Balance</p>
                  <p className="font-semibold tabular-nums text-[#0D9488]">{formatInrFromPaise(d.heldAmountPaise)}</p>
                </div>
                <div>
                  <p className="text-xs text-[#475569]">Deductions</p>
                  <p className="font-semibold tabular-nums">{formatInrFromPaise(d.deductedAmountPaise)}</p>
                </div>
                <div>
                  <p className="text-xs text-[#475569]">Refunded</p>
                  <p className="font-semibold tabular-nums text-[#16A34A]">{formatInrFromPaise(d.refundedAmountPaise)}</p>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="mt-4"
                onClick={() =>
                  downloadProtectedFile(`/deposits/${d.id}/statement/pdf`, `deposit-statement-${d.id}.pdf`).catch(
                    () => pushToast('Unable to download deposit statement', 'error'),
                  )
                }
              >
                <Download className="h-4 w-4" />
                Download Deposit Statement PDF
              </Button>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
