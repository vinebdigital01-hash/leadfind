import React, { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  MailCheck,
  Pause,
  Play,
  ShieldCheck,
  Square,
  X,
  XCircle,
} from 'lucide-react';
import {
  BusinessLead,
  EmailVerificationResult,
  LeadNotesState,
} from '../types/lead';
import { verifyEmailsBatch } from '../utils/growthTools';
import { emailVerifyQueue } from '../utils/rateLimitQueue';

interface BulkEmailVerifierModalProps {
  isOpen: boolean;
  leads: BusinessLead[];
  notesMap: Record<string, LeadNotesState>;
  onClose: () => void;
}

export const BulkEmailVerifierModal: React.FC<BulkEmailVerifierModalProps> = ({
  isOpen,
  leads,
  notesMap,
  onClose,
}) => {
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<EmailVerificationResult[]>([]);
  const [progress, setProgress] = useState<{ processed: number; total: number }>({
    processed: 0,
    total: 0,
  });
  const [filterStatus, setFilterStatus] = useState<'all' | 'valid' | 'risky' | 'invalid'>('all');
  const [copiedValid, setCopiedValid] = useState(false);
  const activeTagRef = useRef<string | null>(null);

  const queueSnapshot = useSyncExternalStore(
    emailVerifyQueue.subscribe,
    emailVerifyQueue.getSnapshot,
    emailVerifyQueue.getSnapshot
  );

  const leadEmailRows = useMemo(() => {
    const map = new Map<string, { email: string; leadName: string; category: string }>();
    leads.forEach((lead) => {
      const tracker = notesMap[lead.id];
      const email = (
        tracker?.ownerEmail ||
        tracker?.customEmail ||
        lead.socialEnrichment?.ownerEmail ||
        lead.socialEnrichment?.email ||
        lead.socialEnrichment?.emails?.[0] ||
        ''
      )
        .trim()
        .toLowerCase();
      if (email && email.includes('@') && !map.has(email)) {
        map.set(email, { email, leadName: lead.name, category: lead.category });
      }
    });
    return Array.from(map.values());
  }, [leads, notesMap]);

  if (!isOpen) return null;

  const handleRunVerify = async () => {
    if (leadEmailRows.length === 0) return;
    if (activeTagRef.current) {
      emailVerifyQueue.clearByTag(activeTagRef.current, 'Starting new batch');
    }
    const batchTag = `bulk_verify_${Date.now()}`;
    activeTagRef.current = batchTag;
    setIsVerifying(true);
    setError(null);
    setNotice(null);
    setResults([]);
    setProgress({ processed: 0, total: leadEmailRows.length });

    const res = await verifyEmailsBatch(
      leadEmailRows.map((r) => r.email),
      {
        priority: 'normal',
        chunkSize: 25,
        tag: batchTag,
        onChunkProgress: ({ processed, total, allResults }) => {
          setProgress({ processed, total });
          setResults(allResults);
        },
      }
    );

    if (activeTagRef.current === batchTag) {
      activeTagRef.current = null;
      setIsVerifying(false);
    }

    if (res.results.length > 0) {
      setResults(res.results);
    }
    if (res.cancelled) {
      setNotice(
        `Verification stopped. Kept ${res.results.length} completed result${
          res.results.length === 1 ? '' : 's'
        }.`
      );
      return;
    }
    if (!res.ok || res.error) {
      setError(res.error || 'Verification failed.');
    }
  };

  const handleStopVerify = () => {
    if (activeTagRef.current) {
      emailVerifyQueue.clearByTag(activeTagRef.current, 'Stopped by user');
    } else {
      emailVerifyQueue.clearQueued('Stopped by user');
    }
  };

  const progressPct =
    progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : 0;

  const counts = {
    valid: results.filter((r) => r.status === 'valid').length,
    risky: results.filter((r) => r.status === 'risky').length,
    invalid: results.filter((r) => r.status === 'invalid').length,
  };

  const visibleResults =
    filterStatus === 'all'
      ? results
      : results.filter((r) => r.status === filterStatus);

  const validEmails = results
    .filter((r) => r.status === 'valid' || r.status === 'risky')
    .map((r) => r.email);

  const handleCopySafe = async () => {
    if (validEmails.length === 0) return;
    await navigator.clipboard.writeText(validEmails.join('\n'));
    setCopiedValid(true);
    setTimeout(() => setCopiedValid(false), 1800);
  };

  const handleDownloadCsv = () => {
    if (results.length === 0) return;
    const rows = [
      ['Business', 'Email', 'Status', 'MX Record', 'Reason'],
      ...results.map((r) => {
        const meta = leadEmailRows.find((item) => item.email === r.email);
        return [
          meta?.leadName || '',
          r.email,
          r.status,
          r.mxHost || 'None',
          r.reason,
        ];
      }),
    ];
    const csv = rows
      .map((line) => line.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `verified-emails-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <MailCheck className="w-4 h-4 text-emerald-600" />
              Bulk Email Verifier (Live DNS MX &amp; Bounce Check)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Paced in safe batches of 25 with automatic rate-limit protection before sending via Brevo, Mailjet, Mailtrap, SMTP2GO, or Resend.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close email verifier"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5">
            <div className="text-xs text-slate-700">
              <span className="font-bold text-slate-900 font-mono">
                {leadEmailRows.length}
              </span>{' '}
              unique lead email{leadEmailRows.length === 1 ? '' : 's'} ready to verify
              {leadEmailRows.length > 25 && (
                <span className="text-slate-500">
                  {' '}
                  ({Math.ceil(leadEmailRows.length / 25)} queued batches)
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {isVerifying && (
                <>
                  {queueSnapshot.paused ? (
                    <button
                      type="button"
                      onClick={() => emailVerifyQueue.resume()}
                      className="px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => emailVerifyQueue.pause('Email verification paused.')}
                      className="px-3 py-2 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleStopVerify}
                    className="px-3 py-2 text-xs font-semibold bg-white border border-red-200 text-red-700 rounded-lg hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop
                  </button>
                </>
              )}
              {!isVerifying && (
                <button
                  type="button"
                  disabled={leadEmailRows.length === 0}
                  onClick={() => void handleRunVerify()}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verify All Emails Now
                </button>
              )}
            </div>
          </div>

          {isVerifying && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-2 ${
                queueSnapshot.cooldownSeconds > 0
                  ? 'bg-amber-50 border-amber-200 text-amber-950'
                  : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {queueSnapshot.cooldownSeconds > 0 ? (
                    <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  ) : queueSnapshot.paused ? (
                    <Pause className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  ) : (
                    <Loader2 className="w-3.5 h-3.5 text-emerald-600 animate-spin shrink-0" />
                  )}
                  <span className="font-semibold truncate">
                    {queueSnapshot.cooldownSeconds > 0
                      ? `Rate-limit cooldown (${queueSnapshot.cooldownSeconds}s) — auto-resuming`
                      : queueSnapshot.paused
                        ? 'Verification paused'
                        : queueSnapshot.activeLabel
                          ? `Checking ${queueSnapshot.activeLabel}...`
                          : 'Checking MX records...'}
                  </span>
                </div>
                <span className="font-mono font-semibold tabular-nums shrink-0">
                  {progress.processed}/{progress.total}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-black/10 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    queueSnapshot.cooldownSeconds > 0
                      ? 'bg-amber-500'
                      : 'bg-emerald-600'
                  }`}
                  style={{ width: `${Math.max(5, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
              {notice}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {error}
            </div>
          )}

          {results.length > 0 && (
            <>
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <button
                  type="button"
                  onClick={() => setFilterStatus(filterStatus === 'valid' ? 'all' : 'valid')}
                  className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                    filterStatus === 'valid'
                      ? 'bg-emerald-50 border-emerald-400'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-lg font-bold font-mono text-emerald-700">
                    {counts.valid}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">
                    Valid (MX OK)
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterStatus(filterStatus === 'risky' ? 'all' : 'risky')}
                  className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                    filterStatus === 'risky'
                      ? 'bg-amber-50 border-amber-400'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-lg font-bold font-mono text-amber-700">
                    {counts.risky}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">
                    Role-Based (info@)
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterStatus(filterStatus === 'invalid' ? 'all' : 'invalid')}
                  className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                    filterStatus === 'invalid'
                      ? 'bg-red-50 border-red-400'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-lg font-bold font-mono text-red-700">
                    {counts.invalid}
                  </div>
                  <div className="text-[11px] font-medium text-slate-600">
                    Invalid / Bounce
                  </div>
                </button>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {visibleResults.map((item) => {
                  const meta = leadEmailRows.find((r) => r.email === item.email);
                  return (
                    <div
                      key={item.email}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900 truncate">
                          {item.email}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {meta?.leadName ? `${meta.leadName} · ` : ''}
                          {item.reason}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold text-[11px] inline-flex items-center gap-1 shrink-0 ${
                          item.status === 'valid'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : item.status === 'risky'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {item.status === 'valid' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : item.status === 'risky' ? (
                          <AlertTriangle className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        {item.status === 'valid'
                          ? 'Valid'
                          : item.status === 'risky'
                            ? 'Role Inbox'
                            : 'Invalid'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={validEmails.length === 0}
                  onClick={() => void handleCopySafe()}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedValid ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedValid
                    ? 'Copied Clean Emails'
                    : `Copy Deliverable (${validEmails.length})`}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsv}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Verification CSV
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
