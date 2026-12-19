'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import type { SupportTicket } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Select } from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export default function AdminSupportPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'support-tickets'],
    queryFn: () => apiRequest<{ tickets: SupportTicket[] }>('/admin/support/tickets'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiRequest(`/admin/support/tickets/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'support-tickets'] });
      pushToast('Support ticket status updated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Update failed', 'error'),
  });

  const tickets = data?.tickets || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Platform Support Queue</h1>
        <p className="mt-1 text-sm text-[#475569]">Manage escalations from Owners and Tenants.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : tickets.length === 0 ? (
        <Card className="p-6 text-sm text-[#475569]">No support tickets in the queue.</Card>
      ) : (
        <div className="space-y-3">
          {tickets.map((t) => (
            <Card key={t.id} className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-[#111827]">{t.subject}</p>
                  <Badge variant={statusBadgeVariant(t.status)}>{t.status}</Badge>
                </div>
                <p className="mt-1 text-sm text-[#475569]">{t.description}</p>
                <p className="mt-1.5 text-xs text-[#64748B]">
                  {t.category} · Priority {t.priority} · {formatDateShort(t.createdAt)}
                </p>
              </div>
              <div className="w-44">
                <Select
                  aria-label={`Ticket status for ${t.subject}`}
                  value={t.status}
                  onChange={(e) => updateMutation.mutate({ id: t.id, status: e.target.value })}
                >
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </Select>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
