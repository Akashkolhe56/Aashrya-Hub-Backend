'use client';

import { useQuery } from '@tanstack/react-query';
import { apiRequest, formatDateShort } from '@/lib/apiClient';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import {
  TableContainer,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableHeaderCell,
  TableCell,
} from '@/components/ui/table';
import { Skeleton } from '@/components/ui/skeleton';

interface WebhookEventRow {
  id: string;
  provider: string;
  eventType: string;
  processingStatus: string;
  signatureVerified: boolean;
  receivedAt: string;
}

export default function AdminWebhooksPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin', 'webhooks'],
    queryFn: () => apiRequest<{ events: WebhookEventRow[] }>('/admin/webhooks/events'),
  });

  const events = data?.events || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Payment Gateway Webhook Monitor</h1>
        <p className="mt-1 text-sm text-[#475569]">Inspect signed webhook events, signature validity, and idempotency status.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Received</TableHeaderCell>
                <TableHeaderCell>Provider</TableHeaderCell>
                <TableHeaderCell>Event Type</TableHeaderCell>
                <TableHeaderCell>Signature</TableHeaderCell>
                <TableHeaderCell>Processing</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {events.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{formatDateShort(e.receivedAt)}</TableCell>
                  <TableCell className="font-medium">{e.provider}</TableCell>
                  <TableCell className="font-mono text-xs">{e.eventType}</TableCell>
                  <TableCell>
                    <Badge variant={e.signatureVerified ? 'success' : 'danger'}>
                      {e.signatureVerified ? 'VERIFIED' : 'INVALID'}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={statusBadgeVariant(e.processingStatus)}>{e.processingStatus}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </div>
  );
}
