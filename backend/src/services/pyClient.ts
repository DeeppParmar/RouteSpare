import type { Request } from 'express';
import { env } from '../config/env.js';
import { fallbackEta, roadDistanceKm } from '../utils/geo.js';

function resolvePyBaseUrl(req?: Request): string | null {
  if (env.pyServiceUrl) return env.pyServiceUrl.replace(/\/$/, '');
  if (env.isVercel && req) {
    const host = req.header('x-forwarded-host') || req.header('host');
    if (host) return `https://${host}/api/py`;
  }
  return null;
}

async function callPyJson<T>(
  req: Request | undefined,
  path: string,
  payload: unknown,
  timeoutMs = 3500
): Promise<{ ok: true; data: T } | { ok: false; status?: number; error: string }> {
  const base = resolvePyBaseUrl(req);
  if (!base) return { ok: false, error: 'PY_SERVICE_UNCONFIGURED' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, status: res.status, error: String((json as { detail?: string }).detail || `HTTP_${res.status}`) };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'PY_UNREACHABLE' };
  } finally {
    clearTimeout(timer);
  }
}

export interface OptimizeStop {
  shipment_id: string;
  address: string;
  lat: number;
  lng: number;
  weight_kg: number;
  volume_m3: number;
  service_min?: number;
  window_start?: string | null;
  window_end?: string | null;
}

export async function optimizeRouteViaService(
  req: Request | undefined,
  payload: {
    origin: { lat: number; lng: number };
    stops: OptimizeStop[];
    vehicle_capacity_kg: number;
    vehicle_capacity_m3: number;
    average_speed_kmh?: number;
    departure_time?: string;
    simulate_timeout?: boolean;
  }
) {
  if (!payload.simulate_timeout) {
    const remote = await callPyJson<Record<string, unknown>>(req, '/routes/optimize', payload);
    if (remote.ok) {
      return { source: 'fastapi', ...remote.data };
    }
    if (remote.status === 422) {
      throw new Error(remote.error);
    }
  }

  // Deterministic TypeScript fallback when Python microservice is offline or timed out
  const totalWeight = payload.stops.reduce((s, x) => s + x.weight_kg, 0);
  const totalVolume = payload.stops.reduce((s, x) => s + x.volume_m3, 0);
  if (totalWeight > payload.vehicle_capacity_kg) {
    throw new Error(`CAPACITY_EXCEEDED: Weight ${totalWeight} kg exceeds ${payload.vehicle_capacity_kg} kg`);
  }
  if (totalVolume > payload.vehicle_capacity_m3) {
    throw new Error(`CAPACITY_EXCEEDED: Volume ${totalVolume} m3 exceeds ${payload.vehicle_capacity_m3} m3`);
  }

  const remaining = [...payload.stops];
  const ordered: OptimizeStop[] = [];
  let curLat = payload.origin.lat;
  let curLng = payload.origin.lng;
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = roadDistanceKm(curLat, curLng, remaining[i].lat, remaining[i].lng);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    curLat = picked.lat;
    curLng = picked.lng;
  }

  const speed = payload.average_speed_kmh ?? 52;
  let curTime = payload.departure_time ? new Date(payload.departure_time) : new Date();
  let prevLat = payload.origin.lat;
  let prevLng = payload.origin.lng;
  let totalDist = 0;
  let totalMin = 0;
  const warnings: string[] = [];

  const sequenced_stops = ordered.map((stop, idx) => {
    const legDist = roadDistanceKm(prevLat, prevLng, stop.lat, stop.lng);
    const legMin = Math.max(1, Math.round((legDist / speed) * 60));
    curTime = new Date(curTime.getTime() + legMin * 60_000);
    const windowEnd = stop.window_end ? new Date(stop.window_end) : null;
    const windowMissed = Boolean(windowEnd && curTime > windowEnd);
    const tardinessMin = windowMissed && windowEnd ? Math.max(1, Math.round((curTime.getTime() - windowEnd.getTime()) / 60_000)) : 0;
    if (windowMissed) {
      warnings.push(`Stop ${idx + 1} (${stop.shipment_id}) arrives ${tardinessMin} min after delivery window.`);
    }
    totalDist += legDist;
    totalMin += legMin + (stop.service_min ?? 10);
    prevLat = stop.lat;
    prevLng = stop.lng;
    const etaIso = curTime.toISOString();
    curTime = new Date(curTime.getTime() + (stop.service_min ?? 10) * 60_000);

    return {
      sequence_order: idx + 1,
      shipment_id: stop.shipment_id,
      address: stop.address,
      lat: stop.lat,
      lng: stop.lng,
      leg_distance_km: legDist,
      leg_duration_min: legMin,
      eta_at: etaIso,
      wait_min: 0,
      window_missed: windowMissed,
      tardiness_min: tardinessMin,
    };
  });

  return {
    source: payload.simulate_timeout ? 'fallback_after_timeout' : 'ts_fallback',
    optimization_method: 'nearest_neighbor_fallback',
    feasible_capacity: true,
    feasible_windows: warnings.length === 0,
    total_weight_kg: Math.round(totalWeight * 100) / 100,
    total_volume_m3: Math.round(totalVolume * 100) / 100,
    capacity_utilization_pct: Math.round(Math.max(totalWeight / payload.vehicle_capacity_kg, totalVolume / payload.vehicle_capacity_m3) * 1000) / 10,
    total_distance_km: Math.round(totalDist * 100) / 100,
    estimated_duration_min: Math.max(1, totalMin),
    sequenced_stops,
    warnings,
    limitations: [
      'Fallback deterministic nearest-neighbor used because Python FastAPI service was unreachable or timed out.',
    ],
  };
}

export async function validateGpsViaService(
  req: Request | undefined,
  event: {
    event_id: string;
    shipment_id: string;
    vehicle_id: string;
    lat: number;
    lng: number;
    speed_kmh: number;
    heading_deg: number;
    accuracy_m: number;
    recorded_at: string;
  },
  previousEvent: {
    event_id: string;
    shipment_id: string;
    vehicle_id: string;
    lat: number;
    lng: number;
    speed_kmh: number;
    heading_deg: number;
    accuracy_m: number;
    recorded_at: string;
  } | null
): Promise<{ accepted: boolean; is_valid: boolean; anomaly_reason?: string | null; source: string }> {
  const remote = await callPyJson<{ accepted: boolean; is_valid: boolean; anomaly_reason?: string | null }>(
    req,
    '/tracking/events',
    { event, previous_event: previousEvent }
  );
  if (remote.ok) {
    return { ...remote.data, source: 'fastapi' };
  }

  if (Math.abs(event.lat) < 1e-6 && Math.abs(event.lng) < 1e-6) {
    return { accepted: false, is_valid: false, anomaly_reason: 'IMPOSSIBLE_COORDINATE: (0, 0) null-island rejected', source: 'ts_fallback' };
  }
  if (previousEvent) {
    const dist = roadDistanceKm(previousEvent.lat, previousEvent.lng, event.lat, event.lng);
    const deltaHrs = Math.max(
      Math.abs(new Date(event.recorded_at).getTime() - new Date(previousEvent.recorded_at).getTime()) / 3600_000,
      1 / 3600
    );
    const implied = dist / deltaHrs;
    if (dist > 1.0 && implied > 220) {
      return {
        accepted: false,
        is_valid: false,
        anomaly_reason: `IMPOSSIBLE_JUMP: ${dist} km (${Math.round(implied)} km/h)`,
        source: 'ts_fallback',
      };
    }
  }
  return { accepted: true, is_valid: true, anomaly_reason: null, source: 'ts_fallback' };
}

export async function calculateEtaViaService(
  req: Request | undefined,
  params: {
    shipment_id: string;
    current_lat: number;
    current_lng: number;
    destination_lat: number;
    destination_lng: number;
    current_speed_kmh: number;
    promised_at: string;
  }
) {
  const remote = await callPyJson<Record<string, unknown>>(req, '/tracking/eta', params);
  if (remote.ok) {
    return { source: 'fastapi', ...remote.data };
  }
  return {
    source: 'ts_fallback',
    shipment_id: params.shipment_id,
    ...fallbackEta({
      currentLat: params.current_lat,
      currentLng: params.current_lng,
      destLat: params.destination_lat,
      destLng: params.destination_lng,
      speedKmh: params.current_speed_kmh,
      promisedAt: params.promised_at,
    }),
  };
}
