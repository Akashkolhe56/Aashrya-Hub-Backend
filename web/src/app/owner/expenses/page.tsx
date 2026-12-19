'use client';

import * as React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest, ApiClientError, formatDateShort, formatInrFromPaise } from '@/lib/apiClient';
import type { ExpenseRecord, PropertyRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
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
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

interface ExpenseCategory {
  id: string;
  name: string;
}

export default function OwnerExpensesPage() {
  const qc = useQueryClient();
  const { pushToast } = useToast();
  const [modalOpen, setModalOpen] = React.useState(false);

  const [propertyId, setPropertyId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [amountRupees, setAmountRupees] = React.useState('');
  const [expenseDate, setExpenseDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = React.useState('UPI');
  const [description, setDescription] = React.useState('');

  const { data: expensesData, isLoading } = useQuery({
    queryKey: ['owner', 'expenses'],
    queryFn: () => apiRequest<{ expenses: ExpenseRecord[] }>('/expenses'),
  });

  const { data: propsData } = useQuery({
    queryKey: ['owner', 'properties', 'ALL'],
    queryFn: () => apiRequest<{ properties: PropertyRecord[] }>('/properties'),
  });

  const { data: catsData } = useQuery({
    queryKey: ['owner', 'expense-categories'],
    queryFn: () => apiRequest<{ categories: ExpenseCategory[] }>('/expenses/categories'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest('/expenses', {
        method: 'POST',
        body: {
          propertyId,
          categoryId,
          amountPaise: Math.round(Number(amountRupees) * 100),
          expenseDate,
          paymentMethod,
          description: description.trim(),
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'expenses'] });
      pushToast('Property expense recorded.', 'success');
      setModalOpen(false);
      setAmountRupees('');
      setDescription('');
    },
    onError: (err) => pushToast(err instanceof ApiClientError ? err.message : 'Unable to save expense', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/expenses/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'expenses'] });
      pushToast('Expense removed.', 'info');
    },
  });

  const expenses = expensesData?.expenses || [];
  const properties = propsData?.properties || [];
  const categories = catsData?.categories || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-[#111827]">Property Expenses</h1>
          <p className="mt-1 text-sm text-[#475569]">Track repairs, utilities, taxes, and vendor bills per property.</p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Record Expense
        </Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-64" />
      ) : expenses.length === 0 ? (
        <EmptyState
          title="No expenses recorded"
          description="Record repairs, cleaning, property tax, or maintenance invoices to see accurate net summaries."
          action={<Button onClick={() => setModalOpen(true)}>Record First Expense</Button>}
        />
      ) : (
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Date</TableHeaderCell>
                <TableHeaderCell>Property</TableHeaderCell>
                <TableHeaderCell>Category</TableHeaderCell>
                <TableHeaderCell>Description</TableHeaderCell>
                <TableHeaderCell>Amount</TableHeaderCell>
                <TableHeaderCell>Action</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {expenses.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{formatDateShort(e.expenseDate)}</TableCell>
                  <TableCell>{e.propertyName || e.propertyId}</TableCell>
                  <TableCell>{e.categoryName || e.categoryId}</TableCell>
                  <TableCell>{e.description}</TableCell>
                  <TableCell className="tabular-nums font-semibold">{formatInrFromPaise(e.amountPaise)}</TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label="Delete expense"
                      onClick={() => deleteMutation.mutate(e.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[#DC2626]" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Dialog open={modalOpen} onClose={() => setModalOpen(false)} title="Record Property Expense">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="ex-prop" requiredMark>
              Property
            </Label>
            <Select id="ex-prop" required value={propertyId} onChange={(e) => setPropertyId(e.target.value)}>
              <option value="">Select property…</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="ex-cat" requiredMark>
              Expense Category
            </Label>
            <Select id="ex-cat" required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Select category…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ex-amt" requiredMark>
                Amount (₹)
              </Label>
              <Input
                id="ex-amt"
                type="number"
                required
                min="1"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="ex-date" requiredMark>
                Date
              </Label>
              <Input id="ex-date" type="date" required value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
            </div>
          </div>
          <div>
            <Label htmlFor="ex-method">Payment Method</Label>
            <Select id="ex-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="ex-desc" requiredMark>
              Description
            </Label>
            <Input
              id="ex-desc"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Plumbing repair / Annual tax"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Save Expense
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
