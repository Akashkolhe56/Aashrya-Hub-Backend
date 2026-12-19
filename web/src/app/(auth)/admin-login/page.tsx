'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useAuth } from '@/components/providers/AppProviders';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

export default function AdminLoginPage() {
  const router = useRouter();
  const { refetchUser, user } = useAuth();
  const { pushToast } = useToast();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (user?.role === 'SUPER_ADMIN') {
      router.replace('/admin');
    }
  }, [user, router]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/admin/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password, clientType: 'web' },
      });
      await refetchUser();
      pushToast('Super Admin session authenticated.', 'success');
      router.push('/admin');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Admin authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <Card className="w-full max-w-md border-[#CBD5E1]">
        <CardHeader>
          <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#111827] text-white">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <CardTitle className="text-xl">Private Super Admin Portal</CardTitle>
          <CardDescription>Restricted platform operations access. All sign-ins and actions are audited.</CardDescription>
        </CardHeader>
        <CardContent>
          {error && (
            <div role="alert" className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-sm text-[#B91C1C]">
              {error}
            </div>
          )}

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <div>
              <Label htmlFor="admin-email" requiredMark>
                Admin Email
              </Label>
              <Input
                id="admin-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@aashryahub.in"
              />
            </div>

            <div>
              <Label htmlFor="admin-password" requiredMark>
                Admin Password
              </Label>
              <Input
                id="admin-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter Super Admin password"
              />
            </div>

            <Button type="submit" variant="secondary" className="w-full" loading={busy}>
              Sign In as Super Admin
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-[#475569]">
            Not an administrator?{' '}
            <Link href="/login" className="font-medium text-[#0D9488] hover:underline">
              Return to Owner / Tenant login
            </Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
