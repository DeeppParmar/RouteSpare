'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CopyButton } from '@/components/CopyButton';
import { RoleGuard } from '@/components/RoleGuard';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatCard, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';

export default function WarehousePage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [selectedWh, setSelectedWh] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [pendingHandoff, setPendingHandoff] = useState<{
    id: string;
    trackingCode: string;
    status: string;
    warehouseId: string;
    reason: string;
  } | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const warehousesQuery = useQuery({
    queryKey: ['warehouses'],
    queryFn: () =>
      apiFetch<Array<{ id: string; code: string; name: string; city: string; dock_count: number; active_shipments: number }>>(
        '/api/v1/fleet/warehouses'
      ),
    enabled: Boolean(user),
  });

  const shipmentsQuery = useQuery({
    queryKey: ['warehouse-shipments'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          tracking_code: string;
          origin_warehouse_id: string;
          origin_warehouse_code: string;
          destination_city: string;
          weight_kg: string;
          status: string;
          promised_at: string;
        }>
      >('/api/v1/shipments?limit=50'),
    enabled: Boolean(user),
  });

  const handoffMutation = useMutation({
    mutationFn: ({ id, status, warehouseId, reason }: { id: string; status: string; warehouseId: string; reason: string }) =>
      apiFetch(`/api/v1/shipments/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, warehouseId, reason }),
      }),
    onSuccess: () => {
      setPendingHandoff(null);
      setErrMsg(null);
      setNotice('Warehouse dock check-in saved.');
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingHandoff(null);
      setErrMsg((err as Error).message);
    },
  });

  if (loading || !user) return null;

  const warehouses = warehousesQuery.data?.data ?? [];
  const activeWh =
    selectedWh ||
    warehouses.find((w) => w.active_shipments > 0)?.id ||
    warehouses[0]?.id ||
    '';
  const allShipments = shipmentsQuery.data?.data ?? [];
  const whShipments = activeWh ? allShipments.filter((s) => s.origin_warehouse_id === activeWh) : allShipments;
  const activeHubObj = warehouses.find((w) => w.id === activeWh);
  const stagedCount = whShipments.filter((s) => s.status === 'at_warehouse').length;
  const inboundCount = whShipments.filter((s) => ['assigned', 'picked_up', 'in_transit'].includes(s.status)).length;

  return (
    <AppShell
      title="Warehouse dock"
      subtitle="Check packages into loading bays and confirm when loaded trucks depart"
      guide={
        user.role === 'warehouse_operator'
          ? {
              sectionKey: 'warehouse_dock',
              title: 'How Warehouse Dock works',
              summary: 'Pick your warehouse hub at the top to check freight in at the dock or confirm when a truck leaves.',
              steps: [
                'Click one of the warehouse hub cards (like MKE-01 or ORD-01) to view loads at that building.',
                'Click "Arrived at dock" when an inbound truck unloads a shipment at your bay.',
                'Click "Departed dock" once a staged load is placed onto its outgoing truck and leaves.',
              ],
            }
          : undefined
      }
    >
      <RoleGuard allowedRoles={['warehouse_operator']}>
        <div className="space-y-6">
          {errMsg && <ErrorBanner message={errMsg} />}
          {notice && (
            <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
              <Check className="h-4 w-4" strokeWidth={1.75} />
              {notice}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Waiting on dock"
              value={stagedCount}
              context={`Ready to load at ${activeHubObj?.code ?? 'this hub'}`}
              emphasis={stagedCount > 0}
            />
            <StatCard
              label="Inbound / active transfers"
              value={inboundCount}
              context="Scheduled into or moving from bay"
            />
            <StatCard
              label="Loading bays"
              value={activeHubObj?.dock_count ?? 0}
              context={activeHubObj?.name ?? 'Hub docks'}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {warehouses.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelectedWh(w.id)}
                className={`rounded-[12px] border p-4 text-left transition-colors ${
                  activeWh === w.id
                    ? 'border-accent bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.05)]'
                    : 'hairline bg-surface/70 hover:bg-surface'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[13px] font-medium text-accent">{w.code}</span>
                  <span className="font-mono text-[12px] text-ink-muted">{w.dock_count} loading bays</span>
                </div>
                <p className="mt-1.5 text-[15px] font-medium text-ink">{w.name}</p>
                <p className="text-[12px] text-ink-secondary">{w.city} · {w.active_shipments} loads waiting</p>
              </button>
            ))}
          </div>

          <Card title="Dock queue" subtitle="One-tap buttons record arrival at the bay or confirm outbound departure.">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b hairline text-[12px] text-ink-muted">
                    <th className="pb-2.5 font-medium">Tracking</th>
                    <th className="pb-2.5 font-medium">Going to</th>
                    <th className="pb-2.5 font-medium">Weight</th>
                    <th className="pb-2.5 font-medium">Promised by</th>
                    <th className="pb-2.5 font-medium">Status</th>
                    <th className="pb-2.5 font-medium">Dock action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/[0.07]">
                  {whShipments.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-medium text-ink">{s.tracking_code}</span>
                          <CopyButton value={s.tracking_code} label="Copy" />
                        </div>
                      </td>
                      <td className="py-3 text-ink">{s.destination_city}</td>
                      <td className="py-3 font-mono text-[12px] text-ink-secondary tabular-nums">{s.weight_kg} kg</td>
                      <td className="py-3 font-mono text-[12px] text-ink-secondary tabular-nums">{formatDateTime(s.promised_at)}</td>
                      <td className="py-3">
                        <StatusBadge status={s.status} />
                      </td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-2">
                          {['assigned', 'picked_up', 'in_transit'].includes(s.status) && (
                            <SecondaryButton
                              onClick={() =>
                                setPendingHandoff({
                                  id: s.id,
                                  trackingCode: s.tracking_code,
                                  status: 'at_warehouse',
                                  warehouseId: activeWh,
                                  reason: 'Arrived at warehouse dock',
                                })
                              }
                            >
                              Arrived at dock
                            </SecondaryButton>
                          )}
                          {s.status === 'at_warehouse' && (
                            <PrimaryButton
                              onClick={() =>
                                setPendingHandoff({
                                  id: s.id,
                                  trackingCode: s.tracking_code,
                                  status: 'in_transit',
                                  warehouseId: activeWh,
                                  reason: 'Loaded and departed dock',
                                })
                              }
                            >
                              Departed dock
                            </PrimaryButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <ConfirmDialog
          open={pendingHandoff !== null}
          busy={handoffMutation.isPending}
          title={
            pendingHandoff?.status === 'at_warehouse'
              ? `Check ${pendingHandoff.trackingCode} into the dock?`
              : `Mark ${pendingHandoff?.trackingCode ?? ''} as departed?`
          }
          message={
            pendingHandoff?.status === 'at_warehouse'
              ? 'This records that the freight has arrived at this warehouse dock.'
              : 'This confirms the load is on an outgoing truck and notifies the customer.'
          }
          confirmLabel={pendingHandoff?.status === 'at_warehouse' ? 'Yes, arrived at dock' : 'Yes, departed'}
          onCancel={() => setPendingHandoff(null)}
          onConfirm={() => {
            if (pendingHandoff) {
              handoffMutation.mutate({
                id: pendingHandoff.id,
                status: pendingHandoff.status,
                warehouseId: pendingHandoff.warehouseId,
                reason: pendingHandoff.reason,
              });
            }
          }}
        />
      </RoleGuard>
    </AppShell>
  );
}
