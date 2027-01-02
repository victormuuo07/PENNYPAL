/**
 * Route planning for field days. Pure functions, no network: distances are
 * straight-line (haversine) scaled by a road factor, which is plenty to choose
 * and order shops within a town. Google Maps does the real turn-by-turn.
 */
export type LatLng = { lat: number; lng: number };

export const ROAD_FACTOR = 1.35; // roads are longer than the crow flies
export const DRIVE_KMH = 25; // boda / town traffic average
export const MINUTES_PER_STOP = 10;

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const roadKm = (a: LatLng, b: LatLng) => haversineKm(a, b) * ROAD_FACTOR;

/** Total road distance of start -> stops in order (open route, no return). */
export function routeKm(start: LatLng, stops: LatLng[]): number {
  let total = 0;
  let prev = start;
  for (const s of stops) {
    total += roadKm(prev, s);
    prev = s;
  }
  return total;
}

/** Visit the nearest unvisited stop each time, then try to shorten with 2-opt. */
export function orderStops<T extends LatLng>(start: LatLng, stops: T[]): T[] {
  const left = [...stops];
  let order: T[] = [];
  let cur: LatLng = start;
  while (left.length) {
    let best = 0;
    let bestD = Infinity;
    left.forEach((s, i) => {
      const d = haversineKm(cur, s);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const [next] = left.splice(best, 1);
    order.push(next);
    cur = next;
  }
  // 2-opt: reverse a segment whenever that makes the whole route shorter.
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 50) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const candidate = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
        if (routeKm(start, candidate) + 1e-9 < routeKm(start, order)) {
          order = candidate;
          improved = true;
        }
      }
    }
  }
  return order;
}

export type Candidate = LatLng & { id: string; priority: number };

/**
 * Choose which stops to visit: within `radiusKm` of the start, best first by
 * priority and closeness (priority / (1 + km/5)), at most `max`.
 */
export function pickStops<T extends Candidate>(start: LatLng, all: T[], max: number, radiusKm: number): T[] {
  return all
    .map((c) => ({ c, km: haversineKm(start, c) }))
    .filter((x) => x.km <= radiusKm)
    .sort((a, b) => b.c.priority / (1 + b.km / 5) - a.c.priority / (1 + a.km / 5))
    .slice(0, max)
    .map((x) => x.c);
}

export function tripMinutes(km: number, stops: number): number {
  return Math.round((km / DRIVE_KMH) * 60 + stops * MINUTES_PER_STOP);
}

const fmt = (p: LatLng) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** Google Maps directions link. Google allows 9 waypoints between origin and destination. */
export function googleRouteUrl(start: LatLng, stops: LatLng[]): string | null {
  if (stops.length === 0) return null;
  const limited = stops.slice(0, 10);
  const dest = limited[limited.length - 1];
  const via = limited.slice(0, -1);
  let url = `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${fmt(start)}&destination=${fmt(dest)}`;
  if (via.length) url += `&waypoints=${via.map(fmt).join("%7C")}`;
  return url;
}

/** "Kitengela Market, Kitengela" -> "kitengela". Groups outlets by the town/area they're in. */
export function areaKey(location: string | null | undefined): string {
  const raw = (location ?? "").trim();
  if (!raw) return "(no area)";
  const last = raw.split(",").pop()!.trim();
  return last.toLowerCase().replace(/\s+/g, " ");
}

export type CoverageRow = { area: string; customers: number; prospects: number; interested: number };

export function coverage(items: { kind: "customer" | "prospect"; area: string | null; status: string | null }[]): CoverageRow[] {
  const map = new Map<string, CoverageRow>();
  for (const it of items) {
    const key = areaKey(it.area);
    const row = map.get(key) ?? { area: key, customers: 0, prospects: 0, interested: 0 };
    if (it.kind === "customer") row.customers++;
    else {
      row.prospects++;
      if (it.status === "interested" || it.status === "sampled") row.interested++;
    }
    map.set(key, row);
  }
  // biggest untapped pockets first: most prospects per customer
  return [...map.values()].sort((a, b) => b.prospects - b.customers * 0.5 - (a.prospects - a.customers * 0.5));
}
