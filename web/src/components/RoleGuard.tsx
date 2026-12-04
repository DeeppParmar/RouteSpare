'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ROLE_LABELS, type UserRole } from '@/lib/format';
import { PrimaryButton } from './UiPrimitives';

const HOME_BY_ROLE: Record<UserRole, string> = {
  dispatcher: '/dashboard',
  driver: '/driver',
  warehouse_operator: '/warehouse',
  customer: '/track',
  fleet_admin: '/fleet',
};

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading || !user) return null;

  if (!allowedRoles.includes(user.role)) {
    const allowedNames = allowedRoles.map((r) => ROLE_LABELS[r]).join(', ');
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-[14px] border hairline bg-surface p-6 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-[10px] bg-raised text-ink-secondary">
          <ShieldAlert className="h-5 w-5" strokeWidth={1.5} />
        </div>
        <h2 className="mt-3 text-[17px] font-medium text-ink">This page is restricted</h2>
        <p className="mt-1.5 text-[14px] leading-[1.55] text-ink-secondary">
          You are signed in as <strong>{ROLE_LABELS[user.role]}</strong>. This screen is only open to: {allowedNames}.
        </p>
        <div className="mt-5 flex justify-center">
          <Link href={HOME_BY_ROLE[user.role]}>
            <PrimaryButton>Go to my home screen</PrimaryButton>
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
