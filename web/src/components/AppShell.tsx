'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BookOpen,
  Compass,
  HelpCircle,
  LogOut,
  MapPin,
  Menu,
  Package,
  Route,
  Truck,
  Warehouse,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ROLE_LABELS, type UserRole } from '@/lib/format';
import { SectionGuide, type SectionGuideConfig } from './SectionGuide';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: Compass, roles: ['dispatcher', 'driver', 'warehouse_operator', 'customer', 'fleet_admin'] },
  { href: '/shipments', label: 'Shipments', icon: Package, roles: ['dispatcher', 'customer', 'fleet_admin'] },
  { href: '/routes', label: 'Route planner', icon: Route, roles: ['dispatcher', 'fleet_admin'] },
  { href: '/driver', label: 'Driver stops', icon: MapPin, roles: ['driver'] },
  { href: '/warehouse', label: 'Warehouse dock', icon: Warehouse, roles: ['warehouse_operator', 'dispatcher', 'fleet_admin'] },
  { href: '/fleet', label: 'Fleet & service', icon: Truck, roles: ['fleet_admin', 'dispatcher'] },
  { href: '/operations', label: 'Alerts & team', icon: Activity, roles: ['fleet_admin', 'dispatcher'] },
  { href: '/track', label: 'Package lookup', icon: BookOpen, roles: ['customer', 'dispatcher', 'fleet_admin'] },
];

export function AppShell({
  title,
  subtitle,
  guide,
  children,
}: {
  title: string;
  subtitle?: string;
  guide?: SectionGuideConfig;
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const visibleNav = user ? NAV_ITEMS.filter((item) => item.roles.includes(user.role)) : [];

  const handleSignOut = async () => {
    await logout();
    router.push('/login');
  };

  return (
    <div className="min-h-screen bg-paper text-ink md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-accent focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>

      {/* Sidebar */}
      <aside
        aria-label="Primary navigation"
        className={`${
          mobileOpen ? 'fixed inset-0 z-40 flex' : 'hidden'
        } w-[248px] shrink-0 flex-col border-r hairline bg-sidebar p-4 md:static md:flex`}
      >
        <div className="flex items-center justify-between pb-5">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-accent text-white">
              <Route className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <span className="text-[17px] font-semibold tracking-[-0.01em] text-ink">RouteSphere</span>
          </Link>
          <button
            type="button"
            aria-label="Close menu"
            onClick={() => setMobileOpen(false)}
            className="rounded-[6px] p-1 text-ink-secondary md:hidden"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <nav className="flex-1 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const label = item.href === '/operations' && user?.role === 'dispatcher' ? 'Delivery alerts' : item.label;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[14px] transition-colors duration-150 ease-unslop ${
                  active
                    ? 'border hairline bg-surface font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                    : 'text-ink-secondary hover:bg-raised hover:text-ink'
                }`}
              >
                <span className="flex w-5 items-center justify-center">
                  <Icon className={`h-4 w-4 ${active ? 'text-accent' : 'text-ink-muted'}`} strokeWidth={1.5} />
                </span>
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        {user && (
          <div className="mt-4 border-t hairline pt-4">
            <div className="rounded-[10px] border hairline bg-surface p-3">
              <p className="text-[14px] font-medium text-ink">{user.fullName}</p>
              <p className="text-[12px] text-ink-secondary">{ROLE_LABELS[user.role]}</p>
              <div className="mt-2.5 flex items-center justify-between gap-2">
                {user.role === 'fleet_admin' || user.role === 'dispatcher' ? (
                  <Link
                    href="/api/v1/docs"
                    target="_blank"
                    className="text-[12px] text-ink-muted underline-offset-2 hover:text-ink hover:underline"
                  >
                    Developer docs
                  </Link>
                ) : (
                  <span className="text-[12px] text-ink-muted">Signed in</span>
                )}
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Sign out
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center justify-between gap-3 border-b hairline bg-paper px-4 py-2 md:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-[6px] border hairline bg-surface p-1.5 text-ink md:hidden"
            >
              <Menu className="h-4 w-4" strokeWidth={1.5} />
            </button>
            <div>
              <h1 className="text-[19px] font-medium leading-tight text-ink">{title}</h1>
              {subtitle && <p className="hidden text-[13px] text-ink-secondary sm:block">{subtitle}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {guide && (
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border hairline bg-surface px-2.5 text-[12px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
              >
                <HelpCircle className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                How this works
              </button>
            )}
            {user && (
              <span className="hidden items-center gap-1.5 rounded-[6px] border hairline bg-surface px-2.5 py-1 text-[12px] text-ink-secondary sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-positive" aria-hidden="true" />
                {ROLE_LABELS[user.role]}
              </span>
            )}
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 p-4 md:p-8">
          {children}
        </main>
      </div>

      {guide && (
        <SectionGuide
          guide={guide}
          autoOpen={true}
          externalOpen={guideOpen}
          onCloseExternal={() => setGuideOpen(false)}
        />
      )}
    </div>
  );
}
