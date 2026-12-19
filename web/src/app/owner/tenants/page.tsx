'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, X, ArrowRight } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { TenancyRecord } from '@/types/api';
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

export default function OwnerTenantsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [statusFilter, setStatusFilter] = React.useState('ALL');

  const { data, isLoading } = useQuery({
    queryKey: ['owner', 'tenancies', statusFilter],
    queryFn: () => {
      const qs = statusFilter === 'ALL' ? '' : `?status=${statusFilter}`;
      return apiRequest<{ tenancies: TenancyRecord[] }>(`/tenancies${qs}`);
    },
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/tenancies/${id}/approve`, { method: 'POST', body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'tenancies'] });
      pushToast('Tenancy approved and activated. Invitation ID rotated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Approval failed', 'error'),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/tenancies/${id}/reject`, { method: 'POST', body: { reason: 'Rejected by Owner' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'tenancies'] });
      pushToast('Joining request rejected', 'info');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Reject failed', 'error'),
  });

  const tenancies = data?.tenancies || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Tenants & Tenancies</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Approve incoming invitation requests, review active tenancies, and access historical move-outs.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {['ALL', 'PENDING_APPROVAL', 'ACTIVE', 'MOVED_OUT', 'REJECTED'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`min-h-[40px] rounded-lg border px-3.5 py-1.5 text-sm font-medium ${
              statusFilter === st
                ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                : 'border-[#E2E8F0] bg-white text-[#475569]'
            }`}
          >
            {st.replaceAll('_', ' ')}
          </button>
        ))}
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : tenancies.length === 0 ? (
        <EmptyState
          title="No tenancies in this filter"
          description="Share a unit Invitation ID with your Tenant so they can submit a joining request."
        />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Tenant</TableHeaderCell>
                <TableHeaderCell>Property & Unit</TableHeaderCell>
                <TableHeaderCell>Joining Date</TableHeaderCell>
                <TableHeaderCell>Monthly Rent</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Actions</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {tenancies.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <p className="font-medium text-[#111827]">{t.tenantName || t.tenantId}</p>
                    <p className="text-xs text-[#475569]">{t.tenantEmail || t.tenantPhone || '—'}</p>
                  </TableCell>
                  <TableCell>
                    <p className="font-medium">{t.propertyName || t.propertyId}</p>
                    <p className="text-xs text-[#475569]">Unit {t.unitNumber || t.unitId}</p>
                  </TableCell>
                  <TableCell>{formatDateShort(t.joiningDate)}</TableCell>
                  <TableCell className="tabular-nums font-medium">
                    {formatInrFromPaise(t.monthlyRentPaise)}
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(t.status)}>{t.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      {t.status === 'PENDING_APPROVAL' && (
                        <>
                          <Button size="sm" onClick={() => approveMutation.mutate(t.id)}>
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </Button>
                          <Button size="sm" variant="danger" onClick={() => rejectMutation.mutate(t.id)}>
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        </>
                      )}
                      <Link
                        href={`/owner/tenancies/${t.id}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F8FAFC]"
                      >
                        Manage
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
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
