'use client';

import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { apiRequest, downloadProtectedFile, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { PaymentRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import {
  TableContainer,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
} from '@/components/ui/table';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

export default function TenantPaymentsPage() {
  const { pushToast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ['tenant', 'my-payments'],
    queryFn: () => apiRequest<{ payments: PaymentRecord[] }>('/payments/my'),
  });

  const payments = data?.payments || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Payment History & Receipts</h1>
        <p className="mt-1 text-sm text-[#475569]">Download official PDF receipts for every verified rent payment.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : payments.length === 0 ? (
        <EmptyState title="No payments yet" description="Your online and offline payment submissions will appear here." />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Date</TableHeaderCell>
                <TableHeaderCell>Bill #</TableHeaderCell>
                <TableHeaderCell>Mode</TableHeaderCell>
                <TableHeaderCell>Amount</TableHeaderCell>
                <TableHeaderCell>Verification</TableHeaderCell>
                <TableHeaderCell>Receipt</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{formatDateShort(p.paidAt || p.createdAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{p.billNumber || p.billId}</TableCell>
                  <TableCell>{p.paymentMode}</TableCell>
                  <TableCell className="tabular-nums font-semibold">{formatInrFromPaise(p.amountPaise)}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(p.verificationStatus)}>{p.verificationStatus}</Badge>
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        downloadProtectedFile(`/bills/payments/${p.id}/receipt/pdf`, `receipt-${p.id}.pdf`).catch(() =>
                          pushToast('Receipt available once payment is verified.', 'info'),
                        )
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      Receipt PDF
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </div>
  );
}
