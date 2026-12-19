'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { TenancyRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton, EmptyState } from '@/components/ui/skeleton';

export default function OwnerTenancyDetailPage() {
  const { tenancyId } = useParams<{ tenancyId: string }>();
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [newRentRupees, setNewRentRupees] = React.useState('');
  const [effectiveDate, setEffectiveDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [moveOutDate, setMoveOutDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [damageRupees, setDamageRupees] = React.useState('0');
  const [extraRupees, setExtraRupees] = React.useState('0');
  const [notes, setNotes] = React.useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['owner', 'tenancy', tenancyId],
    queryFn: () => apiRequest<{ tenancy: TenancyRecord }>(`/tenancies/${tenancyId}`),
  });

  const rentRevMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/tenancies/${tenancyId}/rent-revision`, {
        method: 'POST',
        body: {
          newMonthlyRentPaise: Math.round(Number(newRentRupees) * 100),
          effectiveDate,
          reason: 'Owner scheduled rent revision',
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'tenancy', tenancyId] });
      pushToast('Rent revision saved.', 'success');
      setNewRentRupees('');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Revision failed', 'error'),
  });

  const moveOutMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/tenancies/${tenancyId}/move-out`, {
        method: 'POST',
        body: {
          moveOutDate,
          damageChargesPaise: Math.round(Number(damageRupees || 0) * 100),
          extraChargesPaise: Math.round(Number(extraRupees || 0) * 100),
          notes: notes.trim() || 'Final settlement closed by Owner',
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'tenancy', tenancyId] });
      pushToast('Move-out settled and historical tenancy preserved.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Move-out failed', 'error'),
  });

  if (isLoading) return <Skeleton className="h-96" />;
  const t = data?.tenancy;
  if (!t) return <EmptyState title="Tenancy not found" description="Unable to retrieve tenancy record." />;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/owner/tenants" className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Tenants
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-[#111827]">{t.tenantName || 'Tenancy Record'}</h1>
          <Badge variant={statusBadgeVariant(t.status)}>{t.status}</Badge>
        </div>
        <p className="mt-1 text-sm text-[#475569]">
          {t.propertyName} · Unit {t.unitNumber} · Joined {formatDateShort(t.joiningDate)}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Monthly Rent</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#111827]">{formatInrFromPaise(t.monthlyRentPaise)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Security Deposit</p>
          <p className="mt-1 text-xl font-semibold tabular-nums text-[#111827]">{formatInrFromPaise(t.securityDepositPaise)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Next Due Date</p>
          <p className="mt-1 text-xl font-semibold text-[#111827]">{formatDateShort(t.nextDueDate)}</p>
        </Card>
      </div>

      {t.status === 'ACTIVE' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Rent Revision</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  rentRevMutation.mutate();
                }}
                className="space-y-4"
              >
                <div>
                  <Label htmlFor="rev-rent" requiredMark>
                    New Monthly Rent (₹)
                  </Label>
                  <Input
                    id="rev-rent"
                    type="number"
                    required
                    value={newRentRupees}
                    onChange={(e) => setNewRentRupees(e.target.value)}
                    placeholder="16500"
                  />
                </div>
                <div>
                  <Label htmlFor="rev-date">Effective Date</Label>
                  <Input
                    id="rev-date"
                    type="date"
                    value={effectiveDate}
                    onChange={(e) => setEffectiveDate(e.target.value)}
                  />
                </div>
                <Button type="submit" loading={rentRevMutation.isPending}>
                  Apply Rent Revision
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Move-Out & Final Settlement</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  moveOutMutation.mutate();
                }}
                className="space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="mo-date" requiredMark>
                      Move-Out Date
                    </Label>
                    <Input id="mo-date" type="date" value={moveOutDate} onChange={(e) => setMoveOutDate(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="mo-dmg">Damage Charges (₹)</Label>
                    <Input id="mo-dmg" type="number" value={damageRupees} onChange={(e) => setDamageRupees(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="mo-extra">Extra Charges (₹)</Label>
                    <Input id="mo-extra" type="number" value={extraRupees} onChange={(e) => setExtraRupees(e.target.value)} />
                  </div>
                </div>
                <div>
                  <Label htmlFor="mo-notes">Inspection / Settlement Notes</Label>
                  <Input id="mo-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Painting deduction, keys returned…" />
                </div>
                <Button type="submit" variant="danger" loading={moveOutMutation.isPending}>
                  Close Tenancy & Generate Settlement
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
