'use client';

import React, { useMemo, useState } from 'react';
import { formatDateTime, formatStatusLabel } from '@/lib/format';
import { StatusBadge } from './UiPrimitives';

export interface MapWarehouse {
  id: string;
  code: string;
  name: string;
  city: string;
  lat: number;
  lng: number;
}

export interface MapShipment {
  id: string;
  tracking_code: string;
  origin_warehouse_id: string;
  origin_lat: number;
  origin_lng: number;
  origin_warehouse_code: string;
  destination_city: string;
  destination_address: string;
  destination_lat: number;
  destination_lng: number;
  status: string;
  is_delayed: boolean;
  promised_at: string;
  eta_at: string | null;
  driver_name?: string | null;
  vehicle_label?: string | null;
  latest_lat?: number | null;
  latest_lng?: number | null;
}

const WIDTH = 860;
const HEIGHT = 420;
const PAD = 48;

// Bounds tuned for the Midwest logistics corridor with safe margin for dynamic points
function computeBounds(warehouses: MapWarehouse[], shipments: MapShipment[]) {
  const lats: number[] = [];
  const lngs: number[] = [];
  for (const w of warehouses) {
    lats.push(Number(w.lat));
    lngs.push(Number(w.lng));
  }
  for (const s of shipments) {
    lats.push(Number(s.destination_lat));
    lngs.push(Number(s.destination_lng));
    if (s.latest_lat != null && s.latest_lng != null) {
      lats.push(Number(s.latest_lat));
      lngs.push(Number(s.latest_lng));
    }
  }
  if (lats.length === 0) {
    return { minLat: 39.5, maxLat: 43.3, minLng: -89.8, maxLng: -85.8 };
  }
  const minLat = Math.min(...lats) - 0.35;
  const maxLat = Math.max(...lats) + 0.35;
  const minLng = Math.min(...lngs) - 0.45;
  const maxLng = Math.max(...lngs) + 0.45;
  return { minLat, maxLat, minLng, maxLng };
}

function projectPoint(
  lat: number,
  lng: number,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number }
) {
  const xSpan = Math.max(0.5, bounds.maxLng - bounds.minLng);
  const ySpan = Math.max(0.5, bounds.maxLat - bounds.minLat);
  const x = PAD + ((lng - bounds.minLng) / xSpan) * (WIDTH - PAD * 2);
  const y = HEIGHT - PAD - ((lat - bounds.minLat) / ySpan) * (HEIGHT - PAD * 2);
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

export function RouteNetworkMap({
  warehouses,
  shipments,
  hideLiveCoordinates = false,
}: {
  warehouses: MapWarehouse[];
  shipments: MapShipment[];
  hideLiveCoordinates?: boolean;
}) {
  const [filter, setFilter] = useState<'all' | 'active' | 'delayed' | 'pending_dispatch'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(shipments[0]?.id ?? null);

  const visibleShipments = useMemo(() => {
    return shipments.filter((s) => {
      if (filter === 'all') return true;
      if (filter === 'delayed') return s.is_delayed || s.status === 'delayed';
      if (filter === 'pending_dispatch') return s.status === 'pending_dispatch';
      return ['assigned', 'picked_up', 'in_transit', 'out_for_delivery', 'at_warehouse'].includes(s.status);
    });
  }, [shipments, filter]);

  const bounds = useMemo(() => computeBounds(warehouses, visibleShipments.length ? visibleShipments : shipments), [warehouses, visibleShipments, shipments]);
  const selected = visibleShipments.find((s) => s.id === selectedId) ?? visibleShipments[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter map shipments">
          {[
            { key: 'all', label: 'All routes' },
            { key: 'active', label: 'Active' },
            { key: 'delayed', label: 'Delayed' },
            { key: 'pending_dispatch', label: 'Ready to assign' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key as typeof filter)}
              className={`h-8 rounded-[8px] px-3 text-[13px] font-medium transition-colors duration-150 ${
                filter === tab.key
                  ? 'border hairline bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                  : 'text-ink-secondary hover:bg-raised hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[12px] text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-[3px] border border-accent bg-accent-soft" />
            Warehouse hub
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
            Active truck
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-warning" />
            Delayed
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t border-dashed border-ink-muted" />
            Planned leg
          </span>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="overflow-hidden rounded-[12px] border hairline bg-[#FBF9F5]">
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            className="h-[340px] w-full select-none"
            role="region"
            aria-label="Fleet and shipment route network map"
          >
            {/* Subtle coordinate grid */}
            {[1, 2, 3, 4].map((i) => (
              <g key={i}>
                <line
                  x1={0}
                  y1={(HEIGHT / 5) * i}
                  x2={WIDTH}
                  y2={(HEIGHT / 5) * i}
                  stroke="#EAE5DA"
                  strokeWidth="1"
                />
                <line
                  x1={(WIDTH / 5) * i}
                  y1={0}
                  x2={(WIDTH / 5) * i}
                  y2={HEIGHT}
                  stroke="#EAE5DA"
                  strokeWidth="1"
                />
              </g>
            ))}

            {/* Planned and live route legs */}
            {visibleShipments.map((s) => {
              const orig = projectPoint(Number(s.origin_lat), Number(s.origin_lng), bounds);
              const dest = projectPoint(Number(s.destination_lat), Number(s.destination_lng), bounds);
              const hasLive = !hideLiveCoordinates && s.latest_lat != null && s.latest_lng != null;
              const live = hasLive ? projectPoint(Number(s.latest_lat), Number(s.latest_lng), bounds) : null;
              const isSelected = selected?.id === s.id;
              const isDelayed = s.is_delayed || s.status === 'delayed';
              const strokeColor = isDelayed ? '#B45309' : s.status === 'delivered' ? '#15803D' : '#1D4ED8';

              // Gentle curved control point to prevent overlapping straight lines between same corridors
              const midX = (orig.x + dest.x) / 2;
              const midY = (orig.y + dest.y) / 2 - (isSelected ? 18 : 10);

              return (
                <g
                  key={s.id}
                  onClick={() => setSelectedId(s.id)}
                  className="cursor-pointer"
                  tabIndex={0}
                  role="button"
                  aria-label={`Inspect shipment ${s.tracking_code}`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedId(s.id);
                  }}
                >
                  <path
                    d={`M ${orig.x} ${orig.y} Q ${midX} ${midY} ${dest.x} ${dest.y}`}
                    fill="none"
                    stroke={isSelected ? strokeColor : 'rgba(87, 83, 78, 0.35)'}
                    strokeWidth={isSelected ? 2.4 : 1.4}
                    strokeDasharray={s.status === 'pending_dispatch' ? '5 4' : undefined}
                  />

                  {live && (
                    <>
                      <line
                        x1={orig.x}
                        y1={orig.y}
                        x2={live.x}
                        y2={live.y}
                        stroke={strokeColor}
                        strokeWidth={isSelected ? 2.6 : 1.8}
                      />
                      <circle cx={live.x} cy={live.y} r={isSelected ? 7 : 5.5} fill={strokeColor} />
                      <circle cx={live.x} cy={live.y} r={isSelected ? 11 : 8} fill={strokeColor} opacity={0.16} />
                    </>
                  )}

                  {/* Destination waypoint */}
                  <circle
                    cx={dest.x}
                    cy={dest.y}
                    r={isSelected ? 5.5 : 4}
                    fill="#FFFFFF"
                    stroke={strokeColor}
                    strokeWidth={2}
                  />

                  {isSelected && (
                    <g transform={`translate(${dest.x - 36}, ${dest.y - 26})`}>
                      <rect x={0} y={-11} width={72} height={20} rx={5} fill="#1C1917" />
                      <text
                        x={36}
                        y={2.5}
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="10.5"
                        fontFamily="var(--font-mono)"
                      >
                        {s.tracking_code}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}

            {/* Warehouse Hubs rendered on top with clean label pills */}
            {warehouses.map((w) => {
              const p = projectPoint(Number(w.lat), Number(w.lng), bounds);
              return (
                <g key={w.id} transform={`translate(${p.x}, ${p.y})`}>
                  <rect x={-6} y={-6} width={12} height={12} rx={3} fill="#EFF6FF" stroke="#1D4ED8" strokeWidth={2} />
                  <rect x={9} y={-9} width={54} height={18} rx={4} fill="rgba(255,255,255,0.92)" stroke="rgba(28,25,23,0.12)" />
                  <text
                    x={36}
                    y={3.5}
                    textAnchor="middle"
                    fill="#1C1917"
                    fontSize="10"
                    fontWeight="500"
                    fontFamily="var(--font-mono)"
                  >
                    {w.code}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected Shipment Inspector */}
        <div className="flex flex-col justify-between rounded-[12px] border hairline bg-paper p-4">
          {selected ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[14px] font-medium text-ink">{selected.tracking_code}</span>
                <StatusBadge status={selected.status} />
              </div>

              <div className="space-y-2 border-t hairline pt-3 text-[13px]">
                <div>
                  <p className="text-[12px] text-ink-muted">Route</p>
                  <p className="font-medium text-ink">
                    {selected.origin_warehouse_code} to {selected.destination_city}
                  </p>
                  <p className="text-[12px] text-ink-secondary">{selected.destination_address}</p>
                </div>

                <div>
                  <p className="text-[12px] text-ink-muted">Driver & truck</p>
                  <p className="text-ink">
                    {selected.driver_name ? `${selected.driver_name} · ${selected.vehicle_label}` : 'Unassigned'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-[12px] text-ink-muted">Estimated arrival</p>
                    <p className="font-mono text-[12px] text-ink tabular-nums">
                      {formatDateTime(selected.eta_at)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[12px] text-ink-muted">Promised by</p>
                    <p className="font-mono text-[12px] text-ink tabular-nums">
                      {formatDateTime(selected.promised_at)}
                    </p>
                  </div>
                </div>

                {!hideLiveCoordinates && selected.latest_lat != null && selected.latest_lng != null && (
                  <div>
                    <p className="text-[12px] text-ink-muted">Latest truck GPS</p>
                    <p className="font-mono text-[12px] text-ink-secondary tabular-nums">
                      {Number(selected.latest_lat).toFixed(4)}, {Number(selected.latest_lng).toFixed(4)}
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-ink-secondary">No routes match this filter.</p>
          )}

          <div className="mt-4 border-t hairline pt-3">
            <p className="text-[12px] text-ink-muted">
              Showing {visibleShipments.length} of {shipments.length} shipments
            </p>
            {visibleShipments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {visibleShipments.slice(0, 6).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`rounded-[6px] px-2 py-1 font-mono text-[11px] transition-colors ${
                      selected?.id === s.id
                        ? 'bg-accent text-white'
                        : 'border hairline bg-surface text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {s.tracking_code}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
