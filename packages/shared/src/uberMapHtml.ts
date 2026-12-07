export interface UberMapTaxiMarker {
  id: string;
  lat: number;
  lng: number;
  plate: string;
  availableSeats: number;
  heading?: number;
  selected?: boolean;
}

export interface UberMapHubMarker {
  id: string;
  name: string;
  kind: 'taxi_rank' | 'bus_station' | 'transit_stop';
  lat: number;
  lng: number;
}

export interface UberMapPayload {
  center: { lat: number; lng: number };
  userLocation?: { lat: number; lng: number } | null;
  pickup?: { lat: number; lng: number; label: string; etaMin?: number } | null;
  destination?: { lat: number; lng: number; label: string } | null;
  routeCoords?: Array<{ lat: number; lng: number }>;
  taxis?: UberMapTaxiMarker[];
  hubs?: UberMapHubMarker[];
  showPickupRadius?: boolean;
  fitToRoute?: boolean;
}

/**
 * Generates a self-contained, zero-API-key, Uber-styled light street map
 * (Leaflet + CartoDB Positron street tiles) for React Native WebView.
 */
export function buildUberMapHtml(initialCenter: { lat: number; lng: number }): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body, #map { width: 100%; height: 100%; background: #F3F4F6; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  .leaflet-control-attribution { font-size: 9px !important; opacity: 0.55; background: rgba(255,255,255,0.65) !important; }
  .leaflet-tile-pane { filter: saturate(0.55) brightness(1.05) contrast(0.96); }
  .uber-callout {
    display: inline-flex; align-items: stretch; background: #FFFFFF; border-radius: 6px;
    box-shadow: 0 4px 14px rgba(0,0,0,0.18); overflow: hidden; white-space: nowrap;
    border: 1px solid rgba(0,0,0,0.06); transform: translate(-50%, -125%);
  }
  .uber-eta-box {
    background: #000000; color: #FFFFFF; padding: 5px 8px; display: flex; flex-direction: column;
    align-items: center; justify-content: center; line-height: 1.05;
  }
  .uber-eta-num { font-size: 13px; font-weight: 800; }
  .uber-eta-unit { font-size: 8px; font-weight: 600; text-transform: uppercase; opacity: 0.85; }
  .uber-label-box {
    padding: 6px 10px; font-size: 12px; font-weight: 700; color: #111827;
    display: flex; align-items: center; gap: 4px; max-width: 175px; overflow: hidden; text-overflow: ellipsis;
  }
  .uber-pin-dot {
    width: 12px; height: 12px; border-radius: 6px; background: #000000; border: 3px solid #FFFFFF;
    box-shadow: 0 2px 6px rgba(0,0,0,0.35);
  }
  .uber-pin-square {
    width: 11px; height: 11px; background: #000000; border: 2px solid #FFFFFF;
    box-shadow: 0 2px 6px rgba(0,0,0,0.35);
  }
  .uber-user-dot {
    width: 16px; height: 16px; border-radius: 8px; background: #2563EB; border: 3px solid #FFFFFF;
    box-shadow: 0 2px 8px rgba(37,99,235,0.5);
  }
  .uber-taxi-wrap {
    display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -50%);
  }
  .uber-taxi-car {
    width: 30px; height: 30px; border-radius: 15px; background: #FFFFFF;
    border: 2px solid #111827; box-shadow: 0 3px 10px rgba(0,0,0,0.22);
    display: flex; align-items: center; justify-content: center;
  }
  .uber-taxi-car.selected { background: #000000; border-color: #000000; transform: scale(1.12); }
  .uber-taxi-seat {
    margin-top: -4px; background: #000000; color: #FFFFFF; font-size: 9px; font-weight: 800;
    padding: 1px 5px; border-radius: 999px; border: 1.5px solid #FFFFFF;
  }
  .uber-taxi-seat.full { background: #DC2626; }
  .hub-pin {
    width: 24px; height: 24px; border-radius: 12px; background: #111827; color: #FFFFFF;
    border: 2px solid #FFFFFF; box-shadow: 0 2px 6px rgba(0,0,0,0.28);
    display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 800;
  }
  .hub-pin.bus { background: #1D4ED8; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  const map = L.map('map', {
    zoomControl: false,
    attributionControl: true
  }).setView([${initialCenter.lat}, ${initialCenter.lng}], 14);

  // Verified zero-API-key street map tiles (Esri World Street Map styled clean silver-white like Uber)
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri'
  }).addTo(map);

  const layerGroup = L.layerGroup().addTo(map);
  const taxiLayer = L.layerGroup().addTo(map);
  const taxiMarkers = new Map();
  let lastRouteKey = '';

  function postMsg(obj) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }
  }

  map.on('click', function(e) {
    postMsg({ type: 'mapPress', lat: e.latlng.lat, lng: e.latlng.lng });
  });

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function(c) {
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c];
    });
  }

  window.updateUberMap = function(state) {
    layerGroup.clearLayers();
    const liveTaxiIds = new Set((state.taxis || []).map(function(t) { return t.id; }));
    taxiMarkers.forEach(function(marker, id) {
      if (!liveTaxiIds.has(id)) {
        taxiLayer.removeLayer(marker);
        taxiMarkers.delete(id);
      }
    });

    if (state.userLocation) {
      if (state.showPickupRadius) {
        L.circle([state.userLocation.lat, state.userLocation.lng], {
          radius: 180,
          color: '#3B82F6',
          weight: 1.5,
          fillColor: '#3B82F6',
          fillOpacity: 0.12
        }).addTo(layerGroup);
      }
      L.marker([state.userLocation.lat, state.userLocation.lng], {
        icon: L.divIcon({ className: '', html: '<div class="uber-user-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
        interactive: false
      }).addTo(layerGroup);
    }

    // Detected real Taxi Ranks & Bus Stations
    (state.hubs || []).forEach(function(h) {
      const cls = h.kind === 'taxi_rank' ? 'hub-pin' : 'hub-pin bus';
      const letter = h.kind === 'taxi_rank' ? 'T' : 'B';
      const m = L.marker([h.lat, h.lng], {
        icon: L.divIcon({ className: '', html: '<div class="' + cls + '">' + letter + '</div>', iconSize: [24, 24], iconAnchor: [12, 12] })
      }).addTo(layerGroup);
      m.on('click', function() {
        postMsg({ type: 'hubPress', hub: h });
      });
    });

    // Real road-snapped black route polyline
    if (state.routeCoords && state.routeCoords.length > 1) {
      const latlngs = state.routeCoords.map(function(p) { return [p.lat, p.lng]; });
      L.polyline(latlngs, { color: '#000000', weight: 4.5, opacity: 0.92, lineCap: 'round', lineJoin: 'round' }).addTo(layerGroup);
    }

    // Pickup pin + Uber callout
    if (state.pickup) {
      L.marker([state.pickup.lat, state.pickup.lng], {
        icon: L.divIcon({ className: '', html: '<div class="uber-pin-dot"></div>', iconSize: [12, 12], iconAnchor: [6, 6] }),
        interactive: false
      }).addTo(layerGroup);

      const etaHtml = state.pickup.etaMin
        ? '<div class="uber-eta-box"><span class="uber-eta-num">' + state.pickup.etaMin + '</span><span class="uber-eta-unit">min</span></div>'
        : '';
      L.marker([state.pickup.lat, state.pickup.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div class="uber-callout">' + etaHtml + '<div class="uber-label-box">' + escapeHtml(state.pickup.label) + ' &rsaquo;</div></div>',
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        }),
        interactive: false
      }).addTo(layerGroup);
    }

    // Destination pin + Uber callout
    if (state.destination) {
      L.marker([state.destination.lat, state.destination.lng], {
        icon: L.divIcon({ className: '', html: '<div class="uber-pin-square"></div>', iconSize: [11, 11], iconAnchor: [5, 5] }),
        interactive: false
      }).addTo(layerGroup);

      L.marker([state.destination.lat, state.destination.lng], {
        icon: L.divIcon({
          className: '',
          html: '<div class="uber-callout"><div class="uber-label-box">' + escapeHtml(state.destination.label) + ' &rsaquo;</div></div>',
          iconSize: [0, 0],
          iconAnchor: [0, 0]
        }),
        interactive: false
      }).addTo(layerGroup);
    }

    // Live taxis on real streets. Keep marker instances between Firestore updates
    // so position changes glide instead of the cars disappearing and reappearing.
    (state.taxis || []).forEach(function(t) {
      const sel = t.selected ? ' selected' : '';
      const stroke = t.selected ? '#FFFFFF' : '#111827';
      const seatCls = t.availableSeats > 0 ? 'uber-taxi-seat' : 'uber-taxi-seat full';
      const seatTxt = t.availableSeats > 0 ? t.availableSeats + '' : 'FULL';
      const svg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="' + stroke + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9L18 10l-2-4H8L6 10l-2.5 1.1C2.7 11.3 2 12.1 2 13v3c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>';
      const html = '<div class="uber-taxi-wrap"><div class="uber-taxi-car' + sel + '">' + svg + '</div><div class="' + seatCls + '">' + seatTxt + '</div></div>';
      const icon = L.divIcon({ className: '', html: html, iconSize: [34, 40], iconAnchor: [17, 20] });
      let marker = taxiMarkers.get(t.id);
      if (marker) {
        marker.setIcon(icon);
        marker.setLatLng([t.lat, t.lng]);
      } else {
        marker = L.marker([t.lat, t.lng], { icon: icon }).addTo(taxiLayer);
        marker.on('click', function() {
          postMsg({ type: 'taxiPress', taxiId: t.id });
        });
        taxiMarkers.set(t.id, marker);
      }
    });

    // Camera fit logic
    if (state.fitToRoute && state.routeCoords && state.routeCoords.length > 1) {
      const key = state.routeCoords[0].lat.toFixed(4) + ':' + state.routeCoords[state.routeCoords.length - 1].lat.toFixed(4);
      if (key !== lastRouteKey) {
        lastRouteKey = key;
        const bounds = L.latLngBounds(state.routeCoords.map(function(p) { return [p.lat, p.lng]; }));
        map.fitBounds(bounds, { padding: [55, 55], maxZoom: 15 });
      }
    } else if (state.center && !state.fitToRoute) {
      lastRouteKey = '';
      if (state.recenterTrigger) {
        map.setView([state.center.lat, state.center.lng], 14, { animate: true });
      }
    }
  };

  window.recenterUberMap = function(lat, lng, zoom) {
    map.setView([lat, lng], zoom || 15, { animate: true });
  };
</script>
</body>
</html>`;
}
