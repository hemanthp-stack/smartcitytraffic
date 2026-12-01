import {
  Hospital,
  Phone,
  Ambulance,
  Clock,
  MapPin,
  CheckCircle2,
  AlertOctagon,
  ArrowRight,
  Ban,
} from 'lucide-react';

function StatusBadge({ status }) {
  const styles = {
    ALERT_SENT: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    DISPATCHED: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    EN_ROUTE: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800',
    ARRIVED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    RESOLVED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  };
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
        styles[status] || styles.ALERT_SENT
      }`}
    >
      {status.replace('_', ' ')}
    </span>
  );
}

export default function HospitalPortal({
  hospitals,
  incidents,
  onDispatch,
  onUpdateStatus,
  onToggleHospitalCapacity,
  onSelectIncident,
  selectedIncidentId,
}) {
  const fullCount = hospitals.filter((h) => h.isFull).length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Incoming Emergency Requests, Exact Addresses & Captured Images */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Hospital Emergency Dispatch Queue (20 km Radius)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Exact road addresses, captured AI snapshots, and automatic full-hospital failover
              </p>
            </div>
            <span className="text-xs font-mono font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
              {incidents.length} incident{incidents.length === 1 ? '' : 's'}
            </span>
          </div>

          {incidents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center">
              <AlertOctagon className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No active accident requests</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Autonomous AI Camera will transmit accident snapshots & exact street addresses here automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {incidents.map((inc) => {
                const isSelected = selectedIncidentId === inc.id;
                const nextAvailableHospital =
                  inc.notifiedHospitals?.find((h) => !h.isFull) || inc.notifiedHospitals?.[0];
                return (
                  <div
                    key={inc.id}
                    onClick={() => onSelectIncident?.(inc.id)}
                    className={`rounded-xl border p-3.5 transition cursor-pointer ${
                      isSelected
                        ? 'border-sky-400 bg-sky-50/30 dark:bg-sky-950/30 ring-1 ring-sky-200 dark:ring-sky-800'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row gap-3.5">
                      {/* Snapshot Evidence Image */}
                      <div className="sm:w-44 shrink-0">
                        {inc.imageUrl ? (
                          <img
                            src={inc.imageUrl}
                            alt={`Accident snapshot ${inc.id}`}
                            className="w-full h-28 object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-900"
                          />
                        ) : (
                          <div className="w-full h-28 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-400">
                            No Image
                          </div>
                        )}
                      </div>

                      {/* Request Metadata & Full Exact Address */}
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                              {inc.id}
                            </span>
                            <StatusBadge status={inc.status} />
                            {inc.location?.sectorLabel && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                                {inc.location.sectorLabel}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(inc.createdAt).toLocaleTimeString('en-IN')}
                          </span>
                        </div>

                        <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2">
                          {inc.detection?.summary}
                        </p>

                        {/* Exact Perfect Address */}
                        <div className="rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-700 dark:text-slate-300 flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {inc.location.fullAddress || inc.location.address}
                            </div>
                            <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                              GPS: {Number(inc.location.lat).toFixed(5)}, {Number(inc.location.lng).toFixed(5)}
                            </div>
                          </div>
                        </div>

                        {inc.dispatch?.skippedFullHospitals?.length > 0 && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-lg px-2.5 py-1">
                            Full capacity failover: skipped{' '}
                            <strong>{inc.dispatch.skippedFullHospitals.join(', ')}</strong> → allocated to{' '}
                            <strong>{inc.dispatch.hospitalName}</strong>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {inc.status === 'ALERT_SENT' && nextAvailableHospital && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDispatch(inc.id, nextAvailableHospital.id);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold transition cursor-pointer"
                            >
                              <Ambulance className="w-3.5 h-3.5" />
                              Allocate Available ({nextAvailableHospital.name.slice(0, 22)} ·{' '}
                              {nextAvailableHospital.distanceKm} km)
                            </button>
                          )}

                          {inc.dispatch && (
                            <div className="text-xs text-sky-700 dark:text-sky-300 font-medium flex items-center gap-1.5 bg-sky-50 dark:bg-sky-950/60 px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800">
                              <Ambulance className="w-3.5 h-3.5" />
                              {inc.dispatch.ambulanceUnit} from {inc.dispatch.hospitalName} ({inc.dispatch.distanceKm} km)
                            </div>
                          )}

                          {(inc.status === 'DISPATCHED' || inc.status === 'ARRIVED') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateStatus(inc.id, 'RESOLVED', 'Patient stabilized, hospital unit cleared & available.');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Mark Resolved
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Live 20km Hospital Network Directory with Full / Available Capacity Controls */}
      <div className="lg:col-span-5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                20 km Hospital Capacity & Allocation
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {hospitals.length - fullCount} available · {fullCount} full (auto-skipped on dispatch)
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              <Hospital className="w-3.5 h-3.5" />
              {hospitals.length}
            </span>
          </div>

          <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
            {hospitals.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No hospitals loaded yet for this coordinate.
              </p>
            ) : (
              hospitals.map((h, idx) => {
                const activeAlert = incidents.find((i) => i.status === 'ALERT_SENT');
                const isDispatched = incidents.some(
                  (i) => i.dispatch?.hospitalId === h.id && i.status !== 'RESOLVED'
                );
                return (
                  <div
                    key={h.id}
                    className={`rounded-xl border p-3 transition ${
                      h.isFull
                        ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20'
                        : isDispatched
                        ? 'border-sky-300 dark:border-sky-800 bg-sky-50/50 dark:bg-sky-950/30'
                        : 'border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                            #{idx + 1}
                          </span>
                          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[190px]">
                            {h.name}
                          </h3>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              h.isFull
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-200'
                            }`}
                          >
                            {h.isFull ? 'FULL' : 'AVAILABLE'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {h.address}
                        </p>
                        <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                          <span className="font-mono font-semibold text-sky-700 dark:text-sky-400">
                            {h.distanceKm} km
                          </span>
                          <span>ETA ~{h.estimatedEtaMin} min</span>
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-slate-400" />
                            {h.phone}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onToggleHospitalCapacity?.(h.id, !h.isFull)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold border transition cursor-pointer ${
                            h.isFull
                              ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-700 dark:text-amber-300 hover:bg-amber-50'
                          }`}
                        >
                          <Ban className="w-2.5 h-2.5" />
                          {h.isFull ? 'Set Ready' : 'Mark Full'}
                        </button>

                        {activeAlert && !h.isFull && (
                          <button
                            onClick={() => onDispatch(activeAlert.id, h.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-sky-600 hover:bg-sky-600 text-white text-[11px] font-semibold transition cursor-pointer"
                          >
                            Dispatch
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
