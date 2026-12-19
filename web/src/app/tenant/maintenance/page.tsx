'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import type { MaintenanceRecord, TenancyRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

export default function TenantMaintenancePage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [modalOpen, setModalOpen] = React.useState(false);

  const [title, setTitle] = React.useState('');
  const [category, setCategory] = React.useState('PLUMBING');
  const [priority, setPriority] = React.useState('MEDIUM');
  const [description, setDescription] = React.useState('');

  const { data: reqData, isLoading } = useQuery({
    queryKey: ['tenant', 'maintenance'],
    queryFn: () => apiRequest<{ requests: MaintenanceRecord[] }>('/maintenance'),
  });

  const { data: tenanciesData } = useQuery({
    queryKey: ['tenant', 'my-tenancies'],
    queryFn: () => apiRequest<{ tenancies: TenancyRecord[] }>('/tenancies/my'),
  });

  const activeTenancy = (tenanciesData?.tenancies || []).find((t) => t.status === 'ACTIVE');

  const createMutation = useMutation({
    mutationFn: () => {
      if (!activeTenancy) throw new Error('Active tenancy required');
      return apiRequest('/maintenance', {
        method: 'POST',
        body: {
          propertyId: activeTenancy.propertyId,
          unitId: activeTenancy.unitId,
          tenancyId: activeTenancy.id,
          title: title.trim(),
          category,
          priority,
          description: description.trim(),
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tenant', 'maintenance'] });
      pushToast('Maintenance request submitted.', 'success');
      setModalOpen(false);
      setTitle('');
      setDescription('');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Unable to submit request', 'error'),
  });

  const requests = reqData?.requests || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Maintenance Requests</h1>
          <p className="mt-1 text-sm text-[#475569]">Raise repair issues and track resolution updates from your Owner.</p>
        </div>
        <Button disabled={!activeTenancy} onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          New Request
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-56" />
      ) : requests.length === 0 ? (
        <EmptyState
          title="No maintenance requests"
          description="Submit a request whenever something in your room, shop, or warehouse needs attention."
        />
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <Card key={r.id} className="flex flex-wrap items-start justify-between gap-4 p-5">
              <div>
                <div className="flex items-center gap-2">
                  <p className="font-semibold text-[#111827]">{r.title}</p>
                  <Badge variant={statusBadgeVariant(r.status)}>{r.status}</Badge>
                </div>
                <p className="mt-1 text-sm text-[#475569]">{r.description}</p>
                <p className="mt-2 text-xs text-[#64748B]">
                  {r.category} · Priority {r.priority} · {formatDateShort(r.createdAt)}
                </p>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={modalOpen} onClose={() => setModalOpen(false)} title="Submit Maintenance Request">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="m-title" requiredMark>
              Issue Summary
            </Label>
            <Input
              id="m-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Leaking bathroom tap / Shutter lock jammed"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="m-cat">Category</Label>
              <Select id="m-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="PLUMBING">Plumbing</option>
                <option value="ELECTRICAL">Electrical</option>
                <option value="STRUCTURAL">Structural / Shutter</option>
                <option value="CLEANING">Cleaning</option>
                <option value="OTHER">Other</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="m-prio">Priority</Label>
              <Select id="m-prio" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="m-desc" requiredMark>
              Detailed Description
            </Label>
            <Textarea
              id="m-desc"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Submit Request
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
