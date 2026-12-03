'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Card, EmptyState, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatStatusLabel } from '@/lib/format';

interface ShipmentRow {
  id: string;
  tracking_code: string;
  customer_name: string;
  origin_warehouse_id: string;
  origin_warehouse_code: string;
  origin_warehouse_name: string;
  destination_address: string;
  destination_city: string;
  weight_kg: string;
  volume_m3: string;
  status: string;
  promised_at: string;
  eta_at: string | null;
  is_delayed: boolean;
  carrier_label_code: string | null;
  version: number;
  driver_name: string | null;
  vehicle_label: string | null;
}

interface ShipmentDetailPayload {
  shipment: ShipmentRow & { customer_email: string };
  transitions: Array<{ id: string; from_status: string | null; to_status: string; actor_role: string; reason: string | null; created_at: string }>;
  delivery_proof: { recipient_name: string; signature_data: string; notes: string | null; captured_at: string } | null;
  gps_history: Array<{ event_id: string; lat: number; lng: number; speed_kmh: number; recorded_at: string; is_valid: boolean; anomaly_reason: string | null }> | null;
}

export default function ShipmentsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [destAddress, setDestAddress] = useState('');
  const [destLat, setDestLat] = useState('');
  const [destLng, setDestLng] = useState('');
  const [weightKg, setWeightKg] = useState('120');
  const [volumeM3, setVolumeM3] = useState('1.2');
  const [promisedHours, setPromisedHours] = useState('6');
  const [formMsg, setFormMsg] = useState<string | null>(null);

  // Quick assign state inside inspector
  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignVehicleId, setAssignVehicleId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const canManage = user?.role === 'dispatcher' || user?.role === 'fleet_admin';

  const shipmentsQuery = useQuery({
    queryKey: ['shipments', statusFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({ limit: '50' });
      if (statusFilter) params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());
      return apiFetch<ShipmentRow[]>(`/api/v1/shipments?${params.toString()}`);
    },
    enabled: Boolean(user),
  });

  const detailQuery = useQuery({
    queryKey: ['shipment-detail', selectedId],
    queryFn: () => apiFetch<ShipmentDetailPayload>(`/api/v1/shipments/${selectedId}`),
    enabled: Boolean(user && selectedId),
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string }>>('/api/v1/fleet/warehouses'),
    enabled: Boolean(user && canManage),
  });

  const customersQuery = useQuery({
    queryKey: ['users-customers'],
    queryFn: () => apiFetch<Array<{ id: string; full_name: string; email: string }>>('/api/v1/auth/users?role=customer'),
    enabled: Boolean(user && canManage),
  });

  const driversQuery = useQuery({
    queryKey: ['drivers'],
    queryFn: () => apiFetch<Array<{ id: string; full_name: string; status: string }>>('/api/v1/fleet/drivers'),
    enabled: Boolean(user && canManage),
  });

  const vehiclesQuery = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<Array<{ id: string; label: string; plate_number: string; status: string; capacity_kg: string }>>('/api/v1/fleet/vehicles'),
    enabled: Boolean(user && canManage),
  });

  const geocodeMutation = useMutation({
    mutationFn: (address: string) =>
      apiFetch<{ lat: number; lng: number; city: string }>('/api/v1/analytics/integrations/geocode', {
        method: 'POST',
        body: JSON.stringify({ address }),
      }),
    onSuccess: (res) => {
      setDestLat(String(res.data.lat));
      setDestLng(String(res.data.lng));
      setFormMsg(`Found coordinates in ${res.data.city}`);
    },
    onError: (err) => setFormMsg((err as Error).message),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<ShipmentRow>('/api/v1/shipments', {
        method: 'POST',
        body: JSON.stringify({
          customerId: customerId || customersQuery.data?.data[0]?.id,
          originWarehouseId: warehouseId || warehousesQuery.data?.data[0]?.id,
          destinationAddress: destAddress,
          ...(destLat && destLng ? { destinationLat: Number(destLat), destinationLng: Number(destLng) } : {}),
          weightKg: Number(weightKg),
          volumeM3: Number(volumeM3),
          promisedAt: new Date(Date.now() + Number(promisedHours) * 3600_000).toISOString(),
        }),
      }),
    onSuccess: (res) => {
      setShowCreate(false);
      setDestAddress('');
      setDestLat('');
      setDestLng('');
      setFormMsg(null);
      setSelectedId(res.data.id);
      void queryClient.invalidateQueries({ queryKey: ['shipments'] });
    },
    onError: (err) => setFormMsg((err as Error).message),
  });

  const assignMutation = useMutation({
    mutationFn: (shipment: ShipmentRow) =>
      apiFetch('/api/v1/dispatch/assignments', {
        method: 'POST',
        body: JSON.stringify({
          shipmentId: shipment.id,
          driverId: assignDriverId || driversQuery.data?.data[0]?.id,
          vehicleId: assignVehicleId || vehiclesQuery.data?.data.find((v) => v.status === 'available')?.id || vehiclesQuery.data?.data[0]?.id,
          expectedVersion: shipment.version,
        }),
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['shipments'] });
      void queryClient.invalidateQueries({ queryKey: ['shipment-detail', selectedId] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/api/v1/shipments/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: `Updated from shipments console` }),
      }),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ['shipments'] });
      void queryClient.invalidateQueries({ queryKey: ['shipment-detail', selectedId] });
    },
    onError: (err) => setActionError((err as Error).message),
  });

  if (loading || !user) return null;

  const shipments = shipmentsQuery.data?.data ?? [];
  const detail = detailQuery.data?.data;

  return (
    <AppShell title="Shipments" subtitle="Create orders, assign drivers, and inspect delivery progress">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" strokeWidth={1.5} />
              <input
                aria-label="Search shipments"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code or city"
                className="h-9 w-56 rounded-[8px] border hairline bg-surface pl-9 pr-3 text-[13px] text-ink"
              />
            </div>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-[8px] border hairline bg-surface px-3 text-[13px] text-ink"
            >
              <option value="">All statuses</option>
              <option value="pending_dispatch">Ready to assign</option>
              <option value="assigned">Driver assigned</option>
              <option value="in_transit">On the road</option>
              <option value="at_warehouse">At warehouse dock</option>
              <option value="delayed">Delayed</option>
              <option value="delivered">Delivered</option>
            </select>
          </div>

          {canManage && (
            <PrimaryButton onClick={() => setShowCreate((v) => !v)}>
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              New shipment
            </PrimaryButton>
          )}
        </div>

        {showCreate && canManage && (
          <Card title="Create shipment order" subtitle="Address coordinates are looked up automatically if left blank.">
            <form
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
            >
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Customer</label>
                <select
                  value={customerId || customersQuery.data?.data[0]?.id || ''}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                >
                  {(customersQuery.data?.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Origin hub</label>
                <select
                  value={warehouseId || warehousesQuery.data?.data[0]?.id || ''}
                  onChange={(e) => setWarehouseId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                >
                  {(warehousesQuery.data?.data ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} · {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2 lg:col-span-1">
                <label className="block text-[12px] font-medium text-ink-secondary">Delivery address</label>
                <div className="mt-1 flex gap-1.5">
                  <input
                    required
                    value={destAddress}
                    onChange={(e) => setDestAddress(e.target.value)}
                    placeholder="450 State St, Madison, WI"
                    className="h-9 flex-1 rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                  />
                  <SecondaryButton
                    onClick={() => destAddress.trim() && geocodeMutation.mutate(destAddress)}
                    disabled={geocodeMutation.isPending}
                  >
                    Locate
                  </SecondaryButton>
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Weight (kg)</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[13px]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Volume (m3)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={volumeM3}
                  onChange={(e) => setVolumeM3(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[13px]"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Promised window (hours from now)</label>
                <input
                  type="number"
                  min="1"
                  max="168"
                  required
                  value={promisedHours}
                  onChange={(e) => setPromisedHours(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[13px]"
                />
              </div>

              {formMsg && <p className="sm:col-span-2 lg:col-span-3 text-[12px] text-ink-secondary">{formMsg}</p>}

              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                <PrimaryButton type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? 'Creating...' : 'Create shipment'}
                </PrimaryButton>
                <SecondaryButton onClick={() => setShowCreate(false)}>Cancel</SecondaryButton>
              </div>
            </form>
          </Card>
        )}

        {shipmentsQuery.isError && <ErrorBanner message={(shipmentsQuery.error as Error).message} />}

        <div className={`grid gap-6 ${selectedId ? 'lg:grid-cols-[1.35fr_0.95fr]' : ''}`}>
          <Card title="All shipments" subtitle={`${shipments.length} matching orders`}>
            {shipments.length === 0 ? (
              <EmptyState title="No shipments found" description="Try clearing the search filter or create a new shipment." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b hairline text-[12px] text-ink-muted">
                      <th className="pb-2.5 font-medium">Tracking</th>
                      <th className="pb-2.5 font-medium">Destination</th>
                      <th className="pb-2.5 font-medium">Load</th>
                      <th className="pb-2.5 font-medium">Assigned</th>
                      <th className="pb-2.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[0.07]">
                    {shipments.map((s) => (
                      <tr
                        key={s.id}
                        onClick={() => {
                          setSelectedId(s.id);
                          setActionError(null);
                        }}
                        className={`cursor-pointer transition-colors ${
                          selectedId === s.id ? 'bg-accent-soft/60' : 'hover:bg-paper/80'
                        }`}
                      >
                        <td className="py-2.5 font-mono font-medium text-ink">{s.tracking_code}</td>
                        <td className="py-2.5">
                          <p className="text-ink">{s.destination_city}</p>
                          <p className="text-[12px] text-ink-muted">{s.origin_warehouse_code}</p>
                        </td>
                        <td className="py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                          {Number(s.weight_kg)} kg
                        </td>
                        <td className="py-2.5 text-ink-secondary">{s.driver_name ?? 'Unassigned'}</td>
                        <td className="py-2.5">
                          <StatusBadge status={s.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {selectedId && detail && (
            <Card
              title={`Shipment ${detail.shipment.tracking_code}`}
              subtitle={detail.shipment.destination_address}
              action={
                <button
                  type="button"
                  aria-label="Close inspector"
                  onClick={() => setSelectedId(null)}
                  className="rounded-[6px] p-1 text-ink-muted hover:bg-raised hover:text-ink"
                >
                  <X className="h-4 w-4" strokeWidth={1.5} />
                </button>
              }
            >
              <div className="space-y-4 text-[13px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge status={detail.shipment.status} />
                  {detail.shipment.carrier_label_code && (
                    <span className="rounded-[6px] border hairline bg-paper px-2 py-0.5 font-mono text-[11px] text-ink-secondary">
                      Label {detail.shipment.carrier_label_code}
                    </span>
                  )}
                </div>

                {actionError && <ErrorBanner message={actionError} />}

                {/* Assign driver & truck when pending_dispatch */}
                {canManage && ['pending_dispatch', 'at_warehouse'].includes(detail.shipment.status) && !detail.shipment.driver_name && (
                  <div className="space-y-2.5 rounded-[10px] border hairline bg-paper p-3.5">
                    <p className="text-[12px] font-medium text-ink">Assign driver & vehicle</p>
                    <select
                      aria-label="Select driver"
                      value={assignDriverId || driversQuery.data?.data[0]?.id || ''}
                      onChange={(e) => setAssignDriverId(e.target.value)}
                      className="h-9 w-full rounded-[8px] border hairline bg-surface px-2.5 text-[13px]"
                    >
                      {(driversQuery.data?.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name} ({formatStatusLabel(d.status)})
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Select vehicle"
                      value={assignVehicleId || vehiclesQuery.data?.data[0]?.id || ''}
                      onChange={(e) => setAssignVehicleId(e.target.value)}
                      className="h-9 w-full rounded-[8px] border hairline bg-surface px-2.5 text-[13px]"
                    >
                      {(vehiclesQuery.data?.data ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label} · {v.capacity_kg} kg ({formatStatusLabel(v.status)})
                        </option>
                      ))}
                    </select>
                    <PrimaryButton
                      onClick={() => assignMutation.mutate(detail.shipment)}
                      disabled={assignMutation.isPending}
                      className="w-full"
                    >
                      {assignMutation.isPending ? 'Assigning...' : 'Assign driver & truck'}
                    </PrimaryButton>
                  </div>
                )}

                {canManage && detail.shipment.status === 'assigned' && (
                  <div className="flex flex-wrap gap-2">
                    <SecondaryButton onClick={() => statusMutation.mutate({ id: detail.shipment.id, status: 'picked_up' })}>
                      Mark picked up
                    </SecondaryButton>
                    <SecondaryButton onClick={() => statusMutation.mutate({ id: detail.shipment.id, status: 'cancelled' })}>
                      Cancel order
                    </SecondaryButton>
                  </div>
                )}

                <div>
                  <p className="text-[12px] font-medium text-ink-secondary">Status timeline</p>
                  <ul className="mt-2 space-y-2 border-l border-ink/15 pl-3">
                    {detail.transitions.map((t) => (
                      <li key={t.id} className="text-[12px]">
                        <span className="font-medium text-ink">{formatStatusLabel(t.to_status)}</span>
                        <span className="ml-2 font-mono text-ink-muted tabular-nums">{formatDateTime(t.created_at)}</span>
                        {t.reason && <p className="text-ink-secondary">{t.reason}</p>}
                      </li>
                    ))}
                  </ul>
                </div>

                {detail.delivery_proof && (
                  <div className="rounded-[10px] border hairline bg-paper p-3">
                    <p className="text-[12px] font-medium text-positive">Signed proof of delivery</p>
                    <p className="mt-1 text-ink">Received by {detail.delivery_proof.recipient_name}</p>
                    <p className="font-mono text-[11px] text-ink-muted">{detail.delivery_proof.signature_data}</p>
                  </div>
                )}

                {detail.gps_history && detail.gps_history.length > 0 && (
                  <div>
                    <p className="text-[12px] font-medium text-ink-secondary">GPS event history (staff only)</p>
                    <div className="mt-1.5 max-h-40 overflow-y-auto rounded-[8px] border hairline bg-paper p-2 font-mono text-[11px] text-ink-secondary">
                      {detail.gps_history.map((g) => (
                        <div key={g.event_id} className="flex justify-between py-0.5 tabular-nums">
                          <span>
                            {Number(g.lat).toFixed(4)}, {Number(g.lng).toFixed(4)} · {g.speed_kmh} km/h
                          </span>
                          <span>{g.is_valid ? formatDateTime(g.recorded_at) : `Rejected: ${g.anomaly_reason}`}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
