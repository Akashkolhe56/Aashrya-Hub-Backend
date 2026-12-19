'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, Upload, Trash2 } from 'lucide-react';
import { apiRequest, ApiClientError, downloadProtectedFile, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { DepositRecord, DocumentRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge, statusBadgeVariant } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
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

export default function OwnerDepositsAndDocumentsPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();

  const [docCategory, setDocCategory] = React.useState('RENTAL_AGREEMENT');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);

  const { data: depositsData, isLoading: depLoading } = useQuery({
    queryKey: ['owner', 'deposits'],
    queryFn: () => apiRequest<{ deposits: DepositRecord[] }>('/deposits'),
  });

  const { data: docsData, isLoading: docLoading } = useQuery({
    queryKey: ['owner', 'documents'],
    queryFn: () => apiRequest<{ documents: DocumentRecord[] }>('/documents'),
  });

  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!selectedFile) throw new Error('Choose a file first');
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('category', docCategory);
      return apiRequest('/documents/upload', { method: 'POST', body: form });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'documents'] });
      pushToast('Document uploaded securely to private storage.', 'success');
      setSelectedFile(null);
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Upload failed', 'error'),
  });

  const deleteDocMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'documents'] });
      pushToast('Document removed.', 'info');
    },
  });

  const deposits = depositsData?.deposits || [];
  const documents = docsData?.documents || [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold text-[#111827]">Security Deposits & Private Documents</h1>
        <p className="mt-1 text-sm text-[#475569]">
          Security deposits are tracked strictly as liability accounts separate from rent income. Documents use private short-lived URLs.
        </p>
      </div>

      {/* Deposits */}
      <Card>
        <CardHeader>
          <CardTitle>Security Deposit Liability Accounts</CardTitle>
          <CardDescription>{deposits.length} deposit account(s)</CardDescription>
        </CardHeader>
        <CardContent>
          {depLoading ? (
            <Skeleton className="h-44" />
          ) : deposits.length === 0 ? (
            <p className="text-sm text-[#475569]">No security deposit records yet.</p>
          ) : (
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Tenant / Unit</TableHeaderCell>
                    <TableHeaderCell>Expected</TableHeaderCell>
                    <TableHeaderCell>Held Balance</TableHeaderCell>
                    <TableHeaderCell>Deducted / Refunded</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    <TableHeaderCell>Statement</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {deposits.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <p className="font-medium text-[#111827]">{d.tenantName || d.tenantId}</p>
                        <p className="text-xs text-[#475569]">
                          {d.propertyName} {d.unitNumber ? `· ${d.unitNumber}` : ''}
                        </p>
                      </TableCell>
                      <TableCell className="tabular-nums">{formatInrFromPaise(d.expectedAmountPaise)}</TableCell>
                      <TableCell className="tabular-nums font-semibold">{formatInrFromPaise(d.heldAmountPaise)}</TableCell>
                      <TableCell className="tabular-nums text-xs">
                        Deducted: {formatInrFromPaise(d.deductedAmountPaise)} · Refunded:{' '}
                        {formatInrFromPaise(d.refundedAmountPaise)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={statusBadgeVariant(d.status)}>{d.status}</Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            downloadProtectedFile(`/deposits/${d.id}/statement/pdf`, `deposit-${d.id}.pdf`).catch(() =>
                              pushToast('Statement download failed', 'error'),
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {/* Documents */}
      <Card>
        <CardHeader>
          <CardTitle>Private Document Vault</CardTitle>
          <CardDescription>Upload rental agreements, property papers, KYC, or invoices with authenticated access logs.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadMutation.mutate();
            }}
            className="grid items-end gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:grid-cols-3"
          >
            <div>
              <Label htmlFor="doc-cat">Document Category</Label>
              <Select id="doc-cat" value={docCategory} onChange={(e) => setDocCategory(e.target.value)}>
                <option value="RENTAL_AGREEMENT">Rental Agreement</option>
                <option value="PROPERTY_DOCUMENT">Property Document</option>
                <option value="TENANT_KYC">Tenant KYC (Sensitive)</option>
                <option value="MAINTENANCE_INVOICE">Maintenance Invoice</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="doc-file">File (PDF, PNG, JPG)</Label>
              <Input
                id="doc-file"
                type="file"
                onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              />
            </div>
            <Button type="submit" disabled={!selectedFile} loading={uploadMutation.isPending}>
              <Upload className="h-4 w-4" />
              Upload Securely
            </Button>
          </form>

          {docLoading ? (
            <Skeleton className="h-40" />
          ) : documents.length === 0 ? (
            <p className="text-sm text-[#475569]">No documents uploaded yet.</p>
          ) : (
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>File Name</TableHeaderCell>
                    <TableHeaderCell>Category</TableHeaderCell>
                    <TableHeaderCell>Sensitivity</TableHeaderCell>
                    <TableHeaderCell>Uploaded</TableHeaderCell>
                    <TableHeaderCell>Actions</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {documents.map((doc) => (
                    <TableRow key={doc.id}>
                      <TableCell className="font-medium">{doc.fileName}</TableCell>
                      <TableCell>{doc.documentCategory}</TableCell>
                      <TableCell>
                        <Badge variant={doc.isSensitive ? 'danger' : 'neutral'}>
                          {doc.isSensitive ? 'SENSITIVE' : 'PRIVATE'}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatDateShort(doc.createdAt)}</TableCell>
                      <TableCell>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              try {
                                const res = await apiRequest<{ signedUrl?: string; url?: string }>(`/documents/${doc.id}/download-url`);
                                const href = res.signedUrl || res.url;
                                if (href) window.open(href, '_blank', 'noopener,noreferrer');
                              } catch {
                                pushToast('Unable to get signed URL', 'error');
                              }
                            }}
                          >
                            Signed URL
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${doc.fileName}`}
                            onClick={() => deleteDocMutation.mutate(doc.id)}
                          >
                            <Trash2 className="h-4 w-4 text-[#DC2626]" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
