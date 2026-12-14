import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  MapPin,
  Play,
  Sparkles,
  X,
} from 'lucide-react';

interface MultiCityScannerModalProps {
  isOpen: boolean;
  defaultQuery: string;
  isRunning: boolean;
  progress: {
    current: number;
    total: number;
    activeArea: string;
    totalDiscovered: number;
    completedAreas: string[];
  } | null;
  onStartScan: (query: string, areas: string[]) => Promise<void>;
  onClose: () => void;
}

const AREA_PRESETS: { label: string; areas: string[] }[] = [
  {
    label: 'Mumbai Zones',
    areas: ['Andheri Mumbai', 'Bandra Mumbai', 'Powai Mumbai', 'Thane West', 'Navi Mumbai'],
  },
  {
    label: 'Delhi NCR',
    areas: ['South Delhi', 'Gurugram', 'Noida', 'Dwarka Delhi', 'Faridabad'],
  },
  {
    label: 'Bengaluru Tech Belt',
    areas: ['Indiranagar Bengaluru', 'Koramangala Bengaluru', 'Whitefield Bengaluru', 'HSR Layout Bengaluru', 'Jayanagar Bengaluru'],
  },
  {
    label: 'Austin Metro',
    areas: ['Downtown Austin TX', 'Round Rock TX', 'Cedar Park TX', 'South Congress Austin', 'Pflugerville TX'],
  },
];

export const MultiCityScannerModal: React.FC<MultiCityScannerModalProps> = ({
  isOpen,
  defaultQuery,
  isRunning,
  progress,
  onStartScan,
  onClose,
}) => {
  const [query, setQuery] = useState(defaultQuery || 'dental clinic');
  const [areasText, setAreasText] = useState(
    'Andheri Mumbai\nBandra Mumbai\nPowai Mumbai\nThane West'
  );

  if (!isOpen) return null;

  const parsedAreas = Array.from(
    new Set(
      areasText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  ).slice(0, 8);

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/50 flex items-center justify-center p-4"
      onClick={() => {
        if (!isRunning) onClose();
      }}
    >
      <div
        className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-blue-600" />
              Multi-City / Pincode Bulk Grid Scanner
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Sweep up to 8 cities, suburbs, or pincodes automatically and merge into one deduplicated master list.
            </p>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            aria-label="Close multi-city scanner"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Business Niche / Keyword
            </label>
            <input
              type="text"
              disabled={isRunning}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. dental clinic, real estate agency, beauty salon"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">
                Cities, Neighborhoods or Pincodes (one per line · max 8)
              </label>
              <span className="text-[11px] font-mono text-slate-500">
                {parsedAreas.length}/8 zones
              </span>
            </div>
            <textarea
              rows={5}
              disabled={isRunning}
              value={areasText}
              onChange={(e) => setAreasText(e.target.value)}
              placeholder={'Andheri Mumbai\nBandra Mumbai\nPowai Mumbai\nThane West'}
              className="w-full p-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50"
            />
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              <span className="text-[11px] text-slate-500">Quick presets:</span>
              {AREA_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isRunning}
                  onClick={() => setAreasText(preset.areas.join('\n'))}
                  className="px-2 py-1 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {progress && (
            <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-blue-950">
                <span className="inline-flex items-center gap-1.5">
                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  {isRunning
                    ? `Scanning ${progress.current}/${progress.total}: ${progress.activeArea}`
                    : `Sweep complete (${progress.completedAreas.length}/${progress.total} zones)`}
                </span>
                <span className="font-mono text-blue-700">
                  {progress.totalDiscovered} leads
                </span>
              </div>
              <div className="h-2 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      (progress.current / Math.max(1, progress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
              {progress.completedAreas.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {progress.completedAreas.map((area) => (
                    <span
                      key={area}
                      className="text-[10px] font-medium px-2 py-0.5 bg-white border border-blue-200 text-blue-800 rounded"
                    >
                      ✓ {area}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-blue-600 shrink-0" />
              Uses your active pre-scan &amp; social scraper settings automatically.
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={isRunning}
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={isRunning || !query.trim() || parsedAreas.length === 0}
                onClick={() => void onStartScan(query.trim(), parsedAreas)}
                className="px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isRunning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {isRunning ? 'Sweeping Zones...' : `Sweep ${parsedAreas.length} Zones`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
