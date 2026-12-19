'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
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
import { Skeleton } from '@/components/ui/skeleton';

interface AdminOwnerRow {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
  createdAt: string;
  propertiesCount?: number;
}

export default function AdminOwnersPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'owners'],
    queryFn: () => apiRequest<{ owners: AdminOwnerRow[] }>('/admin/owners'),
  });

  const suspendMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/admin/owners/${id}/suspend`, { method: 'POST', body: { reason: 'Admin compliance action' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'owners'] });
      pushToast('Owner suspended and recorded in audit logs.', 'info');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Suspend failed', 'error'),
  });

  const restoreMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/admin/owners/${id}/restore`, { method: 'POST', body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'owners'] });
      pushToast('Owner account restored.', 'success');
    },
  });

  const owners = data?.owners || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Owners Management</h1>
        <p className="mt-1 text-sm text-[#475569]">Inspect Owner status and perform audited account suspensions or restorations.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Owner</TableHeaderCell>
                <TableHeaderCell>Contact</TableHeaderCell>
                <TableHeaderCell>Joined</TableHeaderCell>
                <TableHeaderCell>Status</TableHeaderCell>
                <TableHeaderCell>Action</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {owners.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium text-[#111827]">{o.fullName}</TableCell>
                  <TableCell className="text-xs text-[#475569]">{o.email || o.phone}</TableCell>
                  <TableCell>{formatDateShort(o.createdAt)}</TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(o.status)}>{o.status}</Badge>
                  </TableCell>
                  <TableCell>
                    {o.status === 'SUSPENDED' ? (
                      <Button size="sm" onClick={() => restoreMutation.mutate(o.id)}>
                        Restore
                      </Button>
                    ) : (
                      <Button size="sm" variant="danger" onClick={() => suspendMutation.mutate(o.id)}>
                        Suspend
                      </Button>
                    )}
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
