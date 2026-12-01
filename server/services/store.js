import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS ? '/tmp/drishti-data' : path.resolve(__dirname, '../data');
const UPLOADS_DIR = IS_SERVERLESS ? '/tmp/drishti-uploads' : path.resolve(__dirname, '../uploads');
const INCIDENTS_FILE = path.join(DATA_DIR, 'incidents.json');

try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch {
  // Ignore if running in strictly read-only environment
}

function loadIncidents() {
  try {
    if (!fs.existsSync(INCIDENTS_FILE)) return [];
    const raw = fs.readFileSync(INCIDENTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

let incidents = loadIncidents();
const hospitalCapacityMap = new Map();

export function getHospitalCapacitySnapshot() {
  const out = {};
  for (const [id, val] of hospitalCapacityMap.entries()) {
    out[id] = val;
  }
  return out;
}

export function isHospitalFull(hospitalId) {
  return Boolean(hospitalCapacityMap.get(hospitalId)?.isFull);
}

export function setHospitalFull(hospitalId, isFull, reason = '', manual = false) {
  const prev = hospitalCapacityMap.get(hospitalId) || {
    isFull: false,
    reason: '',
    activeIncidentId: null,
    totalDispatches: 0,
    manualLock: false,
  };
  const next = {
    ...prev,
    isFull: Boolean(isFull),
    reason: isFull
      ? reason || 'Trauma bay & ambulance units full'
      : 'ER beds & ambulance ready',
    manualLock: manual ? Boolean(isFull) : false,
    updatedAt: new Date().toISOString(),
  };
  if (!isFull) next.activeIncidentId = null;
  hospitalCapacityMap.set(hospitalId, next);
  return next;
}

export function allocateAvailableHospital(notifiedHospitals = [], preferredHospitalId = null) {
  if (!notifiedHospitals.length) return { hospital: null, skippedFull: [] };

  const skippedFull = [];

  if (preferredHospitalId) {
    const preferred = notifiedHospitals.find((h) => h.id === preferredHospitalId);
    if (preferred && !isHospitalFull(preferred.id)) {
      return { hospital: preferred, skippedFull };
    }
    if (preferred && isHospitalFull(preferred.id)) {
      skippedFull.push(preferred);
    }
  }

  for (const h of notifiedHospitals) {
    if (isHospitalFull(h.id)) {
      if (!skippedFull.some((s) => s.id === h.id)) skippedFull.push(h);
      continue;
    }
    return { hospital: h, skippedFull };
  }

  // Fallback if every single 20km hospital was full: pick least-recently-dispatched
  const sortedByUsage = [...notifiedHospitals].sort((a, b) => {
    const ua = hospitalCapacityMap.get(a.id)?.totalDispatches || 0;
    const ub = hospitalCapacityMap.get(b.id)?.totalDispatches || 0;
    return ua - ub;
  });
  return { hospital: sortedByUsage[0], skippedFull };
}

function persistIncidents() {
  try {
    fs.writeFileSync(INCIDENTS_FILE, JSON.stringify(incidents.slice(0, 100), null, 2));
  } catch (err) {
    console.error('Failed to persist incidents:', err.message);
  }
}

export function saveSnapshotDataUrl(dataUrl, incidentId) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  if (IS_SERVERLESS) {
    // Keep data URL directly on serverless platforms so snapshots render across cold starts
    return dataUrl;
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const filename = `${incidentId}.${ext}`;
  const filePath = path.join(UPLOADS_DIR, filename);
  try {
    fs.writeFileSync(filePath, Buffer.from(match[2], 'base64'));
    return `/uploads/${filename}`;
  } catch {
    return dataUrl;
  }
}

export function listIncidents() {
  return incidents;
}

export function getIncidentById(id) {
  return incidents.find((inc) => inc.id === id) || null;
}

export function createIncident(payload) {
  const id = `INC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const imageUrl = saveSnapshotDataUrl(payload.imageDataUrl, id);

  const incident = {
    id,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    location: {
      lat: Number(payload.lat),
      lng: Number(payload.lng),
      address: payload.address || `${Number(payload.lat).toFixed(4)}, ${Number(payload.lng).toFixed(4)}`,
      fullAddress:
        payload.fullAddress ||
        payload.address ||
        `${Number(payload.lat).toFixed(5)}, ${Number(payload.lng).toFixed(5)}`,
      roadName: payload.roadName || '',
      sectorLabel: payload.sectorLabel || '',
      state: payload.state || '',
    },
    camera: {
      id: payload.cameraId || 'CAM-IN-01',
      mode: payload.cameraMode || 'simulation',
      label: payload.cameraLabel || 'AI Traffic Junction Camera',
    },
    detection: {
      severity: payload.severity || 'HIGH',
      confidence: Number(payload.confidence || 0.92),
      vehiclesInvolved: Number(payload.vehiclesInvolved || 2),
      summary:
        payload.summary ||
        'Collision / sudden vehicle deceleration anomaly detected on traffic camera feed.',
      aiAnalysis: payload.aiAnalysis || null,
    },
    imageUrl,
    notifiedHospitals: (payload.hospitals || []).map((h) => ({
      ...h,
      isFull: isHospitalFull(h.id),
      requestStatus: isHospitalFull(h.id) ? 'FULL_CAPACITY' : 'ALERT_SENT',
      notifiedAt: new Date().toISOString(),
    })),
    dispatch: null,
    status: 'ALERT_SENT', // ALERT_SENT -> DISPATCHED -> EN_ROUTE -> ARRIVED -> RESOLVED
    timeline: [
      {
        time: new Date().toISOString(),
        event: `AI Camera detected accident (${payload.severity || 'HIGH'} severity). Dispatched alert + snapshot to ${(payload.hospitals || []).length} hospitals within 20 km.`,
      },
    ],
  };

  incidents.unshift(incident);
  persistIncidents();
  return incident;
}

export function dispatchAmbulance(incidentId, hospital, route, skippedFull = []) {
  const inc = getIncidentById(incidentId);
  if (!inc) return null;

  const now = new Date().toISOString();
  inc.status = 'DISPATCHED';
  inc.updatedAt = now;

  // Mark dispatched hospital as busy/full for subsequent incidents so load balances across 20km hospitals
  const prevCap = hospitalCapacityMap.get(hospital.id) || { totalDispatches: 0 };
  hospitalCapacityMap.set(hospital.id, {
    isFull: true,
    reason: `Unit dispatched to ${inc.id}`,
    activeIncidentId: inc.id,
    totalDispatches: (prevCap.totalDispatches || 0) + 1,
    manualLock: false,
    updatedAt: now,
  });

  inc.notifiedHospitals = inc.notifiedHospitals.map((h) => {
    if (h.id === hospital.id) {
      return { ...h, isFull: true, requestStatus: 'ACCEPTED_DISPATCHED' };
    }
    if (isHospitalFull(h.id)) {
      return { ...h, isFull: true, requestStatus: 'FULL_CAPACITY' };
    }
    return { ...h, isFull: false, requestStatus: 'STANDBY' };
  });

  inc.dispatch = {
    hospitalId: hospital.id,
    hospitalName: hospital.name,
    hospitalLat: hospital.lat,
    hospitalLng: hospital.lng,
    hospitalPhone: hospital.phone || '108',
    distanceKm: route?.distanceKm ?? hospital.distanceKm,
    etaMin: route?.durationMin ?? hospital.estimatedEtaMin ?? 6,
    routeSource: route?.source || 'OSRM',
    routeCoordinates: route?.coordinates || [],
    ambulanceUnit: `AMB-108-${Math.floor(100 + Math.random() * 900)}`,
    skippedFullHospitals: skippedFull.map((s) => s.name),
    dispatchedAt: now,
  };

  if (skippedFull.length > 0) {
    inc.timeline.push({
      time: now,
      event: `${skippedFull.map((s) => s.name).join(', ')} at full capacity — automatically allocated to ${hospital.name} (${inc.dispatch.distanceKm} km).`,
    });
  }
  inc.timeline.push({
    time: now,
    event: `${hospital.name} accepted request and dispatched ${inc.dispatch.ambulanceUnit} (${inc.dispatch.distanceKm} km, ETA ~${inc.dispatch.etaMin} min).`,
  });

  persistIncidents();
  return inc;
}

export function updateIncidentStatus(incidentId, nextStatus, note) {
  const inc = getIncidentById(incidentId);
  if (!inc) return null;
  const now = new Date().toISOString();
  inc.status = nextStatus;
  inc.updatedAt = now;
  if (nextStatus === 'RESOLVED' && inc.dispatch?.hospitalId) {
    const cap = hospitalCapacityMap.get(inc.dispatch.hospitalId);
    if (cap && !cap.manualLock) {
      setHospitalFull(inc.dispatch.hospitalId, false);
    }
  }
  if (note) {
    inc.timeline.push({ time: now, event: note });
  }
  persistIncidents();
  return inc;
}

export function clearIncidents() {
  incidents = [];
  hospitalCapacityMap.clear();
  persistIncidents();
}
