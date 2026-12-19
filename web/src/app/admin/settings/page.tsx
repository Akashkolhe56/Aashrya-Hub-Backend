'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface PlatformSetting {
  key: string;
  valueJson: string;
  updatedAt: string;
}

export default function AdminSettingsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [settingKey, setSettingKey] = React.useState('platform_announcement');
  const [settingValue, setSettingValue] = React.useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: () => apiRequest<{ settings: PlatformSetting[] }>('/admin/settings'),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/admin/settings/${encodeURIComponent(settingKey.trim())}`, {
        method: 'PUT',
        body: { value: settingValue },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      pushToast('Platform setting saved.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Save failed', 'error'),
  });

  const settings = data?.settings || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Platform Settings & Announcements</h1>
        <p className="mt-1 text-sm text-[#475569]">Manage configurable runtime rules, grace days, and platform banners.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Update Setting</CardTitle>
          <CardDescription>Changes take effect immediately across API consumers.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
            className="grid items-end gap-4 sm:grid-cols-3"
          >
            <div>
              <Label htmlFor="set-key" requiredMark>
                Setting Key
              </Label>
              <Input id="set-key" required value={settingKey} onChange={(e) => setSettingKey(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="set-val" requiredMark>
                Value (String / JSON)
              </Label>
              <Input
                id="set-val"
                required
                value={settingValue}
                onChange={(e) => setSettingValue(e.target.value)}
                placeholder="Scheduled maintenance Sunday 2 AM IST"
              />
            </div>
            <Button type="submit" loading={saveMutation.isPending}>
              Save Setting
            </Button>
          </form>
        </CardContent>
      </Card>

      {isLoading ? (
        <Skeleton className="h-44" />
      ) : (
        <div className="space-y-2.5">
          {settings.map((s) => (
            <Card key={s.key} className="p-4 text-sm">
              <p className="font-mono text-xs font-semibold text-[#0D9488]">{s.key}</p>
              <p className="mt-1 text-[#111827]">{s.valueJson}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
