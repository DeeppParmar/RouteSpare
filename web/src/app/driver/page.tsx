'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MapPin, Navigation } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { Card, EmptyState, ErrorBanner, PrimaryButton, SecondaryButton, StatusBadge } from '@/components/UiPrimitives';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/format';

interface DriverShipment {
  id: string;
  tracking_code: string;
  destination_address: string;
  destination_city: string;
  destination_lat: number;
  destination_lng: number;
  status: string;
  promised_at: string;
  eta_at: string | null;
  vehicle_label: string | null;
  latest_lat: number | null;
  latest_lng: number | null;
}

export default function DriverPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();

  const [podTarget, setPodTarget] = useState<DriverShipment | null>(null);
  const [recipientName, setRecipientName] = useState('');
  const [signatureData, setSignatureData] = useState('');
  const [photoRef, setPhotoRef] = useState('pod/doorstep-photo.jpg');
  const [podNotes, setPodNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errBanner, setErrBanner] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [user, loading, router]);

  const shipmentsQuery = useQuery({
    queryKey: ['driver-shipments'],
    queryFn: () => apiFetch<DriverShipment[]>('/api/v1/shipments?limit=50'),
    enabled: Boolean(user),
  });

  const pingMutation = useMutation({
    mutationFn: (s: DriverShipment) => {
      const curLat = Number(s.latest_lat ?? 41.92);
      const curLng = Number(s.latest_lng ?? -87.65);
      // Move 25% closer to destination on each simulated GPS step
      const nextLat = Number((curLat + (Number(s.destination_lat) - curLat) * 0.25).toFixed(4));
      const nextLng = Number((curLng + (Number(s.destination_lng) - curLng) * 0.25).toFixed(4));
      return apiFetch('/api/v1/tracking/events', {
        method: 'POST',
        body: JSON.stringify({
          shipmentId: s.id,
          eventId: `drv-${Date.now()}`,
          lat: nextLat,
          lng: nextLng,
          speedKmh: 52,
          recordedAt: new Date().toISOString(),
          source: 'driver_app',
        }),
      });
    },
    onSuccess: () => {
      setErrBanner(null);
      setFeedback('Location ping sent and ETA updated.');
      void queryClient.invalidateQueries({ queryKey: ['driver-shipments'] });
    },
    onError: (err) => setErrBanner((err as Error).message),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/api/v1/shipments/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, reason: 'Driver field update' }),
      }),
    onSuccess: () => {
      setErrBanner(null);
      setFeedback('Delivery status updated.');
      void queryClient.invalidateQueries({ queryKey: ['driver-shipments'] });
    },
    onError: (err) => setErrBanner((err as Error).message),
  });

  const podMutation = useMutation({
    mutationFn: () => {
      if (!podTarget) throw new Error('No shipment selected');
      return apiFetch(`/api/v1/shipments/${podTarget.id}/pod`, {
        method: 'POST',
        body: JSON.stringify({
          recipientName,
          signatureData: signatureData || `SIG-${recipientName.replace(/\s+/g, '').toUpperCase()}`,
          photoRef,
          notes: podNotes,
          deliveredLat: Number(podTarget.destination_lat),
          deliveredLng: Number(podTarget.destination_lng),
        }),
      });
    },
    onSuccess: () => {
      setErrBanner(null);
      setFeedback(`Proof of delivery saved for ${podTarget?.tracking_code}.`);
      setPodTarget(null);
      setRecipientName('');
      setSignatureData('');
      setPodNotes('');
      void queryClient.invalidateQueries({ queryKey: ['driver-shipments'] });
    },
    onError: (err) => setErrBanner((err as Error).message),
  });

  if (loading || !user) return null;

  const activeStops = (shipmentsQuery.data?.data ?? []).filter((s) => !['delivered', 'cancelled'].includes(s.status));
  const completedStops = (shipmentsQuery.data?.data ?? []).filter((s) => s.status === 'delivered');

  return (
    <AppShell title="Driver stops" subtitle="Send location updates, move stops forward, and capture delivery proof">
      <div className="space-y-6">
        {errBanner && <ErrorBanner message={errBanner} />}
        {feedback && (
          <div className="flex items-center gap-2 rounded-[10px] border border-positive/25 bg-green-50 px-4 py-3 text-[13px] text-positive">
            <Check className="h-4 w-4" strokeWidth={1.75} />
            {feedback}
          </div>
        )}

        {activeStops.length === 0 ? (
          <EmptyState title="No active stops right now" description="Assigned deliveries will appear here as soon as dispatch sends them." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {activeStops.map((stop) => (
              <Card
                key={stop.id}
                title={`${stop.tracking_code} · ${stop.destination_city}`}
                subtitle={stop.destination_address}
                action={<StatusBadge status={stop.status} />}
              >
                <div className="space-y-4 text-[13px]">
                  <div className="grid grid-cols-2 gap-3 rounded-[10px] border hairline bg-paper p-3">
                    <div>
                      <p className="text-[12px] text-ink-muted">Vehicle</p>
                      <p className="font-medium text-ink">{stop.vehicle_label ?? 'Assigned truck'}</p>
                    </div>
                    <div>
                      <p className="text-[12px] text-ink-muted">Due by</p>
                      <p className="font-mono text-[12px] text-ink tabular-nums">{formatDateTime(stop.promised_at)}</p>
                    </div>
                    {stop.latest_lat != null && stop.latest_lng != null && (
                      <div className="col-span-2">
                        <p className="text-[12px] text-ink-muted">Last sent GPS</p>
                        <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                          {Number(stop.latest_lat).toFixed(4)}, {Number(stop.latest_lng).toFixed(4)}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <SecondaryButton onClick={() => pingMutation.mutate(stop)} disabled={pingMutation.isPending}>
                      <Navigation className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Send GPS update
                    </SecondaryButton>

                    {stop.status === 'assigned' && (
                      <SecondaryButton onClick={() => statusMutation.mutate({ id: stop.id, status: 'picked_up' })}>
                        Mark picked up
                      </SecondaryButton>
                    )}
                    {(stop.status === 'picked_up' || stop.status === 'delayed') && (
                      <SecondaryButton onClick={() => statusMutation.mutate({ id: stop.id, status: 'in_transit' })}>
                        On the road
                      </SecondaryButton>
                    )}
                    {stop.status === 'in_transit' && (
                      <SecondaryButton onClick={() => statusMutation.mutate({ id: stop.id, status: 'out_for_delivery' })}>
                        Out for delivery
                      </SecondaryButton>
                    )}
                    <PrimaryButton onClick={() => setPodTarget(stop)}>
                      <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Confirm delivery
                    </PrimaryButton>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}

        {podTarget && (
          <Card title={`Confirm delivery for ${podTarget.tracking_code}`} subtitle={podTarget.destination_address}>
            <form
              className="grid gap-4 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                podMutation.mutate();
              }}
            >
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Recipient full name</label>
                <input
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Jordan Lee"
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Signature / confirmation code</label>
                <input
                  value={signatureData}
                  onChange={(e) => setSignatureData(e.target.value)}
                  placeholder="Signed on tablet"
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Photo reference</label>
                <input
                  value={photoRef}
                  onChange={(e) => setPhotoRef(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 font-mono text-[12px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-ink-secondary">Drop-off notes</label>
                <input
                  value={podNotes}
                  onChange={(e) => setPodNotes(e.target.value)}
                  placeholder="Left with front desk"
                  className="mt-1 h-9 w-full rounded-[8px] border hairline bg-paper px-3 text-[13px]"
                />
              </div>
              <div className="flex gap-2 sm:col-span-2">
                <PrimaryButton type="submit" disabled={podMutation.isPending}>
                  {podMutation.isPending ? 'Saving proof...' : 'Complete delivery'}
                </PrimaryButton>
                <SecondaryButton onClick={() => setPodTarget(null)}>Cancel</SecondaryButton>
              </div>
            </form>
          </Card>
        )}

        {completedStops.length > 0 && (
          <Card title="Completed today" subtitle="Finished stops with recorded proof of delivery">
            <ul className="divide-y divide-ink/[0.07] text-[13px]">
              {completedStops.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <span className="font-mono font-medium text-ink">{s.tracking_code}</span>
                    <span className="ml-2 text-ink-secondary">{s.destination_address}</span>
                  </div>
                  <StatusBadge status={s.status} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
