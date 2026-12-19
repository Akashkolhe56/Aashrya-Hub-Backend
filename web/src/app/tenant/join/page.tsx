'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError, formatInrFromPaise } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface PreviewInvitation {
  invitationCode: string;
  property: {
    name: string;
    category: string;
    addressLine1: string;
    city: string;
  };
  unit: {
    unitNumber: string;
    monthlyRentPaise: number;
    securityDepositPaise: number;
  };
}

export default function TenantJoinInvitationPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [code, setCode] = React.useState('');
  const [preview, setPreview] = React.useState<PreviewInvitation | null>(null);
  const [joiningDate, setJoiningDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [occupantsCount, setOccupantsCount] = React.useState('1');

  const lookupMutation = useMutation({
    mutationFn: (invCode: string) => apiRequest<PreviewInvitation>(`/invitations/preview/${encodeURIComponent(invCode.trim())}`),
    onSuccess: (res) => {
      setPreview(res);
      pushToast('Invitation verified. Review unit terms below.', 'success');
    },
    onError: (err) => {
      setPreview(null);
      pushToast(err instanceof ApiClientError ? err.message : 'Invitation code not found', 'error');
    },
  });

  const joinMutation = useMutation({
    mutationFn: () =>
      apiRequest('/invitations/join', {
        method: 'POST',
        body: {
          invitationCode: code.trim(),
          joiningDate,
          occupantsCount: Number(occupantsCount || 1),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tenant', 'my-tenancies'] });
      pushToast('Joining request sent to Owner for approval!', 'success');
      router.push('/tenant');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Unable to submit join request', 'error'),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Join Property With Invitation ID</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Enter the unique Invitation ID shared by your Property Owner to preview room/unit details and request activation.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Step 1: Verify Invitation ID</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lookupMutation.mutate(code);
            }}
            className="flex gap-3"
          >
            <div className="flex-1">
              <Label htmlFor="inv-code" className="sr-only">
                Invitation ID
              </Label>
              <Input
                id="inv-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Enter invitation code (e.g. INV-XXXXXXXX)"
              />
            </div>
            <Button type="submit" loading={lookupMutation.isPending}>
              Preview Unit
            </Button>
          </form>
        </CardContent>
      </Card>

      {preview && (
        <Card className="border-[#99F6E4]">
          <CardHeader>
            <CardTitle>{preview.property.name}</CardTitle>
            <CardDescription>
              {preview.property.category} · {preview.property.addressLine1}, {preview.property.city}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 rounded-xl bg-[#F8FAFC] p-4 sm:grid-cols-3 text-sm">
              <div>
                <p className="text-xs text-[#475569]">Unit</p>
                <p className="font-semibold text-[#111827]">{preview.unit.unitNumber}</p>
              </div>
              <div>
                <p className="text-xs text-[#475569]">Monthly Rent</p>
                <p className="font-semibold text-[#111827]">{formatInrFromPaise(preview.unit.monthlyRentPaise)}</p>
              </div>
              <div>
                <p className="text-xs text-[#475569]">Security Deposit</p>
                <p className="font-semibold text-[#111827]">{formatInrFromPaise(preview.unit.securityDepositPaise)}</p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                joinMutation.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="j-date" requiredMark>
                    Joining Date
                  </Label>
                  <Input id="j-date" type="date" required value={joiningDate} onChange={(e) => setJoiningDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="j-occ">Number of Occupants</Label>
                  <Input id="j-occ" type="number" min="1" value={occupantsCount} onChange={(e) => setOccupantsCount(e.target.value)} />
                </div>
              </div>
              <Button type="submit" className="w-full" loading={joinMutation.isPending}>
                Submit Joining Request to Owner
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
