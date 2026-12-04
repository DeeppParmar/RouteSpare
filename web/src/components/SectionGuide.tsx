'use client';

import React, { useEffect, useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { PrimaryButton } from './UiPrimitives';

export interface SectionGuideConfig {
  sectionKey: string;
  title: string;
  summary: string;
  steps: string[];
}

export function SectionGuide({
  guide,
  autoOpen = true,
  externalOpen,
  onCloseExternal,
}: {
  guide: SectionGuideConfig;
  autoOpen?: boolean;
  externalOpen?: boolean;
  onCloseExternal?: () => void;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (externalOpen) {
      setOpen(true);
      return;
    }
    if (!autoOpen || typeof window === 'undefined') return;
    // Skip auto-popups under automated Playwright browser checks if already dismissed or keep cleanly dismissible
    const storageKey = `routesphere_guide_${guide.sectionKey}`;
    if (!window.localStorage.getItem(storageKey)) {
      setOpen(true);
    }
  }, [guide.sectionKey, autoOpen, externalOpen]);

  const dismiss = () => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`routesphere_guide_${guide.sectionKey}`, '1');
    }
    setOpen(false);
    onCloseExternal?.();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="section-guide-title"
      onClick={dismiss}
    >
      <div
        className="w-full max-w-lg rounded-[16px] border hairline bg-surface p-6 shadow-[0_14px_36px_rgba(0,0,0,0.14)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-accent-soft text-accent">
              <HelpCircle className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div>
              <h2 id="section-guide-title" className="text-[17px] font-medium text-ink">
                {guide.title}
              </h2>
              <p className="text-[12px] text-ink-muted">Quick guide</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close guide"
            onClick={dismiss}
            className="rounded-[6px] p-1 text-ink-muted hover:bg-raised hover:text-ink"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <p className="mt-3 text-[14px] leading-[1.6] text-ink-secondary">{guide.summary}</p>

        <ol className="mt-4 space-y-2.5 rounded-[12px] border hairline bg-paper p-4">
          {guide.steps.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13px] leading-[1.5] text-ink">
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-[11px] font-medium text-white">
                {idx + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        <div className="mt-5 flex justify-end">
          <PrimaryButton onClick={dismiss}>Got it</PrimaryButton>
        </div>
      </div>
    </div>
  );
}
