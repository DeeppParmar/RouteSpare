'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, Package, Route, Search, X } from 'lucide-react';
import { CopyButton } from '@/components/CopyButton';
import { Card, ErrorBanner, PrimaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, formatStatusLabel } from '@/lib/format';

interface PublicTrackingData {
  tracking_code: string;
  status: string;
  origin_warehouse_name: string;
  origin_city: string;
  destination_city: string;
  promised_at: string;
  eta_at: string | null;
  is_delayed: boolean;
  timeline: Array<{ status: string; reason: string | null; created_at: string }>;
  delivery_proof: {
    recipient_name: string;
    photo_ref: string | null;
    notes: string | null;
    captured_at: string;
  } | null;
}

const SAMPLE_CODES = ['RS-1001', 'RS-1002', 'RS-1004', 'RS-1005', 'RS-1006'];

export default function TrackPage() {
  const { user } = useAuth();
  const [inputCode, setInputCode] = useState('RS-1001');
  const [activeCode, setActiveCode] = useState('RS-1001');

  const query = useQuery({
    queryKey: ['public-track', activeCode],
    queryFn: () => apiFetch<PublicTrackingData>(`/api/v1/shipments/track/${encodeURIComponent(activeCode)}`),
    enabled: Boolean(activeCode),
  });

  const data = query.data?.data;

  return (
    <div className="min-h-screen bg-paper px-4 py-8 md:px-10">
      <header className="mx-auto flex max-w-[920px] items-center justify-between pb-8">
        <Link href={user ? '/dashboard' : '/login'} className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-accent text-white">
            <Route className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <span className="text-[17px] font-semibold tracking-[-0.01em] text-ink">RouteSphere</span>
        </Link>

        <Link
          href={user ? '/dashboard' : '/login'}
          className="rounded-[8px] border hairline bg-surface px-3.5 py-1.5 text-[13px] font-medium text-ink hover:bg-raised"
        >
          {user ? 'Back to workspace' : 'Team sign in'}
        </Link>
      </header>

      <main className="mx-auto max-w-[920px] space-y-6">
        <Card
          title="Track your delivery"
          subtitle="Type your package code below to see where your order stands, when it should arrive, and who signed for it."
        >
          <form
            className="flex flex-wrap gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (inputCode.trim()) setActiveCode(inputCode.trim().toUpperCase());
            }}
          >
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" strokeWidth={1.5} />
              <input
                aria-label="Tracking code"
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                placeholder="RS-1001"
                className="h-9 w-full rounded-[8px] border hairline bg-paper pl-9 pr-8 font-mono text-[13px] text-ink"
              />
              {inputCode && (
                <button
                  type="button"
                  aria-label="Clear tracking code"
                  onClick={() => setInputCode('')}
                  className="absolute right-2 top-2 rounded p-0.5 text-ink-muted hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
            </div>
            <PrimaryButton type="submit">Track package</PrimaryButton>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] text-ink-muted">Sample codes:</span>
            {SAMPLE_CODES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setInputCode(c);
                  setActiveCode(c);
                }}
                className={`rounded-[6px] px-2 py-0.5 font-mono text-[12px] ${
                  activeCode === c
                    ? 'bg-accent text-white'
                    : 'border hairline bg-paper text-ink-secondary hover:text-ink'
                }`}
              >
                {c}
              </button>
            ))}
          </div>
        </Card>

        {query.isError && <ErrorBanner message={(query.error as Error).message} />}

        {data && (
          <div className="grid gap-6 md:grid-cols-[1.2fr_0.8fr]">
            <Card
              title={`Shipment ${data.tracking_code}`}
              subtitle={`${data.origin_city} to ${data.destination_city}`}
              action={
                <div className="flex items-center gap-2">
                  <CopyButton value={data.tracking_code} label="Copy code" />
                  <StatusBadge status={data.status} />
                </div>
              }
            >
              <div className="grid gap-4 rounded-[10px] border hairline bg-paper p-4 sm:grid-cols-2">
                <div className="flex items-start gap-2.5">
                  <Package className="mt-0.5 h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                  <div>
                    <p className="text-[12px] text-ink-muted">Shipped from</p>
                    <p className="text-[14px] font-medium text-ink">{data.origin_warehouse_name}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <Clock className="mt-0.5 h-4 w-4 text-ink-muted" strokeWidth={1.5} />
                  <div>
                    <p className="text-[12px] text-ink-muted">
                      {data.status === 'delivered' ? 'Delivered on' : 'Expected arrival'}
                    </p>
                    <p className="font-mono text-[13px] font-medium text-ink tabular-nums">
                      {formatDateTime(data.eta_at || data.promised_at)}
                    </p>
                    {data.is_delayed && (
                      <p className="text-[12px] text-warning">Running behind the original schedule</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-5">
                <h3 className="text-[13px] font-medium text-ink-secondary">Step-by-step progress</h3>
                <ol className="mt-3 space-y-3 border-l border-ink/15 pl-4">
                  {data.timeline.map((step, i) => (
                    <li key={`${step.created_at}-${i}`} className="relative">
                      <span
                        className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-accent"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-[14px] font-medium text-ink">{formatStatusLabel(step.status)}</span>
                        <span className="font-mono text-[12px] text-ink-muted tabular-nums">
                          {formatDateTime(step.created_at)}
                        </span>
                      </div>
                      {step.reason && <p className="text-[13px] text-ink-secondary">{step.reason}</p>}
                    </li>
                  ))}
                </ol>
              </div>
            </Card>

            <Card
              title="Delivery receipt"
              subtitle="Signed confirmation appears when the package is handed over. Truck location history stays private."
            >
              {data.delivery_proof ? (
                <div className="space-y-3 text-[13px]">
                  <div className="flex items-center gap-2 text-positive">
                    <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                    <span className="font-medium">Signed and delivered</span>
                  </div>
                  <div className="space-y-2.5 rounded-[10px] border hairline bg-paper p-3.5">
                    <div>
                      <p className="text-[12px] text-ink-muted">Signed by</p>
                      <p className="text-[14px] font-medium text-ink">{data.delivery_proof.recipient_name}</p>
                    </div>
                    <div>
                      <p className="text-[12px] text-ink-muted">Handover time</p>
                      <p className="font-mono text-[12px] text-ink tabular-nums">
                        {formatDateTime(data.delivery_proof.captured_at)}
                      </p>
                    </div>
                    {data.delivery_proof.notes && (
                      <div>
                        <p className="text-[12px] text-ink-muted">Driver note</p>
                        <p className="text-ink-secondary">{data.delivery_proof.notes}</p>
                      </div>
                    )}
                    {data.delivery_proof.photo_ref && (
                      <div>
                        <p className="text-[12px] text-ink-muted">Photo confirmation</p>
                        <p className="font-mono text-[12px] text-ink-secondary">{data.delivery_proof.photo_ref}</p>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="text-[13px] leading-[1.55] text-ink-secondary">
                  A signed receipt and drop-off note will show here as soon as the driver delivers your package.
                </p>
              )}
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}
