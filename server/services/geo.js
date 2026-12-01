const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const USER_AGENT = 'DrishtiTrafficAI/1.0 (India Smart Traffic & Emergency Dispatch)';
const hospitalCache = new Map();
const reverseCache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function queryOverpass(qlQuery) {
  let lastErr = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': USER_AGENT,
          },
          body: `data=${encodeURIComponent(qlQuery)}`,
        },
        7000
      );
      if (!res.ok) {
        lastErr = new Error(`Overpass HTTP ${res.status} from ${endpoint}`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All Overpass API endpoints failed');
}

async function queryNominatimHospitals(lat, lng, radiusMeters) {
  const maxKm = radiusMeters / 1000;
  const latDelta = maxKm / 111.0;
  const lngDelta = maxKm / (111.0 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const minLat = (lat - latDelta).toFixed(5);
  const maxLat = (lat + latDelta).toFixed(5);
  const minLng = (lng - lngDelta).toFixed(5);
  const maxLng = (lng + lngDelta).toFixed(5);
  const viewbox = `${minLng},${maxLat},${maxLng},${minLat}`;

  const urls = [
    `https://nominatim.openstreetmap.org/search?format=jsonv2&amenity=hospital&viewbox=${viewbox}&bounded=1&addressdetails=1&extratags=1&limit=35`,
    `https://nominatim.openstreetmap.org/search?format=jsonv2&q=hospital&viewbox=${viewbox}&bounded=1&addressdetails=1&extratags=1&limit=25`,
  ];

  const collected = [];
  const seen = new Set();

  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 7000);
      if (!res.ok) continue;
      const rows = await res.json();
      for (const r of rows || []) {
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

        const extra = r.extratags || {};
        collected.push({
          id: `nom-${r.osm_type || 'node'}-${r.osm_id || r.place_id}`,
          name,
          lat: hLat,
          lng: hLng,
          distanceKm,
          amenity: r.type || 'hospital',
          emergency: extra.emergency === 'yes' || r.type === 'hospital',
          phone: extra.phone || extra['contact:phone'] || '108 / 112',
          operator: extra.operator || 'Public / Private',
          beds: extra.beds ? Number(extra.beds) : null,
          address: r.display_name || 'India (OpenStreetMap)',
          estimatedEtaMin: Math.max(2, Math.round((distanceKm / 34) * 60)),
        });
      }
      if (collected.length >= 12) break;
    } catch {
      // Try next query
    }
  }

  collected.sort((a, b) => a.distanceKm - b.distanceKm);
  return collected.slice(0, 25);
}

function formatOsmAddress(tags = {}) {
  const parts = [
    tags['addr:housename'],
    tags['addr:street'],
    tags['addr:suburb'] || tags['addr:neighbourhood'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:district'],
    tags['addr:state'],
  ].filter(Boolean);
  return parts.join(', ') || tags['addr:full'] || 'India (OpenStreetMap)';
}

function normalizeOverpassElements(elements, originLat, originLng, maxKm) {
  const seen = new Set();
  const hospitals = [];

  for (const el of elements || []) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;

    const tags = el.tags || {};
    const name = tags.name || tags['name:en'] || tags.operator || 'Medical Facility';
    const dedupeKey = `${name.toLowerCase()}_${lat.toFixed(3)}_${lng.toFixed(3)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    const distanceKm = Number(haversineKm(originLat, originLng, lat, lng).toFixed(2));
    if (distanceKm > maxKm) continue;

    hospitals.push({
      id: `osm-${el.type}-${el.id}`,
      name,
      lat,
      lng,
      distanceKm,
      amenity: tags.amenity || tags.healthcare || 'hospital',
      emergency: tags.emergency === 'yes' || tags.amenity === 'hospital',
      phone: tags.phone || tags['contact:phone'] || tags['phone:IN'] || '108 / 112',
      operator: tags.operator || tags['operator:type'] || 'Public / Private',
      beds: tags.beds ? Number(tags.beds) : null,
      address: formatOsmAddress(tags),
      estimatedEtaMin: Math.max(2, Math.round((distanceKm / 34) * 60)),
    });
  }

  hospitals.sort((a, b) => a.distanceKm - b.distanceKm);
  return hospitals.slice(0, 25);
}

export async function fetchNearbyHospitals(lat, lng, radiusMeters = 20000) {
  const maxKm = radiusMeters / 1000;
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)},${radiusMeters}`;
  const cached = hospitalCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  const fastOverpassNodes = `
    [out:json][timeout:6];
    node["amenity"="hospital"](around:${radiusMeters},${lat},${lng});
    out 30;
  `;

  const [nomRes, ovpRes] = await Promise.allSettled([
    queryNominatimHospitals(lat, lng, radiusMeters),
    queryOverpass(fastOverpassNodes),
  ]);

  const combined = [];
  const seen = new Set();

  const addHospital = (h) => {
    const key = `${h.name.toLowerCase()}_${h.lat.toFixed(3)}_${h.lng.toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    combined.push(h);
  };

  if (nomRes.status === 'fulfilled') {
    nomRes.value.forEach(addHospital);
  }
  if (ovpRes.status === 'fulfilled') {
    normalizeOverpassElements(ovpRes.value?.elements, lat, lng, maxKm).forEach(addHospital);
  }

  combined.sort((a, b) => a.distanceKm - b.distanceKm);
  const hospitals = combined.slice(0, 25);

  if (hospitals.length === 0 && nomRes.status === 'rejected' && ovpRes.status === 'rejected') {
    throw new Error('Unable to reach OpenStreetMap Nominatim or Overpass servers');
  }

  const payload = {
    hospitals,
    count: hospitals.length,
    radiusKm: maxKm,
    queryScope: 'hospitals',
    source: 'OpenStreetMap (Nominatim + Overpass)',
    fetchedAt: new Date().toISOString(),
  };

  hospitalCache.set(cacheKey, { ts: Date.now(), data: payload });
  return payload;
}

export async function fetchDrivingRoute(fromLat, fromLng, toLat, toLng) {
  const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&steps=true`;
  try {
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 10000);
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = await res.json();
    if (data.code !== 'Ok' || !data.routes?.length) {
      throw new Error(data.message || 'No driving route returned');
    }
    const route = data.routes[0];
    const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
    const steps = (route.legs?.[0]?.steps || [])
      .slice(0, 12)
      .map((s) => ({
        name: s.name || 'Unnamed Road',
        instruction: s.maneuver?.type ? `${s.maneuver.type} ${s.maneuver.modifier || ''}`.trim() : 'Continue',
        distanceM: Math.round(s.distance || 0),
      }));

    return {
      coordinates,
      distanceKm: Number((route.distance / 1000).toFixed(2)),
      durationMin: Math.max(1, Math.round(route.duration / 60)),
      source: 'OSRM India Road Network',
      steps,
    };
  } catch (err) {
    const dist = Number(haversineKm(fromLat, fromLng, toLat, toLng).toFixed(2));
    const stepsCount = 24;
    const coordinates = [];
    for (let i = 0; i <= stepsCount; i++) {
      const t = i / stepsCount;
      coordinates.push([
        fromLat + (toLat - fromLat) * t,
        fromLng + (toLng - fromLng) * t,
      ]);
    }
    return {
      coordinates,
      distanceKm: dist,
      durationMin: Math.max(2, Math.round((dist / 35) * 60)),
      source: 'Haversine Fallback Route',
      warning: err.message,
      steps: [],
    };
  }
}

export async function geocodeIndia(query) {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=in&addressdetails=1&limit=7&q=${encodeURIComponent(query)}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 7000);
    if (res.ok) {
      const rows = await res.json();
      if (rows?.length) {
        return rows.map((r) => ({
          placeId: r.place_id,
          displayName: r.display_name,
          lat: Number(r.lat),
          lng: Number(r.lon),
          type: r.type,
          state: r.address?.state || '',
          city: r.address?.city || r.address?.town || r.address?.state_district || '',
        }));
      }
    }
  } catch {
    // Fallback to Photon
  }

  const pUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&lat=22.5&lon=79.0&limit=7`;
  const pRes = await fetchWithTimeout(pUrl, {}, 7000);
  if (!pRes.ok) throw new Error(`Geocoding HTTP ${pRes.status}`);
  const geo = await pRes.json();
  return (geo.features || [])
    .filter((f) => !f.properties?.countrycode || f.properties.countrycode === 'IN')
    .map((f) => {
      const p = f.properties || {};
      const [lng, lat] = f.geometry?.coordinates || [0, 0];
      const parts = [p.name, p.street, p.district, p.city || p.county, p.state, p.postcode, p.country]
        .filter((v, i, arr) => v && arr.indexOf(v) === i);
      return {
        placeId: p.osm_id || `${lat}_${lng}`,
        displayName: parts.join(', '),
        lat: Number(lat),
        lng: Number(lng),
        type: p.osm_value || p.type || 'place',
        state: p.state || '',
        city: p.city || p.county || '',
      };
    });
}

export async function reverseGeocode(lat, lng) {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = reverseCache.get(key);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.data;

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': USER_AGENT } }, 5500);
    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const shortName = [
        addr.road || addr.pedestrian || addr.suburb || addr.neighbourhood,
        addr.suburb && addr.road ? addr.suburb : (addr.neighbourhood || addr.village),
        addr.city || addr.town || addr.state_district,
        addr.state,
      ]
        .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
        .join(', ');

      const result = {
        displayName: data.display_name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        shortName: shortName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
        road: addr.road || addr.suburb || '',
        postcode: addr.postcode || '',
        countryCode: (addr.country_code || '').toUpperCase(),
        state: addr.state || '',
      };
      reverseCache.set(key, { ts: Date.now(), data: result });
      return result;
    }
  } catch {
    // Fallback to Photon reverse
  }

  try {
    const pRes = await fetchWithTimeout(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`, {}, 5500);
    if (pRes.ok) {
      const pData = await pRes.json();
      const p = pData.features?.[0]?.properties;
      if (p) {
        const shortName = [p.street || p.name, p.district, p.city || p.county, p.state]
          .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
          .join(', ');
        const displayName = [p.name, p.street, p.district, p.city || p.county, p.state, p.postcode, p.country]
          .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
          .join(', ');
        const result = {
          displayName: displayName || shortName || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          shortName: shortName || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          road: p.street || p.name || '',
          postcode: p.postcode || '',
          countryCode: (p.countrycode || 'IN').toUpperCase(),
          state: p.state || '',
        };
        reverseCache.set(key, { ts: Date.now(), data: result });
        return result;
      }
    }
  } catch {
    // Keep coordinate fallback
  }

  return {
    displayName: `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    shortName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    road: '',
    postcode: '',
    countryCode: 'IN',
    state: '',
  };
}

const CITY_SECTORS = [
  { label: 'Central Junction', bearingDeg: 0, distKm: 0 },
  { label: 'North-East Corridor', bearingDeg: 42, distKm: 2.6 },
  { label: 'South-West Arterial', bearingDeg: 222, distKm: 3.1 },
  { label: 'South-East Ring Rd', bearingDeg: 134, distKm: 3.8 },
  { label: 'North-West Flyover', bearingDeg: 312, distKm: 2.9 },
  { label: 'East Highway Link', bearingDeg: 85, distKm: 4.4 },
];

export async function findCityAccidentSpot(baseLat, baseLng, step = 0) {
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
  try {
    const nearestUrl = `https://router.project-osrm.org/nearest/v1/driving/${targetLng},${targetLat}?number=1`;
    const res = await fetchWithTimeout(nearestUrl, { headers: { 'User-Agent': USER_AGENT } }, 5000);
    if (res.ok) {
      const data = await res.json();
      const wp = data.waypoints?.[0];
      if (wp?.location?.length === 2) {
        targetLng = Number(wp.location[0].toFixed(6));
        targetLat = Number(wp.location[1].toFixed(6));
        roadName = wp.name || '';
      }
    }
  } catch {
    // Keep offset coordinate
  }

  const geo = await reverseGeocode(targetLat, targetLng);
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
