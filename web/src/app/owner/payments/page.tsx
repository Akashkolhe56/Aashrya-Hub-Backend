'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, X, Download } from 'lucide-react';
import {
  apiRequest,
  ApiClientError,
  downloadProtectedFile,
  formatDateShort,
  formatInrFromPaise,
} from '@/lib/apiClient';
import type { GatewayCollectionAccount, PaymentRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  TableContainer,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';

export default function OwnerPaymentsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [gatewayProvider, setGatewayProvider] = React.useState('CASHFREE_EASY_SPLIT');
  const [accountHolderName, setAccountHolderName] = React.useState('');
  const [accountNumber, setAccountNumber] = React.useState('');
  const [ifscCode, setIfscCode] = React.useState('');
  const [upiId, setUpiId] = React.useState('');

  const { data: gatewayData, isLoading: gatewayLoading } = useQuery({
    queryKey: ['owner', 'payment-collection'],
    queryFn: () => apiRequest<{ account: GatewayCollectionAccount | null }>('/payment-collection/status'),
  });

  const { data: paymentsData, isLoading: paymentsLoading } = useQuery({
    queryKey: ['owner', 'payments'],
    queryFn: () => apiRequest<{ payments: PaymentRecord[] }>('/payments'),
  });

  const setupMutation = useMutation({
    mutationFn: () =>
      apiRequest('/payment-collection/setup', {
        method: 'POST',
        body: {
          gatewayProvider,
          accountHolderName: accountHolderName.trim(),
          accountNumber: accountNumber.trim(),
          ifscCode: ifscCode.trim().toUpperCase(),
          upiId: upiId.trim() || undefined,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'payment-collection'] });
      pushToast('Rent collection settlement profile submitted.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Setup failed', 'error'),
  });

  const verifyOfflineMutation = useMutation({
    mutationFn: ({ paymentId, decision }: { paymentId: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiRequest(`/bills/payments/${paymentId}/verify`, {
        method: 'POST',
        body: { decision },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'payments'] });
      qc.invalidateQueries({ queryKey: ['owner', 'bills'] });
      pushToast('Offline payment verification updated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Action failed', 'error'),
  });

  const gatewayAcc = gatewayData?.account;
  const payments = paymentsData?.payments || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Payments & Rent Collection Setup</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Flow B settlement routes Tenant rent payments directly to your approved gateway vendor settlement account.
        </p>
      </div>

      {/* Gateway Onboarding Card */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Owner Rent Settlement Account (Flow B)</CardTitle>
              <CardDescription>
                Gateway onboarding is completely separate from Aashrya Hub subscription revenue.
              </CardDescription>
            </div>
            {gatewayAcc && (
              <div className="flex items-center gap-2">
                {gatewayAcc.isDemoMode && <Badge variant="warning">DEMO ADAPTER</Badge>}
                <Badge variant={statusBadgeVariant(gatewayAcc.onboardingStatus)}>
                  {gatewayAcc.onboardingStatus}
                </Badge>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {gatewayLoading ? (
            <Skeleton className="h-28" />
          ) : (
            <div className="grid gap-6 lg:grid-cols-2">
              {gatewayAcc && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm">
                  <p className="font-semibold text-[#111827]">{gatewayAcc.accountHolderName}</p>
                  <p className="mt-1 text-[#475569]">Provider: {gatewayAcc.gatewayProvider}</p>
                  <p className="mt-1 text-[#475569]">Account: {gatewayAcc.maskedAccountNumber} · IFSC {gatewayAcc.ifscCode}</p>
                  {gatewayAcc.upiId && <p className="mt-1 text-[#475569]">UPI: {gatewayAcc.upiId}</p>}
                  <p className="mt-2 text-xs text-[#0D9488]">
                    Settlement Status: {gatewayAcc.settlementStatus}
                  </p>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setupMutation.mutate();
                }}
                className="space-y-3"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="gw-prov">Gateway Adapter</Label>
                    <Select id="gw-prov" value={gatewayProvider} onChange={(e) => setGatewayProvider(e.target.value)}>
                      <option value="CASHFREE_EASY_SPLIT">Cashfree Easy Split</option>
                      <option value="RAZORPAY_ROUTE">Razorpay Route</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="gw-holder" requiredMark>
                      Account Holder Name
                    </Label>
                    <Input
                      id="gw-holder"
                      required
                      value={accountHolderName}
                      onChange={(e) => setAccountHolderName(e.target.value)}
                      placeholder="As per bank records"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="gw-acc" requiredMark>
                      Bank Account #
                    </Label>
                    <Input
                      id="gw-acc"
                      required
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor="gw-ifsc" requiredMark>
                      IFSC Code
                    </Label>
                    <Input id="gw-ifsc" required value={ifscCode} onChange={(e) => setIfscCode(e.target.value)} placeholder="HDFC0001234" />
                  </div>
                  <div>
                    <Label htmlFor="gw-upi">UPI ID (Optional)</Label>
                    <Input id="gw-upi" value={upiId} onChange={(e) => setUpiId(e.target.value)} placeholder="owner@okhdfcbank" />
                  </div>
                </div>
                <Button type="submit" loading={setupMutation.isPending}>
                  {gatewayAcc ? 'Update Settlement Details' : 'Register Settlement Account'}
                </Button>
              </form>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Payments Table */}
      {paymentsLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Date</TableHeaderCell>
                <TableHeaderCell>Tenant / Bill</TableHeaderCell>
                <TableHeaderCell>Channel & Mode</TableHeaderCell>
                <TableHeaderCell>Amount</TableHeaderCell>
                <TableHeaderCell>Verification</TableHeaderCell>
                <TableHeaderCell>Actions</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {payments.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>{formatDateShort(p.paidAt || p.createdAt)}</TableCell>
                  <TableCell>
                    <p className="font-medium text-[#111827]">{p.tenantName || p.tenantId}</p>
                    <p className="font-mono text-xs text-[#475569]">{p.billNumber || p.billId}</p>
                  </TableCell>
                  <TableCell>
                    <span>{p.paymentMode}</span>
                    {p.isDemoMode && <Badge variant="warning" className="ml-2">DEMO</Badge>}
                  </TableCell>
                  <TableCell className="tabular-nums font-semibold">{formatInrFromPaise(p.amountPaise)}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(p.verificationStatus)}>{p.verificationStatus}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      {p.verificationStatus === 'PENDING' && p.paymentChannel === 'OFFLINE' && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => verifyOfflineMutation.mutate({ paymentId: p.id, decision: 'APPROVED' })}
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => verifyOfflineMutation.mutate({ paymentId: p.id, decision: 'REJECTED' })}
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        </>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          downloadProtectedFile(`/bills/payments/${p.id}/receipt/pdf`, `receipt-${p.id}.pdf`).catch(
                            () => pushToast('Receipt PDF unavailable for unverified payment', 'error'),
                          )
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        Receipt
                      </Button>
                    </div>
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
