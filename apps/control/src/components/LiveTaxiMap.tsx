import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair } from 'lucide-react';
import {
  DEFAULT_MAP_CENTER,
  DetectedTransitHub,
  detectNearbyTransitHubs,
  fetchRoadRoute,
  TaxiRank,
  TaxiVehicle,
} from '@drixgo/shared';

export interface RouteMetrics {
  distanceKm: number;
  durationMin: number;
}

interface LiveTaxiMapProps {
  taxis: TaxiVehicle[];
  ranks: TaxiRank[];
  userLocation: { lat: number; lng: number };
  selectedTaxiId?: string | null;
  selectedRankId?: string | null;
  onSelectTaxi?: (taxi: TaxiVehicle) => void;
  onSelectRank?: (rank: TaxiRank) => void;
  routeOrigin?: { lat: number; lng: number } | null;
  routeDestination?: { lat: number; lng: number } | null;
  onRouteMetrics?: (metrics: RouteMetrics | null) => void;
  focusPoint?: { lat: number; lng: number } | null;
  focusTrigger?: number;
  onRecenter?: () => void;
  heightClass?: string;
}

export function LiveTaxiMap({
  taxis,
  ranks,
  userLocation,
  selectedTaxiId,
  onSelectTaxi,
  onSelectRank,
  routeOrigin = null,
  routeDestination = null,
  onRouteMetrics,
  focusPoint = null,
  focusTrigger = 0,
  onRecenter,
  heightClass = 'h-full',
}: LiveTaxiMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [detectedHubs, setDetectedHubs] = useState<DetectedTransitHub[]>([]);

  // Initialize Uber-style CartoDB Positron light street map (zero API key needed)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const initial = userLocation || DEFAULT_MAP_CENTER;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([initial.lat, initial.lng], 12);

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: 'Tiles &copy; Esri',
      }
    ).addTo(map);

    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // Auto-detect real registered taxi ranks & bus stations around current map center
  useEffect(() => {
    let cancelled = false;
    void detectNearbyTransitHubs(userLocation, 9000).then((hubs) => {
      if (!cancelled) setDetectedHubs(hubs);
    });
    return () => {
      cancelled = true;
    };
  }, [userLocation.lat, userLocation.lng]);

  // Recenter when focusPoint changes
  useEffect(() => {
    if (!mapRef.current || !focusPoint) return;
    mapRef.current.setView([focusPoint.lat, focusPoint.lng], 14, { animate: true });
  }, [focusPoint?.lat, focusPoint?.lng, focusTrigger]);

  // Render live taxis, registered ranks, auto-detected OSM hubs, and OSRM road route
  useEffect(() => {
    const layer = layerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    layer.clearLayers();

    // Operator / user location blue dot
    L.circleMarker([userLocation.lat, userLocation.lng], {
      radius: 7,
      color: '#FFFFFF',
      weight: 2.5,
      fillColor: '#2563EB',
      fillOpacity: 1,
    })
      .bindTooltip('Your Location')
      .addTo(layer);

    // Auto-detected OSM Taxi Ranks & Bus Stations
    detectedHubs.forEach((hub) => {
      const bg = hub.kind === 'taxi_rank' ? '#111827' : '#1D4ED8';
      const label = hub.kind === 'taxi_rank' ? 'T' : 'B';
      const icon = L.divIcon({
        className: '',
        html: `<div style="width:22px;height:22px;border-radius:11px;background:${bg};color:#fff;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;">${label}</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      L.marker([hub.lat, hub.lng], { icon })
        .bindTooltip(`${hub.name} (${hub.kind === 'taxi_rank' ? 'Taxi Rank' : 'Bus Station'})`)
        .addTo(layer);
    });

    // Operator-managed Firestore ranks
    ranks.forEach((rk) => {
      const icon = L.divIcon({
        className: '',
        html: `<div style="padding:2px 7px;border-radius:6px;background:#111827;color:#fff;font-size:10px;font-weight:700;white-space:nowrap;border:1.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.25);">${rk.name}</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([rk.lat, rk.lng], { icon }).addTo(layer);
      m.on('click', () => onSelectRank?.(rk));
    });

    // Live Fleet Taxis
    taxis.forEach((t) => {
      const isSelected = t.id === selectedTaxiId;
      const bg = isSelected ? '#000000' : t.availableSeats > 0 ? '#15803D' : '#DC2626';
      const icon = L.divIcon({
        className: '',
        html: `<div style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border-radius:999px;background:${bg};color:#fff;font-size:11px;font-weight:800;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.25);white-space:nowrap;">${t.registrationPlate} · ${t.availableSeats}s</div>`,
        iconSize: [0, 0],
      });
      const m = L.marker([t.lat, t.lng], { icon }).addTo(layer);
      m.on('click', () => onSelectTaxi?.(t));
    });

    // Live OSRM road route if origin & destination provided
    let cancelled = false;
    if (routeOrigin && routeDestination) {
      void fetchRoadRoute(routeOrigin, routeDestination).then((route) => {
        if (cancelled || !route || !layerRef.current) return;
        const pts = route.coordinates.map((p) => [p.lat, p.lng] as [number, number]);
        L.polyline(pts, { color: '#000000', weight: 4, opacity: 0.9 }).addTo(layerRef.current);
        onRouteMetrics?.({ distanceKm: route.distanceKm, durationMin: route.durationMin });
      });
    } else {
      onRouteMetrics?.(null);
    }

    return () => {
      cancelled = true;
    };
  }, [taxis, ranks, detectedHubs, userLocation, selectedTaxiId, routeOrigin, routeDestination]);

  return (
    <div className={`relative w-full ${heightClass} bg-zinc-100 overflow-hidden`}>
      <div ref={containerRef} className="w-full h-full z-0" />

      <div className="absolute left-3 bottom-3 z-[400] bg-white/95 border border-zinc-200 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 shadow-sm">
        Live Streets · {taxis.length} Fleet · {detectedHubs.length} Auto-Detected Ranks/Stations
      </div>

      <button
        type="button"
        onClick={() => {
          mapRef.current?.setView([userLocation.lat, userLocation.lng], 13, { animate: true });
          onRecenter?.();
        }}
        className="absolute right-3 bottom-3 z-[400] h-9 px-3 rounded-lg bg-white text-zinc-900 border border-zinc-200 shadow-sm flex items-center gap-1.5 text-xs font-semibold hover:bg-zinc-50"
      >
        <Crosshair className="w-3.5 h-3.5" />
        Center
      </button>
    </div>
  );
}
