'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface ConversationItem {
  id: string;
  subject: string;
  updatedAt: string;
}

interface MessageItem {
  id: string;
  senderRole: string;
  body: string;
}

export default function TenantMessagesPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [messageText, setMessageText] = React.useState('');

  const { data: convData, isLoading } = useQuery({
    queryKey: ['tenant', 'conversations'],
    queryFn: () => apiRequest<{ conversations: ConversationItem[] }>('/messages/conversations'),
  });

  const activeId = selectedId || convData?.conversations?.[0]?.id || null;

  const { data: threadData } = useQuery({
    queryKey: ['tenant', 'conversation', activeId],
    enabled: Boolean(activeId),
    queryFn: () => apiRequest<{ messages: MessageItem[] }>(`/messages/conversations/${activeId}`),
  });

  const sendMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/messages/conversations/${activeId}/messages`, {
        method: 'POST',
        body: { body: messageText.trim() },
      }),
    onSuccess: () => {
      setMessageText('');
      qc.invalidateQueries({ queryKey: ['tenant', 'conversation', activeId] });
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Unable to send message', 'error'),
  });

  const conversations = convData?.conversations || [];
  const messages = threadData?.messages || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Messages With Owner</h1>
        <p className="mt-1 text-sm text-[#475569]">Direct conversation log tied to your tenancy.</p>
      </div>

      {isLoading ? (
        <Skeleton className="h-72" />
      ) : conversations.length === 0 ? (
        <Card className="p-6 text-sm text-[#475569]">No message threads started yet.</Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <Card className="divide-y divide-[#E2E8F0] lg:col-span-4">
            {conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={`w-full px-4 py-3 text-left ${activeId === c.id ? 'bg-[#F0FDFA]' : 'hover:bg-[#F8FAFC]'}`}
              >
                <p className="font-medium text-[#111827]">{c.subject}</p>
                <p className="text-xs text-[#475569]">{formatDateShort(c.updatedAt)}</p>
              </button>
            ))}
          </Card>

          <Card className="flex flex-col justify-between p-5 lg:col-span-8">
            <div className="max-h-96 space-y-3 overflow-y-auto">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl border px-4 py-2.5 text-sm ${
                    m.senderRole === 'TENANT'
                      ? 'ml-8 border-[#99F6E4] bg-[#F0FDFA]'
                      : 'mr-8 border-[#E2E8F0] bg-[#F8FAFC]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#475569]">{m.senderRole}</p>
                  <p className="mt-0.5 text-[#111827]">{m.body}</p>
                </div>
              ))}
            </div>
            {activeId && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (messageText.trim()) sendMutation.mutate();
                }}
                className="mt-4 flex gap-2 border-t border-[#E2E8F0] pt-4"
              >
                <Label htmlFor="tmsg-body" className="sr-only">
                  Message body
                </Label>
                <Input
                  id="tmsg-body"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  placeholder="Write a message to your Owner…"
                />
                <Button type="submit" loading={sendMutation.isPending}>
                  <Send className="h-4 w-4" />
                  Send
                </Button>
              </form>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
