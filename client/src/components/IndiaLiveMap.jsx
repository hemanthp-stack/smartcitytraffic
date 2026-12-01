import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  MapPin,
  Search,
  LocateFixed,
  Hospital,
  Navigation,
  Loader2,
  Ambulance,
  CheckCircle2,
  ExternalLink,
  Layers,
} from 'lucide-react';
import { INDIA_PRESETS } from '../constants/indiaLocations';

const MAP_LAYERS = {
  google_traffic: {
    label: 'Google Live Traffic',
    url: 'https://mt{s}.google.com/vt/lyrs=m@221097413,traffic&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Maps Live Traffic',
  },
  google_streets: {
    label: 'Google Maps',
    url: 'https://mt{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Maps',
  },
  google_satellite: {
    label: 'Google Hybrid',
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Satellite Hybrid',
  },
  osm: {
    label: 'OpenStreetMap',
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    subdomains: ['a', 'b', 'c', 'd'],
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
};

function createCameraIcon(isEmergency) {
  return L.divIcon({
    className: 'custom-div-icon',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    html: isEmergency
      ? `<div class="emergency-beacon" style="width:38px;height:38px;border-radius:9999px;background:#e11d48;border:3px solid #ffffff;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:11px;box-shadow:0 4px 14px rgba(225,29,72,0.5);">SOS</div>`
      : `<div style="width:34px;height:34px;border-radius:9999px;background:#0f172a;border:3px solid #10b981;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:10px;box-shadow:0 4px 12px rgba(15,23,42,0.3);">CAM</div>`,
  });
}

function createHospitalIcon(isDispatched, isFull) {
  const bg = isDispatched ? '#0284c7' : isFull ? '#fef3c7' : '#ffffff';
  const border = isDispatched ? '#0369a1' : isFull ? '#d97706' : '#e11d48';
  const color = isDispatched ? '#ffffff' : isFull ? '#b45309' : '#e11d48';
  return L.divIcon({
    className: 'custom-div-icon',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:8px;background:${bg};border:2px solid ${border};display:flex;align-items:center;justify-content:center;color:${color};font-weight:800;font-size:13px;box-shadow:0 2px 8px rgba(15,23,42,0.18);">${isFull && !isDispatched ? 'F' : 'H'}</div>`,
  });
}

function createPastAccidentIcon(isResolved) {
  return L.divIcon({
    className: 'custom-div-icon',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:9999px;background:${
      isResolved ? '#10b981' : '#f59e0b'
    };border:2px solid #ffffff;display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:11px;box-shadow:0 2px 10px rgba(15,23,42,0.3);">!</div>`,
  });
}

function createAmbulanceIcon() {
  return L.divIcon({
    className: 'custom-div-icon',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<div style="width:36px;height:36px;border-radius:9999px;background:#0284c7;border:3px solid #ffffff;display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:12px;box-shadow:0 4px 14px rgba(2,132,199,0.55);">+108</div>`,
  });
}

function interpolatePolyline(coords, progress) {
  if (!coords || coords.length === 0) return null;
  if (coords.length === 1 || progress <= 0) return coords[0];
  if (progress >= 1) return coords[coords.length - 1];

  const totalSegs = coords.length - 1;
  const scaled = progress * totalSegs;
  const idx = Math.min(totalSegs - 1, Math.floor(scaled));
  const localT = scaled - idx;
  const [lat1, lng1] = coords[idx];
  const [lat2, lng2] = coords[idx + 1];
  return [lat1 + (lat2 - lat1) * localT, lng1 + (lng2 - lng1) * localT];
}

export default function IndiaLiveMap({
  location,
  onLocationChange,
  hospitals,
  hospitalsLoading,
  hospitalsError,
  activeIncident,
  cityIncidents = [],
  onDispatchFromHospital,
  onAmbulanceArrived,
}) {
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const layersRef = useRef({
    tileLayer: null,
    radiusCircle: null,
    cameraMarker: null,
    hospitalsGroup: null,
    incidentsGroup: null,
    routeLine: null,
    ambulanceMarker: null,
  });

  const [mapStyle, setMapStyle] = useState('google_traffic');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [gpsStatus, setGpsStatus] = useState('');
  const [ambulanceTelemetry, setAmbulanceTelemetry] = useState(null);

  // Initialize Leaflet Map once with Google Maps Live Traffic layer
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [location.lat, location.lng],
      zoom: 12,
      zoomControl: true,
    });

    const initialLayer = MAP_LAYERS.google_traffic;
    layersRef.current.tileLayer = L.tileLayer(initialLayer.url, {
      subdomains: initialLayer.subdomains,
      attribution: initialLayer.attribution,
      maxZoom: 20,
    }).addTo(map);

    const hospitalsGroup = L.layerGroup().addTo(map);
    layersRef.current.hospitalsGroup = hospitalsGroup;
    const incidentsGroup = L.layerGroup().addTo(map);
    layersRef.current.incidentsGroup = incidentsGroup;

    map.on('click', (e) => {
      onLocationChange({
        lat: e.latlng.lat,
        lng: e.latlng.lng,
        source: 'map-click',
      });
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Switch between Google Live Traffic / Google Maps / Hybrid / OSM
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (layersRef.current.tileLayer) {
      layersRef.current.tileLayer.remove();
    }
    const cfg = MAP_LAYERS[mapStyle] || MAP_LAYERS.google_traffic;
    layersRef.current.tileLayer = L.tileLayer(cfg.url, {
      subdomains: cfg.subdomains,
      attribution: cfg.attribution,
      maxZoom: 20,
    }).addTo(map);
  }, [mapStyle]);

  // Always pan/fly the map whenever the active city/coordinates change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo([location.lat, location.lng], 12, { duration: 0.75 });
  }, [location.lat, location.lng]);

  // Update Camera Marker & 20km Radius Circle when location or emergency status changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const isEmergency =
      activeIncident &&
      ['ALERT_SENT', 'DISPATCHED', 'EN_ROUTE'].includes(activeIncident.status);

    if (layersRef.current.radiusCircle) {
      layersRef.current.radiusCircle.remove();
    }
    layersRef.current.radiusCircle = L.circle([location.lat, location.lng], {
      radius: 20000,
      color: isEmergency ? '#e11d48' : '#0284c7',
      weight: 1.5,
      dashArray: '6 6',
      fillColor: isEmergency ? '#fda4af' : '#bae6fd',
      fillOpacity: 0.1,
    }).addTo(map);

    if (layersRef.current.cameraMarker) {
      layersRef.current.cameraMarker.remove();
    }
    layersRef.current.cameraMarker = L.marker([location.lat, location.lng], {
      icon: createCameraIcon(isEmergency),
      zIndexOffset: 500,
    })
      .addTo(map)
      .bindPopup(
        `<div style="font-family:Inter,sans-serif;min-width:180px;">
          <div style="font-weight:700;font-size:13px;color:#0f172a;">${location.cameraId || 'CAM-IN-01'}</div>
          <div style="font-size:12px;color:#475569;margin-top:2px;">${location.address || 'India Traffic Monitor'}</div>
          <div style="font-size:11px;color:#64748b;margin-top:4px;">20 km Hospital Geofence Active</div>
        </div>`
      );
  }, [location.lat, location.lng, location.address, location.cameraId, activeIncident?.id, activeIncident?.status]);

  // Render Nearby 20km Hospitals (showing Full vs Available status)
  useEffect(() => {
    const group = layersRef.current.hospitalsGroup;
    if (!group) return;
    group.clearLayers();

    const dispatchedHospitalId = activeIncident?.dispatch?.hospitalId;

    hospitals.forEach((h) => {
      const isDispatched = dispatchedHospitalId === h.id;
      const marker = L.marker([h.lat, h.lng], {
        icon: createHospitalIcon(isDispatched, h.isFull),
      });

      const container = document.createElement('div');
      container.style.fontFamily = 'Inter, sans-serif';
      container.style.minWidth = '215px';
      container.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
          <div style="font-weight:700;font-size:13px;color:#0f172a;">${h.name}</div>
          <span style="font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;background:${
            h.isFull ? '#fef3c7' : '#d1fae5'
          };color:${h.isFull ? '#92400e' : '#065f46'};">${h.isFull ? 'FULL' : 'READY'}</span>
        </div>
        <div style="font-size:11px;color:#475569;margin-top:2px;">${h.address}</div>
        <div style="display:flex;gap:10px;margin-top:6px;font-size:11px;font-weight:600;color:#0284c7;">
          <span>${h.distanceKm} km away</span>
          <span>ETA ~${h.estimatedEtaMin} min</span>
        </div>
        <div style="font-size:11px;color:#64748b;margin-top:2px;">Helpline: ${h.phone}</div>
      `;

      if (activeIncident && activeIncident.status === 'ALERT_SENT' && !h.isFull) {
        const btn = document.createElement('button');
        btn.textContent = 'Allocate & Dispatch Ambulance';
        btn.style.cssText =
          'margin-top:8px;width:100%;padding:6px 10px;border-radius:8px;background:#0284c7;color:#fff;font-size:11px;font-weight:600;border:none;cursor:pointer;';
        btn.onclick = () => onDispatchFromHospital?.(activeIncident.id, h.id);
        container.appendChild(btn);
      }

      marker.bindPopup(container);
      marker.addTo(group);
    });
  }, [hospitals, activeIncident, onDispatchFromHospital]);

  // Render multiple accident pins across the active city
  useEffect(() => {
    const group = layersRef.current.incidentsGroup;
    if (!group) return;
    group.clearLayers();

    cityIncidents.forEach((inc) => {
      if (inc.id === activeIncident?.id) return;
      const marker = L.marker([inc.location.lat, inc.location.lng], {
        icon: createPastAccidentIcon(inc.status === 'RESOLVED'),
      });
      marker.bindPopup(
        `<div style="font-family:Inter,sans-serif;min-width:200px;">
          <div style="font-weight:700;font-size:12px;color:#0f172a;">${inc.id} (${inc.status})</div>
          <div style="font-size:11px;color:#334155;margin-top:3px;">${inc.location.fullAddress || inc.location.address}</div>
          ${
            inc.dispatch
              ? `<div style="font-size:11px;color:#0284c7;margin-top:4px;font-weight:600;">Allocated: ${inc.dispatch.hospitalName}</div>`
              : ''
          }
        </div>`
      );
      marker.addTo(group);
    });
  }, [cityIncidents, activeIncident?.id]);

  // Render OSRM Route & Animate Live Ambulance from Hospital -> Accident Site
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (layersRef.current.routeLine) {
      layersRef.current.routeLine.remove();
      layersRef.current.routeLine = null;
    }
    if (layersRef.current.ambulanceMarker) {
      layersRef.current.ambulanceMarker.remove();
      layersRef.current.ambulanceMarker = null;
    }

    const dispatch = activeIncident?.dispatch;
    const matchesCurrentLocation =
      activeIncident?.location &&
      Math.abs(activeIncident.location.lat - location.lat) < 0.35 &&
      Math.abs(activeIncident.location.lng - location.lng) < 0.35;

    if (!dispatch || !dispatch.routeCoordinates?.length || !matchesCurrentLocation) {
      setAmbulanceTelemetry(null);
      return;
    }

    const coords = dispatch.routeCoordinates;
    const routeLine = L.polyline(coords, {
      color: '#0284c7',
      weight: 5,
      opacity: 0.88,
    }).addTo(map);
    layersRef.current.routeLine = routeLine;

    map.fitBounds(routeLine.getBounds(), { padding: [55, 55], maxZoom: 15 });

    const ambMarker = L.marker(coords[0], {
      icon: createAmbulanceIcon(),
      zIndexOffset: 900,
    })
      .addTo(map)
      .bindTooltip(`${dispatch.ambulanceUnit} · ${dispatch.hospitalName}`, {
        direction: 'top',
        offset: [0, -14],
      });
    layersRef.current.ambulanceMarker = ambMarker;

    if (activeIncident.status === 'ARRIVED' || activeIncident.status === 'RESOLVED') {
      const endPos = coords[coords.length - 1];
      ambMarker.setLatLng(endPos);
      setAmbulanceTelemetry({
        unit: dispatch.ambulanceUnit,
        hospitalName: dispatch.hospitalName,
        progress: 100,
        remainingKm: 0,
        etaMin: 0,
        arrived: true,
      });
      return;
    }

    // Smooth visual ambulance travel simulation along the real OSRM road geometry (~14s demo ride)
    const startTime = Date.now();
    const travelDurationMs = 14000;
    let arrivalNotified = false;

    const timer = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const t = Math.min(1, elapsed / travelDurationMs);
      const pos = interpolatePolyline(coords, t);
      if (pos) {
        ambMarker.setLatLng(pos);
      }

      const remainingKm = Number(((1 - t) * dispatch.distanceKm).toFixed(2));
      const etaMin = Math.max(0, Math.ceil((1 - t) * dispatch.etaMin));
      setAmbulanceTelemetry({
        unit: dispatch.ambulanceUnit,
        hospitalName: dispatch.hospitalName,
        progress: Math.round(t * 100),
        remainingKm,
        etaMin,
        arrived: t >= 1,
      });

      if (t >= 1 && !arrivalNotified) {
        arrivalNotified = true;
        clearInterval(timer);
        onAmbulanceArrived?.(activeIncident.id);
      }
    }, 120);

    return () => clearInterval(timer);
  }, [activeIncident?.id, activeIncident?.dispatch?.dispatchedAt, activeIncident?.status]);

  const handleUseMyGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation is not supported by this browser.');
      return;
    }
    setGpsStatus('Acquiring real-time GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsStatus('Live GPS locked');
        onLocationChange({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          source: 'gps',
        });
      },
      (err) => {
        setGpsStatus(`GPS denied/unavailable (${err.message}). Click map or search an Indian city.`);
      },
      { enableHighAccuracy: true, timeout: 9000 }
    );
  };

  const [searchError, setSearchError] = useState('');

  // Debounced live autocomplete suggestions when typing an Indian city/place
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 3) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        setSearchResults(data.results || []);
      } catch {
        // ignore transient typing lookup failure
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const selectSearchPlace = (r) => {
    setSearchResults([]);
    setSearchError('');
    setSearchQuery(r.displayName.split(',')[0]);
    onLocationChange({
      lat: r.lat,
      lng: r.lng,
      address: r.displayName,
      cameraId: `CAM-IN-${Math.abs(Math.round(r.lat * 10))}`,
      source: 'search',
    });
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) return;
    setIsSearching(true);
    setSearchError('');
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const rows = data.results || [];
      if (rows.length > 0) {
        selectSearchPlace(rows[0]);
      } else {
        setSearchResults([]);
        setSearchError(`No Indian location found for "${q}"`);
      }
    } catch {
      setSearchResults([]);
      setSearchError('Search service temporarily unavailable. Try clicking the map or selecting a city.');
    } finally {
      setIsSearching(false);
    }
  };

  const activePresetId =
    INDIA_PRESETS.find(
      (p) => Math.abs(p.lat - location.lat) < 0.01 && Math.abs(p.lng - location.lng) < 0.01
    )?.id || '';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
      {/* Map Controls Header */}
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-sky-600 text-white flex items-center justify-center">
              <Navigation className="w-4.5 h-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Google Maps · India 20km Hospital Grid
                </h2>
                <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold">
                  LIVE TRAFFIC
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <MapPin className="w-3 h-3 text-sky-600" />
                <span className="truncate max-w-[340px]">{location.address}</span>
              </p>
            </div>
          </div>

          <button
            onClick={handleUseMyGps}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-semibold transition cursor-pointer"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            Use My Real-Time GPS
          </button>
        </div>

        {/* Search + India Quick Presets */}
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={handleSearch} className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search any city, highway, or landmark across India..."
              className="w-full pl-8 pr-16 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 focus:bg-white dark:focus:bg-slate-900 focus:border-sky-500 outline-none text-xs text-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={isSearching}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-sky-600 text-white text-[11px] font-medium hover:bg-slate-800 dark:hover:bg-sky-700 cursor-pointer"
            >
              {isSearching ? '...' : 'Go'}
            </button>

            {searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg z-[1000] max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {searchResults.map((r) => (
                  <button
                    key={r.placeId}
                    type="button"
                    onClick={() => selectSearchPlace(r)}
                    className="w-full text-left px-3 py-2 hover:bg-sky-50 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      {r.displayName}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </form>

          <select
            value={activePresetId}
            onChange={(e) => {
              const preset = INDIA_PRESETS.find((p) => p.id === e.target.value);
              if (preset) {
                setSearchResults([]);
                setSearchError('');
                onLocationChange({
                  lat: preset.lat,
                  lng: preset.lng,
                  address: preset.city,
                  cameraId: preset.cameraId,
                  source: 'preset',
                });
              }
            }}
            className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 outline-none focus:border-sky-500 cursor-pointer"
          >
            <option value="">Jump to Indian City / Junction...</option>
            {INDIA_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </div>

        {(gpsStatus || searchError) && (
          <p className={`text-[11px] ${searchError ? 'text-rose-600' : 'text-slate-500 dark:text-slate-400'}`}>
            {searchError || gpsStatus}
          </p>
        )}
      </div>

      {/* Leaflet + Google Live Traffic Map Canvas */}
      <div className="relative h-[400px] w-full bg-slate-100 dark:bg-slate-950">
        <div ref={mapContainerRef} className="w-full h-full z-0" />

        {/* Map Layer Switcher (Google Live Traffic / Streets / Hybrid / OSM) */}
        <div className="absolute top-3 left-12 z-[400] hidden sm:inline-flex items-center gap-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-700 rounded-xl p-1 shadow-sm">
          <Layers className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 ml-1.5 mr-0.5" />
          {Object.entries(MAP_LAYERS).map(([id, cfg]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMapStyle(id)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                mapStyle === id
                  ? 'bg-slate-900 dark:bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {cfg.label}
            </button>
          ))}
        </div>

        {/* Top-Right Hospital Count Pill */}
        <div className="absolute top-3 right-3 z-[400] bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 shadow-sm flex items-center gap-2 text-xs">
          {hospitalsLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 text-sky-600 animate-spin" />
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                Scanning 20 km hospitals...
              </span>
            </>
          ) : hospitalsError ? (
            <span className="text-rose-600 font-medium">{hospitalsError}</span>
          ) : (
            <>
              <Hospital className="w-3.5 h-3.5 text-rose-600" />
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {hospitals.length}
              </span>
              <span className="text-slate-600 dark:text-slate-300">hospitals within 20 km</span>
            </>
          )}
        </div>

        {/* Click Map Hint */}
        <div className="absolute bottom-3 left-3 z-[400] bg-slate-900/80 backdrop-blur text-white text-[11px] px-2.5 py-1 rounded-lg pointer-events-none">
          Click anywhere in India on Google Maps to move the AI Camera
        </div>

        {/* Live Ambulance En-Route Banner */}
        {ambulanceTelemetry && (
          <div className="absolute bottom-3 right-3 left-3 sm:left-auto sm:w-84 z-[400] bg-white/95 dark:bg-slate-900/95 backdrop-blur border border-sky-200 dark:border-sky-800 rounded-xl p-3 shadow-lg">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2">
                <span className="h-7 w-7 rounded-lg bg-sky-600 text-white flex items-center justify-center">
                  {ambulanceTelemetry.arrived ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <Ambulance className="w-4 h-4" />
                  )}
                </span>
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {ambulanceTelemetry.unit} ·{' '}
                    {ambulanceTelemetry.arrived ? 'Arrived at Accident Site' : 'En Route'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                    From {ambulanceTelemetry.hospitalName}
                  </div>
                </div>
              </div>
              <span className="text-xs font-mono font-bold text-sky-700 dark:text-sky-400">
                {ambulanceTelemetry.arrived ? '0.0 km' : `${ambulanceTelemetry.remainingKm} km`}
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-150 ${
                  ambulanceTelemetry.arrived ? 'bg-emerald-500' : 'bg-sky-600'
                }`}
                style={{ width: `${ambulanceTelemetry.progress}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1.5 font-medium">
              <span>{ambulanceTelemetry.progress}% complete</span>
              <span>
                {ambulanceTelemetry.arrived
                  ? 'Paramedics on scene'
                  : `ETA ~${ambulanceTelemetry.etaMin} min`}
              </span>
              {activeIncident?.dispatch && (
                <a
                  href={`https://www.google.com/maps/dir/?api=1&origin=${activeIncident.dispatch.hospitalLat},${activeIncident.dispatch.hospitalLng}&destination=${activeIncident.location.lat},${activeIncident.location.lng}&travelmode=driving`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-sky-600 hover:underline font-semibold"
                >
                  Google Maps
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
