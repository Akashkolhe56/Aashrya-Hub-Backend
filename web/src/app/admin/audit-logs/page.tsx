'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest, formatDateShort } from '@/lib/apiClient';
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

interface AuditLogRow {
  id: string;
  actorUserId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  createdAt: string;
}

export default function AdminAuditLogsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'audit-logs'],
    queryFn: () => apiRequest<{ logs: AuditLogRow[] }>('/admin/audit-logs'),
  });

  const logs = data?.logs || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Security & Compliance Audit Logs</h1>
        <p className="mt-1 text-sm text-[#475569]">Immutable trail of administrative, financial, and AI actions.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Timestamp</TableHeaderCell>
                <TableHeaderCell>Actor Role</TableHeaderCell>
                <TableHeaderCell>Action</TableHeaderCell>
                <TableHeaderCell>Entity</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logs.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{formatDateShort(l.createdAt)}</TableCell>
                  <TableCell>{l.actorRole || 'SYSTEM'}</TableCell>
                  <TableCell className="font-mono text-xs font-medium">{l.action}</TableCell>
                  <TableCell className="text-xs text-[#475569]">
                    {l.entityType} {l.entityId ? `(${l.entityId})` : ''}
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
