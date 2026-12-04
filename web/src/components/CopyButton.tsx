'use client';

import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked in restricted contexts
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copy ${value}`}
      className="inline-flex items-center gap-1 rounded-[6px] border hairline bg-paper px-2 py-0.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
    >
      {copied ? (
        <>
          <Check className="h-3 w-3 text-positive" strokeWidth={1.75} />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" strokeWidth={1.5} />
          {label}
        </>
      )}
    </button>
  );
}
