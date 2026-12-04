'use client';

import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { PrimaryButton, SecondaryButton } from './UiPrimitives';

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => !busy && onCancel()}
    >
      <div
        className="w-full max-w-md rounded-[14px] border hairline bg-surface p-6 shadow-[0_12px_32px_rgba(0,0,0,0.14)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {tone === 'danger' && (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-red-50 text-negative">
                <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
              </span>
            )}
            <h2 id="confirm-dialog-title" className="text-[17px] font-medium text-ink">
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close confirmation"
            disabled={busy}
            onClick={onCancel}
            className="rounded-[6px] p-1 text-ink-muted hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <p className="mt-3 text-[14px] leading-[1.55] text-ink-secondary">{message}</p>

        <div className="mt-5 flex flex-wrap justify-end gap-2.5">
          <SecondaryButton onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </SecondaryButton>
          {tone === 'danger' ? (
            <button
              type="button"
              disabled={busy}
              onClick={onConfirm}
              className="inline-flex h-9 items-center justify-center rounded-[8px] bg-negative px-4 text-[14px] font-medium text-white transition-colors hover:bg-red-800 disabled:opacity-50"
            >
              {busy ? 'Working...' : confirmLabel}
            </button>
          ) : (
            <PrimaryButton onClick={onConfirm} disabled={busy}>
              {busy ? 'Working...' : confirmLabel}
            </PrimaryButton>
          )}
        </div>
      </div>
    </div>
  );
}
