'use client';

import React from 'react';
import { STATUS_META, formatStatusLabel } from '@/lib/format';

export function StatusBadge({ status }: { status: string }) {
  const tone = STATUS_META[status]?.tone ?? 'neutral';
  const dotClass =
    tone === 'positive'
      ? 'bg-positive'
      : tone === 'warning'
        ? 'bg-warning'
        : tone === 'negative'
          ? 'bg-negative'
          : tone === 'accent'
            ? 'bg-accent'
            : 'bg-ink-muted';

  return (
    <span className="inline-flex items-center gap-1.5 rounded-[6px] border hairline bg-paper px-2 py-0.5 text-[12px] font-medium text-ink">
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
      {formatStatusLabel(status)}
    </span>
  );
}

export function StatCard({
  label,
  value,
  context,
  emphasis = false,
}: {
  label: string;
  value: string | number;
  context: string;
  emphasis?: boolean;
}) {
  return (
    <div className="rounded-[12px] border hairline bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04)]">
      <p className="text-[13px] font-normal text-ink-secondary">{label}</p>
      <p
        className={`mt-2 text-[28px] font-medium leading-none tracking-[-0.02em] tabular-nums ${
          emphasis ? 'text-accent' : 'text-ink'
        }`}
      >
        {value}
      </p>
      <p className="mt-2 text-[12px] text-ink-muted">{context}</p>
    </div>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-[14px] border hairline bg-surface p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04)] ${className}`}>
      {(title || action) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="text-[16px] font-medium text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[13px] text-ink-secondary">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-[8px] bg-accent px-4 text-[14px] font-medium text-white transition-[background-color,transform] duration-150 ease-unslop hover:bg-accent-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  onClick,
  type = 'button',
  disabled = false,
  className = '',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-9 items-center justify-center gap-2 rounded-[8px] border hairline bg-raised px-3.5 text-[14px] font-medium text-ink transition-[background-color,transform] duration-150 ease-unslop hover:bg-[#e5e0d5] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      {children}
    </button>
  );
}

export function EmptyState({ title, description, action }: { title: string; description: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-[12px] border hairline bg-paper px-6 py-10 text-center">
      <p className="text-[15px] font-medium text-ink">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-ink-secondary">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-negative/25 bg-red-50 px-4 py-3 text-[13px] text-negative"
    >
      <span>{message}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-[6px] border border-negative/30 bg-white px-2.5 py-1 text-[12px] font-medium text-negative hover:bg-red-50"
        >
          Try again
        </button>
      )}
    </div>
  );
}
