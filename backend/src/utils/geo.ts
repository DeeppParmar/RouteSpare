const EARTH_RADIUS_KM = 6371.0088;
const ROAD_FACTOR = 1.25;

export function roadDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lng2 - lng1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const dist = EARTH_RADIUS_KM * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  return Math.round(dist * ROAD_FACTOR * 100) / 100;
}

export function fallbackEta(params: {
  currentLat: number;
  currentLng: number;
  destLat: number;
  destLng: number;
  speedKmh: number;
  promisedAt: string;
}) {
  const remainingKm = roadDistanceKm(params.currentLat, params.currentLng, params.destLat, params.destLng);
  const effectiveSpeed = params.speedKmh < 8 ? 50 : Math.min(Math.max(params.speedKmh, 18), 110);
  const estMin = remainingKm < 0.2 ? 0 : Math.max(1, Math.round((remainingKm / effectiveSpeed) * 60));
  const eta = new Date(Date.now() + estMin * 60_000);
  const promised = new Date(params.promisedAt);
  const delayMin = Math.max(0, Math.round((eta.getTime() - promised.getTime()) / 60_000));
  return {
    remaining_distance_km: remainingKm,
    effective_speed_kmh: Math.round(effectiveSpeed * 10) / 10,
    estimated_minutes_remaining: estMin,
    eta_at: eta.toISOString(),
    promised_at: promised.toISOString(),
    is_delayed: eta.getTime() > promised.getTime(),
    delay_minutes: delayMin,
  };
}
