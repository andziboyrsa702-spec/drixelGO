export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface PlaceSuggestion {
  id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  category?: string;
}

export interface RoadRouteResult {
  coordinates: GeoPoint[];
  distanceKm: number;
  durationMin: number;
}

export interface DetectedTransitHub {
  id: string;
  name: string;
  kind: 'taxi_rank' | 'bus_station' | 'transit_stop';
  address: string;
  lat: number;
  lng: number;
  source: 'osm' | 'firestore';
}

const HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'DrixGO/1.0 (commuter-mobility-app)',
};

/**
 * Live place & address search powered by OpenStreetMap Nominatim.
 * Works anywhere without hardcoded cities or roads; biases results near user's GPS.
 */
export async function searchMapPlaces(
  queryText: string,
  near?: GeoPoint | null
): Promise<PlaceSuggestion[]> {
  const q = queryText.trim();
  if (q.length < 2) return [];

  const params = new URLSearchParams({
    q,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '7',
  });

  if (near) {
    // Soft viewbox (~45 km around the user) so local places rank first without blocking nationwide results
    const d = 0.45;
    params.set(
      'viewbox',
      `${(near.lng - d).toFixed(4)},${(near.lat + d).toFixed(4)},${(near.lng + d).toFixed(4)},${(near.lat - d).toFixed(4)}`
    );
  }

  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    headers: HEADERS,
  });
  if (!res.ok) return [];

  const raw = (await res.json()) as Array<{
    place_id: number | string;
    name?: string;
    display_name: string;
    lat: string;
    lon: string;
    type?: string;
  }>;

  return raw.map((item) => {
    const parts = item.display_name.split(',').map((s) => s.trim());
    const primary = item.name?.trim() || parts[0] || q;
    const secondary = parts.slice(0, 3).join(', ');
    return {
      id: String(item.place_id),
      name: primary,
      address: secondary,
      lat: Number(item.lat),
      lng: Number(item.lon),
      category: item.type,
    };
  });
}

/**
 * Reverse geocodes any GPS coordinate into a clean short street/suburb label.
 */
export async function reverseGeocodePoint(point: GeoPoint): Promise<string> {
  try {
    const params = new URLSearchParams({
      lat: point.lat.toFixed(6),
      lon: point.lng.toFixed(6),
      format: 'jsonv2',
      zoom: '16',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      headers: HEADERS,
    });
    if (!res.ok) return `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
    const data = (await res.json()) as {
      name?: string;
      display_name?: string;
      address?: {
        road?: string;
        suburb?: string;
        neighbourhood?: string;
        city?: string;
        town?: string;
        village?: string;
      };
    };
    const a = data.address;
    if (a) {
      const short = [a.road, a.suburb || a.neighbourhood, a.city || a.town || a.village]
        .filter(Boolean)
        .slice(0, 2)
        .join(', ');
      if (short) return short;
    }
    return data.name || data.display_name?.split(',').slice(0, 2).join(', ') || 'Current Location';
  } catch {
    return 'Current Location';
  }
}

/**
 * Computes real street-level driving route using OSRM (follows actual map roads).
 * Zero manual road registration required.
 */
export async function fetchRoadRoute(
  origin: GeoPoint,
  destination: GeoPoint
): Promise<RoadRouteResult | null> {
  try {
    const url =
      `https://router.project-osrm.org/route/v1/driving/` +
      `${origin.lng.toFixed(6)},${origin.lat.toFixed(6)};${destination.lng.toFixed(6)},${destination.lat.toFixed(6)}` +
      `?overview=full&geometries=geojson`;
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: [number, number][] };
      }>;
    };
    const best = data.routes?.[0];
    if (!best?.geometry?.coordinates?.length) return null;

    return {
      coordinates: best.geometry.coordinates.map(([lng, lat]) => ({ lat, lng })),
      distanceKm: Math.max(0.2, Number((best.distance / 1000).toFixed(2))),
      durationMin: Math.max(2, Math.round(best.duration / 60)),
    };
  } catch {
    return null;
  }
}

/**
 * Automatically detects real registered taxi ranks, bus stations, and public transit hubs
 * around ANY GPS coordinate via OpenStreetMap Overpass API. Zero hardcoded ranks.
 */
export async function detectNearbyTransitHubs(
  center: GeoPoint,
  radiusMeters = 10000
): Promise<DetectedTransitHub[]> {
  const safeRadius = Math.max(2000, Math.min(25000, Math.round(radiusMeters)));
  const query = `[out:json][timeout:10];
(
  node["amenity"="taxi"](around:${safeRadius},${center.lat},${center.lng});
  way["amenity"="taxi"](around:${safeRadius},${center.lat},${center.lng});
  node["amenity"="bus_station"](around:${safeRadius},${center.lat},${center.lng});
  way["amenity"="bus_station"](around:${safeRadius},${center.lat},${center.lng});
  node["public_transport"="station"](around:${safeRadius},${center.lat},${center.lng});
  way["public_transport"="station"](around:${safeRadius},${center.lat},${center.lng});
  node["railway"="station"](around:${safeRadius},${center.lat},${center.lng});
  node["name"~"Taxi Rank|Bus Station|Transit|Terminus",i](around:${safeRadius},${center.lat},${center.lng});
  way["name"~"Taxi Rank|Bus Station|Transit|Terminus",i](around:${safeRadius},${center.lat},${center.lng});
);
out center 40;`;

  const seen = new Set<string>();
  const hubs: DetectedTransitHub[] = [];

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          ...HEADERS,
        },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) continue;
      const data = (await res.json()) as {
        elements?: Array<{
          id: number;
          type: string;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };

      for (const el of data.elements ?? []) {
        const lat = el.lat ?? el.center?.lat;
        const lng = el.lon ?? el.center?.lon;
        if (typeof lat !== 'number' || typeof lng !== 'number') continue;

        const tags = el.tags ?? {};
        const rawName = (tags.name || tags['name:en'] || tags.operator || '').trim();
        const isTaxi =
          tags.amenity === 'taxi' || /taxi|rank/i.test(rawName);
        const isBusStation =
          tags.amenity === 'bus_station' ||
          tags.public_transport === 'station' ||
          tags.railway === 'station' ||
          /bus|station|terminus/i.test(rawName);
        const kind: DetectedTransitHub['kind'] = isTaxi
          ? 'taxi_rank'
          : isBusStation
            ? 'bus_station'
            : 'transit_stop';

        const fallbackLabel =
          kind === 'taxi_rank'
            ? 'Taxi Rank'
            : kind === 'bus_station'
              ? 'Bus Station'
              : 'Transit Stop';
        const name = rawName || fallbackLabel;
        const dedupeKey = `${name.toLowerCase()}_${lat.toFixed(3)}_${lng.toFixed(3)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const addrParts = [tags['addr:street'], tags['addr:suburb'], tags['addr:city']].filter(
          Boolean
        );

        hubs.push({
          id: `osm_${el.type}_${el.id}`,
          name,
          kind,
          address:
            addrParts.join(', ') ||
            (kind === 'taxi_rank'
              ? 'Registered Taxi Rank'
              : kind === 'bus_station'
                ? 'Bus / Transit Station'
                : 'Transit Stop'),
          lat,
          lng,
          source: 'osm',
        });
      }
      if (hubs.length > 0) break;
    } catch {
      // Try next mirror
    }
  }

  // Fallback: Nominatim bounded search for taxi ranks & bus stations near user's GPS
  if (hubs.length < 3) {
    try {
      const [rankHits, busHits] = await Promise.all([
        searchMapPlaces('taxi rank', center),
        searchMapPlaces('bus station', center),
      ]);
      for (const p of [...rankHits, ...busHits]) {
        const dedupeKey = `${p.name.toLowerCase()}_${p.lat.toFixed(3)}_${p.lng.toFixed(3)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const isTaxi = /taxi|rank/i.test(p.name) || /taxi|rank/i.test(p.address);
        hubs.push({
          id: `nom_${p.id}`,
          name: p.name,
          kind: isTaxi ? 'taxi_rank' : 'bus_station',
          address: p.address,
          lat: p.lat,
          lng: p.lng,
          source: 'osm',
        });
      }
    } catch {
      // ignore
    }
  }

  return hubs;
}

/**
 * Calculates a dynamic transparent ZAR commuter fare from real road distance
 * when a vehicle doesn't have a fixed corridor override.
 */
export function estimateDynamicFareZar(distanceKm: number, basePerSeatZar = 15): number {
  const safeBase = Math.max(10, basePerSeatZar);
  if (!Number.isFinite(distanceKm) || distanceKm <= 3) return Math.round(safeBase);
  return Math.round(safeBase + (distanceKm - 3) * 1.4);
}

/**
 * Formats an estimated arrival/dropoff clock string like "8:15am" (Uber style).
 */
export function formatClockEta(minutesFromNow: number): string {
  const d = new Date(Date.now() + Math.max(1, minutesFromNow) * 60_000);
  return d
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
    .replace(' ', '')
    .toLowerCase();
}
