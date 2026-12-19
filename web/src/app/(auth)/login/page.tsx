'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useAuth } from '@/components/providers/AppProviders';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import type { AuthUser } from '@/types/api';

const loginSchema = z.object({
  identifier: z.string().min(3, 'Enter your email address or phone number'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const { refetchUser, user } = useAuth();
  const { pushToast } = useToast();
  const [serverError, setServerError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (user?.role === 'OWNER') router.replace('/owner');
    else if (user?.role === 'TENANT') router.replace('/tenant');
  }, [user, router]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const res = await apiRequest<{ user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: {
          identifier: values.identifier.trim(),
          password: values.password,
          clientType: 'web',
        },
      });
      await refetchUser();
      pushToast('Signed in successfully', 'success');
      if (res.user.role === 'OWNER') {
        router.push('/owner');
      } else if (res.user.role === 'TENANT') {
        router.push('/tenant');
      } else {
        router.push('/admin');
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Unable to sign in right now.';
      setServerError(msg);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <div className="mb-6 flex items-center gap-2.5">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#111827] text-sm font-semibold text-white">
            AH
          </span>
          <span className="text-xl font-semibold tracking-tight text-[#111827]">Aashrya Hub</span>
        </Link>
      </div>

      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-xl">Sign in to your account</CardTitle>
          <CardDescription>Access your Owner portfolio or Tenant rental portal.</CardDescription>
        </CardHeader>
        <CardContent>
          {serverError && (
            <div role="alert" className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-sm text-[#B91C1C]">
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <Label htmlFor="identifier" requiredMark>
                Email or Phone
              </Label>
              <Input
                id="identifier"
                autoComplete="username"
                placeholder="owner@example.com or +919876543210"
                {...register('identifier')}
              />
              {errors.identifier && <p className="mt-1 text-xs text-[#DC2626]">{errors.identifier.message}</p>}
            </div>

            <div>
              <div className="flex items-center justify-between">
                <Label htmlFor="password" requiredMark>
                  Password
                </Label>
                <Link href="/forgot-password" className="text-xs font-medium text-[#0D9488] hover:underline">
                  Forgot password?
                </Link>
              </div>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                {...register('password')}
              />
              {errors.password && <p className="mt-1 text-xs text-[#DC2626]">{errors.password.message}</p>}
            </div>

            <Button type="submit" className="w-full" loading={isSubmitting}>
              Sign In
            </Button>
          </form>

          <div className="mt-6 space-y-2 border-t border-[#E2E8F0] pt-4 text-center text-sm text-[#475569]">
            <p>
              New to Aashrya Hub?{' '}
              <Link href="/register" className="font-medium text-[#0D9488] hover:underline">
                Create an account
              </Link>
            </p>
            <p className="text-xs">
              Unverified OTP?{' '}
              <Link href="/verify-otp" className="font-medium text-[#111827] hover:underline">
                Verify OTP here
              </Link>
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
