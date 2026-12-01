import { useState } from 'react';
import { X, KeyRound, CheckCircle2, Sparkles, ExternalLink } from 'lucide-react';

const FREE_PROVIDERS = [
  {
    name: 'Google Maps Live Traffic & Hybrid Tiles',
    role: 'Real-Time India Map & Live Road Traffic Conditions',
    status: 'Active (No API Key Needed)',
  },
  {
    name: 'OpenStreetMap & Overpass / Nominatim',
    role: 'Live 20 km Hospital Finder & Exact Street Address Lookup',
    status: 'Active (No API Key Needed)',
  },
  {
    name: 'OSRM Routing Engine',
    role: 'Real Indian Road Snapping & Ambulance Routing ETA',
    status: 'Active (No API Key Needed)',
  },
  {
    name: 'TensorFlow.js COCO-SSD',
    role: 'On-Device AI Camera Vehicle & Collision Detection',
    status: 'Active (No API Key Needed)',
  },
];

export default function ApiKeysModal({ isOpen, onClose, geminiKey, onSaveGeminiKey }) {
  const [draftKey, setDraftKey] = useState(geminiKey || '');
  const [testResult, setTestResult] = useState(null);

  if (!isOpen) return null;

  const handleSave = () => {
    onSaveGeminiKey(draftKey.trim());
    setTestResult({ ok: true, message: 'Saved locally in your browser.' });
  };

  return (
    <div className="fixed inset-0 z-[1400] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-xl w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <KeyRound className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                API Providers & Key Configuration
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All core India map, 20km hospital, routing & AI detection APIs work with zero keys
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="h-8 w-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
              Built-In Working APIs (Zero Key Required)
            </h3>
            <div className="space-y-2">
              {FREE_PROVIDERS.map((p) => (
                <div
                  key={p.name}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3 py-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.role}</div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-medium shrink-0">
                    <CheckCircle2 className="w-3 h-3" />
                    Active
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-slate-900/80 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <Sparkles className="w-4 h-4 text-sky-600" />
                Optional: Gemini 2.5 Flash Vision API Key
              </div>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-sky-600 dark:text-sky-400 hover:underline font-medium"
              >
                Get Free Key
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              The built-in TensorFlow.js AI already detects vehicles & collisions without any key. Optionally add your own Google AI Studio key for detailed cloud VLM severity triage on uploaded crash images.
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={draftKey}
                onChange={(e) => setDraftKey(e.target.value)}
                placeholder="Paste optional AIza... Gemini API key"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-mono outline-none focus:border-sky-500"
              />
              <button
                onClick={handleSave}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Key
              </button>
            </div>
            {testResult && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium">
                {testResult.message}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
