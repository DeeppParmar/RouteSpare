'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Route as RouteIcon } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { RoleGuard } from '@/components/RoleGuard';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatStatusLabel } from '@/lib/format';

interface OptimizeResponse {
  source: string;
  optimization_method: string;
  feasible_capacity: boolean;
  feasible_windows: boolean;
  total_weight_kg: number;
  total_volume_m3: number;
  capacity_utilization_pct: number;
  total_distance_km: number;
  estimated_duration_min: number;
  sequenced_stops: Array<{
    sequence_order: number;
    shipment_id: string;
    address: string;
    leg_distance_km: number;
    leg_duration_min: number;
    eta_at: string;
    window_missed: boolean;
    tardiness_min: number;
  }>;
  warnings: string[];
}

export default function RoutesPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [routeName, setRouteName] = useState('Morning Corridor Run');
  const [warehouseId, setWarehouseId] = useState('');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [selectedShipments, setSelectedShipments] = useState<string[]>([]);
  const [preview, setPreview] = useState<OptimizeResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [confirmDispatch, setConfirmDispatch] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const warehousesQuery = useQuery({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch<Array<{ id: string; code: string; name: string; active_shipments?: number }>>('/api/v1/fleet/warehouses'),
    enabled: Boolean(user),
  });
  const vehiclesQuery = useQuery({
    queryKey: ['vehicles'],
    queryFn: () => apiFetch<Array<{ id: string; label: string; capacity_kg: string; capacity_m3: string; status: string }>>('/api/v1/fleet/vehicles'),
    enabled: Boolean(user),
  });
  const driversQuery = useQuery({
    queryKey: ['drivers'],
    queryFn: () => apiFetch<Array<{ id: string; full_name: string; status: string }>>('/api/v1/fleet/drivers'),
    enabled: Boolean(user),
  });
  const shipmentsQuery = useQuery({
    queryKey: ['shipments-for-route'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          tracking_code: string;
          destination_city: string;
          weight_kg: string;
          status: string;
          driver_name?: string | null;
          vehicle_label?: string | null;
        }>
      >('/api/v1/shipments?limit=50'),
    enabled: Boolean(user),
  });
  const routesQuery = useQuery({
    queryKey: ['route-plans'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          name: string;
          vehicle_label: string;
          driver_name: string;
          warehouse_code: string;
          total_distance_km: string;
          estimated_duration_min: number;
          status: string;
          stops: Array<{ id: string; sequence_order: number; tracking_code: string; address: string; status: string }>;
        }>
      >('/api/v1/dispatch/routes'),
    enabled: Boolean(user),
  });

  const activeWhId =
    warehouseId ||
    warehousesQuery.data?.data.find((w) => w.code === 'ORD-01')?.id ||
    warehousesQuery.data?.data[0]?.id ||
    '';
  const activeVehId = vehicleId || vehiclesQuery.data?.data.find((v) => v.status !== 'in_maintenance')?.id || '';
  const activeDrvId = driverId || driversQuery.data?.data[0]?.id || '';

  const optimizeMutation = useMutation({
    mutationFn: () =>
      apiFetch<OptimizeResponse>('/api/v1/dispatch/routes/optimize', {
        method: 'POST',
        body: JSON.stringify({
          originWarehouseId: activeWhId,
          vehicleId: activeVehId,
          shipmentIds: selectedShipments,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setPreview(res.data);
    },
    onError: (err) => {
      setPreview(null);
      setErrorMsg((err as Error).message);
    },
  });

  const dispatchRouteMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/dispatch/routes', {
        method: 'POST',
        body: JSON.stringify({
          name: routeName,
          originWarehouseId: activeWhId,
          vehicleId: activeVehId,
          driverId: activeDrvId,
          shipmentIds: selectedShipments,
        }),
      }),
    onSuccess: () => {
      setConfirmDispatch(false);
      setErrorMsg(null);
      setSavedBanner(`Route "${routeName}" saved and assigned to ${chosenDriver} (${chosenVehicle}).`);
      setSelectedShipments([]);
      setPreview(null);
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setConfirmDispatch(false);
      setErrorMsg((err as Error).message);
    },
  });

  if (loading || !user) return null;

  const eligibleShipments = (shipmentsQuery.data?.data ?? []).filter((s) =>
    ['pending_dispatch', 'assigned', 'at_warehouse'].includes(s.status)
  );
  const chosenDriver = driversQuery.data?.data.find((d) => d.id === activeDrvId)?.full_name ?? 'driver';
  const chosenVehicle = vehiclesQuery.data?.data.find((v) => v.id === activeVehId)?.label ?? 'vehicle';

  const toggleShipment = (id: string) => {
    setPreview(null);
    setSavedBanner(null);
    setSelectedShipments((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <AppShell
      title="Route planner"
      subtitle="Automatically order stops by shortest distance, delivery windows, and truck weight limit"
      guide={
        user.role === 'dispatcher'
          ? {
              sectionKey: 'routes',
              title: 'How Route Planner works',
              summary: 'Pick a starting warehouse, a truck, a driver, and one or more deliveries. RouteSphere finds the best stop order.',
              steps: [
                'Choose the start warehouse, driver, and vehicle on the left.',
                'Check the shipments you want on this trip, then click "Plan best stop order" to preview distance and times.',
                'When the stop order looks right, click "Save & dispatch route" and confirm to send it to the driver.',
              ],
            }
          : undefined
      }
    >
      <RoleGuard allowedRoles={['dispatcher']}>
        <div className="space-y-6">
          {errorMsg && <ErrorBanner message={errorMsg} />}
          {savedBanner && (
            <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
              <Check className="h-4 w-4" strokeWidth={1.75} />
              {savedBanner}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
            <Card title="1. Choose truck, driver, and stops" subtitle="Select shipments to calculate the shortest safe trip.">
              <div className="space-y-4">
                <div>
                  <label className="block text-[13px] font-medium text-ink">Trip name</label>
                  <input
                    value={routeName}
                    onChange={(e) => setRouteName(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                  />
                  <p className="mt-1 text-[11px] text-ink-muted">Friendly name shown to the driver</p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[13px] font-medium text-ink">Start warehouse</label>
                    <select
                      aria-label="Start warehouse"
                      value={activeWhId}
                      onChange={(e) => {
                        setWarehouseId(e.target.value);
                        setPreview(null);
                        setSavedBanner(null);
                      }}
                      className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                    >
                      {(warehousesQuery.data?.data ?? []).map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} · {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[13px] font-medium text-ink">Driver</label>
                    <select
                      aria-label="Driver"
                      value={activeDrvId}
                      onChange={(e) => {
                        setDriverId(e.target.value);
                        setSavedBanner(null);
                      }}
                      className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                    >
                      {(driversQuery.data?.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.full_name} ({formatStatusLabel(d.status)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-ink">Truck or van</label>
                  <select
                    aria-label="Truck or van"
                    value={activeVehId}
                    onChange={(e) => {
                      setVehicleId(e.target.value);
                      setPreview(null);
                      setSavedBanner(null);
                    }}
                    className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                  >
                    {(vehiclesQuery.data?.data ?? []).map((v) => (
                      <option key={v.id} value={v.id} disabled={v.status === 'in_maintenance'}>
                        {v.label} · max {v.capacity_kg} kg ({formatStatusLabel(v.status)})
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-ink-muted">Vehicles in service cannot be selected</p>
                </div>

                <div>
                  <p className="mb-2 text-[13px] font-medium text-ink">
                    Shipments to include ({selectedShipments.length} selected)
                  </p>
                  <div className="max-h-56 divide-y divide-ink/[0.07] overflow-y-auto rounded-[10px] border hairline bg-paper">
                    {eligibleShipments.length === 0 ? (
                      <p className="px-3 py-4 text-[12px] text-ink-muted">
                        All current shipments are already delivered or out on the road.
                      </p>
                    ) : (
                      eligibleShipments.map((s) => (
                        <label key={s.id} className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-[13px] hover:bg-raised/60">
                          <span className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={selectedShipments.includes(s.id)}
                              onChange={() => toggleShipment(s.id)}
                              className="h-4 w-4 rounded border-ink/30 text-accent"
                            />
                            <span>
                              <span className="font-mono font-medium text-ink">{s.tracking_code}</span>{' '}
                              <span className="text-ink-secondary">{s.destination_city}</span>
                              {s.driver_name && (
                                <span className="block text-[11px] text-ink-muted">
                                  Currently: {s.driver_name} ({s.vehicle_label})
                                </span>
                              )}
                            </span>
                          </span>
                          <span className="font-mono text-[12px] text-ink-muted tabular-nums">{s.weight_kg} kg</span>
                        </label>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2.5">
                    <SecondaryButton
                      onClick={() => optimizeMutation.mutate()}
                      disabled={selectedShipments.length === 0 || !activeWhId || !activeVehId || optimizeMutation.isPending}
                    >
                      <RouteIcon className="h-4 w-4" strokeWidth={1.5} />
                      {optimizeMutation.isPending ? 'Calculating...' : 'Plan best stop order'}
                    </SecondaryButton>
                    <PrimaryButton
                      onClick={() => setConfirmDispatch(true)}
                      disabled={
                        selectedShipments.length === 0 ||
                        !activeWhId ||
                        !activeVehId ||
                        !activeDrvId ||
                        dispatchRouteMutation.isPending
                      }
                    >
                      {dispatchRouteMutation.isPending ? 'Dispatching...' : 'Save & dispatch route'}
                    </PrimaryButton>
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    Plan best stop order previews the trip without changing any assignments yet.
                  </p>
                </div>
              </div>
            </Card>

            <Card title="2. Suggested stop order" subtitle="Preview total distance, driving time, and truck load before dispatching.">
              {preview ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-3 rounded-[10px] border hairline bg-paper p-3.5 text-[13px]">
                    <div>
                      <p className="text-[12px] text-ink-muted">Total distance</p>
                      <p className="font-mono text-[18px] font-medium tabular-nums text-ink">{preview.total_distance_km} km</p>
                    </div>
                    <div>
                      <p className="text-[12px] text-ink-muted">Drive & stop time</p>
                      <p className="font-mono text-[18px] font-medium tabular-nums text-ink">{preview.estimated_duration_min} min</p>
                    </div>
                    <div>
                      <p className="text-[12px] text-ink-muted">Load used</p>
                      <p className="font-mono text-[18px] font-medium tabular-nums text-accent">{preview.capacity_utilization_pct}%</p>
                    </div>
                  </div>

                  {preview.warnings.length > 0 && (
                    <div className="rounded-[10px] border border-warning/30 bg-amber-50 p-3 text-[12px] text-warning">
                      {preview.warnings.map((w, idx) => (
                        <p key={idx}>{w}</p>
                      ))}
                    </div>
                  )}

                  <ol className="space-y-2">
                    {preview.sequenced_stops.map((st) => (
                      <li key={st.shipment_id} className="flex items-center justify-between gap-3 rounded-[10px] border hairline bg-paper px-3.5 py-2.5 text-[13px]">
                        <div className="flex items-center gap-3">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent font-mono text-[12px] font-medium text-white">
                            {st.sequence_order}
                          </span>
                          <div>
                            <p className="font-medium text-ink">{st.address}</p>
                            <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                              {st.leg_distance_km} km leg · {st.leg_duration_min} min drive
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="font-mono text-[12px] text-ink tabular-nums">{formatDateTime(st.eta_at)}</p>
                          {st.window_missed && <p className="text-[11px] text-warning">+{st.tardiness_min}m late</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : (
                <p className="text-[13px] leading-[1.6] text-ink-secondary">
                  Tick one or more shipments on the left, then click <strong>Plan best stop order</strong> to see the suggested stop sequence and driving time.
                </p>
              )}
            </Card>
          </div>

          <Card title="Dispatched routes" subtitle="Trips currently assigned to drivers">
            <div className="space-y-3">
              {(routesQuery.data?.data ?? []).map((rp) => (
                <div key={rp.id} className="rounded-[12px] border hairline bg-paper p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[15px] font-medium text-ink">{rp.name}</p>
                      <p className="text-[12px] text-ink-secondary">
                        {rp.driver_name} · {rp.vehicle_label} · Starts at {rp.warehouse_code}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[12px] text-ink-secondary tabular-nums">
                        {rp.total_distance_km} km · {rp.estimated_duration_min} min
                      </span>
                      <StatusBadge status={rp.status} />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {rp.stops.map((st) => (
                      <span key={st.id} className="rounded-[6px] border hairline bg-surface px-2.5 py-1 text-[12px] text-ink">
                        <strong className="mr-1.5 font-mono">#{st.sequence_order}</strong>
                        <span className="mr-1.5 font-mono">{st.tracking_code}</span>
                        <span className="text-ink-muted">({formatStatusLabel(st.status)})</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>

        <ConfirmDialog
          open={confirmDispatch}
          busy={dispatchRouteMutation.isPending}
          title={`Dispatch "${routeName}"?`}
          message={`This assigns ${selectedShipments.length} shipment(s) to ${chosenDriver} on ${chosenVehicle} and updates their live delivery schedule.`}
          confirmLabel="Yes, dispatch route"
          onCancel={() => setConfirmDispatch(false)}
          onConfirm={() => dispatchRouteMutation.mutate()}
        />
      </RoleGuard>
    </AppShell>
  );
}
