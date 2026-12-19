'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, CheckCircle2, Plus, Zap } from 'lucide-react';
import {
  apiRequest,
  ApiClientError,
  downloadProtectedFile,
  formatDateShort,
  formatInrFromPaise,
} from '@/lib/apiClient';
import type { BillRecord, MeterRecord, TenancyRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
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
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

export default function OwnerBillingPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [billModalOpen, setBillModalOpen] = React.useState(false);
  const [offlineModalBill, setOfflineModalBill] = React.useState<BillRecord | null>(null);
  const [tenancyId, setTenancyId] = React.useState('');
  const [periodStart, setPeriodStart] = React.useState(new Date().toISOString().slice(0, 10));
  const [periodEnd, setPeriodEnd] = React.useState(
    new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
  );
  const [dueDate, setDueDate] = React.useState(
    new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
  );
  const [elecUnits, setElecUnits] = React.useState('0');
  const [maintenanceRupees, setMaintenanceRupees] = React.useState('0');
  const [waterRupees, setWaterRupees] = React.useState('0');

  const [offlineAmountRupees, setOfflineAmountRupees] = React.useState('');
  const [offlineMode, setOfflineMode] = React.useState('CASH');
  const [offlineRef, setOfflineRef] = React.useState('');

  const { data: billsData, isLoading } = useQuery({
    queryKey: ['owner', 'bills'],
    queryFn: () => apiRequest<{ bills: BillRecord[] }>('/bills'),
  });

  const { data: tenanciesData } = useQuery({
    queryKey: ['owner', 'tenancies', 'ACTIVE'],
    queryFn: () => apiRequest<{ tenancies: TenancyRecord[] }>('/tenancies?status=ACTIVE'),
  });

  const { data: metersData } = useQuery({
    queryKey: ['owner', 'meters'],
    queryFn: () => apiRequest<{ meters: MeterRecord[] }>('/bills/meters'),
  });

  const bulkGenMutation = useMutation({
    mutationFn: () => apiRequest<{ generatedCount: number }>('/bills/bulk-generate', { method: 'POST', body: {} }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['owner', 'bills'] });
      pushToast(`Generated ${res.generatedCount ?? 0} draft bills.`, 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Bulk generation failed', 'error'),
  });

  const publishMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/bills/${id}/approve-publish`, { method: 'POST', body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'bills'] });
      pushToast('Bill approved & published to Tenant.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Publish failed', 'error'),
  });

  const createBillMutation = useMutation({
    mutationFn: () =>
      apiRequest('/bills', {
        method: 'POST',
        body: {
          tenancyId,
          billingPeriodStart: periodStart,
          billingPeriodEnd: periodEnd,
          dueDate,
          electricityUnits: Number(elecUnits || 0),
          maintenancePaise: Math.round(Number(maintenanceRupees || 0) * 100),
          waterPaise: Math.round(Number(waterRupees || 0) * 100),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'bills'] });
      pushToast('Draft bill created with backend calculation.', 'success');
      setBillModalOpen(false);
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Failed to create bill', 'error'),
  });

  const recordOfflineMutation = useMutation({
    mutationFn: () => {
      if (!offlineModalBill) throw new Error('No bill selected');
      return apiRequest(`/bills/${offlineModalBill.id}/record-offline-payment`, {
        method: 'POST',
        body: {
          amountPaise: Math.round(Number(offlineAmountRupees) * 100),
          paymentMode: offlineMode,
          referenceNumber: offlineRef.trim() || undefined,
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'bills'] });
      qc.invalidateQueries({ queryKey: ['owner', 'portfolio-overview'] });
      pushToast('Offline payment recorded and bill recalculated.', 'success');
      setOfflineModalBill(null);
      setOfflineAmountRupees('');
      setOfflineRef('');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Recording failed', 'error'),
  });

  const bills = billsData?.bills || [];
  const activeTenancies = tenanciesData?.tenancies || [];
  const meters = metersData?.meters || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Monthly Billing & Meters</h1>
          <p className="mt-1 text-sm text-[#475569]">
            All bill totals, utility rates, and partial balances are computed strictly on the backend in integer paise.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <Button variant="outline" loading={bulkGenMutation.isPending} onClick={() => bulkGenMutation.mutate()}>
            <Zap className="h-4 w-4 text-[#0D9488]" />
            Bulk Generate Due Bills
          </Button>
          <Button onClick={() => setBillModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Individual Bill
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Skeleton className="h-72" />
      ) : bills.length === 0 ? (
        <EmptyState
          title="No bills created yet"
          description="Generate monthly bills for active tenancies or create an individual bill."
          action={<Button onClick={() => setBillModalOpen(true)}>Create Bill</Button>}
        />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Bill #</TableHeaderCell>
                <TableHeaderCell>Tenant & Unit</TableHeaderCell>
                <TableHeaderCell>Due Date</TableHeaderCell>
                <TableHeaderCell>Total</TableHeaderCell>
                <TableHeaderCell>Paid / Balance</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Actions</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {bills.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-mono text-xs font-medium">{b.billNumber}</TableCell>
                  <TableCell>
                    <p className="font-medium text-[#111827]">{b.tenantName || b.tenancyId}</p>
                    <p className="text-xs text-[#475569]">
                      {b.propertyName} {b.unitNumber ? `· ${b.unitNumber}` : ''}
                    </p>
                  </TableCell>
                  <TableCell>{formatDateShort(b.dueDate)}</TableCell>
                  <TableCell className="tabular-nums font-medium">{formatInrFromPaise(b.totalAmountPaise)}</TableCell>
                  <TableCell className="tabular-nums text-xs">
                    <span className="text-[#16A34A]">Paid: {formatInrFromPaise(b.paidAmountPaise)}</span>
                    <br />
                    <span className="font-semibold text-[#111827]">
                      Due: {formatInrFromPaise(b.outstandingAmountPaise)}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(b.status)}>{b.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-2">
                      {b.status === 'DRAFT' && (
                        <Button size="sm" onClick={() => publishMutation.mutate(b.id)}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Publish
                        </Button>
                      )}
                      {b.outstandingAmountPaise > 0 && b.status !== 'DRAFT' && b.status !== 'CANCELLED' && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setOfflineModalBill(b);
                            setOfflineAmountRupees(String(b.outstandingAmountPaise / 100));
                          }}
                        >
                          Record Offline
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          downloadProtectedFile(`/bills/${b.id}/pdf`, `${b.billNumber || b.id}.pdf`).catch(() =>
                            pushToast('Unable to download bill PDF', 'error'),
                          )
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        PDF
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Meters Card */}
      <Card>
        <CardHeader>
          <CardTitle>Configured Electricity & Utility Meters</CardTitle>
          <CardDescription>{meters.length} registered meter(s) across your portfolio.</CardDescription>
        </CardHeader>
        <CardContent>
          {meters.length === 0 ? (
            <p className="text-sm text-[#475569]">No utility meters configured yet.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {meters.map((m) => (
                <div key={m.id} className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-sm">
                  <p className="font-semibold text-[#111827]">{m.meterNumber}</p>
                  <p className="text-xs text-[#475569]">
                    {m.meterType} · Rate: {formatInrFromPaise(m.ratePaisePerUnit)}/unit
                  </p>
                  <p className="mt-1 text-xs font-medium text-[#0D9488]">
                    Latest Reading: {m.latestReading ?? 0}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create Bill Dialog */}
      <Dialog open={billModalOpen} onClose={() => setBillModalOpen(false)} title="Create Individual Bill">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createBillMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="b-tenancy" requiredMark>
              Active Tenancy
            </Label>
            <Select id="b-tenancy" required value={tenancyId} onChange={(e) => setTenancyId(e.target.value)}>
              <option value="">Select active tenant / unit…</option>
              {activeTenancies.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.tenantName || t.tenantId} — {t.propertyName} ({t.unitNumber})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="b-start" requiredMark>
                Period Start
              </Label>
              <Input id="b-start" type="date" required value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="b-end" requiredMark>
                Period End
              </Label>
              <Input id="b-end" type="date" required value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="b-due" requiredMark>
                Due Date
              </Label>
              <Input id="b-due" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="b-elec">Electricity Units</Label>
              <Input id="b-elec" type="number" min="0" value={elecUnits} onChange={(e) => setElecUnits(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="b-maint">Maintenance (₹)</Label>
              <Input
                id="b-maint"
                type="number"
                min="0"
                value={maintenanceRupees}
                onChange={(e) => setMaintenanceRupees(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="b-water">Water (₹)</Label>
              <Input id="b-water" type="number" min="0" value={waterRupees} onChange={(e) => setWaterRupees(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setBillModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createBillMutation.isPending}>
              Create Draft Bill
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Record Offline Payment Dialog */}
      <Dialog
        open={Boolean(offlineModalBill)}
        onClose={() => setOfflineModalBill(null)}
        title={`Record Offline Payment (${offlineModalBill?.billNumber || ''})`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            recordOfflineMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="off-amt" requiredMark>
              Amount Received (₹)
            </Label>
            <Input
              id="off-amt"
              type="number"
              required
              min="1"
              value={offlineAmountRupees}
              onChange={(e) => setOfflineAmountRupees(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="off-mode">Payment Method</Label>
            <Select id="off-mode" value={offlineMode} onChange={(e) => setOfflineMode(e.target.value)}>
              <option value="CASH">Cash</option>
              <option value="DIRECT_UPI">Direct UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="off-ref">Reference / Transaction ID</Label>
            <Input
              id="off-ref"
              value={offlineRef}
              onChange={(e) => setOfflineRef(e.target.value)}
              placeholder="UTR / Cash Receipt #"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setOfflineModalBill(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={recordOfflineMutation.isPending}>
              Record Payment
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
