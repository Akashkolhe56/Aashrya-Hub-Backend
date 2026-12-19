'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Smartphone, FileCheck2 } from 'lucide-react';
import {
  apiRequest,
  ApiClientError,
  downloadProtectedFile,
  formatDateShort,
  formatInrFromPaise,
} from '@/lib/apiClient';
import type { BillRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

interface CreatedPaymentOrder {
  id: string;
  amountPaise: number;
  gatewayProvider: string;
  upiIntentUri?: string;
  qrCodeData?: string;
  isDemoMode?: boolean;
}

export default function TenantBillsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [payBill, setPayBill] = React.useState<BillRecord | null>(null);
  const [payAmountRupees, setPayAmountRupees] = React.useState('');
  const [activeOrder, setActiveOrder] = React.useState<CreatedPaymentOrder | null>(null);

  const [offlineBill, setOfflineBill] = React.useState<BillRecord | null>(null);
  const [offAmountRupees, setOffAmountRupees] = React.useState('');
  const [offMode, setOffMode] = React.useState('DIRECT_UPI');
  const [offRef, setOffRef] = React.useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['tenant', 'my-bills'],
    queryFn: () => apiRequest<{ bills: BillRecord[] }>('/bills/my'),
  });

  const createOrderMutation = useMutation({
    mutationFn: () => {
      if (!payBill) throw new Error('No bill');
      return apiRequest<{ order: CreatedPaymentOrder }>('/payments/rent/orders', {
        method: 'POST',
        body: {
          billId: payBill.id,
          amountPaise: Math.round(Number(payAmountRupees) * 100),
          paymentMethod: 'UPI',
        },
      });
    },
    onSuccess: (res) => {
      setActiveOrder(res.order);
      pushToast('Gateway payment order initiated. Awaiting webhook confirmation.', 'info');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Unable to start checkout', 'error'),
  });

  const demoWebhookMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest('/payments/demo-simulate-webhook', {
        method: 'POST',
        body: { orderId, outcome: 'SUCCESS' },
      }),
    onSuccess: () => {
      setActiveOrder(null);
      setPayBill(null);
      qc.invalidateQueries({ queryKey: ['tenant', 'my-bills'] });
      qc.invalidateQueries({ queryKey: ['tenant', 'my-payments'] });
      pushToast('Rent payment verified by signed webhook!', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Webhook failed', 'error'),
  });

  const submitOfflineMutation = useMutation({
    mutationFn: () => {
      if (!offlineBill) throw new Error('No bill');
      return apiRequest(`/bills/${offlineBill.id}/offline-payments`, {
        method: 'POST',
        body: {
          amountPaise: Math.round(Number(offAmountRupees) * 100),
          paymentMode: offMode,
          referenceNumber: offRef.trim(),
        },
      });
    },
    onSuccess: () => {
      setOfflineBill(null);
      setOffRef('');
      qc.invalidateQueries({ queryKey: ['tenant', 'my-bills'] });
      qc.invalidateQueries({ queryKey: ['tenant', 'my-payments'] });
      pushToast('Offline payment proof submitted for Owner approval.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Submission failed', 'error'),
  });

  const bills = data?.bills || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">My Rent Bills</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Pay full or partial rent via gateway UPI Intent / QR (settled directly to your Owner) or submit offline payment proof.
        </p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : bills.length === 0 ? (
        <EmptyState title="No bills issued yet" description="When your Owner publishes a monthly bill, it will appear here." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {bills.map((b) => (
            <Card key={b.id} className="p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-medium text-[#475569]">{b.billNumber}</p>
                  <h2 className="mt-1 text-lg font-semibold text-[#111827]">
                    {b.propertyName} · Unit {b.unitNumber}
                  </h2>
                  <p className="text-xs text-[#475569]">Due {formatDateShort(b.dueDate)}</p>
                </div>
                <Badge variant={statusBadgeVariant(b.status)}>{b.status}</Badge>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-[#F8FAFC] p-3 text-xs">
                <div>
                  <p className="text-[#475569]">Total Bill</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#111827]">
                    {formatInrFromPaise(b.totalAmountPaise)}
                  </p>
                </div>
                <div>
                  <p className="text-[#475569]">Paid</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#16A34A]">
                    {formatInrFromPaise(b.paidAmountPaise)}
                  </p>
                </div>
                <div>
                  <p className="text-[#475569]">Remaining Due</p>
                  <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#D97706]">
                    {formatInrFromPaise(b.outstandingAmountPaise)}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2.5">
                {b.outstandingAmountPaise > 0 && b.status !== 'CANCELLED' && (
                  <>
                    <Button
                      size="sm"
                      onClick={() => {
                        setPayBill(b);
                        setPayAmountRupees(String(b.outstandingAmountPaise / 100));
                        setActiveOrder(null);
                      }}
                    >
                      <Smartphone className="h-4 w-4" />
                      Pay Rent (UPI / QR)
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOfflineBill(b);
                        setOffAmountRupees(String(b.outstandingAmountPaise / 100));
                      }}
                    >
                      <FileCheck2 className="h-4 w-4" />
                      Submit Offline Proof
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    downloadProtectedFile(`/bills/${b.id}/pdf`, `${b.billNumber || b.id}.pdf`).catch(() =>
                      pushToast('Bill PDF download failed', 'error'),
                    )
                  }
                >
                  <Download className="h-4 w-4" />
                  Bill PDF
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Online Rent Payment Dialog */}
      <Dialog
        open={Boolean(payBill)}
        onClose={() => {
          setPayBill(null);
          setActiveOrder(null);
        }}
        title={`Pay Rent — ${payBill?.billNumber || ''}`}
        description="Supports full or partial payment up to the outstanding balance."
      >
        {!activeOrder ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createOrderMutation.mutate();
            }}
            className="space-y-4"
          >
            <div>
              <Label htmlFor="pay-amt" requiredMark>
                Payment Amount (₹) — Max {formatInrFromPaise(payBill?.outstandingAmountPaise)}
              </Label>
              <Input
                id="pay-amt"
                type="number"
                required
                min="1"
                max={(payBill?.outstandingAmountPaise || 0) / 100}
                value={payAmountRupees}
                onChange={(e) => setPayAmountRupees(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" loading={createOrderMutation.isPending}>
              Proceed to Gateway UPI / QR Checkout
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm">
              <p className="font-semibold text-[#111827]">
                Order Created: <span className="font-mono">{activeOrder.id}</span>
              </p>
              <p className="mt-1 text-[#475569]">
                Gateway: {activeOrder.gatewayProvider} · Amount: {formatInrFromPaise(activeOrder.amountPaise)}
              </p>
              {activeOrder.upiIntentUri && (
                <a
                  href={activeOrder.upiIntentUri}
                  className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#111827] px-3.5 py-2 text-xs font-medium text-white"
                >
                  Launch UPI Intent App
                </a>
              )}
              {activeOrder.qrCodeData && (
                <p className="mt-3 break-all rounded bg-white p-2 font-mono text-xs text-[#475569]">
                  QR Payload: {activeOrder.qrCodeData}
                </p>
              )}
            </div>

            {activeOrder.isDemoMode && (
              <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs text-[#92400E]">
                <p className="font-semibold">Demo Gateway Adapter Mode</p>
                <p className="mt-1">
                  Frontend never declares payment successful on its own. Trigger the backend signed webhook verifier below to settle this order cleanly:
                </p>
                <Button
                  size="sm"
                  className="mt-3"
                  loading={demoWebhookMutation.isPending}
                  onClick={() => demoWebhookMutation.mutate(activeOrder.id)}
                >
                  Simulate Verified Payment Webhook (Demo)
                </Button>
              </div>
            )}
          </div>
        )}
      </Dialog>

      {/* Offline Proof Dialog */}
      <Dialog
        open={Boolean(offlineBill)}
        onClose={() => setOfflineBill(null)}
        title={`Report Offline Payment (${offlineBill?.billNumber || ''})`}
        description="Status stays pending until your Property Owner verifies and approves the report."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitOfflineMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="toff-amt" requiredMark>
              Amount Paid (₹)
            </Label>
            <Input
              id="toff-amt"
              type="number"
              required
              min="1"
              value={offAmountRupees}
              onChange={(e) => setOffAmountRupees(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="toff-mode">Payment Method</Label>
            <Select id="toff-mode" value={offMode} onChange={(e) => setOffMode(e.target.value)}>
              <option value="DIRECT_UPI">Direct UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer (IMPS/NEFT)</option>
              <option value="CASH">Cash</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="toff-ref" requiredMark>
              UTR / Transaction Reference #
            </Label>
            <Input
              id="toff-ref"
              required
              value={offRef}
              onChange={(e) => setOffRef(e.target.value)}
              placeholder="UPI Ref / Receipt Number"
            />
          </div>
          <Button type="submit" className="w-full" loading={submitOfflineMutation.isPending}>
            Submit Payment Proof
          </Button>
        </form>
      </Dialog>
    </div>
  );
}
