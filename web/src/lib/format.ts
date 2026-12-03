export type UserRole = 'dispatcher' | 'driver' | 'warehouse_operator' | 'customer' | 'fleet_admin';

export const ROLE_LABELS: Record<UserRole, string> = {
  dispatcher: 'Dispatcher',
  driver: 'Driver',
  warehouse_operator: 'Warehouse Team',
  customer: 'Customer',
  fleet_admin: 'Fleet Manager',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  dispatcher: 'Assign drivers, plan delivery stops, and watch live routes',
  driver: 'See today’s stops, send location updates, and record delivery proof',
  warehouse_operator: 'Check shipments in and out of warehouse loading docks',
  customer: 'Follow package delivery progress and view signed receipts',
  fleet_admin: 'Manage trucks, vehicle service, drivers, team roles, and alerts',
};

export const STATUS_META: Record<string, { label: string; tone: 'neutral' | 'accent' | 'positive' | 'warning' | 'negative' }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  pending_dispatch: { label: 'Ready to assign', tone: 'neutral' },
  assigned: { label: 'Driver assigned', tone: 'accent' },
  picked_up: { label: 'Picked up', tone: 'accent' },
  in_transit: { label: 'On the road', tone: 'accent' },
  at_warehouse: { label: 'At warehouse dock', tone: 'neutral' },
  out_for_delivery: { label: 'Out for delivery', tone: 'accent' },
  delivered: { label: 'Delivered', tone: 'positive' },
  delayed: { label: 'Delayed', tone: 'warning' },
  failed_delivery: { label: 'Attempt failed', tone: 'negative' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  available: { label: 'Available', tone: 'positive' },
  on_route: { label: 'On route', tone: 'accent' },
  on_duty: { label: 'On duty', tone: 'accent' },
  off_duty: { label: 'Off duty', tone: 'neutral' },
  in_maintenance: { label: 'In service', tone: 'warning' },
  retired: { label: 'Retired', tone: 'neutral' },
  scheduled: { label: 'Scheduled', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'warning' },
  completed: { label: 'Completed', tone: 'positive' },
  active: { label: 'Active', tone: 'accent' },
  planned: { label: 'Planned', tone: 'neutral' },
  sent: { label: 'Sent', tone: 'positive' },
  pending: { label: 'Pending', tone: 'neutral' },
  failed: { label: 'Retrying', tone: 'warning' },
  dead_letter: { label: 'Needs retry', tone: 'negative' },
};

export function formatStatusLabel(status: string): string {
  return STATUS_META[status]?.label ?? status.replaceAll('_', ' ');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not scheduled';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatCurrencyCents(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}
