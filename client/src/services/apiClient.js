// Hybrid API client: uses Express/Vercel `/api/*` when available,
// and seamlessly falls back to browser-direct CORS geo APIs + local state
// so static deployments (Vercel client-only, Netlify, etc.) work 100%.

const LOCAL_INCIDENTS_KEY = 'drishti_local_incidents_v1';
const LOCAL_CAPACITY_KEY = 'drishti_local_capacity_v1';

const CITY_SECTORS = [
  { label: 'Central Junction', bearingDeg: 0, distKm: 0 },
  { label: 'North-East Corridor', bearingDeg: 42, distKm: 2.6 },
  { label: 'South-West Arterial', bearingDeg: 222, distKm: 3.1 },
  { label: 'South-East Ring Rd', bearingDeg: 134, distKm: 3.8 },
  { label: 'North-West Flyover', bearingDeg: 312, distKm: 2.9 },
  { label: 'East Highway Link', bearingDeg: 85, distKm: 4.4 },
];

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function fetchJsonSafe(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('application/json')) {
      return { ok: false, status: res.status, data: null, nonJson: true };
    }
    const data = await res.json();
    return { ok: res.ok, status: res.status, data, nonJson: false };
  } catch (err) {
    return { ok: false, status: 0, data: null, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

function readLocalCapacity() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_CAPACITY_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeLocalCapacity(capMap) {
  try {
    localStorage.setItem(LOCAL_CAPACITY_KEY, JSON.stringify(capMap));
  } catch {
    // ignore storage quota errors
  }
}

function readLocalIncidents() {
  try {
    const rows = JSON.parse(localStorage.getItem(LOCAL_INCIDENTS_KEY) || '[]');
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function writeLocalIncidents(rows) {
  try {
    localStorage.setItem(LOCAL_INCIDENTS_KEY, JSON.stringify(rows.slice(0, 30)));
  } catch {
    // Strip heavy base64 images from older items if quota exceeded
    try {
      const compact = rows.slice(0, 12).map((r, idx) =>
        idx > 2 ? { ...r, imageUrl: null } : r
      );
      localStorage.setItem(LOCAL_INCIDENTS_KEY, JSON.stringify(compact));
    } catch {
      // ignore
    }
  }
}

// Browser-direct 20 km hospitals via CORS-enabled Nominatim + Photon
async function directFetchNearbyHospitals(lat, lng, radiusMeters = 20000) {
  const maxKm = radiusMeters / 1000;
  const latDelta = maxKm / 111.0;
  const lngDelta = maxKm / (111.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const minLat = (lat - latDelta).toFixed(5);
  const maxLat = (lat + latDelta).toFixed(5);
  const minLng = (lng - lngDelta).toFixed(5);
  const maxLng = (lng + lngDelta).toFixed(5);
  const viewbox = `${minLng},${maxLat},${maxLng},${minLat}`;

  const collected = [];
  const seen = new Set();
  const capMap = readLocalCapacity();

  const nomUrls = [
    `https://nominatim.openstreetmap.org/search?format=jsonv2&amenity=hospital&viewbox=${viewbox}&bounded=1&addressdetails=1&extratags=1&limit=35`,
    `https://nominatim.openstreetmap.org/search?format=jsonv2&q=hospital&viewbox=${viewbox}&bounded=1&addressdetails=1&extratags=1&limit=25`,
  ];

  for (const url of nomUrls) {
    const res = await fetchJsonSafe(url, {}, 7500);
    if (!res.ok || !Array.isArray(res.data)) continue;
    for (const r of res.data) {
      const isMedical =
        r.category === 'healthcare' ||
        ['hospital', 'clinic', 'doctors', 'nursing_home'].includes(r.type);
      if (!isMedical) continue;

      const hLat = Number(r.lat);
      const hLng = Number(r.lon);
      if (!Number.isFinite(hLat) || !Number.isFinite(hLng)) continue;
      const distanceKm = Number(haversineKm(lat, lng, hLat, hLng).toFixed(2));
      if (distanceKm > maxKm) continue;

      const name = r.name || r.display_name?.split(',')[0] || 'Hospital';
      const dedupeKey = `${name.toLowerCase()}_${hLat.toFixed(3)}_${hLng.toFixed(3)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const id = `nom-${r.osm_type || 'node'}-${r.osm_id || r.place_id}`;
      const extra = r.extratags || {};
      collected.push({
        id,
        name,
        lat: hLat,
        lng: hLng,
        distanceKm,
        amenity: r.type || 'hospital',
        emergency: extra.emergency === 'yes' || r.type === 'hospital',
        phone: extra.phone || extra['contact:phone'] || '108 / 112',
        operator: extra.operator || 'Public / Private',
        address: r.display_name || 'India (OpenStreetMap)',
        estimatedEtaMin: Math.max(2, Math.round((distanceKm / 34) * 60)),
        isFull: Boolean(capMap[id]?.isFull),
        capacityReason: capMap[id]?.reason || 'ER beds & ambulance ready',
      });
    }
    if (collected.length >= 12) break;
  }

  // Fallback to Photon if Nominatim returned empty
  if (collected.length === 0) {
    const pUrl = `https://photon.komoot.io/api/?q=hospital&lat=${lat}&lon=${lng}&limit=25&osm_tag=amenity:hospital`;
    const pRes = await fetchJsonSafe(pUrl, {}, 7500);
    if (pRes.ok && Array.isArray(pRes.data?.features)) {
      for (const f of pRes.data.features) {
        const [hLng, hLat] = f.geometry?.coordinates || [];
        if (!Number.isFinite(hLat) || !Number.isFinite(hLng)) continue;
        const distanceKm = Number(haversineKm(lat, lng, hLat, hLng).toFixed(2));
        if (distanceKm > maxKm) continue;
        const p = f.properties || {};
        const name = p.name || 'Hospital';
        const dedupeKey = `${name.toLowerCase()}_${hLat.toFixed(3)}_${hLng.toFixed(3)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        const id = `pho-${p.osm_type || 'N'}-${p.osm_id || hLat}`;
        collected.push({
          id,
          name,
          lat: hLat,
          lng: hLng,
          distanceKm,
          amenity: 'hospital',
          emergency: true,
          phone: '108 / 112',
          operator: 'Public / Private',
          address: [p.street, p.district, p.city || p.county, p.state].filter(Boolean).join(', ') || 'India',
          estimatedEtaMin: Math.max(2, Math.round((distanceKm / 34) * 60)),
          isFull: Boolean(capMap[id]?.isFull),
          capacityReason: capMap[id]?.reason || 'ER beds & ambulance ready',
        });
      }
    }
  }

  collected.sort((a, b) => a.distanceKm - b.distanceKm);
  return {
    hospitals: collected.slice(0, 25),
    count: Math.min(25, collected.length),
    radiusKm: maxKm,
    source: 'OpenStreetMap Direct (Browser)',
    capacity: capMap,
  };
}

export async function fetchNearbyHospitals(lat, lng, radius = 20000) {
  const api = await fetchJsonSafe(
    `/api/hospitals/nearby?lat=${lat}&lng=${lng}&radius=${radius}`,
    {},
    9000
  );
  if (api.ok && Array.isArray(api.data?.hospitals) && api.data.hospitals.length > 0) {
    return api.data;
  }
  return directFetchNearbyHospitals(lat, lng, radius);
}

export async function searchIndiaLocations(query) {
  const q = String(query || '').trim();
  if (!q) return { results: [] };

  const api = await fetchJsonSafe(`/api/geocode?q=${encodeURIComponent(q)}`, {}, 7000);
  if (api.ok && Array.isArray(api.data?.results)) {
    return api.data;
  }

  // Direct Nominatim India fallback
  const nom = await fetchJsonSafe(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&addressdetails=1&limit=7&q=${encodeURIComponent(q)}`,
    {},
    7000
  );
  if (nom.ok && Array.isArray(nom.data) && nom.data.length > 0) {
    return {
      results: nom.data.map((r) => ({
        placeId: r.place_id,
        displayName: r.display_name,
        lat: Number(r.lat),
        lng: Number(r.lon),
        type: r.type,
        state: r.address?.state || '',
        city: r.address?.city || r.address?.town || r.address?.state_district || '',
      })),
    };
  }

  // Direct Photon India fallback
  const pho = await fetchJsonSafe(
    `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=22.5&lon=79.0&limit=7`,
    {},
    7000
  );
  if (pho.ok && Array.isArray(pho.data?.features)) {
    return {
      results: pho.data.features
        .filter((f) => !f.properties?.countrycode || f.properties.countrycode === 'IN')
        .map((f) => {
          const p = f.properties || {};
          const [lng, lat] = f.geometry?.coordinates || [0, 0];
          const parts = [p.name, p.street, p.district, p.city || p.county, p.state, p.country]
            .filter((v, i, arr) => v && arr.indexOf(v) === i);
          return {
            placeId: p.osm_id || `${lat}_${lng}`,
            displayName: parts.join(', '),
            lat: Number(lat),
            lng: Number(lng),
            type: p.osm_value || 'place',
            state: p.state || '',
            city: p.city || p.county || '',
          };
        }),
    };
  }

  return { results: [] };
}

export async function reverseGeocodeLocation(lat, lng) {
  const api = await fetchJsonSafe(`/api/reverse-geocode?lat=${lat}&lng=${lng}`, {}, 6000);
  if (api.ok && api.data?.shortName) return api.data;

  const nom = await fetchJsonSafe(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
    {},
    5500
  );
  if (nom.ok && nom.data) {
    const addr = nom.data.address || {};
    const shortName = [
      addr.road || addr.pedestrian || addr.suburb || addr.neighbourhood,
      addr.suburb && addr.road ? addr.suburb : (addr.neighbourhood || addr.village),
      addr.city || addr.town || addr.state_district,
      addr.state,
    ]
      .filter((v, i, arr) => v && arr.indexOf(v) === i)
      .join(', ');
    return {
      displayName: nom.data.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      shortName: shortName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      road: addr.road || addr.suburb || '',
      state: addr.state || '',
    };
  }

  const pho = await fetchJsonSafe(
    `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`,
    {},
    5500
  );
  const p = pho.data?.features?.[0]?.properties;
  if (p) {
    const shortName = [p.street || p.name, p.district, p.city || p.county, p.state]
      .filter((v, i, arr) => v && arr.indexOf(v) === i)
      .join(', ');
    const full = [p.name, p.street, p.district, p.city || p.county, p.state, p.postcode, p.country]
      .filter((v, i, arr) => v && arr.indexOf(v) === i)
      .join(', ');
    return {
      displayName: full || shortName || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
      shortName: shortName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      road: p.street || p.name || '',
      state: p.state || '',
    };
  }

  return {
    displayName: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    shortName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    road: '',
    state: '',
  };
}

export async function getNextCityAccidentSpot(baseLat, baseLng, step = 0) {
  const api = await fetchJsonSafe(
    `/api/next-accident-spot?lat=${baseLat}&lng=${baseLng}&step=${step}`,
    {},
    6500
  );
  if (api.ok && api.data?.lat) return api.data;

  const sector = CITY_SECTORS[Math.abs(Number(step)) % CITY_SECTORS.length];
  let targetLat = Number(baseLat);
  let targetLng = Number(baseLng);

  if (sector.distKm > 0) {
    const rad = (sector.bearingDeg * Math.PI) / 180;
    const dLat = (sector.distKm * Math.cos(rad)) / 111.0;
    const dLng =
      (sector.distKm * Math.sin(rad)) /
      (111.0 * Math.max(0.25, Math.cos((baseLat * Math.PI) / 180)));
    targetLat = Number((baseLat + dLat).toFixed(6));
    targetLng = Number((baseLng + dLng).toFixed(6));
  }

  let roadName = '';
  const nearest = await fetchJsonSafe(
    `https://router.project-osrm.org/nearest/v1/driving/${targetLng},${targetLat}?number=1`,
    {},
    5000
  );
  const wp = nearest.data?.waypoints?.[0];
  if (wp?.location?.length === 2) {
    targetLng = Number(wp.location[0].toFixed(6));
    targetLat = Number(wp.location[1].toFixed(6));
    roadName = wp.name || '';
  }

  const geo = await reverseGeocodeLocation(targetLat, targetLng);
  return {
    lat: targetLat,
    lng: targetLng,
    sectorLabel: sector.label,
    roadName: roadName || geo.road || sector.label,
    shortName: geo.shortName,
    fullAddress: geo.displayName,
    state: geo.state,
  };
}

async function directDrivingRoute(fromLat, fromLng, toLat, toLng) {
  const res = await fetchJsonSafe(
    `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`,
    {},
    8000
  );
  if (res.ok && res.data?.code === 'Ok' && res.data.routes?.length) {
    const route = res.data.routes[0];
    return {
      coordinates: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      distanceKm: Number((route.distance / 1000).toFixed(2)),
      durationMin: Math.max(1, Math.round(route.duration / 60)),
      source: 'OSRM India Road Network',
    };
  }
  const dist = Number(haversineKm(fromLat, fromLng, toLat, toLng).toFixed(2));
  const coordinates = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    coordinates.push([fromLat + (toLat - fromLat) * t, fromLng + (toLng - fromLng) * t]);
  }
  return {
    coordinates,
    distanceKm: dist,
    durationMin: Math.max(2, Math.round((dist / 35) * 60)),
    source: 'Haversine Route',
  };
}

export async function listAllIncidents() {
  const api = await fetchJsonSafe('/api/incidents', {}, 5000);
  if (api.ok && Array.isArray(api.data?.incidents)) {
    return api.data.incidents;
  }
  return readLocalIncidents();
}

export async function createAccidentIncident(payload) {
  const api = await fetchJsonSafe(
    '/api/incidents',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    7000
  );
  if (api.ok && api.data?.incident) {
    const existing = readLocalIncidents();
    writeLocalIncidents([api.data.incident, ...existing.filter((p) => p.id !== api.data.incident.id)]);
    return api.data.incident;
  }

  // Local/static fallback incident creation
  const capMap = readLocalCapacity();
  const id = `INC-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const now = new Date().toISOString();
  const incident = {
    id,
    createdAt: now,
    updatedAt: now,
    location: {
      lat: Number(payload.lat),
      lng: Number(payload.lng),
      address: payload.address || `${Number(payload.lat).toFixed(4)}, ${Number(payload.lng).toFixed(4)}`,
      fullAddress: payload.fullAddress || payload.address || '',
      roadName: payload.roadName || '',
      sectorLabel: payload.sectorLabel || '',
      state: payload.state || '',
    },
    camera: {
      id: payload.cameraId || 'CAM-IN-01',
      mode: payload.cameraMode || 'simulation',
    },
    detection: {
      severity: payload.severity || 'HIGH',
      confidence: Number(payload.confidence || 0.95),
      vehiclesInvolved: Number(payload.vehiclesInvolved || 2),
      summary: payload.summary || 'Autonomous AI camera detected road collision.',
    },
    imageUrl: payload.imageDataUrl || null,
    notifiedHospitals: (payload.hospitals || []).map((h) => ({
      ...h,
      isFull: Boolean(capMap[h.id]?.isFull ?? h.isFull),
      requestStatus: Boolean(capMap[h.id]?.isFull ?? h.isFull) ? 'FULL_CAPACITY' : 'ALERT_SENT',
    })),
    dispatch: null,
    status: 'ALERT_SENT',
    timeline: [
      {
        time: now,
        event: `AI Camera detected accident. Sent alert + snapshot to ${(payload.hospitals || []).length} hospitals within 20 km.`,
      },
    ],
  };

  const rows = [incident, ...readLocalIncidents()];
  writeLocalIncidents(rows);
  return incident;
}

export async function dispatchIncidentAmbulance(incidentId, hospitalId, fallbackIncidentObj = null) {
  const api = await fetchJsonSafe(
    `/api/incidents/${incidentId}/dispatch`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hospitalId }),
    },
    8000
  );
  if (api.ok && api.data?.incident) {
    if (api.data.capacity) writeLocalCapacity(api.data.capacity);
    return api.data;
  }

  // Browser-direct fallback (handles static deploy & serverless cold starts)
  const rows = readLocalIncidents();
  const inc = rows.find((i) => i.id === incidentId) || fallbackIncidentObj;
  if (!inc) return null;

  const capMap = readLocalCapacity();
  const list = inc.notifiedHospitals || [];
  const skippedFull = [];
  let chosen = null;

  if (hospitalId) {
    const pref = list.find((h) => h.id === hospitalId);
    if (pref && !capMap[pref.id]?.isFull && !pref.isFull) {
      chosen = pref;
    } else if (pref) {
      skippedFull.push(pref);
    }
  }
  if (!chosen) {
    for (const h of list) {
      if (capMap[h.id]?.isFull || h.isFull) {
        if (!skippedFull.some((s) => s.id === h.id)) skippedFull.push(h);
        continue;
      }
      chosen = h;
      break;
    }
  }
  if (!chosen) chosen = list[0];
  if (!chosen) return null;

  const route = await directDrivingRoute(
    chosen.lat,
    chosen.lng,
    inc.location.lat,
    inc.location.lng
  );
  const now = new Date().toISOString();

  capMap[chosen.id] = {
    isFull: true,
    reason: `Unit dispatched to ${inc.id}`,
    updatedAt: now,
  };
  writeLocalCapacity(capMap);

  const updated = {
    ...inc,
    status: 'DISPATCHED',
    updatedAt: now,
    notifiedHospitals: list.map((h) =>
      h.id === chosen.id
        ? { ...h, isFull: true, requestStatus: 'ACCEPTED_DISPATCHED' }
        : capMap[h.id]?.isFull
        ? { ...h, isFull: true, requestStatus: 'FULL_CAPACITY' }
        : { ...h, isFull: false, requestStatus: 'STANDBY' }
    ),
    dispatch: {
      hospitalId: chosen.id,
      hospitalName: chosen.name,
      hospitalLat: chosen.lat,
      hospitalLng: chosen.lng,
      hospitalPhone: chosen.phone || '108',
      distanceKm: route.distanceKm,
      etaMin: route.durationMin,
      routeSource: route.source,
      routeCoordinates: route.coordinates,
      ambulanceUnit: `AMB-108-${Math.floor(100 + Math.random() * 900)}`,
      skippedFullHospitals: skippedFull.map((s) => s.name),
      dispatchedAt: now,
    },
    timeline: [
      ...(inc.timeline || []),
      ...(skippedFull.length
        ? [{ time: now, event: `${skippedFull.map((s) => s.name).join(', ')} full — allocated ${chosen.name}.` }]
        : []),
      { time: now, event: `${chosen.name} dispatched ambulance (${route.distanceKm} km, ETA ~${route.durationMin} min).` },
    ],
  };

  writeLocalIncidents(rows.map((r) => (r.id === updated.id ? updated : r)));
  return { incident: updated, capacity: capMap };
}

export async function updateIncidentState(incidentId, status, note) {
  const api = await fetchJsonSafe(
    `/api/incidents/${incidentId}/status`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note }),
    },
    5000
  );
  if (api.ok && api.data?.incident) {
    if (api.data.capacity) writeLocalCapacity(api.data.capacity);
    return api.data;
  }

  const rows = readLocalIncidents();
  const capMap = readLocalCapacity();
  const now = new Date().toISOString();
  let updated = null;

  const nextRows = rows.map((r) => {
    if (r.id !== incidentId) return r;
    if (status === 'RESOLVED' && r.dispatch?.hospitalId) {
      capMap[r.dispatch.hospitalId] = { isFull: false, reason: 'ER beds & ambulance ready', updatedAt: now };
    }
    updated = {
      ...r,
      status,
      updatedAt: now,
      timeline: note ? [...(r.timeline || []), { time: now, event: note }] : r.timeline,
    };
    return updated;
  });

  writeLocalCapacity(capMap);
  writeLocalIncidents(nextRows);
  return updated ? { incident: updated, capacity: capMap } : null;
}

export async function toggleHospitalFull(hospitalId, isFull, reason) {
  const api = await fetchJsonSafe(
    `/api/hospitals/${hospitalId}/capacity`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isFull, reason }),
    },
    5000
  );
  if (api.ok && api.data?.capacity) {
    writeLocalCapacity(api.data.capacity);
    return api.data;
  }

  const capMap = readLocalCapacity();
  capMap[hospitalId] = {
    isFull: Boolean(isFull),
    reason: reason || (isFull ? 'Trauma bay full' : 'ER beds ready'),
    updatedAt: new Date().toISOString(),
  };
  writeLocalCapacity(capMap);
  return { hospitalId, state: capMap[hospitalId], capacity: capMap };
}

export async function clearAllIncidents() {
  await fetchJsonSafe('/api/incidents', { method: 'DELETE' }, 4000);
  writeLocalIncidents([]);
  writeLocalCapacity({});
}
