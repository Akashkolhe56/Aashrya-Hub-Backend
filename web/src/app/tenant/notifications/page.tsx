'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { apiRequest, formatDateShort } from '@/lib/apiClient';
import type { NotificationRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

export default function TenantNotificationsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['tenant', 'notifications'],
    queryFn: () => apiRequest<{ notifications: NotificationRecord[] }>('/notifications'),
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiRequest('/notifications/read-all', { method: 'POST', body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tenant', 'notifications'] });
      pushToast('All notifications marked read.', 'info');
    },
  });

  const notifications = data?.notifications || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Notifications</h1>
          <p className="mt-1 text-sm text-[#475569]">Bill alerts, due reminders, and tenancy updates.</p>
        </div>
        <Button variant="outline" onClick={() => markAllMutation.mutate()}>
          <CheckCheck className="h-4 w-4" />
          Mark All Read
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-56" />
      ) : notifications.length === 0 ? (
        <Card className="p-6 text-sm text-[#475569]">No notifications received yet.</Card>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <Card key={n.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-[#111827]">{n.title}</p>
                  {!n.isRead && <Badge variant="teal">Unread</Badge>}
                </div>
                <p className="mt-1 text-sm text-[#475569]">{n.body}</p>
              </div>
              <span className="shrink-0 text-xs text-[#64748B]">{formatDateShort(n.createdAt)}</span>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
