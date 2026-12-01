import { useState } from 'react';
import {
  BarChart3,
  Clock,
  Activity,
  ShieldAlert,
  Hospital,
  Trash2,
  X,
} from 'lucide-react';

export default function AnalyticsView({
  telemetryHistory,
  hospitals,
  incidents,
  onClearIncidents,
}) {
  const [previewImage, setPreviewImage] = useState(null);

  const avgSpeed =
    telemetryHistory.length > 0
      ? Math.round(
          telemetryHistory.reduce((acc, t) => acc + t.avgSpeedKmh, 0) / telemetryHistory.length
        )
      : 42;

  const avgCongestion =
    telemetryHistory.length > 0
      ? Math.round(
          telemetryHistory.reduce((acc, t) => acc + t.congestionPct, 0) / telemetryHistory.length
        )
      : 28;

  const dispatchedCount = incidents.filter((i) => i.dispatch).length;
  const avgEta =
    dispatchedCount > 0
      ? Math.round(
          incidents
            .filter((i) => i.dispatch)
            .reduce((acc, i) => acc + (i.dispatch.etaMin || 5), 0) / dispatchedCount
        )
      : 0;

  const chartData = telemetryHistory.slice(-24);
  const svgW = 540;
  const svgH = 130;
  const speedPoints = chartData
    .map((pt, i) => {
      const x = chartData.length <= 1 ? 0 : (i / (chartData.length - 1)) * svgW;
      const y = svgH - Math.min(1, Math.max(0, pt.avgSpeedKmh / 80)) * (svgH - 20) - 10;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const congPoints = chartData
    .map((pt, i) => {
      const x = chartData.length <= 1 ? 0 : (i / (chartData.length - 1)) * svgW;
      const y = svgH - Math.min(1, Math.max(0, pt.congestionPct / 100)) * (svgH - 20) - 10;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <div className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>Avg Corridor Speed</span>
            <Activity className="w-4 h-4 text-sky-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono">
            {avgSpeed} km/h
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Congestion index: {avgCongestion}%
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>20km Hospital Coverage</span>
            <Hospital className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono">
            {hospitals.length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Verified OSM facilities nearby
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>Accidents Detected</span>
            <ShieldAlert className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono">
            {incidents.length}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {dispatchedCount} ambulances dispatched
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1">
            <span>Avg Ambulance ETA</span>
            <Clock className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 font-mono">
            {avgEta ? `${avgEta} min` : '—'}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            Real OSRM India road routing
          </p>
        </div>
      </div>

      {/* Live Traffic Speed & Congestion Trend */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-sky-600" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Real-Time Traffic Speed & Congestion Telemetry
            </h3>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-600" />
              Avg Speed (km/h)
            </span>
            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
              Congestion (%)
            </span>
          </div>
        </div>

        {chartData.length < 2 ? (
          <div className="h-32 flex items-center justify-center text-xs text-slate-400">
            Collecting live camera telemetry samples...
          </div>
        ) : (
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-36 overflow-visible">
            <line x1="0" y1={svgH - 10} x2={svgW} y2={svgH - 10} stroke="#334155" strokeOpacity="0.35" strokeWidth="1" />
            <line x1="0" y1={svgH / 2} x2={svgW} y2={svgH / 2} stroke="#475569" strokeOpacity="0.2" strokeDasharray="4 4" strokeWidth="1" />
            <polyline
              fill="none"
              stroke="#0284c7"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={speedPoints}
            />
            <polyline
              fill="none"
              stroke="#f43f5e"
              strokeWidth="2"
              strokeDasharray="5 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={congPoints}
            />
          </svg>
        )}
      </div>

      {/* Incident Evidence Archive */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Accident Evidence & Hospital Dispatch Log
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Every detected accident, exact road address, captured photo, and allocated hospital
            </p>
          </div>
          {incidents.length > 0 && (
            <button
              onClick={onClearIncidents}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:text-rose-700 dark:hover:text-rose-300 text-slate-600 dark:text-slate-300 text-xs font-medium transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear History
            </button>
          )}
        </div>

        {incidents.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
            No logged incidents yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                  <th className="py-2 pr-3">Snapshot</th>
                  <th className="py-2 pr-3">Incident ID</th>
                  <th className="py-2 pr-3">Exact Road Address</th>
                  <th className="py-2 pr-3">20km Alerts</th>
                  <th className="py-2 pr-3">Allocated Hospital</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {incidents.map((inc) => (
                  <tr key={inc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                    <td className="py-2.5 pr-3">
                      {inc.imageUrl ? (
                        <img
                          src={inc.imageUrl}
                          alt={inc.id}
                          onClick={() => setPreviewImage(inc.imageUrl)}
                          className="w-20 h-12 object-cover rounded-lg border border-slate-200 dark:border-slate-700 cursor-zoom-in"
                        />
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-slate-800 dark:text-slate-200">
                      <div>{inc.id}</div>
                      <div className="text-[10px] font-normal text-slate-400">
                        {new Date(inc.createdAt).toLocaleString('en-IN')}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 max-w-[260px] text-slate-600 dark:text-slate-300">
                      <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                        {inc.location.fullAddress || inc.location.address}
                      </div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {Number(inc.location.lat).toFixed(4)}, {Number(inc.location.lng).toFixed(4)}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                      {inc.notifiedHospitals?.length || 0} hospitals
                    </td>
                    <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                      {inc.dispatch ? (
                        <div>
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {inc.dispatch.hospitalName}
                          </div>
                          <div className="text-[11px] text-sky-700 dark:text-sky-400">
                            {inc.dispatch.ambulanceUnit} · {inc.dispatch.distanceKm} km
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">Awaiting dispatch</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {inc.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Image Preview Lightbox */}
      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-[1500] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="relative max-w-3xl w-full bg-white dark:bg-slate-900 rounded-2xl overflow-hidden shadow-2xl">
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute top-3 right-3 h-8 w-8 rounded-full bg-slate-900/80 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={previewImage} alt="Accident Evidence" className="w-full h-auto" />
          </div>
        </div>
      )}
    </div>
  );
}
