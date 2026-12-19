'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort } from '@/lib/apiClient';
import type { DocumentRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

export default function TenantDocumentsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [docCategory, setDocCategory] = React.useState('TENANT_KYC');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['tenant', 'documents'],
    queryFn: () => apiRequest<{ documents: DocumentRecord[] }>('/documents'),
  });

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!selectedFile) throw new Error('Choose a file');
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('category', docCategory);
      return apiRequest('/documents/upload', { method: 'POST', body: form });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tenant', 'documents'] });
      pushToast('Document stored privately.', 'success');
      setSelectedFile(null);
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Upload failed', 'error'),
  });

  const docs = data?.documents || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Rental Agreements & KYC Documents</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Identity proofs (Aadhaar, PAN) are stored privately and accessible only via short-lived authenticated links.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Upload Identity / Onboarding Document</CardTitle>
          <CardDescription>Files are scoped strictly to your tenancy and Owner.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadMutation.mutate();
            }}
            className="grid items-end gap-4 sm:grid-cols-3"
          >
            <div>
              <Label htmlFor="tdoc-cat">Category</Label>
              <Select id="tdoc-cat" value={docCategory} onChange={(e) => setDocCategory(e.target.value)}>
                <option value="TENANT_KYC">Identity KYC (Aadhaar / PAN)</option>
                <option value="RENTAL_AGREEMENT">Signed Agreement</option>
                <option value="OTHER">Other Attachment</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="tdoc-file">Select Document</Label>
              <Input id="tdoc-file" type="file" onChange={(e) => setSelectedFile(e.target.files?.[0] || null)} />
            </div>
            <Button type="submit" disabled={!selectedFile} loading={uploadMutation.isPending}>
              <Upload className="h-4 w-4" />
              Upload
            </Button>
          </form>
        </CardContent>
      </Card>

      {isLoading ? (
        <Skeleton className="h-48" />
      ) : docs.length === 0 ? (
        <Card className="p-6 text-sm text-[#475569]">No documents shared or uploaded yet.</Card>
      ) : (
        <div className="space-y-3">
          {docs.map((doc) => (
            <Card key={doc.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="font-medium text-[#111827]">{doc.fileName}</p>
                <p className="text-xs text-[#475569]">
                  {doc.documentCategory} · {formatDateShort(doc.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {doc.isSensitive && <Badge variant="danger">SENSITIVE</Badge>}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    try {
                      const res = await apiRequest<{ signedUrl?: string; url?: string }>(`/documents/${doc.id}/download-url`);
                      const href = res.signedUrl || res.url;
                      if (href) window.open(href, '_blank', 'noopener,noreferrer');
                    } catch {
                      pushToast('Unable to open document', 'error');
                    }
                  }}
                >
                  Open Signed URL
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
