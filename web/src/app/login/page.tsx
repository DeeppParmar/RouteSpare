'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Eye, EyeOff, Route } from 'lucide-react';
import { PrimaryButton } from '@/components/UiPrimitives';
import { useAuth } from '@/lib/auth';
import { HOME_BY_ROLE, ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_TIERS, type UserRole } from '@/lib/format';

const DEMO_ACCOUNTS: Array<{ email: string; name: string; role: UserRole; defaultRoute: string }> = [
  { email: 'admin@routesphere.local', name: 'Alex Rivera', role: 'fleet_admin', defaultRoute: HOME_BY_ROLE.fleet_admin },
  { email: 'dispatcher@routesphere.local', name: 'Maya Chen', role: 'dispatcher', defaultRoute: HOME_BY_ROLE.dispatcher },
  { email: 'warehouse@routesphere.local', name: 'Devon Brooks', role: 'warehouse_operator', defaultRoute: HOME_BY_ROLE.warehouse_operator },
  { email: 'driver@routesphere.local', name: 'Marcus Vance', role: 'driver', defaultRoute: HOME_BY_ROLE.driver },
  { email: 'customer@routesphere.local', name: 'Priya Nair', role: 'customer', defaultRoute: HOME_BY_ROLE.customer },
];

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('dispatcher@routesphere.local');
  const [password, setPassword] = useState('DemoPass123!');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (targetEmail: string, targetPassword: string, nextRoute?: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const signedIn = await login(targetEmail, targetPassword);
      router.push(nextRoute ?? HOME_BY_ROLE[signedIn.role]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper px-4 py-8 md:px-10 md:py-12">
      <header className="mx-auto flex max-w-[1120px] items-center justify-between pb-10">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-accent text-white">
            <Route className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <span className="text-[18px] font-semibold tracking-[-0.01em] text-ink">RouteSphere</span>
        </div>
        <Link
          href="/track"
          className="inline-flex items-center gap-1.5 rounded-[8px] border hairline bg-surface px-3.5 py-2 text-[13px] font-medium text-ink hover:bg-raised"
        >
          Track a package
          <ArrowRight className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} />
        </Link>
      </header>

      <main className="mx-auto grid max-w-[1120px] gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
        <section className="space-y-6">
          <div>
            <h1 className="text-[34px] font-medium leading-[1.15] tracking-[-0.02em] text-ink">
              Simple delivery tracking and dispatch for every role in your fleet
            </h1>
            <p className="mt-3 max-w-[54ch] text-[15px] leading-[1.6] text-ink-secondary">
              Each role sits on a clear permission tier from Tier 1 (Customer) up to Tier 5 (Fleet Manager). Pick any role card below to preview its workspace.
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="text-[13px] font-medium text-ink-secondary">Pick a role tier to open</p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acct) => (
                <button
                  key={acct.email}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleLogin(acct.email, 'DemoPass123!', acct.defaultRoute)}
                  className="flex flex-col justify-between rounded-[12px] border hairline bg-surface p-4 text-left shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,background-color] duration-150 hover:border-accent/40 hover:bg-[#FCFBF8]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[15px] font-medium text-ink">{ROLE_LABELS[acct.role]}</span>
                      <span className="rounded-[5px] border hairline bg-paper px-2 py-0.5 font-mono text-[11px] text-ink-secondary">
                        {ROLE_TIERS[acct.role]}
                      </span>
                    </div>
                    <p className="mt-1 text-[12px] text-ink-muted">{acct.name}</p>
                    <p className="mt-1.5 text-[13px] leading-[1.45] text-ink-secondary">
                      {ROLE_DESCRIPTIONS[acct.role]}
                    </p>
                  </div>
                  <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-medium text-accent">
                    Open {ROLE_LABELS[acct.role].toLowerCase()} view
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-[16px] border hairline bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] md:p-7">
          <h2 className="text-[18px] font-medium text-ink">Sign in with your account</h2>
          <p className="mt-1 text-[13px] text-ink-secondary">
            All sample accounts use the password <code className="rounded bg-raised px-1.5 py-0.5 font-mono text-[12px]">DemoPass123!</code>
          </p>

          <form
            className="mt-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void handleLogin(email, password);
            }}
          >
            <div>
              <label htmlFor="login-email" className="block text-[13px] font-medium text-ink">
                Work email
              </label>
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1.5 h-10 w-full rounded-[8px] border hairline bg-paper px-3 text-[14px] text-ink"
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-[13px] font-medium text-ink">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full rounded-[8px] border hairline bg-paper pl-3 pr-10 text-[14px] text-ink"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-2.5 rounded p-0.5 text-ink-muted hover:text-ink"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.5} /> : <Eye className="h-4 w-4" strokeWidth={1.5} />}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="rounded-[8px] border border-negative/25 bg-red-50 px-3 py-2 text-[13px] text-negative">
                {error}
              </p>
            )}

            <PrimaryButton type="submit" disabled={submitting} className="h-10 w-full">
              {submitting ? 'Signing in...' : 'Sign in'}
            </PrimaryButton>
          </form>
        </section>
      </main>
    </div>
  );
}
