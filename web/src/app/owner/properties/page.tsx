'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Building2, Store, Warehouse, ArrowRight, Archive } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/apiClient';
import type { PropertyCategory, PropertyRecord } from '@/types/api';
import { useToast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { EmptyState, Skeleton } from '@/components/ui/skeleton';

function PropertiesInner() {
  const searchParams = useSearchParams();
  const initialCat = (searchParams.get('category') as PropertyCategory | 'ALL') || 'ALL';
  const [categoryFilter, setCategoryFilter] = React.useState<'ALL' | PropertyCategory>(initialCat);
  const [search, setSearch] = React.useState('');
  const [createOpen, setCreateOpen] = React.useState(false);

  const [name, setName] = React.useState('');
  const [category, setCategory] = React.useState<PropertyCategory>('RESIDENTIAL');
  const [propertyType, setPropertyType] = React.useState('APARTMENT');
  const [addressLine1, setAddressLine1] = React.useState('');
  const [city, setCity] = React.useState('Bengaluru');
  const [stateName, setStateName] = React.useState('Karnataka');
  const [postalCode, setPostalCode] = React.useState('560001');
  const [totalAreaSqft, setTotalAreaSqft] = React.useState('');
  const [description, setDescription] = React.useState('');

  React.useEffect(() => {
    const paramCat = searchParams.get('category') as PropertyCategory | null;
    setCategoryFilter(paramCat || 'ALL');
  }, [searchParams]);

  const qc = useQueryClient();
  const { pushToast } = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['owner', 'properties', categoryFilter],
    queryFn: () => {
      const qs = categoryFilter === 'ALL' ? '' : `?category=${categoryFilter}`;
      return apiRequest<{ items?: PropertyRecord[]; properties?: PropertyRecord[] }>(`/properties${qs}`);
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ property: PropertyRecord }>('/properties', {
        method: 'POST',
        body: {
          name: name.trim(),
          category,
          propertySubtype: propertyType,
          addressLine1: addressLine1.trim(),
          city: city.trim(),
          state: stateName.trim(),
          postalCode: postalCode.trim(),
          country: 'IN',
          totalAreaValue: totalAreaSqft ? Number(totalAreaSqft) : undefined,
          description: description.trim() || undefined,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'properties'] });
      qc.invalidateQueries({ queryKey: ['owner', 'portfolio-overview'] });
      pushToast('Property created successfully', 'success');
      setCreateOpen(false);
      setName('');
      setAddressLine1('');
      setDescription('');
      setTotalAreaSqft('');
    },
    onError: (err) => {
      pushToast(err instanceof ApiClientError ? err.message : 'Unable to create property', 'error');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/properties/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['owner', 'properties'] });
      pushToast('Property archived', 'success');
    },
    onError: (err) => {
      pushToast(err instanceof ApiClientError ? err.message : 'Archive failed', 'error');
    },
  });

  const filtered = (data?.items || data?.properties || []).filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.city.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">Properties</h1>
          <p className="mt-1 text-sm text-[#475569]">
            Unified property portfolio across residential buildings, commercial shops, and warehouses.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Property
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {(['ALL', 'RESIDENTIAL', 'COMMERCIAL', 'WAREHOUSE'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[40px] rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                categoryFilter === cat
                  ? 'border-[#0D9488] bg-[#F0FDFA] text-[#0F766E]'
                  : 'border-[#E2E8F0] bg-white text-[#475569] hover:text-[#111827]'
              }`}
            >
              {cat === 'ALL' ? 'All Assets' : cat.charAt(0) + cat.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        <div className="w-full sm:w-64">
          <label htmlFor="prop-search" className="sr-only">
            Search properties
          </label>
          <Input
            id="prop-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or city…"
          />
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No properties found"
          description="Create your first residential, commercial, or warehouse property to add units and invite tenants."
          action={
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Add Property
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((prop) => {
            const Icon =
              prop.category === 'COMMERCIAL'
                ? Store
                : prop.category === 'WAREHOUSE'
                  ? Warehouse
                  : Building2;
            return (
              <Card key={prop.id} className="flex flex-col justify-between p-6">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#F0FDFA] text-[#0D9488]">
                      <Icon className="h-5 w-5" />
                    </span>
                    <Badge variant="teal">{prop.category}</Badge>
                  </div>
                  <h2 className="mt-4 text-lg font-semibold text-[#111827]">{prop.name}</h2>
                  <p className="mt-1 text-sm text-[#475569]">
                    {prop.addressLine1}, {prop.city}, {prop.state}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3 text-xs text-[#475569]">
                    <span>Type: {prop.propertyType}</span>
                    {prop.totalAreaSqft ? <span>Area: {prop.totalAreaSqft} sq.ft</span> : null}
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-[#E2E8F0] pt-4">
                  <Link
                    href={`/owner/properties/${prop.id}`}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0D9488] hover:underline"
                  >
                    Open Dashboard & Units
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                  <button
                    type="button"
                    aria-label={`Archive ${prop.name}`}
                    onClick={() => archiveMutation.mutate(prop.id)}
                    className="rounded-lg p-2 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
                  >
                    <Archive className="h-4 w-4" />
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Add New Property"
        description="Configure your asset category and address. Add rooms, shops, or warehouse bays inside the property view."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="p-name" requiredMark>
              Property Name
            </Label>
            <Input
              id="p-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Indiranagar Residency / Whitefield Godown"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="p-cat">Category</Label>
              <Select
                id="p-cat"
                value={category}
                onChange={(e) => {
                  const next = e.target.value as PropertyCategory;
                  setCategory(next);
                  setPropertyType(
                    next === 'RESIDENTIAL' ? 'APARTMENT' : next === 'COMMERCIAL' ? 'RETAIL_SHOP' : 'GODOWN',
                  );
                }}
              >
                <option value="RESIDENTIAL">Residential</option>
                <option value="COMMERCIAL">Commercial</option>
                <option value="WAREHOUSE">Warehouse / Industrial</option>
              </Select>
            </div>

            <div>
              <Label htmlFor="p-type">Property Subtype</Label>
              <Input
                id="p-type"
                required
                value={propertyType}
                onChange={(e) => setPropertyType(e.target.value)}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="p-addr" requiredMark>
              Street Address
            </Label>
            <Input
              id="p-addr"
              required
              value={addressLine1}
              onChange={(e) => setAddressLine1(e.target.value)}
              placeholder="100 Feet Road, HAL 2nd Stage"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="p-city" requiredMark>
                City
              </Label>
              <Input id="p-city" required value={city} onChange={(e) => setCity(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="p-state" requiredMark>
                State
              </Label>
              <Input id="p-state" required value={stateName} onChange={(e) => setStateName(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="p-pin" requiredMark>
                Postal Code
              </Label>
              <Input id="p-pin" required value={postalCode} onChange={(e) => setPostalCode(e.target.value)} />
            </div>
          </div>

          <div>
            <Label htmlFor="p-area">Total Area (sq.ft, required for warehouses)</Label>
            <Input
              id="p-area"
              type="number"
              min="0"
              value={totalAreaSqft}
              onChange={(e) => setTotalAreaSqft(e.target.value)}
              placeholder="12000"
            />
          </div>

          <div>
            <Label htmlFor="p-desc">Description</Label>
            <Textarea
              id="p-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Access, amenities, parking, loading bay notes…"
            />
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Save Property
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export default function OwnerPropertiesPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-96" />}>
      <PropertiesInner />
    </React.Suspense>
  );
}
