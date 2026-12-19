'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Stepper } from '@/components/react-bits/Stepper';

const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name is required'),
  role: z.enum(['OWNER', 'TENANT']),
  email: z.string().email('Valid email address required').optional().or(z.literal('')),
  phone: z.string().min(8, 'Valid phone number required').optional().or(z.literal('')),
  password: z
    .string()
    .min(8, 'At least 8 characters')
    .regex(/[A-Z]/, 'Include at least 1 uppercase letter')
    .regex(/[0-9]/, 'Include at least 1 number'),
});

type RegisterValues = z.infer<typeof registerSchema>;

function RegisterInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { pushToast } = useToast();
  const initialRole = params.get('role') === 'TENANT' ? 'TENANT' : 'OWNER';

  const [step, setStep] = React.useState(0);
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [registeredTarget, setRegisteredTarget] = React.useState<{
    channel: 'email' | 'phone';
    target: string;
    role: 'OWNER' | 'TENANT';
    demoOtp?: string;
  } | null>(null);
  const [otpCode, setOtpCode] = React.useState('');
  const [verifying, setVerifying] = React.useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: initialRole, fullName: '', email: '', phone: '', password: '' },
  });

  const selectedRole = watch('role');

  const onSubmit = async (values: RegisterValues) => {
    setServerError(null);
    if (!values.email && !values.phone) {
      setServerError('Please provide at least an email address or a phone number.');
      return;
    }

    try {
      const targetType = values.email ? 'EMAIL' : 'PHONE';
      const targetValue = (values.email || values.phone || '').trim();
      const regRes = await apiRequest<{
        userId: string;
        role: 'OWNER' | 'TENANT';
        verification?: { demoOtp?: string };
      }>('/auth/register', {
        method: 'POST',
        body: {
          fullName: values.fullName.trim(),
          role: values.role,
          email: values.email?.trim() || undefined,
          phone: values.phone?.trim() || undefined,
          password: values.password,
          verificationChannel: targetType,
          clientType: 'web',
        },
      });

      setRegisteredTarget({
        channel: targetType === 'EMAIL' ? 'email' : 'phone',
        target: targetValue,
        role: regRes.role || values.role,
        demoOtp: regRes.verification?.demoOtp,
      });
      setStep(1);
      pushToast('Account created. Enter the OTP sent to your contact.', 'success');
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Registration failed.');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!registeredTarget || !otpCode.trim()) return;
    setVerifying(true);
    setServerError(null);
    try {
      await apiRequest('/auth/otp/verify', {
        method: 'POST',
        body: {
          targetType: registeredTarget.channel === 'email' ? 'EMAIL' : 'PHONE',
          targetValue: registeredTarget.target,
          purpose: 'REGISTER',
          code: otpCode.trim(),
          clientType: 'web',
        },
      });
      setStep(2);
      pushToast('Contact verified! Sign in to continue.', 'success');
      setTimeout(() => {
        router.push('/login');
      }, 1000);
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Invalid or expired OTP.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-10">
      <div className="mb-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#111827] text-sm font-semibold text-white">
            AH
          </span>
          <span className="text-xl font-semibold tracking-tight text-[#111827]">Aashrya Hub</span>
        </Link>
      </div>

      <Stepper
        className="mb-6"
        activeIndex={step}
        steps={[
          { id: 'account', title: 'Account Details' },
          { id: 'otp', title: 'OTP Verification' },
          { id: 'done', title: 'Ready to Sign In' },
        ]}
      />

      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle className="text-xl">
            {step === 0 ? 'Create your Aashrya Hub account' : step === 1 ? 'Verify your OTP' : 'Account verified'}
          </CardTitle>
          <CardDescription>
            {step === 0
              ? 'Public registration is available for Property Owners and Tenants.'
              : step === 1
                ? `Enter the 6-digit OTP sent to ${registeredTarget?.target}.`
                : 'Redirecting you to sign in…'}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {serverError && (
            <div role="alert" className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-sm text-[#B91C1C]">
              {serverError}
            </div>
          )}

          {step === 0 && (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div>
                <Label>Account Role</Label>
                <div className="grid grid-cols-2 gap-3">
                  {(['OWNER', 'TENANT'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setValue('role', r)}
                      className={`min-h-[44px] rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
                        selectedRole === r
                          ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                          : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#111827]'
                      }`}
                    >
                      {r === 'OWNER' ? 'Property Owner' : 'Tenant'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label htmlFor="fullName" requiredMark>
                  Full Name
                </Label>
                <Input id="fullName" placeholder="Aarav Sharma" {...register('fullName')} />
                {errors.fullName && <p className="mt-1 text-xs text-[#DC2626]">{errors.fullName.message}</p>}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="email">Email Address</Label>
                  <Input id="email" type="email" placeholder="name@company.in" {...register('email')} />
                  {errors.email && <p className="mt-1 text-xs text-[#DC2626]">{errors.email.message}</p>}
                </div>

                <div>
                  <Label htmlFor="phone">Phone Number</Label>
                  <Input id="phone" placeholder="+919876543210" {...register('phone')} />
                  {errors.phone && <p className="mt-1 text-xs text-[#DC2626]">{errors.phone.message}</p>}
                </div>
              </div>

              <div>
                <Label htmlFor="password" requiredMark>
                  Create Password
                </Label>
                <Input id="password" type="password" placeholder="Min 8 chars, 1 uppercase, 1 number" {...register('password')} />
                {errors.password && <p className="mt-1 text-xs text-[#DC2626]">{errors.password.message}</p>}
              </div>

              <Button type="submit" className="w-full" loading={isSubmitting}>
                Continue to Verification
              </Button>
            </form>
          )}

          {step === 1 && registeredTarget && (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              {registeredTarget.demoOtp && (
                <div className="rounded-lg border border-[#99F6E4] bg-[#F0FDFA] p-3 text-sm text-[#0F766E]">
                  Development OTP Demo Code: <span className="font-semibold tabular-nums">{registeredTarget.demoOtp}</span>
                </div>
              )}
              <div>
                <Label htmlFor="otpCode" requiredMark>
                  Verification OTP
                </Label>
                <Input
                  id="otpCode"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit OTP"
                />
              </div>
              <Button type="submit" className="w-full" loading={verifying}>
                Verify & Activate Account
              </Button>
            </form>
          )}

          {step === 2 && (
            <div className="py-4 text-center">
              <p className="text-sm text-[#15803D] font-medium">Verification complete. Taking you to sign in…</p>
              <Link href="/login" className="mt-4 inline-block text-sm font-medium text-[#0D9488] underline">
                Go to Sign In now
              </Link>
            </div>
          )}

          <p className="mt-6 border-t border-[#E2E8F0] pt-4 text-center text-sm text-[#475569]">
            Already registered?{' '}
            <Link href="/login" className="font-medium text-[#0D9488] hover:underline">
              Sign in
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-[#F8FAFC]" />}>
      <RegisterInner />
    </React.Suspense>
  );
}
