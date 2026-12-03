'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Wrench } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatCurrencyCents, formatDateTime } from '@/lib/format';

export default function FleetPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [showAddVeh, setShowAddVeh] = useState(false);
  const [plate, setPlate] = useState('');
  const [label, setLabel] = useState('');
  const [vehType, setVehType] = useState('van');
  const [capKg, setCapKg] = useState('1400');
  const [capM3, setCapM3] = useState('11');

  const [maintVehId, setMaintVehId] = useState('');
  const [maintDesc, setMaintDesc] = useState('');
  const [maintCost, setMaintCost] = useState('250');
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const vehiclesQuery = useQuery({
    queryKey: ['fleet-vehicles'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          plate_number: string;
          label: string;
          vehicle_type: string;
          capacity_kg: string;
          capacity_m3: string;
          status: string;
          warehouse_code: string | null;
          odometer_km: number;
        }>
      >('/api/v1/fleet/vehicles'),
    enabled: Boolean(user),
  });

  const driversQuery = useQuery({
    queryKey: ['fleet-drivers'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          full_name: string;
          email: string;
          license_number: string;
          phone: string;
          status: string;
          vehicle_label: string | null;
        }>
      >('/api/v1/fleet/drivers'),
    enabled: Boolean(user),
  });

  const maintenanceQuery = useQuery({
    queryKey: ['fleet-maintenance'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          vehicle_label: string;
          plate_number: string;
          maintenance_type: string;
          description: string;
          status: string;
          cost_cents: number;
          scheduled_for: string;
        }>
      >('/api/v1/fleet/maintenance'),
    enabled: Boolean(user),
  });

  const addVehMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/fleet/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          plateNumber: plate,
          label,
          vehicleType: vehType,
          capacityKg: Number(capKg),
          capacityM3: Number(capM3),
        }),
      }),
    onSuccess: () => {
      setErrMsg(null);
      setShowAddVeh(false);
      setPlate('');
      setLabel('');
      void queryClient.invalidateQueries({ queryKey: ['fleet-vehicles'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const addMaintMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/fleet/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: maintVehId || vehiclesQuery.data?.data[0]?.id,
          maintenanceType: 'routine',
          description: maintDesc || 'Scheduled safety inspection',
          costCents: Math.round(Number(maintCost) * 100),
          scheduledFor: new Date().toISOString(),
          putVehicleInMaintenance: true,
        }),
      }),
    onSuccess: () => {
      setErrMsg(null);
      setMaintDesc('');
      void queryClient.invalidateQueries({ queryKey: ['fleet-vehicles'] });
      void queryClient.invalidateQueries({ queryKey: ['fleet-maintenance'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const completeMaintMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/fleet/maintenance/${id}/complete`, { method: 'PATCH', body: JSON.stringify({}) }),
    onSuccess: () => {
      setErrMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['fleet-vehicles'] });
      void queryClient.invalidateQueries({ queryKey: ['fleet-maintenance'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  if (loading || !user) return null;

  const isAdmin = user.role === 'fleet_admin';
  const vehicles = vehiclesQuery.data?.data ?? [];

  return (
    <AppShell title="Fleet & service" subtitle="Vehicles, load limits, driver assignments, and service tickets">
      <div className="space-y-6">
        {errMsg && <ErrorBanner message={errMsg} />}

        <Card
          title="Vehicles"
          subtitle="Trucks in service are automatically blocked from new dispatch assignments."
          action={
            isAdmin ? (
              <PrimaryButton onClick={() => setShowAddVeh((v) => !v)}>
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add vehicle
              </PrimaryButton>
            ) : undefined
          }
        >
          {showAddVeh && isAdmin && (
            <form
              className="mb-5 grid gap-3 rounded-[10px] border hairline bg-paper p-4 sm:grid-cols-5"
              onSubmit={(e) => {
                e.preventDefault();
                addVehMutation.mutate();
              }}
            >
              <input
                required
                value={plate}
                onChange={(e) => setPlate(e.target.value)}
                placeholder="Plate (IL-9001-RS)"
                className="h-9 rounded-[8px] border hairline bg-surface px-3 font-mono text-[13px]"
              />
              <input
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Name (Sprinter 05)"
                className="h-9 rounded-[8px] border hairline bg-surface px-3 text-[13px]"
              />
              <select
                value={vehType}
                onChange={(e) => setVehType(e.target.value)}
                className="h-9 rounded-[8px] border hairline bg-surface px-3 text-[13px]"
              >
                <option value="van">Van</option>
                <option value="box_truck">Box truck</option>
                <option value="semi">Semi</option>
              </select>
              <input
                type="number"
                required
                value={capKg}
                onChange={(e) => setCapKg(e.target.value)}
                placeholder="Max kg"
                className="h-9 rounded-[8px] border hairline bg-surface px-3 font-mono text-[13px]"
              />
              <PrimaryButton type="submit" disabled={addVehMutation.isPending}>
                Save vehicle
              </PrimaryButton>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b hairline text-[12px] text-ink-muted">
                  <th className="pb-2.5 font-medium">Vehicle</th>
                  <th className="pb-2.5 font-medium">Plate</th>
                  <th className="pb-2.5 font-medium">Capacity</th>
                  <th className="pb-2.5 font-medium">Hub</th>
                  <th className="pb-2.5 font-medium">Odometer</th>
                  <th className="pb-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.07]">
                {vehicles.map((v) => (
                  <tr key={v.id}>
                    <td className="py-2.5 font-medium text-ink">{v.label}</td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary">{v.plate_number}</td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                      {v.capacity_kg} kg · {v.capacity_m3} m3
                    </td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary">{v.warehouse_code ?? '—'}</td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                      {v.odometer_km.toLocaleString()} km
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={v.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Maintenance & service tickets" subtitle="Take a vehicle off the road for repair or return it to service.">
            <form
              className="mb-4 flex flex-wrap items-center gap-2.5 rounded-[10px] border hairline bg-paper p-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                addMaintMutation.mutate();
              }}
            >
              <select
                aria-label="Vehicle for maintenance"
                value={maintVehId || vehicles[0]?.id || ''}
                onChange={(e) => setMaintVehId(e.target.value)}
                className="h-9 min-w-[140px] flex-1 rounded-[8px] border hairline bg-surface px-2.5 text-[13px]"
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              <input
                required
                value={maintDesc}
                onChange={(e) => setMaintDesc(e.target.value)}
                placeholder="Service note (e.g. Brake check)"
                className="h-9 min-w-[170px] flex-[1.3] rounded-[8px] border hairline bg-surface px-3 text-[13px]"
              />
              <SecondaryButton type="submit" disabled={addMaintMutation.isPending} className="whitespace-nowrap">
                <Wrench className="h-3.5 w-3.5" strokeWidth={1.5} />
                Put in service
              </SecondaryButton>
            </form>

            <ul className="divide-y divide-ink/[0.07] text-[13px]">
              {(maintenanceQuery.data?.data ?? []).map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <p className="font-medium text-ink">
                      {m.vehicle_label} · <span className="font-mono text-[12px] text-ink-muted">{m.plate_number}</span>
                    </p>
                    <p className="text-[12px] text-ink-secondary">{m.description}</p>
                    <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {formatCurrencyCents(m.cost_cents)} · {formatDateTime(m.scheduled_for)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={m.status} />
                    {isAdmin && m.status !== 'completed' && (
                      <SecondaryButton onClick={() => completeMaintMutation.mutate(m.id)}>Mark done</SecondaryButton>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>

          <Card title="Drivers" subtitle="Active drivers, license numbers, and assigned vehicles">
            <ul className="divide-y divide-ink/[0.07] text-[13px]">
              {(driversQuery.data?.data ?? []).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium text-ink">{d.full_name}</p>
                    <p className="font-mono text-[12px] text-ink-secondary">
                      {d.license_number} · {d.phone}
                    </p>
                    <p className="text-[12px] text-ink-muted">Vehicle: {d.vehicle_label ?? 'Unassigned'}</p>
                  </div>
                  <StatusBadge status={d.status} />
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
