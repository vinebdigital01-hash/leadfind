import React, { useSyncExternalStore } from 'react';
import {
  Clock,
  Loader2,
  Pause,
  Play,
  Square,
  Sparkles,
} from 'lucide-react';
import { socialEnrichmentQueue } from '../utils/rateLimitQueue';

interface EnrichmentQueueBarProps {
  onStopQueue?: () => void;
}

export const EnrichmentQueueBar: React.FC<EnrichmentQueueBarProps> = ({
  onStopQueue,
}) => {
  const snapshot = useSyncExternalStore(
    socialEnrichmentQueue.subscribe,
    socialEnrichmentQueue.getSnapshot,
    socialEnrichmentQueue.getSnapshot
  );

  if (!snapshot.isActive) return null;

  const doneCount = snapshot.completed + snapshot.failed;
  const totalCount = Math.max(
    snapshot.total,
    doneCount + snapshot.inFlight + snapshot.queued
  );
  const progressPct =
    totalCount > 0 ? Math.min(100, Math.round((doneCount / totalCount) * 100)) : 0;

  const isRateLimited =
    snapshot.cooldownSeconds > 0 && snapshot.cooldownReason === 'rate_limit';
  const isPacingWait =
    snapshot.cooldownSeconds > 0 && snapshot.cooldownReason === 'pacing';

  const handleStop = () => {
    socialEnrichmentQueue.clearQueued('Stopped by user');
    onStopQueue?.();
  };

  const containerStyle = isRateLimited
    ? 'bg-amber-50/90 border-amber-200 text-amber-950'
    : snapshot.paused
      ? 'bg-slate-50 border-slate-200 text-slate-800'
      : 'bg-indigo-50/75 border-indigo-200 text-slate-900';

  const barStyle = isRateLimited
    ? 'bg-amber-500'
    : snapshot.paused
      ? 'bg-slate-400'
      : 'bg-indigo-600';

  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${containerStyle}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {isRateLimited || isPacingWait ? (
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
          ) : snapshot.paused ? (
            <Pause className="w-4 h-4 text-slate-500 shrink-0" />
          ) : snapshot.inFlight > 0 ? (
            <Loader2 className="w-4 h-4 text-indigo-600 animate-spin shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="font-semibold">
                {isRateLimited
                  ? `Rate-limit cooldown (${snapshot.cooldownSeconds}s)`
                  : snapshot.paused
                    ? 'Enrichment queue paused'
                    : isPacingWait
                      ? `Pacing enrichment (${snapshot.cooldownSeconds}s)`
                      : 'Enriching emails & socials'}
              </span>
              {totalCount > 0 && (
                <span className="font-mono font-semibold tabular-nums text-[11px] opacity-80">
                  {doneCount}/{totalCount}
                </span>
              )}
              {snapshot.queued > 0 && (
                <span className="text-[11px] opacity-70">
                  · {snapshot.queued} queued
                </span>
              )}
            </div>

            <div className="text-[11px] opacity-80 truncate mt-0.5">
              {snapshot.lastNotice
                ? snapshot.lastNotice
                : snapshot.activeLabel
                  ? `Scanning: ${snapshot.activeLabel}`
                  : 'Pacing requests safely within API limits'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {snapshot.paused ? (
            <button
              type="button"
              onClick={() => socialEnrichmentQueue.resume()}
              className="px-2.5 py-1 rounded-lg bg-slate-900 text-white hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Play className="w-3 h-3" />
              Resume
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                socialEnrichmentQueue.pause(
                  'Paused by user — click Resume to continue remaining leads.'
                )
              }
              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Pause className="w-3 h-3" />
              Pause
            </button>
          )}
          <button
            type="button"
            onClick={handleStop}
            className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-red-700 hover:border-red-200 hover:bg-red-50 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            title="Stop queued enrichment requests"
          >
            <Square className="w-3 h-3" />
            Stop
          </button>
        </div>
      </div>

      {totalCount > 0 && (
        <div className="mt-2 h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barStyle}`}
            style={{ width: `${Math.max(4, progressPct)}%` }}
          />
        </div>
      )}
    </div>
  );
};
