'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, ROLE_LABELS, type UserRole } from '@/lib/format';

export default function OperationsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const notificationsQuery = useQuery({
    queryKey: ['ops-notifications'],
    queryFn: () =>
      apiFetch<Array<{ id: string; tracking_code: string | null; channel: string; event_type: string; message: string; status: string; attempts: number; created_at: string }>>(
        '/api/v1/analytics/notifications'
      ),
    enabled: Boolean(user),
  });

  const jobsQuery = useQuery({
    queryKey: ['ops-jobs'],
    queryFn: () =>
      apiFetch<Array<{ id: string; job_type: string; status: string; attempts: number; max_attempts: number; last_error: string | null; created_at: string }>>(
        '/api/v1/analytics/jobs'
      ),
    enabled: Boolean(user && (user.role === 'fleet_admin' || user.role === 'dispatcher')),
  });

  const healthQuery = useQuery({
    queryKey: ['ops-integrations-health'],
    queryFn: () =>
      apiFetch<{ maps: { rateLimited: boolean }; notifications: { outageSimulated: boolean } }>(
        '/api/v1/analytics/integrations/health'
      ),
    enabled: Boolean(user),
  });

  const usersQuery = useQuery({
    queryKey: ['ops-users'],
    queryFn: () =>
      apiFetch<Array<{ id: string; full_name: string; email: string; role: UserRole; active: boolean }>>('/api/v1/auth/users'),
    enabled: Boolean(user && (user.role === 'fleet_admin' || user.role === 'dispatcher')),
  });

  const retryJobMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/analytics/jobs/${id}/retry`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      setErrMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['ops-jobs'] });
      void queryClient.invalidateQueries({ queryKey: ['ops-notifications'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const simMutation = useMutation({
    mutationFn: (payload: { notificationOutage?: boolean; mapsRateLimit?: boolean }) =>
      apiFetch('/api/v1/analytics/integrations/simulate', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ops-integrations-health'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: UserRole }) =>
      apiFetch(`/api/v1/auth/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
    onSuccess: () => {
      setErrMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['ops-users'] });
    },
    onError: (err) => setErrMsg((err as Error).message),
  });

  if (loading || !user) return null;

  const health = healthQuery.data?.data;

  return (
    <AppShell title="Alerts & team" subtitle="Delivery alerts, background job recovery, integration health, and role access">
      <div className="space-y-6">
        {errMsg && <ErrorBanner message={errMsg} />}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Recent notifications" subtitle="Customer and delay messages dispatched by the outbox">
            <ul className="divide-y divide-ink/[0.07] text-[13px]">
              {(notificationsQuery.data?.data ?? []).slice(0, 8).map((n) => (
                <li key={n.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div>
                    <p className="text-ink">{n.message}</p>
                    <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {n.channel} · {n.attempts} tries · {formatDateTime(n.created_at)}
                    </p>
                  </div>
                  <StatusBadge status={n.status} />
                </li>
              ))}
            </ul>
          </Card>

          <Card
            title="Background jobs & recovery"
            subtitle="Failed or dead-lettered jobs can be safely replayed once providers recover."
            action={
              health && (
                <div className="flex gap-2">
                  <SecondaryButton
                    onClick={() =>
                      simMutation.mutate({ notificationOutage: !health.notifications.outageSimulated })
                    }
                  >
                    {health.notifications.outageSimulated ? 'Restore alerts' : 'Simulate alert outage'}
                  </SecondaryButton>
                </div>
              )
            }
          >
            <ul className="divide-y divide-ink/[0.07] text-[13px]">
              {(jobsQuery.data?.data ?? []).length === 0 ? (
                <p className="text-ink-secondary">No background jobs queued yet.</p>
              ) : (
                (jobsQuery.data?.data ?? []).slice(0, 8).map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="font-mono text-[12px] font-medium text-ink">{j.job_type}</p>
                      <p className="text-[12px] text-ink-secondary">
                        Attempts {j.attempts}/{j.max_attempts}
                        {j.last_error ? ` · ${j.last_error}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={j.status} />
                      {j.status !== 'completed' && (
                        <PrimaryButton onClick={() => retryJobMutation.mutate(j.id)}>
                          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
                          Retry
                        </PrimaryButton>
                      )}
                    </div>
                  </li>
                ))
              )}
            </ul>
          </Card>
        </div>

        <Card
          title="Team roles & access"
          subtitle="Clear role assignments so each operator sees only the screens they need."
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b hairline text-[12px] text-ink-muted">
                  <th className="pb-2.5 font-medium">Name</th>
                  <th className="pb-2.5 font-medium">Email</th>
                  <th className="pb-2.5 font-medium">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/[0.07]">
                {(usersQuery.data?.data ?? []).map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 font-medium text-ink">{u.full_name}</td>
                    <td className="py-2.5 font-mono text-[12px] text-ink-secondary">{u.email}</td>
                    <td className="py-2.5">
                      {user.role === 'fleet_admin' ? (
                        <select
                          aria-label={`Role for ${u.full_name}`}
                          value={u.role}
                          onChange={(e) => roleMutation.mutate({ id: u.id, role: e.target.value as UserRole })}
                          className="h-8 rounded-[6px] border hairline bg-paper px-2.5 text-[12px]"
                        >
                          {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-ink-secondary">{ROLE_LABELS[u.role]}</span>
                      )}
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
