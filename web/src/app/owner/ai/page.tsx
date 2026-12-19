'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldCheck } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { PromptBar } from '@/components/react-bits/PromptBar';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface AiInteraction {
  id: string;
  queryText: string;
  toolUsed: string;
  responseText: string;
  requiresApproval: boolean;
  approvalStatus: string;
  createdAt: string;
}

export default function OwnerAiAssistantPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [prompt, setPrompt] = React.useState('');
  const [latestAnswer, setLatestAnswer] = React.useState<AiInteraction | null>(null);

  const { data: logsData } = useQuery({
    queryKey: ['owner', 'ai-logs'],
    queryFn: () => apiRequest<{ logs: AiInteraction[] }>('/ai/logs'),
  });

  const queryMutation = useMutation({
    mutationFn: (q: string) =>
      apiRequest<{ interaction: AiInteraction }>('/ai/query', {
        method: 'POST',
        body: { query: q },
      }),
    onSuccess: (res) => {
      setLatestAnswer(res.interaction);
      setPrompt('');
      qc.invalidateQueries({ queryKey: ['owner', 'ai-logs'] });
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'AI query failed', 'error'),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      apiRequest(`/ai/interactions/${id}/review`, {
        method: 'POST',
        body: { decision },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'ai-logs'] });
      pushToast('AI draft review recorded in audit log.', 'success');
    },
  });

  const suggestions = [
    'How much rent did I collect?',
    'Which tenants have pending payments?',
    'Which units or warehouse bays are vacant?',
    'Which leases expire soon?',
    'Summarize property-wise revenue and expenses',
  ];

  const logs = logsData?.logs || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Portfolio AI Assistant</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Powered by permission-scoped backend tools. Queries only your Owner data and never mutates financial records without explicit approval.
        </p>
      </div>

      <PromptBar
        value={prompt}
        onChange={setPrompt}
        onSubmit={(q) => queryMutation.mutate(q)}
        isLoading={queryMutation.isPending}
        suggestions={suggestions}
      />

      {latestAnswer && (
        <Card className="border-[#99F6E4] bg-[#F0FDFA]">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="inline-flex items-center gap-2 text-[#0F766E]">
                <ShieldCheck className="h-4 w-4" />
                Tool Used: {latestAnswer.toolUsed}
              </CardTitle>
              <Badge variant="teal">{latestAnswer.approvalStatus}</Badge>
            </div>
            <CardDescription className="text-[#111827] font-medium">{latestAnswer.queryText}</CardDescription>
          </CardHeader>
          <CardContent className="whitespace-pre-line text-sm leading-relaxed text-[#111827]">
            {latestAnswer.responseText}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>AI Audit & Draft Review History</CardTitle>
          <CardDescription>{logs.length} logged assistant queries.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {logs.length === 0 ? (
            <p className="text-sm text-[#475569]">Ask a portfolio question above to start.</p>
          ) : (
            logs.map((log) => (
              <div key={log.id} className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-[#111827]">{log.queryText}</p>
                  <div className="flex items-center gap-2">
                    <Badge variant={statusBadgeVariant(log.approvalStatus)}>{log.approvalStatus}</Badge>
                    <span className="text-xs text-[#64748B]">{formatDateShort(log.createdAt)}</span>
                  </div>
                </div>
                <p className="mt-2 whitespace-pre-line text-[#475569]">{log.responseText}</p>
                {log.requiresApproval && log.approvalStatus === 'PENDING' && (
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" onClick={() => reviewMutation.mutate({ id: log.id, decision: 'APPROVED' })}>
                      <Check className="h-3.5 w-3.5" />
                      Approve Draft
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => reviewMutation.mutate({ id: log.id, decision: 'REJECTED' })}
                    >
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
