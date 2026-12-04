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
import { HOME_BY_ROLE, ROLE_LABELS, type UserRole } from '@/lib/format';
import { SectionGuide, type SectionGuideConfig } from './SectionGuide';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard', label: 'Dispatch map', icon: Compass, roles: ['dispatcher'] },
  { href: '/shipments', label: 'Shipments', icon: Package, roles: ['dispatcher', 'customer'] },
  { href: '/routes', label: 'Route planner', icon: Route, roles: ['dispatcher'] },
  { href: '/driver', label: 'Driver stops', icon: MapPin, roles: ['driver'] },
  { href: '/warehouse', label: 'Warehouse dock', icon: Warehouse, roles: ['warehouse_operator'] },
  { href: '/fleet', label: 'Fleet & billing', icon: Truck, roles: ['fleet_admin'] },
  { href: '/operations', label: 'Alerts & team', icon: Activity, roles: ['fleet_admin', 'dispatcher'] },
  { href: '/track', label: 'Package lookup', icon: BookOpen, roles: ['customer', 'dispatcher'] },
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
  const homeHref = user ? HOME_BY_ROLE[user.role] : '/login';
  const useFocusedTopBar = user ? user.role === 'driver' || user.role === 'warehouse_operator' || user.role === 'customer' : false;

  const handleSignOut = async () => {
    await logout();
    router.push('/login');
  };

  if (useFocusedTopBar && user) {
    const contentMaxWidth = user.role === 'driver' ? 'max-w-[920px]' : 'max-w-[1280px]';
    return (
      <div className="min-h-screen bg-paper text-ink">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-accent focus:px-3 focus:py-2 focus:text-white"
        >
          Skip to content
        </a>

        <header className="border-b hairline bg-surface">
          <div className={`mx-auto flex ${contentMaxWidth} flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6`}>
            <div className="flex items-center gap-3">
              <Link href={homeHref} className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-accent text-white">
                  <Route className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <span className="text-[16px] font-semibold tracking-[-0.01em] text-ink">RouteSphere</span>
              </Link>
              <span className="hidden h-4 w-px bg-ink/15 sm:inline-block" aria-hidden="true" />
              <span className="inline-flex items-center gap-1.5 rounded-[6px] border hairline bg-paper px-2.5 py-0.5 text-[12px] font-medium text-ink-secondary">
                <span className="h-1.5 w-1.5 rounded-full bg-positive" aria-hidden="true" />
                {ROLE_LABELS[user.role]}
              </span>
            </div>

            <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-2">
              {visibleNav.length > 1 &&
                visibleNav.map((item) => {
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`rounded-[7px] px-2.5 py-1 text-[13px] ${
                        active ? 'bg-accent text-white font-medium' : 'text-ink-secondary hover:bg-raised hover:text-ink'
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              {guide && (
                <button
                  type="button"
                  onClick={() => setGuideOpen(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border hairline bg-paper px-2.5 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink"
                >
                  <HelpCircle className="h-3.5 w-3.5 text-accent" strokeWidth={1.75} />
                  How this works
                </button>
              )}
              <span className="hidden text-[12px] text-ink-muted sm:inline">{user.fullName}</span>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex h-8 items-center gap-1 rounded-[8px] border hairline bg-paper px-2.5 text-[12px] font-medium text-ink-secondary hover:bg-raised hover:text-ink"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                Sign out
              </button>
            </nav>
          </div>
        </header>

        <main id="main-content" className={`mx-auto w-full ${contentMaxWidth} px-4 py-6 md:px-6`}>
          <div className="mb-5">
            <h1 className="text-[22px] font-medium leading-tight text-ink">{title}</h1>
            {subtitle && <p className="mt-1 text-[13px] text-ink-secondary">{subtitle}</p>}
          </div>
          {children}
        </main>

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

  return (
    <div className="min-h-screen bg-paper text-ink md:flex">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-accent focus:px-3 focus:py-2 focus:text-white"
      >
        Skip to content
      </a>

      {/* Sidebar for multi-screen Dispatch & Fleet Management roles */}
      <aside
        aria-label="Primary navigation"
        className={`${
          mobileOpen ? 'fixed inset-0 z-40 flex' : 'hidden'
        } w-[248px] shrink-0 flex-col border-r hairline bg-sidebar p-4 md:static md:flex`}
      >
        <div className="flex items-center justify-between pb-5">
          <Link href={homeHref} className="flex items-center gap-2.5">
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
