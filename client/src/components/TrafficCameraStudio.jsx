import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Video,
  Upload,
  RotateCcw,
  ShieldCheck,
  Activity,
  Sparkles,
  CheckCircle2,
  Cpu,
  Shuffle,
} from 'lucide-react';
import {
  loadVehicleDetector,
  analyzeMediaFrame,
  drawDetectionsOnCanvas,
  captureForensicSnapshot,
  computeBoxIoU,
} from '../utils/aiDetector';
import {
  CANVAS_W,
  CANVAS_H,
  ROAD_SCENARIOS,
  drawRoadBackground,
  drawVehicle3D,
  getVehicleAABB,
} from '../utils/trafficRenderer3D';

const VEHICLE_SPECS = [
  { type: 'sedan', length: 38, width: 20, maxSpeed: 2.3, colors: ['#3b82f6', '#6366f1', '#14b8a6', '#64748b'] },
  { type: 'suv', length: 44, width: 22, maxSpeed: 2.1, colors: ['#0ea5e9', '#475569', '#8b5cf6', '#0d9488'] },
  { type: 'truck', length: 64, width: 24, maxSpeed: 1.75, colors: ['#ea580c', '#0284c7', '#b91c1c'] },
  { type: 'bus', length: 62, width: 24, maxSpeed: 1.8, colors: ['#d97706', '#2563eb', '#dc2626'] },
  { type: 'auto', length: 28, width: 17, maxSpeed: 2.4, colors: ['#facc15'] },
  { type: 'bike', length: 22, width: 11, maxSpeed: 2.75, colors: ['#ef4444', '#06b6d4', '#10b981'] },
];

function buildPolylineMetrics(pts) {
  const segLens = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(d);
    total += d;
  }
  return { segLens, total };
}

function sampleRouteAt(pts, metrics, dist) {
  const clamped = Math.max(0, Math.min(metrics.total, dist));
  let acc = 0;
  for (let i = 0; i < metrics.segLens.length; i++) {
    const len = metrics.segLens[i];
    if (acc + len >= clamped || i === metrics.segLens.length - 1) {
      const localT = len > 0 ? (clamped - acc) / len : 0;
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[i + 1];
      return {
        x: x1 + (x2 - x1) * localT,
        y: y1 + (y2 - y1) * localT,
        angle: Math.atan2(y2 - y1, x2 - x1),
      };
    }
    acc += len;
  }
  return { x: pts[0][0], y: pts[0][1], angle: 0 };
}

function pickRandomRoute(scenario, preferredApproach = null) {
  const pool = preferredApproach
    ? scenario.routes.filter((r) => r.approach === preferredApproach)
    : scenario.routes;
  const list = pool.length ? pool : scenario.routes;
  return list[Math.floor(Math.random() * list.length)];
}

function findCrossingDistances(routeA, metricsA, routeB, metricsB) {
  let best = { distA: metricsA.total * 0.35, distB: metricsB.total * 0.35, minD: Infinity };
  const steps = 40;
  for (let i = 4; i < steps - 4; i++) {
    const dA = (i / steps) * metricsA.total;
    const pA = sampleRouteAt(routeA.pts, metricsA, dA);
    if (pA.x < 210 || pA.x > 430 || pA.y < 85 || pA.y > 275) continue;
    for (let j = 4; j < steps - 4; j++) {
      const dB = (j / steps) * metricsB.total;
      const pB = sampleRouteAt(routeB.pts, metricsB, dB);
      const d = Math.hypot(pA.x - pB.x, pA.y - pB.y);
      if (d < best.minD) {
        best = { distA: dA, distB: dB, minD: d };
      }
    }
  }
  return best;
}

function createScenarioVehicles(scenario) {
  const approaches = ['E', 'W', 'S', 'N'];
  const vehicles = [];
  for (let i = 0; i < 10; i++) {
    const spec = VEHICLE_SPECS[i % VEHICLE_SPECS.length];
    const color = spec.colors[i % spec.colors.length];
    const approach = approaches[i % approaches.length];
    const route = pickRandomRoute(scenario, approach);
    const metrics = buildPolylineMetrics(route.pts);
    const startDist = ((i * 85) % Math.max(200, metrics.total * 0.72));
    const pose = sampleRouteAt(route.pts, metrics, startDist);

    vehicles.push({
      id: `VEH-${101 + i}`,
      type: spec.type,
      length: spec.length,
      width: spec.width,
      color,
      speed: spec.maxSpeed,
      maxSpeed: spec.maxSpeed,
      route,
      metrics,
      dist: startDist,
      x: pose.x,
      y: pose.y,
      angle: pose.angle,
      violator: false,
      crossingClear: false,
    });
  }
  return vehicles;
}

function getSignalPhase(elapsedSec) {
  const cycle = elapsedSec % 15;
  if (cycle < 6) {
    return { ns: 'GREEN', ew: 'RED', nsRemain: Math.ceil(6 - cycle), ewRemain: Math.ceil(7.5 - cycle) };
  }
  if (cycle < 7.5) {
    return { ns: 'AMBER', ew: 'RED', nsRemain: Math.ceil(7.5 - cycle), ewRemain: Math.ceil(7.5 - cycle) };
  }
  if (cycle < 13.5) {
    return { ns: 'RED', ew: 'GREEN', nsRemain: Math.ceil(15 - cycle), ewRemain: Math.ceil(13.5 - cycle) };
  }
  return { ns: 'RED', ew: 'AMBER', nsRemain: Math.ceil(15 - cycle), ewRemain: Math.ceil(15 - cycle) };
}

function drawSignalHead(ctx, x, y, state, label, remainSec) {
  ctx.save();
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, 22, 54, 6);
  ctx.fill();
  ctx.stroke();

  const lights = [
    { key: 'RED', cy: y + 11, on: '#ef4444', off: '#450a0a' },
    { key: 'AMBER', cy: y + 27, on: '#f59e0b', off: '#451a03' },
    { key: 'GREEN', cy: y + 43, on: '#22c55e', off: '#052e16' },
  ];

  for (const l of lights) {
    const active = state === l.key;
    ctx.beginPath();
    ctx.arc(x + 11, l.cy, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = active ? l.on : l.off;
    ctx.shadowColor = active ? l.on : 'transparent';
    ctx.shadowBlur = active ? 10 : 0;
    ctx.fill();
  }

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(x - 4, y - 16, 30, 14, 4);
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 8px JetBrains Mono, monospace';
  ctx.fillText(`${label}:${remainSec}s`, x - 1, y - 6);
  ctx.restore();
}

// Alternating collision configurations across all 4 sides (E, N, W, S) + scenario-aware points
const ALTERNATING_SIDES = [
  { label: 'West-South Approach', violatorApproach: 'E', victimApproach: 'S' },
  { label: 'North-East Approach', violatorApproach: 'S', victimApproach: 'W' },
  { label: 'East-North Approach', violatorApproach: 'W', victimApproach: 'N' },
  { label: 'South-West Approach', violatorApproach: 'N', victimApproach: 'E' },
];

export default function TrafficCameraStudio({
  location,
  onAccidentDetected,
  onTelemetryUpdate,
  activeIncident,
  geminiKey,
  autoActionsEnabled,
  autoRunId,
  hospitalsReady,
  onAutoPhaseChange,
}) {
  const [mode, setMode] = useState('simulation'); // simulation | webcam | upload
  const [scenarioIdx, setScenarioIdx] = useState(0);
  const [modelStatus, setModelStatus] = useState('3D Multi-Route AI Vision Active');
  const [simCrashed, setSimCrashed] = useState(false);
  const [signalState, setSignalState] = useState({ ns: 'GREEN', ew: 'RED', nsRemain: 6, ewRemain: 8 });
  const [autoStageText, setAutoStageText] = useState('Monitoring 4-way 3D traffic routes...');
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamError, setWebcamError] = useState('');
  const [uploadMeta, setUploadMeta] = useState(null);
  const [isAnalyzingUpload, setIsAnalyzingUpload] = useState(false);
  const [lastAiSummary, setLastAiSummary] = useState(null);
  const [liveStats, setLiveStats] = useState({
    vehicleCount: 10,
    avgSpeedKmh: 44,
    congestionPct: 24,
    confidence: 0,
    fps: 60,
  });

  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const uploadedVideoRef = useRef(null);
  const scenarioIdxRef = useRef(0);
  const sideIdxRef = useRef(0);
  const vehiclesRef = useRef(createScenarioVehicles(ROAD_SCENARIOS[0]));
  const crashStateRef = useRef({
    crashed: false,
    impactX: 320,
    impactY: 180,
    reported: false,
    crashedAt: 0,
    pulse: 0,
    involvedIds: new Set(),
    sideLabel: ALTERNATING_SIDES[0].label,
  });
  const violatorInjectedRef = useRef(false);
  const simStartTimeRef = useRef(Date.now());
  const lastReportAtRef = useRef(0);
  const streamRef = useRef(null);

  const onAccidentRef = useRef(onAccidentDetected);
  const onTelemetryRef = useRef(onTelemetryUpdate);
  const onAutoPhaseRef = useRef(onAutoPhaseChange);
  const locationRef = useRef(location);
  const autoActionsRef = useRef(autoActionsEnabled);
  const hospitalsReadyRef = useRef(hospitalsReady);

  useEffect(() => { onAccidentRef.current = onAccidentDetected; }, [onAccidentDetected]);
  useEffect(() => { onTelemetryRef.current = onTelemetryUpdate; }, [onTelemetryUpdate]);
  useEffect(() => { onAutoPhaseRef.current = onAutoPhaseChange; }, [onAutoPhaseChange]);
  useEffect(() => { locationRef.current = location; }, [location]);
  useEffect(() => { autoActionsRef.current = autoActionsEnabled; }, [autoActionsEnabled]);
  useEffect(() => { hospitalsReadyRef.current = hospitalsReady; }, [hospitalsReady]);

  const loadScenario = (nextIdx, advanceSide = false) => {
    const safeIdx = ((nextIdx % ROAD_SCENARIOS.length) + ROAD_SCENARIOS.length) % ROAD_SCENARIOS.length;
    scenarioIdxRef.current = safeIdx;
    setScenarioIdx(safeIdx);
    if (advanceSide) {
      sideIdxRef.current = (sideIdxRef.current + 1) % ALTERNATING_SIDES.length;
    }

    const scenario = ROAD_SCENARIOS[safeIdx];
    vehiclesRef.current = createScenarioVehicles(scenario);
    crashStateRef.current = {
      crashed: false,
      impactX: 320,
      impactY: 180,
      reported: false,
      crashedAt: 0,
      pulse: 0,
      involvedIds: new Set(),
      sideLabel: ALTERNATING_SIDES[sideIdxRef.current].label,
    };
    violatorInjectedRef.current = false;
    simStartTimeRef.current = Date.now();
    setSimCrashed(false);
    setLastAiSummary(null);
    setAutoStageText(
      `${scenario.label} · Next Watch: ${ALTERNATING_SIDES[sideIdxRef.current].label}`
    );
  };

  // Arm fresh cycle & rotate road topology + alternating accident side when Camera Based Actions is clicked
  useEffect(() => {
    const nextScenario = autoRunId <= 1 ? 0 : (autoRunId - 1) % ROAD_SCENARIOS.length;
    if (autoRunId > 1) {
      sideIdxRef.current = (sideIdxRef.current + 1) % ALTERNATING_SIDES.length;
    }
    loadScenario(nextScenario, false);
    if (autoActionsEnabled) {
      setMode('simulation');
      onAutoPhaseRef.current?.('MONITORING');
    } else {
      onAutoPhaseRef.current?.('PAUSED');
    }
  }, [autoRunId, autoActionsEnabled]);

  const stopWebcam = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setWebcamActive(false);
  };

  useEffect(() => () => stopWebcam(), []);
  useEffect(() => { if (mode !== 'webcam') stopWebcam(); }, [mode]);

  // 3D Multi-Route Simulation & Autonomous Alternating-Side Collision Detector
  useEffect(() => {
    if (mode !== 'simulation') return;
    let rafId;
    let frameTick = 0;

    const renderSim = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      frameTick++;

      const scenario = ROAD_SCENARIOS[scenarioIdxRef.current];
      const elapsedSec = (Date.now() - simStartTimeRef.current) / 1000;
      const sig = getSignalPhase(elapsedSec);
      const crash = crashStateRef.current;
      const vehicles = vehiclesRef.current;

      // 1. Draw dynamic road layout (4-Way Turns / Roundabout / Express Highway)
      drawRoadBackground(ctx, scenario.id);

      // 2. Auto-clear crash scene after 16 seconds so traffic & new routes continue seamlessly
      if (crash.crashed && crash.crashedAt && Date.now() - crash.crashedAt > 16000) {
        // Respawn the 2 involved vehicles onto fresh routes and advance side & topology
        sideIdxRef.current = (sideIdxRef.current + 1) % ALTERNATING_SIDES.length;
        const nextIdx = (scenarioIdxRef.current + 1) % ROAD_SCENARIOS.length;
        loadScenario(nextIdx, false);
        rafId = requestAnimationFrame(renderSim);
        return;
      }

      // 3. Autonomous Alternating-Side Violation Injection (NO manual user click!)
      if (
        autoActionsRef.current &&
        !crash.crashed &&
        !violatorInjectedRef.current &&
        elapsedSec >= 4.5 &&
        hospitalsReadyRef.current
      ) {
        violatorInjectedRef.current = true;
        const sideCfg = ALTERNATING_SIDES[sideIdxRef.current];

        // Pick two vehicles whose routes cross inside the junction for this alternating side
        let violator = vehicles.find((v) => v.route.approach === sideCfg.violatorApproach);
        let victim = vehicles.find(
          (v) => v.id !== violator?.id && v.route.approach === sideCfg.victimApproach
        );

        // Highway T-junction lacks South ('N') approach, fallback cleanly to S vs E/W
        if (!violator || !victim) {
          violator = vehicles[0];
          victim = vehicles.find((v) => v.route.approach !== violator.route.approach) || vehicles[4];
        }

        if (violator && victim) {
          // Pick two routes from the active scenario that actually cross inside the junction
          const candA = scenario.routes.filter((r) => r.approach === violator.route.approach);
          const candB = scenario.routes.filter((r) => r.approach === victim.route.approach);
          let bestPair = null;

          for (const rA of candA) {
            const mA = buildPolylineMetrics(rA.pts);
            for (const rB of candB) {
              const mB = buildPolylineMetrics(rB.pts);
              const cross = findCrossingDistances(rA, mA, rB, mB);
              if (!bestPair || cross.minD < bestPair.cross.minD) {
                bestPair = { rA, mA, rB, mB, cross };
              }
            }
          }

          if (bestPair) {
            violator.route = bestPair.rA;
            violator.metrics = bestPair.mA;
            violator.dist = Math.max(10, bestPair.cross.distA - 74);
            violator.violator = true;
            violator.crossingClear = false;
            violator.lateralOffset = 0;
            violator.speed = 3.7;

            victim.route = bestPair.rB;
            victim.metrics = bestPair.mB;
            victim.dist = Math.max(10, bestPair.cross.distB - 48);
            victim.violator = false;
            victim.crossingClear = true;
            victim.lateralOffset = 0;
            victim.speed = 2.4;

            setAutoStageText(`Red-light violation on ${sideCfg.label}...`);
            onAutoPhaseRef.current?.('ANOMALY_APPROACHING');
          }
        }
      }

      // 4. Move every vehicle along its assigned curved/straight route
      let totalSpeed = 0;
      let movingCount = 0;

      for (const v of vehicles) {
        const isInvolved = crash.crashed && crash.involvedIds.has(v.id);
        if (isInvolved) {
          // Only the crashed vehicles stay stopped at the accident point
          v.speed = 0;
          continue;
        }

        // All OTHER vehicles continue running normally!
        const approach = v.route.approach;
        const isNS = approach === 'N' || approach === 'S';
        const mySignal = isNS ? sig.ns : sig.ew;

        // Check signal stop line using route progress
        const stopProgress = 0.28 * v.metrics.total;
        let shouldStop = false;
        if (!v.violator && !v.crossingClear && mySignal !== 'GREEN') {
          if (v.dist >= stopProgress - 28 && v.dist <= stopProgress) {
            shouldStop = true;
          }
        }

        // Maintain safe distance behind vehicles on similar heading/proximity (and bypass crash gently)
        for (const other of vehicles) {
          if (other.id === v.id) continue;
          const dx = other.x - v.x;
          const dy = other.y - v.y;
          const dist = Math.hypot(dx, dy);
          if (dist < (v.length + other.length) * 0.62) {
            const forwardDot = Math.cos(v.angle) * dx + Math.sin(v.angle) * dy;
            if (forwardDot > 0) {
              // If other vehicle is on a different lane/route during crash, steer slightly around or yield briefly
              if (crash.crashed && crash.involvedIds.has(other.id)) {
                // Smoothly shift onto alternate lane/route if clear
                v.lateralOffset = (v.lateralOffset || 0) + 0.6;
                if (v.lateralOffset > 16) v.lateralOffset = 16;
              } else {
                shouldStop = true;
              }
            }
          }
        }

        if (shouldStop) {
          v.speed = Math.max(0, v.speed - 0.24);
        } else if (v.violator) {
          v.speed = 3.7;
        } else {
          v.speed = Math.min(v.maxSpeed, v.speed + 0.14);
        }

        v.dist += v.speed;
        if (v.dist >= v.metrics.total) {
          // Pick a NEW varied route (straight, left turn, right turn, roundabout exit) each trip!
          const nextRoute = pickRandomRoute(scenario);
          v.route = nextRoute;
          v.metrics = buildPolylineMetrics(nextRoute.pts);
          v.dist = 0;
          v.violator = false;
          v.crossingClear = false;
          v.lateralOffset = 0;
        }

        const pose = sampleRouteAt(v.route.pts, v.metrics, v.dist);
        const perpX = -Math.sin(pose.angle) * (v.lateralOffset || 0);
        const perpY = Math.cos(pose.angle) * (v.lateralOffset || 0);
        v.x = pose.x + perpX;
        v.y = pose.y + perpY;
        v.angle = pose.angle;

        totalSpeed += v.speed;
        movingCount++;
      }

      // 5. Real AI Bounding-Box Overlap Collision Detector
      if (!crash.crashed) {
        for (let i = 0; i < vehicles.length; i++) {
          for (let j = i + 1; j < vehicles.length; j++) {
            const a = vehicles[i];
            const b = vehicles[j];
            if (a.route.approach === b.route.approach) continue;
            // Only detect collision when at least one vehicle is violating or inside center zone
            if (!a.violator && !b.violator) continue;
            const iou = computeBoxIoU(getVehicleAABB(a), getVehicleAABB(b));
            if (iou >= 0.08) {
              crash.crashed = true;
              crash.crashedAt = Date.now();
              crash.involvedIds = new Set([a.id, b.id]);
              crash.impactX = (a.x + b.x) / 2;
              crash.impactY = (a.y + b.y) / 2;
              a.angle += 0.32;
              b.angle -= 0.28;
              setSimCrashed(true);
              setAutoStageText(
                `Collision (${crash.sideLabel}) -> Map & 20km Hospitals Updated! Traffic flowing.`
              );
              onAutoPhaseRef.current?.('COLLISION_DETECTED');
              break;
            }
          }
          if (crash.crashed) break;
        }
      }

      // 6. Draw all 3D vehicles
      for (const v of vehicles) {
        const isInvolved = crash.crashed && crash.involvedIds.has(v.id);
        drawVehicle3D(ctx, v, frameTick, isInvolved, v.violator);
      }

      // 7. Draw Traffic Signals in all directions
      drawSignalHead(ctx, 224, 52, sig.ns, 'N', sig.nsRemain);
      if (scenario.id !== 'highway_t_junction') {
        drawSignalHead(ctx, 392, 256, sig.ns, 'S', sig.nsRemain);
      }
      drawSignalHead(ctx, 392, 52, sig.ew, 'E', sig.ewRemain);
      drawSignalHead(ctx, 224, 256, sig.ew, 'W', sig.ewRemain);

      // 8. Draw Impact Shockwave & Automatically Capture Snapshot + Update Map
      if (crash.crashed) {
        crash.pulse = (crash.pulse + 0.09) % (Math.PI * 2);
        const radius = 34 + Math.sin(crash.pulse) * 8;
        ctx.save();
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.95)';
        ctx.fillStyle = 'rgba(244, 63, 94, 0.18)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(crash.impactX, crash.impactY, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e11d48';
        ctx.fillRect(crash.impactX - 88, crash.impactY - 52, 176, 20);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 10px JetBrains Mono, monospace';
        ctx.fillText('AUTO COLLISION DETECTED 97%', crash.impactX - 82, crash.impactY - 39);
        ctx.restore();

        if (!crash.reported) {
          crash.reported = true;
          const loc = locationRef.current;
          const snapshot = captureForensicSnapshot(canvas, {
            cameraId: loc.cameraId || 'CAM-IN-01',
            lat: loc.lat,
            lng: loc.lng,
            address: loc.address,
          });
          onAccidentRef.current?.({
            imageDataUrl: snapshot,
            rawCanvasDataUrl: canvas.toDataURL('image/jpeg', 0.88),
            isAutonomousSim: true,
            severity: 'HIGH',
            confidence: 0.97,
            vehiclesInvolved: 2,
            cameraMode: `${scenario.id}-${crash.sideLabel}`,
            summary: `Autonomous 3D AI Camera detected collision at ${scenario.label} (${crash.sideLabel}). Other lanes remain operational.`,
          });
        }
      }

      // 9. Top-left Live HUD
      const loc = locationRef.current;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      ctx.fillRect(10, 10, 206, 44);
      ctx.fillStyle = crash.crashed ? '#fb7185' : '#34d399';
      ctx.beginPath();
      ctx.arc(22, 24, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 9.5px JetBrains Mono, monospace';
      ctx.fillText(
        `${loc.cameraId || 'CAM-IN-01'} · ${crash.crashed ? 'ALERT SENT' : '3D AUTO AI'}`,
        32,
        28
      );
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 8.5px JetBrains Mono, monospace';
      ctx.fillText(scenario.label.slice(0, 31), 18, 44);

      if (frameTick % 18 === 0) {
        setSignalState(sig);
        const avgKmh = movingCount > 0 ? Math.round((totalSpeed / movingCount) * 20) : 34;
        const congestion = crash.crashed
          ? 48
          : Math.max(15, Math.min(68, Math.round(62 - avgKmh)));
        const stats = {
          vehicleCount: vehicles.length,
          avgSpeedKmh: avgKmh,
          congestionPct: congestion,
          confidence: crash.crashed ? 97 : 0,
          fps: 60,
        };
        setLiveStats(stats);
        onTelemetryRef.current?.(stats);
      }

      rafId = requestAnimationFrame(renderSim);
    };

    rafId = requestAnimationFrame(renderSim);
    return () => cancelAnimationFrame(rafId);
  }, [mode]);

  // Start Webcam + TFJS COCO-SSD loop
  const startWebcam = async () => {
    setWebcamError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setWebcamActive(true);
      await loadVehicleDetector(setModelStatus);
    } catch (err) {
      setWebcamError(
        `Camera access unavailable (${err.message}). Use 3D Auto Sim or Upload Clip/Image instead.`
      );
    }
  };

  useEffect(() => {
    if (mode !== 'webcam' || !webcamActive) return;
    let cancelled = false;
    let timerId;

    const processFrame = async () => {
      if (cancelled) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2) {
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, CANVAS_W, CANVAS_H);
        try {
          const model = await loadVehicleDetector(setModelStatus);
          const result = await analyzeMediaFrame(canvas, model);
          drawDetectionsOnCanvas(
            ctx,
            result.detections,
            CANVAS_W,
            CANVAS_H,
            result.accidentDetected
          );

          const stats = {
            vehicleCount: result.vehicles.length,
            avgSpeedKmh: result.accidentDetected ? 6 : 38,
            congestionPct: Math.min(95, result.vehicles.length * 12),
            confidence: Math.round(result.confidence * 100),
            fps: 8,
          };
          setLiveStats(stats);
          onTelemetryRef.current?.(stats);

          if (result.accidentDetected && Date.now() - lastReportAtRef.current > 20000) {
            lastReportAtRef.current = Date.now();
            const loc = locationRef.current;
            const snapshot = captureForensicSnapshot(canvas, {
              cameraId: loc.cameraId || 'CAM-LIVE',
              lat: loc.lat,
              lng: loc.lng,
              address: loc.address,
            });
            onAccidentRef.current?.({
              imageDataUrl: snapshot,
              severity: 'HIGH',
              confidence: result.confidence,
              vehiclesInvolved: Math.max(2, result.vehicles.length),
              cameraMode: 'webcam-auto',
              summary: result.reason || 'Live AI Camera automatically detected collision overlap.',
            });
          }
        } catch {
          // ignore transient frame inference error
        }
      }
      if (!cancelled) timerId = setTimeout(processFrame, 160);
    };

    processFrame();
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [mode, webcamActive]);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLastAiSummary(null);
    setIsAnalyzingUpload(true);

    const url = URL.createObjectURL(file);
    const isVideo = file.type.startsWith('video/');
    setUploadMeta({ name: file.name, type: isVideo ? 'video' : 'image', url });

    if (!isVideo) {
      const img = new Image();
      img.onload = async () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
        ctx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);

        try {
          const model = await loadVehicleDetector(setModelStatus);
          const result = await analyzeMediaFrame(canvas, model);
          drawDetectionsOnCanvas(
            ctx,
            result.detections,
            CANVAS_W,
            CANVAS_H,
            result.accidentDetected
          );

          setLiveStats((prev) => ({
            ...prev,
            vehicleCount: result.vehicles.length,
            confidence: Math.round(result.confidence * 100),
          }));

          let aiData = null;
          if (geminiKey) {
            try {
              const rawImg = canvas.toDataURL('image/jpeg', 0.82);
              const res = await fetch('/api/ai/analyze', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ imageDataUrl: rawImg, apiKey: geminiKey }),
              });
              const json = await res.json();
              if (json.analysis) aiData = json.analysis;
            } catch {
              // ignore
            }
          }

          setLastAiSummary(
            aiData || {
              accidentConfirmed: result.accidentDetected,
              severity: result.accidentDetected ? 'HIGH' : 'MEDIUM',
              vehiclesInvolved: result.vehicles.length,
              summary: result.accidentDetected
                ? result.reason
                : `Detected ${result.vehicles.length} vehicle(s).`,
            }
          );

          if (result.accidentDetected || aiData?.accidentConfirmed) {
            const loc = locationRef.current;
            const snapshot = captureForensicSnapshot(canvas, {
              cameraId: loc.cameraId || 'CAM-UPLOAD',
              lat: loc.lat,
              lng: loc.lng,
              address: loc.address,
            });
            onAccidentRef.current?.({
              imageDataUrl: snapshot,
              severity: aiData?.severity || 'HIGH',
              confidence: result.confidence || 0.9,
              vehiclesInvolved: aiData?.vehiclesInvolved || Math.max(2, result.vehicles.length),
              cameraMode: 'upload-image-auto',
              summary: aiData?.summary || result.reason || 'Uploaded traffic frame accident detected.',
              aiAnalysis: aiData,
            });
          }
        } finally {
          setIsAnalyzingUpload(false);
        }
      };
      img.src = url;
    } else {
      const vid = uploadedVideoRef.current;
      if (vid) {
        vid.src = url;
        vid.onloadeddata = async () => {
          await vid.play();
          await loadVehicleDetector(setModelStatus);
          setIsAnalyzingUpload(false);
        };
      } else {
        setIsAnalyzingUpload(false);
      }
    }
  };

  useEffect(() => {
    if (mode !== 'upload' || uploadMeta?.type !== 'video') return;
    let cancelled = false;
    let timerId;
    let triggered = false;

    const tickVideo = async () => {
      if (cancelled) return;
      const vid = uploadedVideoRef.current;
      const canvas = canvasRef.current;
      if (vid && canvas && !vid.paused && !vid.ended && vid.readyState >= 2) {
        const ctx = canvas.getContext('2d');
        ctx.drawImage(vid, 0, 0, CANVAS_W, CANVAS_H);
        try {
          const model = await loadVehicleDetector(setModelStatus);
          const result = await analyzeMediaFrame(canvas, model);
          drawDetectionsOnCanvas(
            ctx,
            result.detections,
            CANVAS_W,
            CANVAS_H,
            result.accidentDetected
          );
          setLiveStats((prev) => ({
            ...prev,
            vehicleCount: result.vehicles.length,
            confidence: Math.round(result.confidence * 100),
          }));

          if (result.accidentDetected && !triggered) {
            triggered = true;
            const loc = locationRef.current;
            const snapshot = captureForensicSnapshot(canvas, {
              cameraId: loc.cameraId || 'CAM-VIDEO',
              lat: loc.lat,
              lng: loc.lng,
              address: loc.address,
            });
            onAccidentRef.current?.({
              imageDataUrl: snapshot,
              severity: 'HIGH',
              confidence: result.confidence,
              vehiclesInvolved: Math.max(2, result.vehicles.length),
              cameraMode: 'upload-video-auto',
              summary: result.reason || 'Accident detected automatically in uploaded video clip.',
            });
          }
        } catch {
          // ignore
        }
      }
      if (!cancelled) timerId = setTimeout(tickVideo, 180);
    };

    tickVideo();
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [mode, uploadMeta]);

  const activeScenario = ROAD_SCENARIOS[scenarioIdx];

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col">
      {/* Header & Mode Switcher */}
      <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center">
            <Camera className="w-4.5 h-4.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                3D AI Traffic Camera
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                  simCrashed || activeIncident?.status === 'ALERT_SENT'
                    ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                    : 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    simCrashed || activeIncident?.status === 'ALERT_SENT'
                      ? 'bg-rose-600 animate-ping'
                      : 'bg-emerald-600'
                  }`}
                />
                {simCrashed ? 'AUTO COLLISION DETECTED' : '3D AUTO MONITORING'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {location.cameraId} · {activeScenario.label}
            </p>
          </div>
        </div>

        <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
          {[
            { id: 'simulation', label: '3D Multi-Route', icon: Activity },
            { id: 'webcam', label: 'Live Webcam', icon: Video },
            { id: 'upload', label: 'Upload Clip/Img', icon: Upload },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setMode(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Camera Viewport */}
      <div className="relative bg-slate-950 aspect-video w-full overflow-hidden">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="w-full h-full object-contain"
        />

        <video ref={videoRef} className="hidden" muted playsInline />
        <video ref={uploadedVideoRef} className="hidden" muted playsInline loop controls />

        {mode === 'webcam' && !webcamActive && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-white p-6 text-center">
            <Video className="w-10 h-10 text-sky-400 mb-3" />
            <p className="text-sm font-medium mb-1">Connect Live Traffic / Webcam Feed</p>
            <p className="text-xs text-slate-400 max-w-sm mb-4">
              Automatically runs TensorFlow.js COCO-SSD in your browser and triggers 20 km hospital alerts if a collision is detected.
            </p>
            {webcamError && (
              <p className="text-xs text-rose-300 bg-rose-950/60 border border-rose-800 rounded-lg px-3 py-2 mb-3 max-w-sm">
                {webcamError}
              </p>
            )}
            <button
              onClick={startWebcam}
              className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-semibold transition cursor-pointer"
            >
              Enable Camera Stream
            </button>
          </div>
        )}

        {mode === 'upload' && !uploadMeta && (
          <label className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 text-white p-6 text-center cursor-pointer hover:bg-slate-900/80 transition">
            <Upload className="w-10 h-10 text-emerald-400 mb-3" />
            <p className="text-sm font-medium mb-1">Upload Traffic Image or Dashcam Video</p>
            <p className="text-xs text-slate-400 max-w-sm mb-4">
              Supports JPG, PNG, MP4, WebM. AI automatically detects accidents and dispatches nearby hospitals.
            </p>
            <span className="px-4 py-2 rounded-xl bg-emerald-600 text-xs font-semibold">
              Choose Image or Video
            </span>
            <input
              type="file"
              accept="image/*,video/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        )}

        {isAnalyzingUpload && (
          <div className="absolute inset-0 bg-slate-950/70 flex items-center justify-center text-white text-xs font-medium gap-2">
            <Sparkles className="w-4 h-4 text-sky-400 animate-spin" />
            Analyzing traffic frame with AI Vision...
          </div>
        )}
      </div>

      {/* Signal Phases & Telemetry */}
      <div className="p-4 space-y-3 bg-white dark:bg-slate-900">
        {/* 4-Direction Signal Status Strip */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              North / South Signals
            </span>
            <span
              className={`font-mono font-bold px-2 py-0.5 rounded-md ${
                signalState.ns === 'GREEN'
                  ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300'
                  : signalState.ns === 'AMBER'
                  ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300'
                  : 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300'
              }`}
            >
              {signalState.ns} ({signalState.nsRemain}s)
            </span>
          </div>
          <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 flex items-center justify-between text-xs">
            <span className="font-medium text-slate-600 dark:text-slate-300">
              East / West Signals
            </span>
            <span
              className={`font-mono font-bold px-2 py-0.5 rounded-md ${
                signalState.ew === 'GREEN'
                  ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300'
                  : signalState.ew === 'AMBER'
                  ? 'bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300'
                  : 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300'
              }`}
            >
              {signalState.ew} ({signalState.ewRemain}s)
            </span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">3D Vehicles</p>
            <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
              {liveStats.vehicleCount}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Flow Speed</p>
            <p className="text-base font-bold text-slate-900 dark:text-slate-100 font-mono">
              {liveStats.avgSpeedKmh} km/h
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Congestion</p>
            <p
              className={`text-base font-bold font-mono ${
                liveStats.congestionPct > 70 ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {liveStats.congestionPct}%
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Impact Score</p>
            <p
              className={`text-base font-bold font-mono ${
                liveStats.confidence >= 70 ? 'text-rose-600' : 'text-slate-700 dark:text-slate-200'
              }`}
            >
              {liveStats.confidence}%
            </p>
          </div>
        </div>

        {lastAiSummary && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">AI Analysis:</span> {lastAiSummary.summary}
            </div>
          </div>
        )}

        {/* Autonomous Pipeline Status & Route Layout Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {mode === 'simulation' && (
            <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
              <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 min-w-0">
                <Cpu className={`w-4 h-4 shrink-0 ${simCrashed ? 'text-rose-600' : 'text-emerald-600'}`} />
                <span className="font-medium truncate">{autoStageText}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => loadScenario(scenarioIdx + 1, true)}
                  title="Switch road route layout and alternate accident side"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  Next Route
                </button>
                {simCrashed && (
                  <button
                    onClick={() => loadScenario(scenarioIdx, true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Re-Arm
                  </button>
                )}
              </div>
            </div>
          )}

          {mode === 'webcam' && (
            <div className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
              <span className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Auto-detecting collisions on live webcam frames
              </span>
              {webcamActive && (
                <button
                  onClick={stopWebcam}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  Stop Cam
                </button>
              )}
            </div>
          )}

          {mode === 'upload' && (
            <div className="flex w-full items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                {uploadMeta ? 'Change Image / Video' : 'Select Image / Video'}
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Auto-analyzes & alerts 20 km hospitals on crash detection
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
