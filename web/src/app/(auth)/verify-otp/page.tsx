'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

export default function VerifyOtpPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const [channel, setChannel] = React.useState<'email' | 'phone'>('email');
  const [target, setTarget] = React.useState('');
  const [otpCode, setOtpCode] = React.useState('');
  const [demoOtp, setDemoOtp] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const sendOtp = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{ demoOtp?: string }>('/auth/otp/send', {
        method: 'POST',
        body: {
          targetType: channel === 'email' ? 'EMAIL' : 'PHONE',
          targetValue: target.trim(),
          purpose: 'REGISTER',
        },
      });
      setDemoOtp(res.demoOtp || null);
      pushToast('OTP sent.', 'success');
    } catch (err) {
      pushToast(err instanceof ApiClientError ? err.message : 'Unable to send OTP', 'error');
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/auth/otp/verify', {
        method: 'POST',
        body: {
          targetType: channel === 'email' ? 'EMAIL' : 'PHONE',
          targetValue: target.trim(),
          purpose: 'REGISTER',
          code: otpCode.trim(),
          clientType: 'web',
        },
      });
      pushToast('Account verified! Please sign in.', 'success');
      router.push('/login');
    } catch (err) {
      pushToast(err instanceof ApiClientError ? err.message : 'Verification failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Verify Email or Phone OTP</CardTitle>
          <CardDescription>Request a fresh OTP or complete pending account verification.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={verifyOtp} className="space-y-4">
            <div>
              <Label htmlFor="channel">Channel</Label>
              <Select id="channel" value={channel} onChange={(e) => setChannel(e.target.value as 'email' | 'phone')}>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
              </Select>
            </div>

            <div>
              <Label htmlFor="target" requiredMark>
                {channel === 'email' ? 'Email Address' : 'Phone Number'}
              </Label>
              <div className="flex gap-2">
                <Input
                  id="target"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder={channel === 'email' ? 'user@example.com' : '+919876543210'}
                />
                <Button type="button" variant="outline" onClick={sendOtp} disabled={busy || !target.trim()}>
                  Send
                </Button>
              </div>
            </div>

            {demoOtp && (
              <div className="rounded-lg border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs text-[#0F766E]">
                Demo OTP: <span className="font-semibold">{demoOtp}</span>
              </div>
            )}

            <div>
              <Label htmlFor="otp" requiredMark>
                OTP Code
              </Label>
              <Input id="otp" value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="6-digit code" />
            </div>

            <Button type="submit" className="w-full" loading={busy} disabled={!otpCode.trim()}>
              Verify OTP
            </Button>
          </form>

          <p className="mt-4 text-center text-sm text-[#475569]">
            <Link href="/login" className="font-medium text-[#0D9488] hover:underline">
              Back to Sign In
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
