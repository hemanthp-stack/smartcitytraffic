import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchNearbyHospitals,
  fetchDrivingRoute,
  geocodeIndia,
  reverseGeocode,
  findCityAccidentSpot,
} from './services/geo.js';
import {
  listIncidents,
  getIncidentById,
  createIncident,
  dispatchAmbulance,
  updateIncidentStatus,
  clearIncidents,
  getHospitalCapacitySnapshot,
  setHospitalFull,
  allocateAvailableHospital,
} from './services/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const app = express();

app.use(cors());
app.use(express.json({ limit: '20mb' }));
app.use('/uploads', express.static(path.resolve(__dirname, 'uploads')));

const sseClients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);
  req.on('close', () => sseClients.delete(res));
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'DrishtiTraffic AI Backend',
    region: 'India (All States & UTs)',
    providers: {
      mapTiles: { name: 'OpenStreetMap / CartoDB', keyRequired: false, status: 'active' },
      hospitals20km: { name: 'Overpass API (OSM)', keyRequired: false, status: 'active' },
      routing: { name: 'OSRM Driving Engine', keyRequired: false, status: 'active' },
      geocoding: { name: 'Nominatim India', keyRequired: false, status: 'active' },
      localAI: { name: 'TensorFlow.js COCO-SSD + Motion CV', keyRequired: false, status: 'active' },
      geminiVision: {
        name: 'Gemini 2.5 Flash Vision (Optional)',
        keyRequired: true,
        configuredOnServer: Boolean(process.env.GEMINI_API_KEY),
      },
    },
  });
});

app.get('/api/hospitals/nearby', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radius = Math.min(50000, Math.max(1000, Number(req.query.radius || 20000)));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }

  try {
    const data = await fetchNearbyHospitals(lat, lng, radius);
    const capMap = getHospitalCapacitySnapshot();
    const enriched = (data.hospitals || []).map((h) => ({
      ...h,
      isFull: Boolean(capMap[h.id]?.isFull),
      capacityReason: capMap[h.id]?.reason || 'ER beds & ambulance ready',
    }));
    res.json({ ...data, hospitals: enriched, capacity: capMap });
  } catch (err) {
    res.status(502).json({
      error: `Failed to fetch hospitals from OpenStreetMap Overpass: ${err.message}`,
    });
  }
});

app.get('/api/hospitals/status', (_req, res) => {
  res.json({ capacity: getHospitalCapacitySnapshot() });
});

app.post('/api/hospitals/:id/capacity', (req, res) => {
  const { isFull, reason } = req.body || {};
  const next = setHospitalFull(req.params.id, Boolean(isFull), reason, true);
  broadcast('hospitals:capacity', { hospitalId: req.params.id, state: next, capacity: getHospitalCapacitySnapshot() });
  res.json({ hospitalId: req.params.id, state: next, capacity: getHospitalCapacitySnapshot() });
});

app.get('/api/next-accident-spot', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const step = Number(req.query.step || 0);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid lat and lng are required.' });
  }
  const spot = await findCityAccidentSpot(lat, lng, step);
  res.json(spot);
});

app.get('/api/route', async (req, res) => {
  const fromLat = Number(req.query.fromLat);
  const fromLng = Number(req.query.fromLng);
  const toLat = Number(req.query.toLat);
  const toLng = Number(req.query.toLng);

  if (![fromLat, fromLng, toLat, toLng].every(Number.isFinite)) {
    return res.status(400).json({ error: 'Valid fromLat, fromLng, toLat, toLng are required.' });
  }

  const route = await fetchDrivingRoute(fromLat, fromLng, toLat, toLng);
  res.json(route);
});

app.get('/api/geocode', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.json({ results: [] });
  try {
    const results = await geocodeIndia(q);
    res.json({ results });
  } catch (err) {
    res.status(502).json({ error: `Geocoding error: ${err.message}` });
  }
});

app.get('/api/reverse-geocode', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return res.status(400).json({ error: 'Valid lat and lng are required.' });
  }
  const result = await reverseGeocode(lat, lng);
  res.json(result);
});

app.get('/api/incidents', (_req, res) => {
  res.json({ incidents: listIncidents() });
});

app.post('/api/incidents', async (req, res) => {
  const { lat, lng, hospitals } = req.body || {};
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return res.status(400).json({ error: 'Valid accident lat and lng are required.' });
  }

  let nearbyHospitals = Array.isArray(hospitals) ? hospitals : [];
  if (nearbyHospitals.length === 0) {
    try {
      const result = await fetchNearbyHospitals(Number(lat), Number(lng), 20000);
      nearbyHospitals = result.hospitals;
    } catch {
      nearbyHospitals = [];
    }
  }

  const incident = createIncident({
    ...req.body,
    hospitals: nearbyHospitals,
  });

  broadcast('incident:created', incident);
  res.status(201).json({ incident });
});

app.post('/api/incidents/:id/dispatch', async (req, res) => {
  const inc = getIncidentById(req.params.id);
  if (!inc) return res.status(404).json({ error: 'Incident not found' });

  const requestedHospitalId = req.body?.hospitalId || null;
  const { hospital, skippedFull } = allocateAvailableHospital(
    inc.notifiedHospitals,
    requestedHospitalId
  );

  if (!hospital) {
    return res.status(400).json({ error: 'No nearby hospital available within 20 km to dispatch.' });
  }

  const route = await fetchDrivingRoute(
    hospital.lat,
    hospital.lng,
    inc.location.lat,
    inc.location.lng
  );

  const updated = dispatchAmbulance(inc.id, hospital, route, skippedFull);
  broadcast('incident:dispatched', updated);
  broadcast('hospitals:capacity', { capacity: getHospitalCapacitySnapshot() });
  res.json({ incident: updated, capacity: getHospitalCapacitySnapshot() });
});

app.patch('/api/incidents/:id/status', (req, res) => {
  const { status, note } = req.body || {};
  const allowed = ['ALERT_SENT', 'DISPATCHED', 'EN_ROUTE', 'ARRIVED', 'RESOLVED'];
  if (!allowed.includes(status)) {
    return res.status(400).json({ error: `Status must be one of: ${allowed.join(', ')}` });
  }
  const updated = updateIncidentStatus(req.params.id, status, note);
  if (!updated) return res.status(404).json({ error: 'Incident not found' });
  broadcast('incident:updated', updated);
  broadcast('hospitals:capacity', { capacity: getHospitalCapacitySnapshot() });
  res.json({ incident: updated, capacity: getHospitalCapacitySnapshot() });
});

app.delete('/api/incidents', (_req, res) => {
  clearIncidents();
  broadcast('incidents:cleared', {});
  broadcast('hospitals:capacity', { capacity: getHospitalCapacitySnapshot() });
  res.json({ ok: true });
});

app.post('/api/ai/analyze', async (req, res) => {
  const { imageDataUrl, apiKey: clientKey, context } = req.body || {};
  const apiKey = (clientKey || process.env.GEMINI_API_KEY || '').trim();

  if (!apiKey) {
    return res.json({
      mode: 'local-cv',
      usedExternalApi: false,
      analysis: {
        severity: context?.severity || 'HIGH',
        accidentConfirmed: true,
        summary:
          context?.summary ||
          'Local Computer Vision detected high-confidence collision/impact anomaly on the traffic feed.',
        recommendedUnits: 1,
        hazardNotes: 'Dispatch nearest trauma ambulance within 20 km radius and alert traffic police.',
      },
    });
  }

  const match = typeof imageDataUrl === 'string'
    ? imageDataUrl.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/)
    : null;

  if (!match) {
    return res.status(400).json({ error: 'Valid base64 imageDataUrl is required for Gemini Vision analysis.' });
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const prompt = `Analyze this traffic camera image for a road accident emergency dispatch system in India.
Return ONLY valid JSON with keys:
- accidentConfirmed (boolean)
- severity ("LOW" | "MEDIUM" | "HIGH" | "CRITICAL")
- vehiclesInvolved (number)
- summary (short 1-2 sentence assessment)
- hazardNotes (e.g., lane blockage, fire/smoke risk, ambulance priority)`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: match[1], data: match[2] } },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.2,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({
        error: `Gemini API returned ${response.status}: ${errText.slice(0, 220)}`,
      });
    }

    const data = await response.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { summary: rawText, severity: 'HIGH', accidentConfirmed: true };
    }

    res.json({
      mode: 'gemini-2.5-flash',
      usedExternalApi: true,
      analysis: parsed,
    });
  } catch (err) {
    res.status(500).json({ error: `Gemini analysis error: ${err.message}` });
  }
});

const clientDist = path.resolve(__dirname, '../client/dist');
if (!process.env.VERCEL && fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`DrishtiTraffic AI backend listening on http://localhost:${PORT}`);
  });
}

export default app;
