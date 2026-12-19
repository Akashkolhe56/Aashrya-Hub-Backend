'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { pushToast } = useToast();
  const [identifier, setIdentifier] = React.useState('');
  const [otpSent, setOtpSent] = React.useState(false);
  const [demoOtp, setDemoOtp] = React.useState<string | null>(null);
  const [otpCode, setOtpCode] = React.useState('');
  const [newPassword, setNewPassword] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const trimmed = identifier.trim();
      const targetType = trimmed.includes('@') ? 'EMAIL' : 'PHONE';
      const res = await apiRequest<{ message: string; demoOtp?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: { targetType, targetValue: trimmed },
      });
      setOtpSent(true);
      setDemoOtp(res.demoOtp || null);
      pushToast('If an account exists, a reset OTP was sent.', 'success');
    } catch (err) {
      pushToast(err instanceof ApiClientError ? err.message : 'Unable to process request', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const trimmed = identifier.trim();
      const targetType = trimmed.includes('@') ? 'EMAIL' : 'PHONE';
      await apiRequest('/auth/reset-password', {
        method: 'POST',
        body: {
          targetType,
          targetValue: trimmed,
          code: otpCode.trim(),
          newPassword,
        },
      });
      pushToast('Password reset successfully.', 'success');
      router.push('/login');
    } catch (err) {
      pushToast(err instanceof ApiClientError ? err.message : 'Password reset failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Reset your password</CardTitle>
          <CardDescription>Verify your recovery OTP and set a strong new password.</CardDescription>
        </CardHeader>
        <CardContent>
          {!otpSent ? (
            <form onSubmit={requestReset} className="space-y-4">
              <div>
                <Label htmlFor="reset-id" requiredMark>
                  Registered Email or Phone
                </Label>
                <Input
                  id="reset-id"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="owner@example.com"
                />
              </div>
              <Button type="submit" className="w-full" loading={busy} disabled={!identifier.trim()}>
                Send Reset OTP
              </Button>
            </form>
          ) : (
            <form onSubmit={confirmReset} className="space-y-4">
              {demoOtp && (
                <div className="rounded-lg border border-[#99F6E4] bg-[#F0FDFA] p-3 text-xs text-[#0F766E]">
                  Development OTP: <span className="font-semibold">{demoOtp}</span>
                </div>
              )}
              <div>
                <Label htmlFor="reset-otp" requiredMark>
                  OTP Code
                </Label>
                <Input id="reset-otp" value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="6-digit OTP" />
              </div>
              <div>
                <Label htmlFor="new-password" requiredMark>
                  New Password
                </Label>
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 8 chars, 1 uppercase, 1 number"
                />
              </div>
              <Button type="submit" className="w-full" loading={busy}>
                Reset Password
              </Button>
            </form>
          )}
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
