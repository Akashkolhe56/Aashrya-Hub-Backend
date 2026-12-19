'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiRequest, ApiClientError, formatInrFromPaise } from '@/lib/apiClient';
import type { SubscriptionPlan } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

export default function AdminPlansPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [editingPlan, setEditingPlan] = React.useState<string | null>(null);
  const [priceRupees, setPriceRupees] = React.useState('');
  const [maxUnits, setMaxUnits] = React.useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'plans'],
    queryFn: () => apiRequest<{ plans: SubscriptionPlan[] }>('/admin/subscription-plans'),
  });

  const updatePlanMutation = useMutation({
    mutationFn: (planId: string) =>
      apiRequest(`/admin/subscription-plans/${planId}`, {
        method: 'PATCH',
        body: {
          monthlyPricePaise: Math.round(Number(priceRupees) * 100),
          maxUnits: Number(maxUnits),
        },
      }),
    onSuccess: () => {
      setEditingPlan(null);
      qc.invalidateQueries({ queryKey: ['admin', 'plans'] });
      pushToast('Subscription plan pricing updated.', 'success');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Update failed', 'error'),
  });

  const sweepExpiryMutation = useMutation({
    mutationFn: () => apiRequest('/admin/subscriptions/sweep-expiry', { method: 'POST', body: {} }),
    onSuccess: () => pushToast('Subscription expiry sweep executed.', 'success'),
  });

  const plans = data?.plans || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Subscription Plans Configuration</h1>
          <p className="mt-1 text-sm text-[#475569]">Configure pricing, unit limits, and visibility without code deploys.</p>
        </div>
        <Button variant="outline" loading={sweepExpiryMutation.isPending} onClick={() => sweepExpiryMutation.mutate()}>
          Run Expiry Sweep
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {plans.map((p) => (
            <Card key={p.id} className="p-6">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-[#111827]">{p.name}</h2>
                  <p className="text-xs text-[#475569]">Code: {p.code}</p>
                </div>
                <Badge variant={p.isVisible ? 'success' : 'neutral'}>{p.isVisible ? 'VISIBLE' : 'HIDDEN'}</Badge>
              </div>
              <p className="mt-4 text-2xl font-semibold tabular-nums text-[#111827]">
                {formatInrFromPaise(p.monthlyPricePaise)} / month
              </p>
              <p className="mt-1 text-xs text-[#475569]">
                Max Units: {p.maxUnits} · Max Properties: {p.maxProperties}
              </p>

              {editingPlan === p.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    updatePlanMutation.mutate(p.id);
                  }}
                  className="mt-4 space-y-3 border-t border-[#E2E8F0] pt-4"
                >
                  <div>
                    <Label htmlFor={`price-${p.id}`}>Monthly Price (₹)</Label>
                    <Input
                      id={`price-${p.id}`}
                      type="number"
                      required
                      value={priceRupees}
                      onChange={(e) => setPriceRupees(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label htmlFor={`units-${p.id}`}>Max Units</Label>
                    <Input
                      id={`units-${p.id}`}
                      type="number"
                      required
                      value={maxUnits}
                      onChange={(e) => setMaxUnits(e.target.value)}
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" type="submit" loading={updatePlanMutation.isPending}>
                      Save
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setEditingPlan(null)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-5 w-full"
                  onClick={() => {
                    setEditingPlan(p.id);
                    setPriceRupees(String(p.monthlyPricePaise / 100));
                    setMaxUnits(String(p.maxUnits));
                  }}
                >
                  Edit Price & Limits
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
