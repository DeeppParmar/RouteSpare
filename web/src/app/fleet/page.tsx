'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Wrench } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { RoleGuard } from '@/components/RoleGuard';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatCard, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatCurrencyCents, formatDateTime, formatStatusLabel } from '@/lib/format';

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
  const [maintType, setMaintType] = useState<'routine' | 'inspection' | 'repair' | 'tire_brake'>('routine');
  const [maintDesc, setMaintDesc] = useState('');
  const [maintCostDollars, setMaintCostDollars] = useState('250');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [confirmState, setConfirmState] = useState<
    | { kind: 'addVehicle' }
    | { kind: 'startMaint'; vehicleLabel: string; costCents: number; maintType: string }
    | { kind: 'completeMaint'; id: string; vehicleLabel: string; costCents: number; description: string }
    | null
  >(null);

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
      setConfirmState(null);
      setErrMsg(null);
      setSuccessMsg(`Vehicle "${label}" added to active fleet.`);
      setShowAddVeh(false);
      setPlate('');
      setLabel('');
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setConfirmState(null);
      setSuccessMsg(null);
      setErrMsg((err as Error).message);
    },
  });

  const addMaintMutation = useMutation({
    mutationFn: () => {
      const parsedCostCents = Math.max(0, Math.round((Number(maintCostDollars) || 0) * 100));
      const chosenId =
        maintVehId || vehiclesQuery.data?.data.find((v) => v.status === 'available')?.id || '';
      return apiFetch('/api/v1/fleet/maintenance', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: chosenId,
          maintenanceType: maintType,
          description: maintDesc || 'Scheduled safety inspection',
          costCents: parsedCostCents,
          scheduledFor: new Date().toISOString(),
          putVehicleInMaintenance: true,
        }),
      });
    },
    onSuccess: () => {
      setConfirmState(null);
      setErrMsg(null);
      setSuccessMsg(`Logged service bill for ${chosenMaintVeh} and marked it In service.`);
      setMaintDesc('');
      setMaintCostDollars('250');
      setMaintVehId('');
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setConfirmState(null);
      setSuccessMsg(null);
      setErrMsg((err as Error).message);
    },
  });

  const completeMaintMutation = useMutation({
    mutationFn: ({ id, costCents }: { id: string; costCents: number }) =>
      apiFetch(`/api/v1/fleet/maintenance/${id}/complete`, {
        method: 'PATCH',
        body: JSON.stringify({ costCents }),
      }),
    onSuccess: () => {
      setConfirmState(null);
      setErrMsg(null);
      setSuccessMsg('Service bill settled and vehicle returned to Available.');
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setConfirmState(null);
      setSuccessMsg(null);
      setErrMsg((err as Error).message);
    },
  });

  if (loading || !user) return null;

  const isAdmin = user.role === 'fleet_admin';
  const vehicles = vehiclesQuery.data?.data ?? [];
  const maintenanceList = maintenanceQuery.data?.data ?? [];
  const availableVehicles = vehicles.filter((v) => v.status === 'available');
  const activeMaintVehId =
    maintVehId && vehicles.some((v) => v.id === maintVehId && v.status === 'available')
      ? maintVehId
      : (availableVehicles[0]?.id ?? '');
  const chosenMaintVeh = vehicles.find((v) => v.id === activeMaintVehId)?.label ?? 'this vehicle';
  const totalBillingCents = maintenanceList.reduce((acc, m) => acc + (m.cost_cents ?? 0), 0);
  const openMaintList = maintenanceList.filter((m) => m.status !== 'completed');
  const openBillingCents = openMaintList.reduce((acc, m) => acc + (m.cost_cents ?? 0), 0);
  const completedMaintList = maintenanceList.filter((m) => m.status === 'completed');
  const settledBillingCents = completedMaintList.reduce((acc, m) => acc + (m.cost_cents ?? 0), 0);

  return (
    <AppShell
      title="Fleet & service"
      subtitle="Manage vehicles, driver roster, and repair billing (Fleet Manager only)"
      guide={
        isAdmin
          ? {
              sectionKey: 'fleet_service',
              title: 'How Fleet & Service works',
              summary: 'Add fleet vehicles, log garage service bills, and control when trucks can return to active routes.',
              steps: [
                'Check the Service billing summary at the top to track open repair bills against settled maintenance costs.',
                'Use "Put in service" with a service type and cost ($) to take a vehicle off the road and log its repair bill.',
                'Click "Mark done" to confirm the final service bill and make the truck Available for dispatch again.',
              ],
            }
          : undefined
      }
    >
      <RoleGuard allowedRoles={['fleet_admin']}>
        <div className="space-y-6">
          {errMsg && <ErrorBanner message={errMsg} />}
          {successMsg && (
            <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
              <Check className="h-4 w-4" strokeWidth={1.75} />
              {successMsg}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Total service spend"
              value={formatCurrencyCents(totalBillingCents)}
              context={`Across ${maintenanceList.length} logged repair bills`}
            />
            <StatCard
              label="Open repair bills"
              value={formatCurrencyCents(openBillingCents)}
              context={`${openMaintList.length} truck(s) currently in service`}
              emphasis={openBillingCents > 0}
            />
            <StatCard
              label="Settled & completed"
              value={formatCurrencyCents(settledBillingCents)}
              context={`${completedMaintList.length} finished service ticket(s)`}
            />
          </div>

          <Card
            title="Vehicles"
            subtitle="Vehicles marked In service cannot be assigned to deliveries."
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
                  setConfirmState({ kind: 'addVehicle' });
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
                    <th className="pb-2.5 font-medium">License plate</th>
                    <th className="pb-2.5 font-medium">Load limit</th>
                    <th className="pb-2.5 font-medium">Home hub</th>
                    <th className="pb-2.5 font-medium">Mileage</th>
                    <th className="pb-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/[0.07]">
                  {vehicles.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2.5 font-medium text-ink">{v.label}</td>
                      <td className="py-2.5 font-mono text-[12px] text-ink-secondary">{v.plate_number}</td>
                      <td className="py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                        {v.capacity_kg} kg · {v.capacity_m3} m³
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
            <Card
              title="Service billing & repair tickets"
              subtitle="Log repair costs, take a truck off the road, or confirm payment to return it."
            >
              <form
                className="mb-4 grid gap-2.5 rounded-[10px] border hairline bg-paper p-3.5 sm:grid-cols-12"
                onSubmit={(e) => {
                  e.preventDefault();
                  const costCents = Math.max(0, Math.round((Number(maintCostDollars) || 0) * 100));
                  setConfirmState({ kind: 'startMaint', vehicleLabel: chosenMaintVeh, costCents, maintType });
                }}
              >
                <select
                  aria-label="Vehicle for maintenance"
                  value={activeMaintVehId}
                  onChange={(e) => setMaintVehId(e.target.value)}
                  className="h-9 rounded-[8px] border hairline bg-surface px-2.5 text-[13px] sm:col-span-4"
                >
                  {availableVehicles.length === 0 && <option value="">No available trucks right now</option>}
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id} disabled={v.status !== 'available'}>
                      {v.label} ({formatStatusLabel(v.status)})
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Service type"
                  value={maintType}
                  onChange={(e) => setMaintType(e.target.value as 'routine' | 'inspection' | 'repair' | 'tire_brake')}
                  className="h-9 rounded-[8px] border hairline bg-surface px-2.5 text-[13px] sm:col-span-4"
                >
                  <option value="routine">Routine service</option>
                  <option value="inspection">Safety inspection</option>
                  <option value="repair">Engine / body repair</option>
                  <option value="tire_brake">Tires &amp; brakes</option>
                </select>
                <label className="relative flex items-center sm:col-span-4">
                  <span className="pointer-events-none absolute left-2.5 font-mono text-[12px] text-ink-muted">$</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    aria-label="Service bill cost in dollars"
                    value={maintCostDollars}
                    onChange={(e) => setMaintCostDollars(e.target.value)}
                    placeholder="250"
                    className="h-9 w-full rounded-[8px] border hairline bg-surface pl-6 pr-2.5 font-mono text-[13px] tabular-nums"
                  />
                </label>
                <input
                  required
                  value={maintDesc}
                  onChange={(e) => setMaintDesc(e.target.value)}
                  placeholder="Repair note (e.g. Front brake pad replacement)"
                  className="h-9 rounded-[8px] border hairline bg-surface px-3 text-[13px] sm:col-span-8"
                />
                <SecondaryButton
                  type="submit"
                  disabled={addMaintMutation.isPending || !activeMaintVehId}
                  className="whitespace-nowrap sm:col-span-4 justify-center"
                >
                  <Wrench className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Put in service
                </SecondaryButton>
                <p className="text-[11px] text-ink-muted sm:col-span-12">
                  Confirming logs this service bill and blocks the truck from new dispatches until settled.
                </p>
              </form>

              <ul className="divide-y divide-ink/[0.07] text-[13px]">
                {maintenanceList.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="font-medium text-ink">
                        {m.vehicle_label} · <span className="font-mono text-[12px] text-ink-muted">{m.plate_number}</span>
                      </p>
                      <p className="text-[12px] text-ink-secondary">
                        <span className="capitalize">{m.maintenance_type.replace('_', ' & ')}</span>: {m.description}
                      </p>
                      <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                        Bill {formatCurrencyCents(m.cost_cents)} · {formatDateTime(m.scheduled_for)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={m.status} />
                      {isAdmin && m.status !== 'completed' && (
                        <SecondaryButton
                          onClick={() =>
                            setConfirmState({
                              kind: 'completeMaint',
                              id: m.id,
                              vehicleLabel: m.vehicle_label,
                              costCents: m.cost_cents,
                              description: m.description,
                            })
                          }
                        >
                          Mark done
                        </SecondaryButton>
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
                      <p className="text-[12px] text-ink-muted">Truck: {d.vehicle_label ?? 'Unassigned'}</p>
                    </div>
                    <StatusBadge status={d.status} />
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>

        <ConfirmDialog
          open={confirmState !== null}
          busy={addVehMutation.isPending || addMaintMutation.isPending || completeMaintMutation.isPending}
          title={
            confirmState?.kind === 'addVehicle'
              ? `Add vehicle "${label}"?`
              : confirmState?.kind === 'startMaint'
                ? `Log ${formatCurrencyCents(confirmState.costCents)} service bill for ${confirmState.vehicleLabel}?`
                : confirmState?.kind === 'completeMaint'
                  ? `Settle ${formatCurrencyCents(confirmState.costCents)} bill and clear ${confirmState.vehicleLabel}?`
                  : ''
          }
          message={
            confirmState?.kind === 'addVehicle'
              ? `Registers ${label} (${plate}, ${capKg} kg max load) into the active fleet.`
              : confirmState?.kind === 'startMaint'
                ? `${confirmState.vehicleLabel} will be marked In service (${confirmState.maintType.replace('_', ' & ')}, ${formatCurrencyCents(confirmState.costCents)} bill) and blocked from new dispatch routes.`
                : confirmState?.kind === 'completeMaint'
                  ? `Finalizes the ${formatCurrencyCents(confirmState.costCents)} repair bill ("${confirmState.description}") and marks ${confirmState.vehicleLabel} Available for dispatch again.`
                  : ''
          }
          confirmLabel={
            confirmState?.kind === 'addVehicle'
              ? 'Yes, add vehicle'
              : confirmState?.kind === 'startMaint'
                ? 'Yes, log bill & put in service'
                : 'Yes, settle bill & mark available'
          }
          onCancel={() => setConfirmState(null)}
          onConfirm={() => {
            if (confirmState?.kind === 'addVehicle') addVehMutation.mutate();
            else if (confirmState?.kind === 'startMaint') addMaintMutation.mutate();
            else if (confirmState?.kind === 'completeMaint') {
              completeMaintMutation.mutate({ id: confirmState.id, costCents: confirmState.costCents });
            }
          }}
        />
      </RoleGuard>
    </AppShell>
  );
}
