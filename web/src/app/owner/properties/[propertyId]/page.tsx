'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, KeyRound, Copy, ArrowLeft } from 'lucide-react';
import { apiRequest, ApiClientError, formatInrFromPaise } from '@/lib/apiClient';
import type { PropertyRecord, UnitRecord, InvitationRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton, EmptyState } from '@/components/ui/skeleton';

interface PropertyDashboardResponse {
  property: PropertyRecord;
  stats: {
    totalUnits: number;
    occupiedUnits: number;
    vacantUnits: number;
    totalCollectedPaise: number;
    totalOutstandingPaise: number;
    totalExpensesPaise: number;
  };
  units: UnitRecord[];
}

export default function OwnerPropertyDetailPage() {
  const { propertyId } = useParams<{ propertyId: string }>();
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [addUnitOpen, setAddUnitOpen] = React.useState(false);
  const [unitNumber, setUnitNumber] = React.useState('');
  const [floor, setFloor] = React.useState('Ground');
  const [monthlyRentRupees, setMonthlyRentRupees] = React.useState('15000');
  const [securityDepositRupees, setSecurityDepositRupees] = React.useState('30000');
  const [electricityRateRupees, setElectricityRateRupees] = React.useState('8');
  const [areaSqft, setAreaSqft] = React.useState('');
  const [isDivisibleSpace, setIsDivisibleSpace] = React.useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['owner', 'property-dashboard', propertyId],
    queryFn: () => apiRequest<PropertyDashboardResponse>(`/properties/${propertyId}/dashboard`),
  });

  const { data: invitesData } = useQuery({
    queryKey: ['owner', 'invitations', propertyId],
    queryFn: () => apiRequest<{ invitations: InvitationRecord[] }>(`/invitations?propertyId=${propertyId}`),
  });

  const createUnitMutation = useMutation({
    mutationFn: () => {
      const cat = data?.property.category || 'RESIDENTIAL';
      const unitType = cat === 'COMMERCIAL' ? 'SHOP' : cat === 'WAREHOUSE' ? 'WAREHOUSE_UNIT' : 'ROOM';
      return apiRequest('/units', {
        method: 'POST',
        body: {
          propertyId,
          unitType,
          unitNumber: unitNumber.trim(),
          floor: floor.trim() || undefined,
          monthlyRentPaise: Math.round(Number(monthlyRentRupees || 0) * 100),
          securityDepositPaise: Math.round(Number(securityDepositRupees || 0) * 100),
          electricityRatePaisePerUnit: Math.round(Number(electricityRateRupees || 0) * 100),
          areaSqft: areaSqft ? Number(areaSqft) : undefined,
          isDivisibleSpace,
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'property-dashboard', propertyId] });
      qc.invalidateQueries({ queryKey: ['owner', 'invitations', propertyId] });
      pushToast('Unit added and invitation code generated.', 'success');
      setAddUnitOpen(false);
      setUnitNumber('');
    },
    onError: (err) => {
      pushToast(err instanceof ApiClientError ? err.message : 'Unable to create unit', 'error');
    },
  });

  const rotateInviteMutation = useMutation({
    mutationFn: (unitId: string) =>
      apiRequest<{ invitation: InvitationRecord }>('/invitations/rotate', {
        method: 'POST',
        body: { unitId },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'invitations', propertyId] });
      pushToast('Invitation ID rotated.', 'success');
    },
    onError: (err) => {
      pushToast(err instanceof ApiClientError ? err.message : 'Rotate failed', 'error');
    },
  });

  if (isLoading) return <Skeleton className="h-96" />;
  if (!data) {
    return <EmptyState title="Property not found" description="Unable to load property dashboard." />;
  }

  const { property, stats, units } = data;
  const activeInvitesByUnit = new Map<string, InvitationRecord>();
  for (const inv of invitesData?.invitations || []) {
    if (inv.status === 'ACTIVE' && !activeInvitesByUnit.has(inv.unitId)) {
      activeInvitesByUnit.set(inv.unitId, inv);
    }
  }

  const unitLabel =
    property.category === 'COMMERCIAL'
      ? 'Shop / Unit'
      : property.category === 'WAREHOUSE'
        ? 'Warehouse Bay'
        : 'Room';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link href="/owner/properties" className="inline-flex items-center gap-1 text-xs font-medium text-[#0D9488] hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            All Properties
          </Link>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-[#111827]">{property.name}</h1>
            <Badge variant="teal">{property.category}</Badge>
          </div>
          <p className="mt-1 text-sm text-[#475569]">
            {property.addressLine1}, {property.city}, {property.state}
          </p>
        </div>

        <Button onClick={() => setAddUnitOpen(true)}>
          <Plus className="h-4 w-4" />
          Add {unitLabel}
        </Button>
      </div>

      {/* Property Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-[#475569]">Units (Occupied / Total)</p>
          <p className="mt-1.5 text-xl font-semibold text-[#111827]">
            {stats.occupiedUnits} / {stats.totalUnits}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[#475569]">Rent Collected</p>
          <p className="mt-1.5 text-xl font-semibold tabular-nums text-[#16A34A]">
            {formatInrFromPaise(stats.totalCollectedPaise)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[#475569]">Outstanding Balance</p>
          <p className="mt-1.5 text-xl font-semibold tabular-nums text-[#D97706]">
            {formatInrFromPaise(stats.totalOutstandingPaise)}
          </p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-medium text-[#475569]">Property Expenses</p>
          <p className="mt-1.5 text-xl font-semibold tabular-nums text-[#111827]">
            {formatInrFromPaise(stats.totalExpensesPaise)}
          </p>
        </Card>
      </div>

      {/* Unit Cards */}
      {units.length === 0 ? (
        <EmptyState
          title={`No ${unitLabel}s configured`}
          description={`Add your first ${unitLabel.toLowerCase()} to generate a Tenant invitation code.`}
          action={<Button onClick={() => setAddUnitOpen(true)}>Add {unitLabel}</Button>}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {units.map((u) => {
            const invite = activeInvitesByUnit.get(u.id);
            return (
              <Card key={u.id} className="p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-base font-semibold text-[#111827]">
                      {unitLabel} {u.unitNumber}
                    </p>
                    <p className="text-xs text-[#475569]">
                      Floor: {u.floor || '—'} {u.areaSqft ? `· ${u.areaSqft} sq.ft` : ''}
                    </p>
                  </div>
                  <Badge variant={statusBadgeVariant(u.occupancyStatus)}>{u.occupancyStatus}</Badge>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 rounded-lg bg-[#F8FAFC] p-3 text-xs">
                  <div>
                    <p className="text-[#475569]">Monthly Rent</p>
                    <p className="mt-0.5 font-semibold text-[#111827]">{formatInrFromPaise(u.monthlyRentPaise)}</p>
                  </div>
                  <div>
                    <p className="text-[#475569]">Deposit</p>
                    <p className="mt-0.5 font-semibold text-[#111827]">{formatInrFromPaise(u.securityDepositPaise)}</p>
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-[#E2E8F0] pt-3 text-xs">
                  <div className="flex items-center gap-1.5 text-[#475569]">
                    <KeyRound className="h-3.5 w-3.5 text-[#0D9488]" />
                    <span>Invite:</span>
                    <span className="font-mono font-semibold text-[#111827]">
                      {invite?.invitationCode || 'None'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {invite?.invitationCode && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(invite.invitationCode);
                          pushToast('Invitation ID copied', 'info');
                        }}
                        aria-label="Copy invitation code"
                        className="rounded p-1.5 text-[#475569] hover:bg-[#F8FAFC] hover:text-[#111827]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => rotateInviteMutation.mutate(u.id)}
                      className="rounded border border-[#E2E8F0] px-2 py-1 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
                    >
                      Rotate ID
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={addUnitOpen} onClose={() => setAddUnitOpen(false)} title={`Add ${unitLabel}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createUnitMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="u-num" requiredMark>
                {unitLabel} Number / Name
              </Label>
              <Input
                id="u-num"
                required
                value={unitNumber}
                onChange={(e) => setUnitNumber(e.target.value)}
                placeholder="101 / Shop-A / Bay-East"
              />
            </div>
            <div>
              <Label htmlFor="u-floor">Floor / Zone</Label>
              <Input id="u-floor" value={floor} onChange={(e) => setFloor(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="u-rent" requiredMark>
                Monthly Rent (₹)
              </Label>
              <Input
                id="u-rent"
                type="number"
                required
                value={monthlyRentRupees}
                onChange={(e) => setMonthlyRentRupees(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="u-dep">Security Deposit (₹)</Label>
              <Input
                id="u-dep"
                type="number"
                value={securityDepositRupees}
                onChange={(e) => setSecurityDepositRupees(e.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="u-elec">Electricity Rate (₹/unit)</Label>
              <Input
                id="u-elec"
                type="number"
                value={electricityRateRupees}
                onChange={(e) => setElectricityRateRupees(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="u-area">Area (sq.ft)</Label>
              <Input
                id="u-area"
                type="number"
                value={areaSqft}
                onChange={(e) => setAreaSqft(e.target.value)}
                placeholder="Optional or bay sq.ft"
              />
            </div>
          </div>

          {property.category === 'WAREHOUSE' && (
            <label className="flex items-center gap-2 text-sm text-[#111827]">
              <input
                type="checkbox"
                checked={isDivisibleSpace}
                onChange={(e) => setIsDivisibleSpace(e.target.checked)}
                className="h-4 w-4 accent-[#0D9488]"
              />
              Allow non-overlapping partial area leases inside this warehouse bay
            </label>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setAddUnitOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createUnitMutation.isPending}>
              Create {unitLabel}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
