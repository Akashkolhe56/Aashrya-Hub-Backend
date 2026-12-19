'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import type { MaintenanceRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';
import {
  TableContainer,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
} from '@/components/ui/table';

export default function OwnerMaintenancePage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['owner', 'maintenance'],
    queryFn: () => apiRequest<{ requests: MaintenanceRecord[] }>('/maintenance'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/maintenance/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'maintenance'] });
      pushToast('Maintenance status updated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Update failed', 'error'),
  });

  const requests = data?.requests || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Maintenance Requests</h1>
        <p className="mt-1 text-sm text-[#475569]">Track tenant tickets, assign vendors, and resolve repair workflows.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : requests.length === 0 ? (
        <EmptyState
          title="No maintenance requests"
          description="Incoming Tenant issues across your properties will appear here."
        />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Title & Category</TableHeaderCell>
                <TableHeaderCell>Property</TableHeaderCell>
                <TableHeaderCell>Priority</TableHeaderCell>
                <TableHeaderCell>Created</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Update Status</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {requests.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <p className="font-medium text-[#111827]">{r.title}</p>
                    <p className="text-xs text-[#475569]">{r.category}</p>
                  </TableCell>
                  <TableCell>{r.propertyName || r.propertyId}</TableCell>
                  <TableCell>{r.priority}</TableCell>
                  <TableCell>{formatDateShort(r.createdAt)}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(r.status)}>{r.status}</Badge>
                  </TableCell>
                  <TableCell>
                    <Select
                      aria-label={`Status for ${r.title}`}
                      value={r.status}
                      onChange={(e) => statusMutation.mutate({ id: r.id, status: e.target.value })}
                    >
                      <option value="NEW">NEW</option>
                      <option value="PENDING">PENDING</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="REJECTED">REJECTED</option>
                    </Select>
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
