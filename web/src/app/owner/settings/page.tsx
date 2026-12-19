'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import { useAuth } from '@/components/providers/AppProviders';
import { useToast } from '@/components/ui/toast';
import type { SessionRecord, SupportTicket } from '@/types/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function OwnerSettingsPage() {
  const { user, refetchUser } = useAuth();
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [fullName, setFullName] = React.useState(user?.fullName || '');
  const [ticketSubject, setTicketSubject] = React.useState('');
  const [ticketDesc, setTicketDesc] = React.useState('');

  React.useEffect(() => {
    if (user?.fullName) setFullName(user.fullName);
  }, [user]);

  const { data: sessionsData } = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiRequest<{ sessions: SessionRecord[] }>('/auth/sessions'),
  });

  const { data: ticketsData } = useQuery({
    queryKey: ['owner', 'support-tickets'],
    queryFn: () => apiRequest<{ tickets: SupportTicket[] }>('/support/tickets'),
  });

  const profileMutation = useMutation({
    mutationFn: () => apiRequest('/auth/me/profile', { method: 'PATCH', body: { fullName: fullName.trim() } }),
    onSuccess: async () => {
      await refetchUser();
      pushToast('Profile updated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Update failed', 'error'),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => apiRequest(`/auth/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['auth', 'sessions'] });
      pushToast('Session revoked.', 'info');
    },
  });

  const createTicketMutation = useMutation({
    mutationFn: () =>
      apiRequest('/support/tickets', {
        method: 'POST',
        body: {
          subject: ticketSubject.trim(),
          category: 'GENERAL',
          priority: 'MEDIUM',
          description: ticketDesc.trim(),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'support-tickets'] });
      pushToast('Support ticket submitted.', 'success');
      setTicketSubject('');
      setTicketDesc('');
    },
  });

  const sessions = sessionsData?.sessions || [];
  const tickets = ticketsData?.tickets || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Account Settings, Sessions & Support</h1>
        <p className="mt-1 text-sm text-[#475569]">Manage your Owner profile, revoke active devices, or raise support tickets.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Owner Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                profileMutation.mutate();
              }}
              className="space-y-4"
            >
              <div>
                <Label htmlFor="prof-name" requiredMark>
                  Full Name
                </Label>
                <Input id="prof-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <Button type="submit" loading={profileMutation.isPending}>
                Save Profile
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Submit Support Request</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createTicketMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <Label htmlFor="sup-sub" requiredMark>
                  Subject
                </Label>
                <Input
                  id="sup-sub"
                  required
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  placeholder="Gateway KYC / Billing question"
                />
              </div>
              <div>
                <Label htmlFor="sup-desc" requiredMark>
                  Description
                </Label>
                <Textarea
                  id="sup-desc"
                  required
                  value={ticketDesc}
                  onChange={(e) => setTicketDesc(e.target.value)}
                />
              </div>
              <Button type="submit" loading={createTicketMutation.isPending}>
                Submit Ticket
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Active Sessions ({sessions.length})</CardTitle>
          <CardDescription>Revoke unknown or older devices immediately.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {sessions.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] p-3 text-sm">
              <div>
                <p className="font-medium text-[#111827]">
                  {s.clientType.toUpperCase()} {s.isCurrent ? '(Current)' : ''}
                </p>
                <p className="text-xs text-[#475569]">
                  {s.userAgent || 'Browser / Client'} · Created {formatDateShort(s.createdAt)}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => revokeSessionMutation.mutate(s.id)}>
                Revoke
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {tickets.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>My Support Tickets</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {tickets.map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-lg border border-[#E2E8F0] p-3 text-sm">
                <div>
                  <p className="font-medium text-[#111827]">{t.subject}</p>
                  <p className="text-xs text-[#475569]">{formatDateShort(t.createdAt)}</p>
                </div>
                <Badge variant={statusBadgeVariant(t.status)}>{t.status}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
