import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ShieldAlert,
  Hospital,
  BarChart3,
  KeyRound,
  Ambulance,
  Radio,
  CheckCircle2,
  Clock,
  Phone,
  Zap,
  Download,
  X,
  Smartphone,
  Sun,
  Moon,
  Monitor,
  MapPin,
} from 'lucide-react';
import TrafficCameraStudio from './components/TrafficCameraStudio';
import IndiaLiveMap from './components/IndiaLiveMap';
import HospitalPortal from './components/HospitalPortal';
import AnalyticsView from './components/AnalyticsView';
import ApiKeysModal from './components/ApiKeysModal';
import { INDIA_PRESETS } from './constants/indiaLocations';

export default function App() {
  const defaultLoc = INDIA_PRESETS[0];
  const [location, setLocation] = useState({
    lat: defaultLoc.lat,
    lng: defaultLoc.lng,
    address: defaultLoc.city,
    cameraId: defaultLoc.cameraId,
  });

  const [activeTab, setActiveTab] = useState('command'); // command | hospitals | analytics
  const [hospitals, setHospitals] = useState([]);
  const [hospitalsLoading, setHospitalsLoading] = useState(true);
  const [hospitalsError, setHospitalsError] = useState('');
  const [incidents, setIncidents] = useState([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const [autoDispatch, setAutoDispatch] = useState(true);
  const [autoActionsEnabled, setAutoActionsEnabled] = useState(true);
  const [autoRunId, setAutoRunId] = useState(1);
  const [autoPhase, setAutoPhase] = useState('MONITORING');
  const [autoCountdown, setAutoCountdown] = useState(null); // { incidentId, secondsLeft, hospitalName }
  const [telemetryHistory, setTelemetryHistory] = useState([]);
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null);
  const [isInstalledApp, setIsInstalledApp] = useState(() =>
    typeof window !== 'undefined' &&
    (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator.standalone === true)
  );
  const [themeMode, setThemeMode] = useState(
    () => localStorage.getItem('drishti_theme') || 'system'
  );
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem('drishti_gemini_key') || '');

  // Light / Dark / System theme sync
  useEffect(() => {
    const root = document.documentElement;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark = themeMode === 'dark' || (themeMode === 'system' && mq.matches);
      root.classList.toggle('dark', isDark);
    };

    applyTheme();
    localStorage.setItem('drishti_theme', themeMode);

    if (themeMode === 'system') {
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
  }, [themeMode]);

  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    const onInstalled = () => {
      setIsInstalledApp(true);
      setDeferredInstallPrompt(null);
      setInstallModalOpen(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallAppClick = async () => {
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
      }
    } else {
      setInstallModalOpen(true);
    }
  };

  const autoTimerRef = useRef(null);
  const cityCenterRef = useRef({ lat: defaultLoc.lat, lng: defaultLoc.lng });
  const cityAccidentStepRef = useRef(0);

  const isNearCurrentLocation = useCallback(
    (inc) => {
      if (!inc?.location) return false;
      return (
        Math.abs(inc.location.lat - location.lat) < 0.35 &&
        Math.abs(inc.location.lng - location.lng) < 0.35
      );
    },
    [location.lat, location.lng]
  );

  const cityIncidents = incidents.filter(isNearCurrentLocation);

  const activeIncident =
    incidents.find((i) => i.id === selectedIncidentId && isNearCurrentLocation(i)) ||
    incidents.find((i) => i.status !== 'RESOLVED' && isNearCurrentLocation(i)) ||
    incidents.find((i) => isNearCurrentLocation(i)) ||
    null;

  // Fetch initial incidents + subscribe to real-time SSE updates
  useEffect(() => {
    fetch('/api/incidents')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.incidents)) setIncidents(d.incidents);
      })
      .catch(() => {});

    const es = new EventSource('/api/events');
    es.addEventListener('incident:created', (e) => {
      const inc = JSON.parse(e.data);
      setIncidents((prev) => [inc, ...prev.filter((p) => p.id !== inc.id)]);
      setSelectedIncidentId(inc.id);
    });
    es.addEventListener('incident:dispatched', (e) => {
      const updated = JSON.parse(e.data);
      setIncidents((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setAutoCountdown(null);
    });
    es.addEventListener('incident:updated', (e) => {
      const updated = JSON.parse(e.data);
      setIncidents((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    });
    es.addEventListener('incidents:cleared', () => {
      setIncidents([]);
      setSelectedIncidentId(null);
      setAutoCountdown(null);
    });
    es.addEventListener('hospitals:capacity', (e) => {
      const payload = JSON.parse(e.data);
      const capMap = payload.capacity || {};
      setHospitals((prev) =>
        prev.map((h) => ({
          ...h,
          isFull: Boolean(capMap[h.id]?.isFull),
          capacityReason: capMap[h.id]?.reason || 'ER beds & ambulance ready',
        }))
      );
    });

    return () => es.close();
  }, []);

  // Attempt automatic real-time GPS lock on first load
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleLocationChange({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          cameraId: 'CAM-GPS-LIVE',
          source: 'gps-init',
        });
      },
      () => {
        // Keep Bengaluru preset cleanly if user hasn't granted GPS
      },
      { timeout: 6000 }
    );
  }, []);

  // Fetch nearby 20km hospitals whenever coordinates change
  useEffect(() => {
    let cancelled = false;
    setHospitalsLoading(true);
    setHospitalsError('');

    fetch(`/api/hospitals/nearby?lat=${location.lat}&lng=${location.lng}&radius=20000`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Failed to load hospitals');
        return data;
      })
      .then((data) => {
        if (!cancelled) {
          setHospitals(data.hospitals || []);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHospitalsError(err.message);
        }
      })
      .finally(() => {
        if (!cancelled) setHospitalsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [location.lat, location.lng]);

  const handleLocationChange = useCallback(async (next) => {
    const lat = Number(next.lat);
    const lng = Number(next.lng);

    if (autoTimerRef.current) {
      clearInterval(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    setAutoCountdown(null);
    setSelectedIncidentId(null);
    setHospitalsLoading(true);

    cityCenterRef.current = { lat, lng };
    cityAccidentStepRef.current = 0;

    setLocation((prev) => ({
      lat,
      lng,
      address: next.address || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      cameraId: next.cameraId || prev.cameraId || 'CAM-IN-01',
    }));

    // Re-arm the AI traffic camera for the newly selected Indian city/location
    setAutoRunId((n) => n + 1);

    if (!next.address) {
      try {
        const res = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`);
        const data = await res.json();
        if (data.shortName) {
          setLocation((prev) =>
            prev.lat === lat && prev.lng === lng ? { ...prev, address: data.shortName } : prev
          );
        }
      } catch {
        // Keep coordinate string
      }
    }
  }, []);

  const handleToggleHospitalCapacity = useCallback(async (hospitalId, isFull) => {
    const res = await fetch(`/api/hospitals/${hospitalId}/capacity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        isFull,
        reason: isFull ? 'Marked full by Hospital Portal' : 'Cleared & ready for emergency',
      }),
    });
    if (res.ok) {
      const data = await res.json();
      const capMap = data.capacity || {};
      setHospitals((prev) =>
        prev.map((h) => ({
          ...h,
          isFull: Boolean(capMap[h.id]?.isFull),
          capacityReason: capMap[h.id]?.reason || 'ER beds & ambulance ready',
        }))
      );
    }
  }, []);

  const handleDispatch = useCallback(async (incidentId, hospitalId) => {
    if (autoTimerRef.current) {
      clearInterval(autoTimerRef.current);
      autoTimerRef.current = null;
    }
    setAutoCountdown(null);

    const res = await fetch(`/api/incidents/${incidentId}/dispatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hospitalId }),
    });
    if (res.ok) {
      const data = await res.json();
      setIncidents((prev) => prev.map((p) => (p.id === data.incident.id ? data.incident : p)));
      if (data.capacity) {
        const capMap = data.capacity;
        setHospitals((prev) =>
          prev.map((h) => ({
            ...h,
            isFull: Boolean(capMap[h.id]?.isFull),
            capacityReason: capMap[h.id]?.reason || 'ER beds & ambulance ready',
          }))
        );
      }
    }
  }, []);

  const handleUpdateStatus = useCallback(async (incidentId, status, note) => {
    const res = await fetch(`/api/incidents/${incidentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, note }),
    });
    if (res.ok) {
      const data = await res.json();
      setIncidents((prev) => prev.map((p) => (p.id === data.incident.id ? data.incident : p)));
      if (data.capacity) {
        const capMap = data.capacity;
        setHospitals((prev) =>
          prev.map((h) => ({
            ...h,
            isFull: Boolean(capMap[h.id]?.isFull),
            capacityReason: capMap[h.id]?.reason || 'ER beds & ambulance ready',
          }))
        );
      }
    }
  }, []);

  const handleAccidentDetected = useCallback(
    async (payload) => {
      try {
        let spotLat = location.lat;
        let spotLng = location.lng;
        let spotAddress = location.address;
        let spotFullAddress = location.address;
        let roadName = '';
        let sectorLabel = '';

        // Rotate accident location across different real roads within the SAME city
        const step = cityAccidentStepRef.current;
        cityAccidentStepRef.current += 1;
        if (payload.isAutonomousSim) {
          try {
            const spotRes = await fetch(
              `/api/next-accident-spot?lat=${cityCenterRef.current.lat}&lng=${cityCenterRef.current.lng}&step=${step}`
            );
            if (spotRes.ok) {
              const spot = await spotRes.json();
              spotLat = spot.lat;
              spotLng = spot.lng;
              spotAddress = spot.shortName || spotAddress;
              spotFullAddress = spot.fullAddress || spotAddress;
              roadName = spot.roadName || '';
              sectorLabel = spot.sectorLabel || '';
              setLocation((prev) => ({
                ...prev,
                lat: spotLat,
                lng: spotLng,
                address: spotAddress,
              }));
            }
          } catch {
            // Fallback to current spot
          }
        }

        // Fetch fresh distance-sorted 20km hospitals for this exact road coordinate
        let spotHospitals = hospitals;
        try {
          const hospRes = await fetch(
            `/api/hospitals/nearby?lat=${spotLat}&lng=${spotLng}&radius=20000`
          );
          if (hospRes.ok) {
            const hospData = await hospRes.json();
            if (Array.isArray(hospData.hospitals)) {
              spotHospitals = hospData.hospitals;
              setHospitals(spotHospitals);
            }
          }
        } catch {
          // Use existing city hospitals list
        }

        const res = await fetch('/api/incidents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lat: spotLat,
            lng: spotLng,
            address: spotAddress,
            fullAddress: spotFullAddress,
            roadName,
            sectorLabel,
            cameraId: location.cameraId,
            hospitals: spotHospitals,
            ...payload,
          }),
        });
        const data = await res.json();
        const inc = data.incident;
        if (!inc) return;

        setIncidents((prev) => [inc, ...prev.filter((p) => p.id !== inc.id)]);
        setSelectedIncidentId(inc.id);

        // Auto-dispatch nearest AVAILABLE (non-full) 20km hospital after 4s countdown
        const availableHospital =
          inc.notifiedHospitals?.find((h) => !h.isFull) || inc.notifiedHospitals?.[0];
        const nearestIsFull = Boolean(
          inc.notifiedHospitals?.[0] && inc.notifiedHospitals[0].isFull && availableHospital?.id !== inc.notifiedHospitals[0].id
        );

        if (autoDispatch && availableHospital) {
          if (autoTimerRef.current) clearInterval(autoTimerRef.current);
          let secondsLeft = 4;
          setAutoCountdown({
            incidentId: inc.id,
            hospitalId: availableHospital.id,
            hospitalName: availableHospital.name,
            skippedName: nearestIsFull ? inc.notifiedHospitals[0].name : null,
            secondsLeft,
          });

          autoTimerRef.current = setInterval(() => {
            secondsLeft -= 1;
            if (secondsLeft <= 0) {
              clearInterval(autoTimerRef.current);
              autoTimerRef.current = null;
              handleDispatch(inc.id, availableHospital.id);
            } else {
              setAutoCountdown((prev) => (prev ? { ...prev, secondsLeft } : null));
            }
          }, 1000);
        }
      } catch (err) {
        console.error('Failed to report accident:', err);
      }
    },
    [location, hospitals, autoDispatch, handleDispatch]
  );

  const handleTelemetryUpdate = useCallback((stats) => {
    setTelemetryHistory((prev) => [
      ...prev.slice(-39),
      { ...stats, ts: Date.now() },
    ]);
  }, []);

  const handleAmbulanceArrived = useCallback(
    (incidentId) => {
      handleUpdateStatus(
        incidentId,
        'ARRIVED',
        'Ambulance arrived at the accident location.'
      );
    },
    [handleUpdateStatus]
  );

  const handleClearIncidents = async () => {
    await fetch('/api/incidents', { method: 'DELETE' });
    setIncidents([]);
    setSelectedIncidentId(null);
  };

  const handleCameraBasedActions = () => {
    setActiveTab('command');
    setAutoActionsEnabled(true);
    setAutoDispatch(true);
    setAutoRunId((n) => n + 1);
  };

  const handleSaveGeminiKey = (key) => {
    setGeminiKey(key);
    if (key) localStorage.setItem('drishti_gemini_key', key);
    else localStorage.removeItem('drishti_gemini_key');
  };

  const pendingAlertsCount = incidents.filter((i) => i.status === 'ALERT_SENT').length;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-[900] bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 min-h-16 flex flex-wrap items-center justify-between gap-2.5 sm:gap-4">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center shadow-xs">
              <Radio className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  DrishtiTraffic AI
                </h1>
                <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  INDIA LIVE · 20KM GRID
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 hidden sm:block">
                AI Accident Vision · Multi-Spot City Alerts & Hospital Capacity Dispatch
              </p>
            </div>
          </div>

          {/* Center Tabs */}
          <nav className="inline-flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              onClick={() => setActiveTab('command')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'command'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Live Command
            </button>
            <button
              onClick={() => setActiveTab('hospitals')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'hospitals'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Hospital className="w-3.5 h-3.5" />
              Hospital Portal
              {pendingAlertsCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {pendingAlertsCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                activeTab === 'analytics'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Analytics
            </button>
          </nav>

          {/* Right Corner Controls */}
          <div className="flex items-center gap-2">
            {/* Light / Dark / System Theme Switcher */}
            <div
              className="inline-flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700"
              role="group"
              aria-label="Theme mode"
            >
              {[
                { id: 'light', label: 'Light Mode', icon: Sun },
                { id: 'dark', label: 'Dark Mode', icon: Moon },
                { id: 'system', label: 'System Default', icon: Monitor },
              ].map((t) => {
                const Icon = t.icon;
                const active = themeMode === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    title={t.label}
                    onClick={() => setThemeMode(t.id)}
                    className={`p-1.5 rounded-lg text-xs transition cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}
            </div>

            <label className="hidden xl:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoDispatch}
                onChange={(e) => setAutoDispatch(e.target.checked)}
                className="accent-sky-600 rounded"
              />
              <Zap className="w-3.5 h-3.5 text-amber-500" />
              Auto-Dispatch
            </label>

            {!isInstalledApp && (
              <button
                onClick={handleInstallAppClick}
                title="Download and install DrishtiTraffic AI as a standalone desktop or mobile app"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold text-sky-700 dark:text-sky-300 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Install App</span>
              </button>
            )}

            <button
              onClick={() => setApiModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">APIs & Keys</span>
            </button>

            <button
              onClick={handleCameraBasedActions}
              title="Runs autonomous 4-way traffic camera monitoring: detects accidents automatically across city roads and alerts 20km hospitals"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer ${
                autoPhase === 'COLLISION_DETECTED'
                  ? 'bg-rose-600 hover:bg-rose-700 text-white'
                  : 'bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 text-white'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  autoPhase === 'COLLISION_DETECTED'
                    ? 'bg-white animate-ping'
                    : 'bg-emerald-400 animate-pulse'
                }`}
              />
              Camera Based Actions
            </button>
          </div>
        </div>
      </header>

      {/* Auto-Dispatch Countdown Notification Banner */}
      {autoCountdown && (
        <div className="bg-rose-600 text-white px-4 py-2.5">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium">
              <Ambulance className="w-4 h-4 animate-pulse" />
              <span>
                {autoCountdown.skippedName ? (
                  <>
                    <strong>{autoCountdown.skippedName}</strong> is FULL — allocating next available{' '}
                    <strong>{autoCountdown.hospitalName}</strong> in{' '}
                    <strong className="font-mono text-sm">{autoCountdown.secondsLeft}s</strong>...
                  </>
                ) : (
                  <>
                    Accident snapshot sent to <strong>{hospitals.length}</strong> hospitals within 20 km. Auto-dispatching{' '}
                    <strong>{autoCountdown.hospitalName}</strong> in{' '}
                    <strong className="font-mono text-sm">{autoCountdown.secondsLeft}s</strong>...
                  </>
                )}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() =>
                  handleDispatch(autoCountdown.incidentId, autoCountdown.hospitalId)
                }
                className="px-3 py-1 rounded-lg bg-white text-rose-700 font-semibold hover:bg-rose-50 cursor-pointer"
              >
                Dispatch Immediately
              </button>
              <button
                onClick={() => {
                  clearInterval(autoTimerRef.current);
                  setAutoCountdown(null);
                }}
                className="px-3 py-1 rounded-lg bg-rose-700 text-white font-medium hover:bg-rose-800 cursor-pointer"
              >
                Manual Select
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {activeTab === 'command' && (
          <>
            {/* Top 2-Column Command Grid: AI Camera + Real-Time India Map */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-5">
                <TrafficCameraStudio
                  location={location}
                  onAccidentDetected={handleAccidentDetected}
                  onTelemetryUpdate={handleTelemetryUpdate}
                  activeIncident={activeIncident}
                  geminiKey={geminiKey}
                  autoActionsEnabled={autoActionsEnabled}
                  autoRunId={autoRunId}
                  hospitalsReady={!hospitalsLoading}
                  onAutoPhaseChange={setAutoPhase}
                />
              </div>
              <div className="xl:col-span-7">
                <IndiaLiveMap
                  location={location}
                  onLocationChange={handleLocationChange}
                  hospitals={hospitals}
                  hospitalsLoading={hospitalsLoading}
                  hospitalsError={hospitalsError}
                  activeIncident={activeIncident}
                  cityIncidents={cityIncidents}
                  onDispatchFromHospital={handleDispatch}
                  onAmbulanceArrived={handleAmbulanceArrived}
                />
              </div>
            </div>

            {/* Bottom Command Strip: Active Incident + Nearest 20km Hospitals */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Active Incident Snapshot & Timeline */}
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Active Accident Request & Snapshot
                  </h3>
                  {activeIncident && (
                    <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                      {activeIncident.status}
                    </span>
                  )}
                </div>

                {!activeIncident ? (
                  <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    System monitoring traffic normally. Autonomous AI Camera will dispatch nearby 20 km hospitals automatically.
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex gap-3">
                      {activeIncident.imageUrl && (
                        <img
                          src={activeIncident.imageUrl}
                          alt="Captured accident frame"
                          className="w-36 h-24 object-cover rounded-xl border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-slate-900 dark:text-slate-100">
                            {activeIncident.id}
                          </span>
                          {activeIncident.location?.sectorLabel && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium">
                              {activeIncident.location.sectorLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                          {activeIncident.detection?.summary}
                        </p>
                        <p className="text-[11px] text-slate-700 dark:text-slate-200 font-medium flex items-start gap-1">
                          <MapPin className="w-3 h-3 text-rose-500 shrink-0 mt-0.5" />
                          <span className="line-clamp-2">
                            {activeIncident.location.fullAddress || activeIncident.location.address}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5">
                      {(activeIncident.timeline || []).slice(-3).map((item, i) => (
                        <div key={i} className="flex items-start gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                          <Clock className="w-3.5 h-3.5 text-sky-600 shrink-0 mt-0.5" />
                          <span>
                            <strong className="font-mono text-slate-700 dark:text-slate-200">
                              {new Date(item.time).toLocaleTimeString('en-IN')}:
                            </strong>{' '}
                            {item.event}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Nearby 20km Hospitals Quick Dispatch Cards */}
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Hospitals Within 20 km ({hospitals.length})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Auto-skips full hospitals and allocates remaining available hospitals
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('hospitals')}
                    className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    Open Hospital Portal →
                  </button>
                </div>

                {hospitals.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                    {hospitalsLoading
                      ? 'Querying OpenStreetMap for hospitals within 20 km...'
                      : 'No hospitals found within 20 km of this exact coordinate.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 overflow-y-auto pr-1">
                    {hospitals.slice(0, 8).map((h) => {
                      const isDispatchedHere = activeIncident?.dispatch?.hospitalId === h.id;
                      return (
                        <div
                          key={h.id}
                          className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${
                            isDispatchedHere
                              ? 'border-sky-300 dark:border-sky-800 bg-sky-50/60 dark:bg-sky-950/40'
                              : h.isFull
                              ? 'border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/20'
                              : 'border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {h.name}
                              </span>
                              {h.isFull && !isDispatchedHere && (
                                <span className="px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[9px] font-bold shrink-0">
                                  FULL
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              <span className="font-mono font-semibold text-sky-700 dark:text-sky-400">
                                {h.distanceKm} km
                              </span>
                              <span>~{h.estimatedEtaMin} min</span>
                              <span className="inline-flex items-center gap-0.5 truncate">
                                <Phone className="w-3 h-3" />
                                {h.phone}
                              </span>
                            </div>
                          </div>

                          {isDispatchedHere ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 text-white text-[11px] font-semibold shrink-0">
                              <CheckCircle2 className="w-3 h-3" />
                              Dispatched
                            </span>
                          ) : (
                            activeIncident?.status === 'ALERT_SENT' &&
                            !h.isFull && (
                              <button
                                onClick={() => handleDispatch(activeIncident.id, h.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-sky-600 hover:bg-sky-600 text-white text-[11px] font-semibold shrink-0 cursor-pointer transition"
                              >
                                Dispatch
                              </button>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {activeTab === 'hospitals' && (
          <HospitalPortal
            hospitals={hospitals}
            incidents={incidents}
            onDispatch={handleDispatch}
            onUpdateStatus={handleUpdateStatus}
            onToggleHospitalCapacity={handleToggleHospitalCapacity}
            onSelectIncident={setSelectedIncidentId}
            selectedIncidentId={selectedIncidentId}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            telemetryHistory={telemetryHistory}
            hospitals={hospitals}
            incidents={incidents}
            onClearIncidents={handleClearIncidents}
          />
        )}
      </main>

      <ApiKeysModal
        isOpen={apiModalOpen}
        onClose={() => setApiModalOpen(false)}
        geminiKey={geminiKey}
        onSaveGeminiKey={handleSaveGeminiKey}
      />

      {installModalOpen && (
        <div className="fixed inset-0 z-[1400] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 flex items-center justify-center">
                  <Smartphone className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Install DrishtiTraffic AI App
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Run as a standalone Desktop / Mobile App
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInstallModalOpen(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700 p-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Google Chrome / Microsoft Edge (Desktop & Android)
                </p>
                <p>Click the <strong>Install icon</strong> in the browser address bar (right side) or open browser menu → <strong>Cast, save, and share → Install DrishtiTraffic AI</strong>.</p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-700 p-3">
                <p className="font-semibold text-slate-900 dark:text-slate-100 mb-1">
                  Safari (macOS & iPhone/iPad)
                </p>
                <p>On macOS click <strong>File → Add to Dock</strong>. On iPhone/iPad tap <strong>Share → Add to Home Screen</strong>.</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
