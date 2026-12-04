'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Search, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CopyButton } from '@/components/CopyButton';
import { RoleGuard } from '@/components/RoleGuard';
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
  driver_id: string | null;
  driver_name: string | null;
  vehicle_id: string | null;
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

  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [destAddress, setDestAddress] = useState('');
  const [destLat, setDestLat] = useState('');
  const [destLng, setDestLng] = useState('');
  const [weightKg, setWeightKg] = useState('120');
  const [volumeM3, setVolumeM3] = useState('1.2');
  const [promisedHours, setPromisedHours] = useState('6');
  const [formMsg, setFormMsg] = useState<string | null>(null);

  const [assignDriverId, setAssignDriverId] = useState('');
  const [assignVehicleId, setAssignVehicleId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: 'create' }
    | { kind: 'assign'; shipment: ShipmentRow }
    | { kind: 'cancel'; shipment: ShipmentRow }
    | null
  >(null);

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
      setFormMsg(`Address located in ${res.data.city}`);
    },
    onError: (err) => setFormMsg((err as Error).message),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch<ShipmentRow>('/api/v1/shipments', {
        method: 'POST',
        body: JSON.stringify({
          customerId: customerId || customersQuery.data?.data[0]?.id,
          originWarehouseId: warehouseId || warehousesQuery.data?.data.find((w) => w.code === 'ORD-01')?.id || warehousesQuery.data?.data[0]?.id,
          destinationAddress: destAddress,
          ...(destLat && destLng ? { destinationLat: Number(destLat), destinationLng: Number(destLng) } : {}),
          weightKg: Number(weightKg),
          volumeM3: Number(volumeM3),
          promisedAt: new Date(Date.now() + Number(promisedHours) * 3600_000).toISOString(),
        }),
      }),
    onSuccess: (res) => {
      setPendingConfirm(null);
      setShowCreate(false);
      setDestAddress('');
      setDestLat('');
      setDestLng('');
      setFormMsg(null);
      setActionError(null);
      setActionSuccess(`Shipment ${res.data.tracking_code} created.`);
      setSelectedId(res.data.id);
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingConfirm(null);
      setFormMsg((err as Error).message);
    },
  });

  const assignMutation = useMutation({
    mutationFn: (shipment: ShipmentRow) => {
      const targetDriverId = assignDriverId || shipment.driver_id || driversQuery.data?.data[0]?.id;
      const targetVehicleId =
        assignVehicleId ||
        shipment.vehicle_id ||
        vehiclesQuery.data?.data.find((v) => v.status === 'available')?.id ||
        vehiclesQuery.data?.data.find((v) => v.status !== 'in_maintenance')?.id ||
        vehiclesQuery.data?.data[0]?.id;
      const isReassign = Boolean(shipment.driver_name || shipment.vehicle_label || shipment.status === 'assigned');
      const path = isReassign ? `/api/v1/dispatch/assignments/${shipment.id}` : '/api/v1/dispatch/assignments';
      return apiFetch(path, {
        method: isReassign ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...(isReassign ? {} : { shipmentId: shipment.id }),
          driverId: targetDriverId,
          vehicleId: targetVehicleId,
          expectedVersion: shipment.version,
        }),
      });
    },
    onSuccess: (_res, shipment) => {
      setPendingConfirm(null);
      setActionError(null);
      setActionSuccess(`Assigned ${shipment.tracking_code} to ${chosenDriverName} (${chosenVehicleLabel}).`);
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingConfirm(null);
      setActionSuccess(null);
      setActionError((err as Error).message);
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/api/v1/shipments/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: 'Updated from shipments screen' }),
      }),
    onSuccess: (_res, vars) => {
      setPendingConfirm(null);
      setActionError(null);
      setActionSuccess(`Shipment status updated to ${formatStatusLabel(vars.status)}.`);
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingConfirm(null);
      setActionSuccess(null);
      setActionError((err as Error).message);
    },
  });

  if (loading || !user) return null;

  const shipments = shipmentsQuery.data?.data ?? [];
  const detail = detailQuery.data?.data;
  const effectiveDriverId = assignDriverId || detail?.shipment.driver_id || driversQuery.data?.data[0]?.id || '';
  const effectiveVehicleId =
    assignVehicleId ||
    detail?.shipment.vehicle_id ||
    vehiclesQuery.data?.data.find((v) => v.status === 'available')?.id ||
    vehiclesQuery.data?.data.find((v) => v.status !== 'in_maintenance')?.id ||
    '';
  const chosenDriverName =
    driversQuery.data?.data.find((d) => d.id === effectiveDriverId)?.full_name ?? 'selected driver';
  const chosenVehicleLabel =
    vehiclesQuery.data?.data.find((v) => v.id === effectiveVehicleId)?.label ?? 'selected truck';

  return (
    <AppShell
      title="Shipments"
      subtitle="Search orders, create new deliveries, and check progress"
      guide={
        user.role === 'dispatcher' || user.role === 'customer'
          ? {
              sectionKey: `shipments_${user.role}`,
              title: 'How Shipments works',
              summary: canManage
                ? 'Use this screen to create customer orders, assign a driver and truck, and follow every delivery step.'
                : 'This screen lists your own orders so you can check delivery progress and signed receipts.',
              steps: canManage
                ? [
                    'Click "New shipment" at the top right to add a customer delivery.',
                    'Click any row in the table to open its details, timeline, and driver assignment controls on the right.',
                    'Every sensitive change (creating, assigning, or cancelling) asks you to confirm before saving.',
                  ]
                : [
                    'Use the search box or status menu to find a specific order.',
                    'Click any row to see its full milestone history and signed delivery receipt.',
                    'Click "Copy code" to share a tracking number quickly.',
                  ],
            }
          : undefined
      }
    >
      <RoleGuard allowedRoles={['dispatcher', 'customer']}>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                <input
                  aria-label="Search shipments"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search tracking code or city"
                  className="h-9 w-64 rounded-[8px] border hairline bg-surface pl-9 pr-8 text-[13px] text-ink"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-2 rounded p-0.5 text-ink-muted hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                )}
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
            <Card
              title="Create a new shipment"
              subtitle="Fill in who it is going to, where it ships from, and how heavy it is. We find map coordinates automatically."
            >
              <form
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  setPendingConfirm({ kind: 'create' });
                }}
              >
                <div>
                  <label className="block text-[13px] font-medium text-ink">Customer</label>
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
                  <p className="mt-1 text-[11px] text-ink-muted">Person who will receive delivery updates</p>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-ink">Starting warehouse</label>
                  <select
                    value={warehouseId || warehousesQuery.data?.data.find((w) => w.code === 'ORD-01')?.id || warehousesQuery.data?.data[0]?.id || ''}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                  >
                    {(warehousesQuery.data?.data ?? []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} · {w.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-ink-muted">Hub where the package is picked up</p>
                </div>

                <div className="sm:col-span-2 lg:col-span-1">
                  <label className="block text-[13px] font-medium text-ink">Delivery address</label>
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
                      Find pin
                    </SecondaryButton>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-muted">Click Find pin to preview map location</p>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-ink">Weight (kg)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={weightKg}
                    onChange={(e) => setWeightKg(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[13px]"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">Used to check truck weight limit</p>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-ink">Space needed (cubic meters)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    required
                    value={volumeM3}
                    onChange={(e) => setVolumeM3(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[13px]"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">Cargo volume inside the vehicle</p>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-ink">Promised delivery window (hours)</label>
                  <input
                    type="number"
                    min="1"
                    max="168"
                    required
                    value={promisedHours}
                    onChange={(e) => setPromisedHours(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[13px]"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">Hours from now before order counts as late</p>
                </div>

                {formMsg && <p className="text-[12px] text-ink-secondary sm:col-span-2 lg:col-span-3">{formMsg}</p>}

                <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                  <PrimaryButton type="submit" disabled={createMutation.isPending}>
                    {createMutation.isPending ? 'Creating...' : 'Create shipment'}
                  </PrimaryButton>
                  <SecondaryButton onClick={() => setShowCreate(false)}>Cancel</SecondaryButton>
                </div>
              </form>
            </Card>
          )}

          {actionSuccess && (
            <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
              <Check className="h-4 w-4" strokeWidth={1.75} />
              {actionSuccess}
            </div>
          )}

          {shipmentsQuery.isError && <ErrorBanner message={(shipmentsQuery.error as Error).message} />}

          <div className={`grid gap-6 ${selectedId ? 'lg:grid-cols-[1.35fr_0.95fr]' : ''}`}>
            <Card title="All shipments" subtitle={`${shipments.length} matching orders — click a row to inspect`}>
              {shipments.length === 0 ? (
                <EmptyState title="No shipments found" description="Try clearing the search box or create a new shipment." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b hairline text-[12px] text-ink-muted">
                        <th className="pb-2.5 font-medium">Tracking</th>
                        <th className="pb-2.5 font-medium">Destination</th>
                        <th className="pb-2.5 font-medium">Weight</th>
                        <th className="pb-2.5 font-medium">Driver</th>
                        <th className="pb-2.5 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/[0.07]">
                      {shipments.map((s) => (
                        <tr
                          key={s.id}
                          onClick={() => {
                            setSelectedId(s.id);
                            setAssignDriverId(s.driver_id ?? '');
                            setAssignVehicleId(s.vehicle_id ?? '');
                            setActionError(null);
                            setActionSuccess(null);
                          }}
                          className={`cursor-pointer transition-colors ${
                            selectedId === s.id ? 'bg-accent-soft/60' : 'hover:bg-paper/80'
                          }`}
                        >
                          <td className="py-2.5 font-mono font-medium text-ink">{s.tracking_code}</td>
                          <td className="py-2.5">
                            <p className="text-ink">{s.destination_city}</p>
                            <p className="text-[12px] text-ink-muted">From {s.origin_warehouse_code}</p>
                          </td>
                          <td className="py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                            {Number(s.weight_kg)} kg
                          </td>
                          <td className="py-2.5 text-ink-secondary">{s.driver_name ?? 'Waiting for driver'}</td>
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
                  <div className="flex items-center gap-1.5">
                    <CopyButton value={detail.shipment.tracking_code} label="Copy" />
                    <button
                      type="button"
                      aria-label="Close inspector"
                      onClick={() => setSelectedId(null)}
                      className="rounded-[6px] p-1 text-ink-muted hover:bg-raised hover:text-ink"
                    >
                      <X className="h-4 w-4" strokeWidth={1.5} />
                    </button>
                  </div>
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

                  {canManage && ['pending_dispatch', 'at_warehouse', 'assigned', 'failed_delivery'].includes(detail.shipment.status) && (
                    <div className="space-y-2.5 rounded-[10px] border hairline bg-paper p-3.5">
                      <div>
                        <p className="text-[13px] font-medium text-ink">
                          {detail.shipment.driver_name ? 'Change driver & truck' : 'Assign driver & truck'}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {detail.shipment.driver_name
                            ? `Currently assigned to ${detail.shipment.driver_name} (${detail.shipment.vehicle_label ?? 'truck'}).`
                            : 'Trucks currently in service are blocked automatically.'}
                        </p>
                      </div>
                      <select
                        aria-label="Select driver"
                        value={effectiveDriverId}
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
                        value={effectiveVehicleId}
                        onChange={(e) => setAssignVehicleId(e.target.value)}
                        className="h-9 w-full rounded-[8px] border hairline bg-surface px-2.5 text-[13px]"
                      >
                        {(vehiclesQuery.data?.data ?? []).map((v) => (
                          <option key={v.id} value={v.id} disabled={v.status === 'in_maintenance' || v.status === 'retired'}>
                            {v.label} · max {v.capacity_kg} kg ({formatStatusLabel(v.status)})
                          </option>
                        ))}
                      </select>
                      <PrimaryButton
                        onClick={() => setPendingConfirm({ kind: 'assign', shipment: detail.shipment })}
                        disabled={assignMutation.isPending || !effectiveDriverId || !effectiveVehicleId}
                        className="w-full"
                      >
                        {assignMutation.isPending
                          ? 'Saving...'
                          : detail.shipment.driver_name
                            ? 'Save new driver & truck'
                            : 'Assign driver & truck'}
                      </PrimaryButton>
                    </div>
                  )}

                  {canManage && ['pending_dispatch', 'assigned'].includes(detail.shipment.status) && (
                    <div className="flex flex-wrap gap-2">
                      {detail.shipment.status === 'assigned' && (
                        <SecondaryButton onClick={() => statusMutation.mutate({ id: detail.shipment.id, status: 'picked_up' })}>
                          Mark picked up
                        </SecondaryButton>
                      )}
                      <SecondaryButton onClick={() => setPendingConfirm({ kind: 'cancel', shipment: detail.shipment })}>
                        Cancel order
                      </SecondaryButton>
                    </div>
                  )}

                  <div>
                    <p className="text-[12px] font-medium text-ink-secondary">Step-by-step history</p>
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
                      <p className="text-[12px] font-medium text-positive">Signed delivery receipt</p>
                      <p className="mt-1 text-ink">Signed by {detail.delivery_proof.recipient_name}</p>
                      <p className="font-mono text-[11px] text-ink-muted">{detail.delivery_proof.signature_data}</p>
                    </div>
                  )}

                  {detail.gps_history && detail.gps_history.length > 0 && (
                    <div>
                      <p className="text-[12px] font-medium text-ink-secondary">Truck GPS log (staff only)</p>
                      <div className="mt-1.5 max-h-40 overflow-y-auto rounded-[8px] border hairline bg-paper p-2 font-mono text-[11px] text-ink-secondary">
                        {detail.gps_history.map((g) => (
                          <div key={g.event_id} className="flex justify-between py-0.5 tabular-nums">
                            <span>
                              {Number(g.lat).toFixed(4)}, {Number(g.lng).toFixed(4)} · {g.speed_kmh} km/h
                            </span>
                            <span>{g.is_valid ? formatDateTime(g.recorded_at) : `Ignored: ${g.anomaly_reason}`}</span>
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

        <ConfirmDialog
          open={pendingConfirm !== null}
          tone={pendingConfirm?.kind === 'cancel' ? 'danger' : 'primary'}
          busy={createMutation.isPending || assignMutation.isPending || statusMutation.isPending}
          title={
            pendingConfirm?.kind === 'create'
              ? 'Create this shipment?'
              : pendingConfirm?.kind === 'assign'
                ? `Assign ${pendingConfirm.shipment.tracking_code}?`
                : pendingConfirm?.kind === 'cancel'
                  ? `Cancel ${pendingConfirm.shipment.tracking_code}?`
                  : ''
          }
          message={
            pendingConfirm?.kind === 'create'
              ? `This creates a new delivery order to "${destAddress}" (${weightKg} kg) and notifies the customer.`
              : pendingConfirm?.kind === 'assign'
                ? `This locks ${pendingConfirm.shipment.tracking_code} to ${chosenDriverName} on ${chosenVehicleLabel} and notifies the customer.`
                : pendingConfirm?.kind === 'cancel'
                  ? `Cancelling ${pendingConfirm.shipment.tracking_code} stops dispatch and frees any assigned truck. This cannot be undone.`
                  : ''
          }
          confirmLabel={
            pendingConfirm?.kind === 'create'
              ? 'Yes, create order'
              : pendingConfirm?.kind === 'assign'
                ? 'Yes, assign driver'
                : 'Yes, cancel order'
          }
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => {
            if (pendingConfirm?.kind === 'create') createMutation.mutate();
            else if (pendingConfirm?.kind === 'assign') assignMutation.mutate(pendingConfirm.shipment);
            else if (pendingConfirm?.kind === 'cancel') statusMutation.mutate({ id: pendingConfirm.shipment.id, status: 'cancelled' });
          }}
        />
      </RoleGuard>
    </AppShell>
  );
}
