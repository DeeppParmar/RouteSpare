'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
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
      setErrMsg(null);
      setNotice('Dock handoff recorded.');
      void queryClient.invalidateQueries({ queryKey: ['warehouse-shipments'] });
      void queryClient.invalidateQueries({ queryKey: ['warehouses'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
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

  return (
    <AppShell title="Warehouse dock" subtitle="Check freight into loading docks and confirm outbound departure">
      <div className="space-y-6">
        {errMsg && <ErrorBanner message={errMsg} />}
        {notice && (
          <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
            <Check className="h-4 w-4" strokeWidth={1.75} />
            {notice}
          </div>
        )}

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
                <span className="font-mono text-[12px] text-ink-muted">{w.dock_count} docks</span>
              </div>
              <p className="mt-1.5 text-[15px] font-medium text-ink">{w.name}</p>
              <p className="text-[12px] text-ink-secondary">{w.city} · {w.active_shipments} active loads</p>
            </button>
          ))}
        </div>

        <Card title="Dock queue" subtitle="One-tap actions to check freight in at the dock or mark it loaded and departed.">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b hairline text-[12px] text-ink-muted">
                  <th className="pb-2.5 font-medium">Tracking</th>
                  <th className="pb-2.5 font-medium">Destination</th>
                  <th className="pb-2.5 font-medium">Weight</th>
                  <th className="pb-2.5 font-medium">Promised by</th>
                  <th className="pb-2.5 font-medium">Status</th>
                  <th className="pb-2.5 font-medium">Dock action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.07]">
                {whShipments.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 font-mono font-medium text-ink">{s.tracking_code}</td>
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
                              handoffMutation.mutate({
                                id: s.id,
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
                              handoffMutation.mutate({
                                id: s.id,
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
    </AppShell>
  );
}
