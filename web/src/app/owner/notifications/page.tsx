'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BellRing, CheckCheck } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import type { NotificationRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

interface NotificationPrefs {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  pushEnabled: boolean;
}

export default function OwnerNotificationsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const { data: notifData, isLoading } = useQuery({
    queryKey: ['owner', 'notifications'],
    queryFn: () => apiRequest<{ notifications: NotificationRecord[] }>('/notifications'),
  });

  const { data: prefsData } = useQuery({
    queryKey: ['owner', 'notification-prefs'],
    queryFn: () => apiRequest<{ preferences: NotificationPrefs }>('/notifications/preferences'),
  });

  const markAllMutation = useMutation({
    mutationFn: () => apiRequest('/notifications/read-all', { method: 'POST', body: {} }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'notifications'] });
      pushToast('All notifications marked read.', 'info');
    },
  });

  const runRemindersMutation = useMutation({
    mutationFn: () => apiRequest<{ sentCount: number }>('/notifications/reminders/run', { method: 'POST', body: {} }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['owner', 'notifications'] });
      pushToast(`Reminder check completed (${res.sentCount ?? 0} dispatched).`, 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Unable to trigger reminders', 'error'),
  });

  const togglePrefMutation = useMutation({
    mutationFn: (next: Partial<NotificationPrefs>) =>
      apiRequest('/notifications/preferences', { method: 'PUT', body: next }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'notification-prefs'] });
      pushToast('Channel preference updated.', 'success');
    },
  });

  const notifications = notifData?.notifications || [];
  const prefs = prefsData?.preferences;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Rent Reminders & Notifications</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Automated due-date reminders stop automatically on full payment and never fake delivery status.
          </p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" onClick={() => markAllMutation.mutate()}>
            <CheckCheck className="h-4 w-4" />
            Mark All Read
          </Button>
          <Button loading={runRemindersMutation.isPending} onClick={() => runRemindersMutation.mutate()}>
            <BellRing className="h-4 w-4" />
            Run Reminder Sweep Now
          </Button>
        </div>
      </div>

      {prefs && (
        <Card>
          <CardHeader>
            <CardTitle>Notification Delivery Channels</CardTitle>
            <CardDescription>Toggle active channels configured on your backend integration adapters.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-6">
            {(['inAppEnabled', 'emailEnabled', 'whatsappEnabled', 'pushEnabled'] as const).map((key) => (
              <label key={key} className="flex items-center gap-2 text-sm font-medium text-[#111827]">
                <input
                  type="checkbox"
                  checked={Boolean(prefs[key])}
                  onChange={(e) => togglePrefMutation.mutate({ [key]: e.target.checked })}
                  className="h-4 w-4 accent-[#0D9488]"
                />
                {key.replace('Enabled', '').toUpperCase()}
              </label>
            ))}
          </CardContent>
        </Card>
      )}

      {isLoading ? (
        <Skeleton className="h-56" />
      ) : notifications.length === 0 ? (
        <Card className="p-6 text-sm text-[#475569]">No notifications yet.</Card>
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <Card key={n.id} className="flex items-start justify-between gap-4 p-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-[#111827]">{n.title}</p>
                  {!n.isRead && <Badge variant="teal">New</Badge>}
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
