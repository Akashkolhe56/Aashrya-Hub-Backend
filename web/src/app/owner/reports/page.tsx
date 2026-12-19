'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Download } from 'lucide-react';
import { apiRequest, downloadProtectedFile, formatInrFromPaise } from '@/lib/apiClient';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';

interface PropertyRevenueRow {
  propertyId: string;
  propertyName: string;
  category: string;
  billedPaise: number;
  collectedPaise: number;
  outstandingPaise: number;
}

export default function OwnerReportsPage() {
  const { pushToast } = useToast();
  const [reportType, setReportType] = React.useState('rent_collection');

  const { data: revData, isLoading: revLoading } = useQuery({
    queryKey: ['owner', 'reports', 'property-revenue'],
    queryFn: () => apiRequest<{ rows: PropertyRevenueRow[] }>('/reports/property-revenue'),
  });

  const { data: occData } = useQuery({
    queryKey: ['owner', 'reports', 'occupancy'],
    queryFn: () => apiRequest<{ totalUnits: number; occupiedUnits: number; occupancyRatePercent: number }>('/reports/occupancy'),
  });

  const { data: depData } = useQuery({
    queryKey: ['owner', 'reports', 'deposit-liabilities'],
    queryFn: () => apiRequest<{ totalHeldPaise: number; totalExpectedPaise: number; accountsCount: number }>('/reports/deposit-liabilities'),
  });

  const rows = revData?.rows || [];
  const chartData = rows.map((r) => ({
    property: r.propertyName,
    collected: Math.round((r.collectedPaise || 0) / 100),
    outstanding: Math.round((r.outstandingPaise || 0) / 100),
  }));

  const exportFile = (format: 'pdf' | 'csv') => {
    downloadProtectedFile(`/reports/export?reportType=${reportType}&format=${format}`, `${reportType}.${format}`).catch(
      () => pushToast(`Unable to export ${format.toUpperCase()} report`, 'error'),
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Financial Reports</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Live database reports with PDF and CSV exports. Security deposits remain separate liabilities.
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="rep-type">Export Report Type</Label>
            <Select id="rep-type" value={reportType} onChange={(e) => setReportType(e.target.value)}>
              <option value="rent_collection">Rent Collection</option>
              <option value="property_revenue">Property Revenue</option>
              <option value="outstanding">Outstanding Rent</option>
              <option value="expenses">Expenses</option>
              <option value="deposit_liabilities">Deposit Liabilities</option>
            </Select>
          </div>
          <Button variant="outline" onClick={() => exportFile('csv')}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
          <Button onClick={() => exportFile('pdf')}>
            <Download className="h-4 w-4" />
            Export PDF
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Portfolio Occupancy Rate</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#111827]">
            {occData ? `${occData.occupancyRatePercent ?? 0}%` : '—'}
          </p>
          <p className="mt-1 text-xs text-[#475569]">
            {occData ? `${occData.occupiedUnits} of ${occData.totalUnits} units occupied` : ''}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Security Deposit Liabilities Held</p>
          <p className="mt-1.5 text-2xl font-semibold tabular-nums text-[#111827]">
            {formatInrFromPaise(depData?.totalHeldPaise)}
          </p>
          <p className="mt-1 text-xs text-[#475569]">Excluded from rental revenue</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium text-[#475569]">Reporting Properties</p>
          <p className="mt-1.5 text-2xl font-semibold text-[#111827]">{rows.length}</p>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Property-Wise Collection vs Outstanding (₹)</CardTitle>
          <CardDescription>Authoritative revenue breakdown across residential, commercial, and warehouse assets.</CardDescription>
        </CardHeader>
        <CardContent className="h-80">
          {revLoading ? (
            <Skeleton className="h-full" />
          ) : chartData.length === 0 ? (
            <p className="text-sm text-[#475569]">No billing records found yet for reporting.</p>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="property" tick={{ fill: '#475569', fontSize: 12 }} />
                <YAxis tick={{ fill: '#475569', fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="collected" name="Collected (₹)" fill="#0D9488" radius={[6, 6, 0, 0]} />
                <Bar dataKey="outstanding" name="Outstanding (₹)" fill="#D97706" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
