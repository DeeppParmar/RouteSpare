'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { RouteNetworkMap, type MapShipment, type MapWarehouse } from '@/components/RouteNetworkMap';
import { Card, ErrorBanner, PrimaryButton, StatCard, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, ROLE_LABELS } from '@/lib/format';

interface AnalyticsPayload {
  totalShipments: number;
  deliveredShipments: number;
  delayedShipments: number;
  onTimeRatePct: number;
  totalVehicles?: number;
  activeVehicles?: number;
  vehiclesInMaintenance?: number;
  openMaintenanceTickets?: number;
  byStatus: Record<string, number>;
  trend?: Array<{ day: string; completed: number; delayed: number }>;
}

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const analyticsQuery = useQuery({
    queryKey: ['analytics-fleet'],
    queryFn: () => apiFetch<AnalyticsPayload>('/api/v1/analytics/fleet'),
    enabled: Boolean(user),
  });

  const shipmentsQuery = useQuery({
    queryKey: ['shipments-overview'],
    queryFn: () => apiFetch<MapShipment[]>('/api/v1/shipments?limit=50'),
    enabled: Boolean(user),
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch<MapWarehouse[]>('/api/v1/fleet/warehouses'),
    enabled: Boolean(user && user.role !== 'customer'),
  });

  if (loading || !user) {
    return <div className="flex min-h-screen items-center justify-center bg-paper text-[14px] text-ink-secondary">Loading...</div>;
  }

  const stats = analyticsQuery.data?.data;
  const shipments = shipmentsQuery.data?.data ?? [];
  const warehouses = warehousesQuery.data?.data ?? [];
  const attentionList = shipments.filter((s) => s.is_delayed || s.status === 'delayed' || s.status === 'pending_dispatch');
  const isStaffOps = user.role === 'dispatcher' || user.role === 'fleet_admin';

  return (
    <AppShell
      title={`${ROLE_LABELS[user.role]} home`}
      subtitle="See what is on the road right now and what needs attention next"
      guide={{
        sectionKey: `overview_${user.role}`,
        title: `Welcome to your ${ROLE_LABELS[user.role]} home`,
        summary: isStaffOps
          ? 'This screen gives you a live picture of all active routes, trucks, and deliveries that need attention.'
          : 'This screen shows only the shipments and daily tasks assigned to your role.',
        steps: isStaffOps
          ? [
              'Check the four summary cards at the top for delayed orders or idle trucks.',
              'Click any line or tracking button on the map to see who is driving and when they arrive.',
              'Use the left menu to create orders, plan route stops, or manage vehicle service.',
            ]
          : [
              'Review your active counts in the top summary card.',
              'Click the blue button on the right to open your main work screen.',
              'Use the "How this works" button in the top bar anytime you want a reminder.',
            ],
      }}
    >
      <div className="space-y-6">
        {(analyticsQuery.isError || shipmentsQuery.isError) && (
          <ErrorBanner
            message="Could not load live delivery information."
            onRetry={() => {
              void analyticsQuery.refetch();
              void shipmentsQuery.refetch();
            }}
          />
        )}

        {!isStaffOps && (
          <Card
            title={
              user.role === 'driver'
                ? 'Ready for today’s stops'
                : user.role === 'warehouse_operator'
                  ? 'Warehouse dock floor'
                  : 'Your package deliveries'
            }
            subtitle={
              user.role === 'driver'
                ? 'Open your stops list to send location check-ins and collect delivery signatures.'
                : user.role === 'warehouse_operator'
                  ? 'Check trucks arriving at your loading docks and mark loads when they depart.'
                  : 'See your active orders, expected arrival times, and signed receipts.'
            }
            action={
              <Link
                href={user.role === 'driver' ? '/driver' : user.role === 'warehouse_operator' ? '/warehouse' : '/track'}
              >
                <PrimaryButton>
                  {user.role === 'driver'
                    ? 'Open my stops'
                    : user.role === 'warehouse_operator'
                      ? 'Open dock board'
                      : 'Look up by code'}
                  <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
                </PrimaryButton>
              </Link>
            }
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[10px] border hairline bg-paper p-3.5">
                <p className="text-[12px] text-ink-muted">Your shipments</p>
                <p className="mt-1 font-mono text-[22px] font-medium tabular-nums text-ink">{shipments.length}</p>
              </div>
              <div className="rounded-[10px] border hairline bg-paper p-3.5">
                <p className="text-[12px] text-ink-muted">On the way</p>
                <p className="mt-1 font-mono text-[22px] font-medium tabular-nums text-accent">
                  {shipments.filter((s) => !['delivered', 'cancelled'].includes(s.status)).length}
                </p>
              </div>
              <div className="rounded-[10px] border hairline bg-paper p-3.5">
                <p className="text-[12px] text-ink-muted">Delivered</p>
                <p className="mt-1 font-mono text-[22px] font-medium tabular-nums text-positive">
                  {shipments.filter((s) => s.status === 'delivered').length}
                </p>
              </div>
            </div>
          </Card>
        )}

        {isStaffOps && stats && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label="Total shipments" value={stats.totalShipments} context="Across all hubs" />
            <StatCard
              label="On-time deliveries"
              value={`${stats.onTimeRatePct}%`}
              context={`${stats.deliveredShipments} completed`}
              emphasis
            />
            <StatCard
              label="Trucks on the road"
              value={`${stats.activeVehicles ?? 0} / ${stats.totalVehicles ?? 0}`}
              context={`${stats.vehiclesInMaintenance ?? 0} in service`}
            />
            <StatCard
              label="Needs attention"
              value={stats.delayedShipments}
              context={`${stats.byStatus.pending_dispatch ?? 0} waiting for driver`}
            />
          </div>
        )}

        {user.role !== 'customer' && (
          <Card
            title="Live route & fleet map"
            subtitle="Click any route line or tracking code button to see the warehouse, driver, and expected arrival."
            action={
              isStaffOps ? (
                <Link
                  href="/routes"
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border hairline bg-raised px-3 text-[13px] font-medium text-ink hover:bg-[#e5e0d5]"
                >
                  Plan route
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              ) : undefined
            }
          >
            <RouteNetworkMap
              warehouses={warehouses}
              shipments={shipments}
              hideLiveCoordinates={user.role === 'warehouse_operator'}
            />
          </Card>
        )}

        {isStaffOps && stats && stats.trend && (
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <Card title="7-day delivery summary" subtitle="Deliveries finished on time compared with delayed orders">
              <div className="h-[280px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.trend} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid stroke="rgba(28, 25, 23, 0.08)" vertical={false} />
                    <XAxis
                      dataKey="day"
                      tick={{ fill: '#635D58', fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: '#635D58', fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: 'rgba(28, 25, 23, 0.12)',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="completed" name="Completed" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="delayed" name="Delayed" fill="#B45309" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card
              title="Needs attention"
              subtitle="Delayed orders and packages waiting for a driver"
              action={
                <Link href="/shipments" className="text-[12px] font-medium text-accent hover:underline">
                  View all
                </Link>
              }
            >
              {attentionList.length === 0 ? (
                <p className="text-[13px] text-ink-secondary">Everything is running on schedule.</p>
              ) : (
                <ul className="divide-y divide-ink/[0.08]">
                  {attentionList.slice(0, 6).map((s) => (
                    <li key={s.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-mono text-[13px] font-medium text-ink">{s.tracking_code}</p>
                        <p className="truncate text-[12px] text-ink-secondary">{s.destination_city}</p>
                        <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                          Due {formatDateTime(s.promised_at)}
                        </p>
                      </div>
                      <StatusBadge status={s.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}

        <Card
          title="Recent shipments"
          subtitle="Latest status for orders you are allowed to view"
          action={
            user.role !== 'driver' && user.role !== 'warehouse_operator' ? (
              <Link href="/shipments" className="text-[13px] font-medium text-accent hover:underline">
                Open full list
              </Link>
            ) : undefined
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b hairline text-[12px] text-ink-muted">
                  <th className="pb-2.5 font-medium">Tracking</th>
                  <th className="pb-2.5 font-medium">Origin</th>
                  <th className="pb-2.5 font-medium">Destination</th>
                  <th className="pb-2.5 font-medium">Driver & truck</th>
                  <th className="pb-2.5 font-medium">Expected arrival</th>
                  <th className="pb-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.07]">
                {shipments.slice(0, 8).map((s) => (
                  <tr key={s.id} className="hover:bg-paper/70">
                    <td className="py-2.5 font-mono font-medium text-ink">{s.tracking_code}</td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary">{s.origin_warehouse_code}</td>
                    <td className="py-2.5 text-ink">{s.destination_city}</td>
                    <td className="py-2.5 text-ink-secondary">
                      {s.driver_name ? `${s.driver_name} (${s.vehicle_label})` : 'Waiting for driver'}
                    </td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary tabular-nums">
                      {formatDateTime(s.eta_at || s.promised_at)}
                    </td>
                    <td className="py-2.5">
                      <StatusBadge status={s.status} />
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
