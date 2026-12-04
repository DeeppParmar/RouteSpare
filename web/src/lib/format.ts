export type UserRole = 'dispatcher' | 'driver' | 'warehouse_operator' | 'customer' | 'fleet_admin';

export const HOME_BY_ROLE: Record<UserRole, string> = {
  fleet_admin: '/fleet',
  dispatcher: '/dashboard',
  warehouse_operator: '/warehouse',
  driver: '/driver',
  customer: '/track',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  fleet_admin: 'Fleet Manager',
  dispatcher: 'Dispatcher',
  warehouse_operator: 'Warehouse Team',
  driver: 'Driver',
  customer: 'Customer',
};

export const ROLE_TIERS: Record<UserRole, string> = {
  fleet_admin: 'Tier 5 · Admin',
  dispatcher: 'Tier 4 · Operations',
  warehouse_operator: 'Tier 3 · Hub Floor',
  driver: 'Tier 2 · Field',
  customer: 'Tier 1 · External',
};

export const ROLE_DESCRIPTIONS: Record<UserRole, string> = {
  fleet_admin: 'Add trucks, manage service bills, review team roles, and recover failed alerts',
  dispatcher: 'Create orders, plan delivery stop order, assign drivers, and watch live routes',
  warehouse_operator: 'Check freight in at warehouse bays and mark outgoing trucks departed',
  driver: 'View your assigned stops, send location updates, and collect delivery signatures',
  customer: 'Track your own orders and view signed delivery receipts (GPS history stays private)',
};

export const ROLE_HIERARCHY_MATRIX: Array<{
  role: UserRole;
  tier: string;
  canAccess: string;
  restrictedFrom: string;
}> = [
  {
    role: 'fleet_admin',
    tier: 'Tier 5',
    canAccess: 'Vehicles, drivers, service billing, team role changes, and dead-letter alert recovery',
    restrictedFrom: 'Does not dispatch dispatcher routes or alter live driver POD signatures',
  },
  {
    role: 'dispatcher',
    tier: 'Tier 4',
    canAccess: 'Create/cancel shipments, plan stop order, assign drivers & trucks, view live GPS & alerts',
    restrictedFrom: 'Cannot add trucks, manage service bills, change team roles, or run warehouse docks',
  },
  {
    role: 'warehouse_operator',
    tier: 'Tier 3',
    canAccess: 'Check freight into warehouse docks and mark loaded shipments departed',
    restrictedFrom: 'Cannot plan routes, assign drivers, edit fleet assets, or view highway GPS history',
  },
  {
    role: 'driver',
    tier: 'Tier 2',
    canAccess: 'Assigned stops only: send GPS updates, advance delivery status, capture POD',
    restrictedFrom: 'Cannot view other drivers’ orders, create shipments, or view fleet billing',
  },
  {
    role: 'customer',
    tier: 'Tier 1',
    canAccess: 'Own orders only: milestone timeline, expected arrival, and signed delivery receipt',
    restrictedFrom: 'Strictly blocked from truck GPS history, driver details, fleet vehicles, and team lists',
  },
];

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
