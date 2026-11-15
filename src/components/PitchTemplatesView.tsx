import React, { useState } from 'react';
import { Check, Copy, Lock, Settings2 } from 'lucide-react';
import {
  AgencyProfile,
  BusinessLead,
  PitchChannel,
  PitchServiceFocus,
} from '../types/lead';
import {
  AGENCY_PITCH_SERVICES,
  buildPitchCopy,
} from '../utils/leadAudit';

interface PitchTemplatesViewProps {
  agency: AgencyProfile;
  leads: BusinessLead[];
  hasUnlimitedPlan: boolean;
  onRequireUpgrade: (reason: string) => void;
  onOpenSettings: () => void;
  onGoToDiscover: () => void;
}

export const PitchTemplatesView: React.FC<PitchTemplatesViewProps> = ({
  agency,
  leads,
  hasUnlimitedPlan,
  onRequireUpgrade,
  onOpenSettings,
  onGoToDiscover,
}) => {
  const [channel, setChannel] = useState<PitchChannel>('whatsapp');
  const [serviceFocus, setServiceFocus] = useState<PitchServiceFocus>('auto');
  const [selectedLeadId, setSelectedLeadId] = useState<string>(
    leads.find((l) => !l.hasWebsite)?.id || leads[0]?.id || ''
  );
  const [copied, setCopied] = useState(false);

  const previewLead =
    leads.find((l) => l.id === selectedLeadId) ||
    leads.find((l) => !l.hasWebsite) ||
    leads[0];

  const pitch = previewLead
    ? buildPitchCopy(previewLead, channel, agency, serviceFocus)
    : null;

  const handleCopy = async () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Copying & launching agency outreach scripts requires a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }
    if (!pitch) return;
    const text =
      channel === 'email' && pitch.subject
        ? `Subject: ${pitch.subject}\n\n${pitch.body}`
        : pitch.body;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Agency Pitch Playbook
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Sending as <strong className="text-slate-800">{agency.senderName}</strong>{' '}
            from <strong className="text-slate-800">{agency.agencyName}</strong> ·{' '}
            Email:{' '}
            <strong className="text-slate-800">
              {agency.emailProvider === 'resend'
                ? 'Resend API'
                : agency.emailProvider === 'custom_webhook'
                  ? 'Webhook API'
                  : 'Mail App'}
            </strong>
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings2 className="w-3.5 h-3.5" />
          Edit Profile & Outreach APIs
        </button>
      </div>

      {/* Agency Service Catalog Overview */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="text-xs font-semibold text-slate-700 mb-3">
          Agency Services Ready to Pitch ({AGENCY_PITCH_SERVICES.length - 1} Tracks)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {AGENCY_PITCH_SERVICES.filter((s) => s.id !== 'auto').map((svc) => (
            <button
              key={svc.id}
              type="button"
              onClick={() => setServiceFocus(svc.id)}
              className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                serviceFocus === svc.id
                  ? 'border-slate-900 bg-slate-50'
                  : 'border-slate-200 hover:border-slate-300 bg-white'
              }`}
            >
              <div className="text-xs font-semibold text-slate-900">
                {svc.label}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                {svc.shortDesc}
              </div>
            </button>
          ))}
        </div>
      </div>

      {!previewLead ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h3 className="text-base font-semibold text-slate-900">
            Scan businesses to preview live pitches
          </h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Run a location scan first so you can test tailored WhatsApp, Email,
            and Call scripts directly against real discovered businesses.
          </p>
          <button
            type="button"
            onClick={onGoToDiscover}
            className="mt-4 px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            Go to Lead Discovery
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="preview-lead-select"
                  className="text-xs font-medium text-slate-600 whitespace-nowrap"
                >
                  Lead:
                </label>
                <select
                  id="preview-lead-select"
                  value={previewLead.id}
                  onChange={(e) => setSelectedLeadId(e.target.value)}
                  className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 max-w-[220px] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                >
                  {leads.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.hasWebsite ? l.gmbStatusLabel : 'No Website'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="preview-service-select"
                  className="text-xs font-medium text-slate-600 whitespace-nowrap"
                >
                  Pitch Service:
                </label>
                <select
                  id="preview-service-select"
                  value={serviceFocus}
                  onChange={(e) =>
                    setServiceFocus(e.target.value as PitchServiceFocus)
                  }
                  className="h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 max-w-[240px] focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                >
                  {AGENCY_PITCH_SERVICES.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="inline-flex p-1 bg-slate-100 rounded-lg self-start">
              {(
                [
                  { id: 'whatsapp', label: 'WhatsApp' },
                  { id: 'email', label: 'Email' },
                  { id: 'call', label: 'Call Script' },
                ] as { id: PitchChannel; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setChannel(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    channel === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {channel === 'email' && pitch?.subject && (
            <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <span className="text-slate-500 font-medium">Subject: </span>
              <span className="text-slate-900 font-semibold">{pitch.subject}</span>
            </div>
          )}

          <pre className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 whitespace-pre-wrap font-sans leading-relaxed">
            {pitch?.body}
          </pre>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied Script
                </>
              ) : (
                <>
                  {!hasUnlimitedPlan ? (
                    <Lock className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  Copy Script
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
