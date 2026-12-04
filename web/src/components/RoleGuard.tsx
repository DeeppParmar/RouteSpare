'use client';

import React from 'react';
import Link from 'next/link';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { HOME_BY_ROLE, ROLE_LABELS, type UserRole } from '@/lib/format';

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
          <Link
            href={HOME_BY_ROLE[user.role]}
            className="inline-flex h-9 items-center justify-center gap-2 rounded-[8px] bg-accent px-4 text-[13px] font-medium text-white transition-colors duration-150 hover:bg-accent-hover"
          >
            Go to my home screen
          </Link>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
