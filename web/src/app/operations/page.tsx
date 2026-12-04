'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, RefreshCw } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { RoleGuard } from '@/components/RoleGuard';
import { Card, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, ROLE_HIERARCHY_MATRIX, ROLE_LABELS, ROLE_TIERS, type UserRole } from '@/lib/format';

export default function OperationsPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [pendingAction, setPendingAction] = useState<
    | { kind: 'retryJob'; id: string }
    | { kind: 'toggleOutage'; nextOutage: boolean }
    | { kind: 'changeRole'; userId: string; fullName: string; nextRole: UserRole }
    | null
  >(null);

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
    enabled: Boolean(user && (user.role === 'fleet_admin' || user.role === 'dispatcher')),
  });

  const usersQuery = useQuery({
    queryKey: ['ops-users'],
    queryFn: () =>
      apiFetch<Array<{ id: string; full_name: string; email: string; role: UserRole; active: boolean }>>('/api/v1/auth/users'),
    enabled: Boolean(user && user.role === 'fleet_admin'),
  });

  const retryJobMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/analytics/jobs/${id}/retry`, { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: () => {
      setPendingAction(null);
      setErrMsg(null);
      setSuccessMsg('Alert retry queued and processed.');
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingAction(null);
      setSuccessMsg(null);
      setErrMsg((err as Error).message);
    },
  });

  const simMutation = useMutation({
    mutationFn: (payload: { notificationOutage?: boolean; mapsRateLimit?: boolean }) =>
      apiFetch('/api/v1/analytics/integrations/simulate', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: (_res, vars) => {
      setPendingAction(null);
      setErrMsg(null);
      setSuccessMsg(vars.notificationOutage ? 'Alert outage simulation enabled.' : 'Normal alert delivery restored.');
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingAction(null);
      setSuccessMsg(null);
      setErrMsg((err as Error).message);
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: UserRole }) =>
      apiFetch(`/api/v1/auth/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
    onSuccess: (_res, vars) => {
      setPendingAction(null);
      setErrMsg(null);
      setSuccessMsg(`Team member role updated to ${ROLE_LABELS[vars.role]}.`);
      void queryClient.invalidateQueries();
    },
    onError: (err) => {
      setPendingAction(null);
      setSuccessMsg(null);
      setErrMsg((err as Error).message);
    },
  });

  if (loading || !user) return null;

  const health = healthQuery.data?.data;
  const isAdmin = user.role === 'fleet_admin';

  return (
    <AppShell
      title={isAdmin ? 'Alerts & team' : 'Delivery alerts'}
      subtitle={
        isAdmin
          ? 'Monitor customer notifications, retry failed alerts, and manage who has each role'
          : 'Check customer delivery messages and retry any alerts that failed to send'
      }
      guide={
        user.role === 'fleet_admin' || user.role === 'dispatcher'
          ? {
              sectionKey: `operations_${user.role}`,
              title: isAdmin ? 'How Alerts & Team works' : 'How Delivery Alerts works',
              summary: isAdmin
                ? 'Watch outgoing customer alerts, resend any messages that failed during an outage, and set each team member’s role.'
                : 'Review messages sent to customers when orders are created, delayed, or delivered.',
              steps: [
                'Recent notifications shows every message sent to customers and whether it succeeded.',
                'Under Background alert queue, click "Retry" to resend any failed notification once the service is healthy.',
                isAdmin
                  ? 'Under Team roles, only Fleet Managers can change a person’s role—every change asks you to confirm first.'
                  : 'Use the left sidebar anytime to return to Overview or Route planner.',
              ],
            }
          : undefined
      }
    >
      <RoleGuard allowedRoles={['fleet_admin', 'dispatcher']}>
        <div className="space-y-6">
          {errMsg && <ErrorBanner message={errMsg} />}
          {successMsg && (
            <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
              <Check className="h-4 w-4" strokeWidth={1.75} />
              {successMsg}
            </div>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="Customer notifications" subtitle="Messages sent for new orders, delays, and completed deliveries">
              <ul className="divide-y divide-ink/[0.07] text-[13px]">
                {(notificationsQuery.data?.data ?? []).slice(0, 8).map((n) => (
                  <li key={n.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div>
                      <p className="text-ink">{n.message}</p>
                      <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                        {n.channel} · {n.attempts} try · {formatDateTime(n.created_at)}
                      </p>
                    </div>
                    <StatusBadge status={n.status} />
                  </li>
                ))}
              </ul>
            </Card>

            <Card
              title="Background alert queue"
              subtitle="Failed alerts stay queued safely and can be retried with one click."
              action={
                health && (
                  <SecondaryButton
                    onClick={() =>
                      setPendingAction({ kind: 'toggleOutage', nextOutage: !health.notifications.outageSimulated })
                    }
                  >
                    {health.notifications.outageSimulated ? 'Restore alerts' : 'Test alert outage'}
                  </SecondaryButton>
                )
              }
            >
              <ul className="divide-y divide-ink/[0.07] text-[13px]">
                {(jobsQuery.data?.data ?? []).length === 0 ? (
                  <p className="text-ink-secondary">No pending or failed alerts right now.</p>
                ) : (
                  (jobsQuery.data?.data ?? []).slice(0, 8).map((j) => (
                    <li key={j.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div>
                        <p className="text-[13px] font-medium text-ink">
                          {j.job_type === 'SEND_NOTIFICATION' ? 'Send customer alert' : j.job_type}
                        </p>
                        <p className="text-[12px] text-ink-secondary">
                          Tries {j.attempts}/{j.max_attempts}
                          {j.last_error ? ` · ${j.last_error}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={j.status} />
                        {j.status !== 'completed' && (
                          <PrimaryButton onClick={() => setPendingAction({ kind: 'retryJob', id: j.id })}>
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

          {isAdmin && (
            <Card
              title="Role hierarchy & access levels"
              subtitle="Clear 5-tier permissions from Admin down to Customer with zero overlapping authority."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b hairline text-[12px] text-ink-muted">
                      <th className="pb-2.5 pr-4 font-medium">Level & role</th>
                      <th className="pb-2.5 pr-4 font-medium">Can access</th>
                      <th className="pb-2.5 font-medium">Restricted from</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[0.07]">
                    {ROLE_HIERARCHY_MATRIX.map((row) => (
                      <tr key={row.role}>
                        <td className="py-2.5 pr-4 align-top whitespace-nowrap">
                          <span className="inline-block rounded-full border hairline bg-paper px-2 py-0.5 font-mono text-[11px] font-medium text-ink-secondary">
                            {ROLE_TIERS[row.role]}
                          </span>
                          <p className="mt-1 font-medium text-ink">{ROLE_LABELS[row.role]}</p>
                        </td>
                        <td className="py-2.5 pr-4 align-top text-ink-secondary">{row.canAccess}</td>
                        <td className="py-2.5 align-top text-ink-muted">{row.restrictedFrom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {isAdmin && (
            <Card
              title="Team roles & permissions"
              subtitle="Only Fleet Managers can change roles. Each role can only open its own screens and records."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b hairline text-[12px] text-ink-muted">
                      <th className="pb-2.5 font-medium">Person</th>
                      <th className="pb-2.5 font-medium">Work email</th>
                      <th className="pb-2.5 font-medium">Assigned role</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink/[0.07]">
                    {(usersQuery.data?.data ?? []).map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 font-medium text-ink">{u.full_name}</td>
                        <td className="py-2.5 font-mono text-[12px] text-ink-secondary">{u.email}</td>
                        <td className="py-2.5">
                          <select
                            aria-label={`Role for ${u.full_name}`}
                            value={u.role}
                            onChange={(e) =>
                              setPendingAction({
                                kind: 'changeRole',
                                userId: u.id,
                                fullName: u.full_name,
                                nextRole: e.target.value as UserRole,
                              })
                            }
                            className="h-8 rounded-[6px] border hairline bg-paper px-2.5 text-[12px]"
                          >
                            {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>

        <ConfirmDialog
          open={pendingAction !== null}
          tone={pendingAction?.kind === 'changeRole' ? 'danger' : 'primary'}
          busy={retryJobMutation.isPending || simMutation.isPending || roleMutation.isPending}
          title={
            pendingAction?.kind === 'retryJob'
              ? 'Retry this alert?'
              : pendingAction?.kind === 'toggleOutage'
                ? pendingAction.nextOutage
                  ? 'Simulate an alert provider outage?'
                  : 'Restore normal alert delivery?'
                : pendingAction?.kind === 'changeRole'
                  ? `Change role for ${pendingAction.fullName}?`
                  : ''
          }
          message={
            pendingAction?.kind === 'retryJob'
              ? 'Attempts to send this queued customer notification right now.'
              : pendingAction?.kind === 'toggleOutage'
                ? pendingAction.nextOutage
                  ? 'New customer notifications will temporarily fail and wait in the recovery queue for testing.'
                  : 'Restores normal notification delivery so queued alerts can be retried.'
                : pendingAction?.kind === 'changeRole'
                  ? `This changes ${pendingAction.fullName}’s permissions to ${ROLE_LABELS[pendingAction.nextRole]} immediately.`
                  : ''
          }
          confirmLabel={
            pendingAction?.kind === 'retryJob'
              ? 'Yes, retry now'
              : pendingAction?.kind === 'toggleOutage'
                ? 'Yes, apply setting'
                : 'Yes, update role'
          }
          onCancel={() => setPendingAction(null)}
          onConfirm={() => {
            if (pendingAction?.kind === 'retryJob') retryJobMutation.mutate(pendingAction.id);
            else if (pendingAction?.kind === 'toggleOutage') simMutation.mutate({ notificationOutage: pendingAction.nextOutage });
            else if (pendingAction?.kind === 'changeRole') roleMutation.mutate({ id: pendingAction.userId, role: pendingAction.nextRole });
          }}
        />
      </RoleGuard>
    </AppShell>
  );
}
