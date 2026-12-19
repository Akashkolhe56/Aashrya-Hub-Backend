'use client';

import * as React from 'react';
import { useMutation } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useAuth } from '@/components/providers/AppProviders';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function TenantProfilePage() {
  const { user, refetchUser } = useAuth();
  const { pushToast } = useToast();

  const [fullName, setFullName] = React.useState(user?.fullName || '');
  const [ticketSubject, setTicketSubject] = React.useState('');
  const [ticketDesc, setTicketDesc] = React.useState('');

  React.useEffect(() => {
    if (user?.fullName) setFullName(user.fullName);
  }, [user]);

  const profileMutation = useMutation({
    mutationFn: () => apiRequest('/auth/me/profile', { method: 'PATCH', body: { fullName: fullName.trim() } }),
    onSuccess: async () => {
      await refetchUser();
      pushToast('Profile updated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Update failed', 'error'),
  });

  const ticketMutation = useMutation({
    mutationFn: () =>
      apiRequest('/support/tickets', {
        method: 'POST',
        body: {
          subject: ticketSubject.trim(),
          category: 'TENANT_PORTAL',
          priority: 'MEDIUM',
          description: ticketDesc.trim(),
        },
      }),
    onSuccess: () => {
      pushToast('Support request sent.', 'success');
      setTicketSubject('');
      setTicketDesc('');
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Profile & Support</h1>
        <p className="mt-1 text-sm text-[#475569]">Update permitted personal profile details or contact platform support.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Personal Details</CardTitle>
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
                <Label htmlFor="t-name" requiredMark>
                  Full Name
                </Label>
                <Input id="t-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <Button type="submit" loading={profileMutation.isPending}>
                Save Changes
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Raise Support Ticket</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ticketMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <Label htmlFor="tsup-sub" requiredMark>
                  Subject
                </Label>
                <Input id="tsup-sub" required value={ticketSubject} onChange={(e) => setTicketSubject(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="tsup-desc" requiredMark>
                  Details
                </Label>
                <Textarea id="tsup-desc" required value={ticketDesc} onChange={(e) => setTicketDesc(e.target.value)} />
              </div>
              <Button type="submit" loading={ticketMutation.isPending}>
                Submit Support Ticket
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
