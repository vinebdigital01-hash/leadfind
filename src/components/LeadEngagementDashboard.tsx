import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  Globe,
  Mail,
  MessageCircle,
  PhoneCall,
  Plus,
  StickyNote,
} from 'lucide-react';
import {
  BusinessLead,
  LeadInteraction,
  LeadInteractionType,
  LeadNotesState,
} from '../types/lead';

interface LeadEngagementDashboardProps {
  lead: BusinessLead;
  tracker: LeadNotesState | undefined;
  hasUnlimitedPlan: boolean;
  onRequireUpgrade: (reason: string) => void;
  onLogInteraction: (
    type: LeadInteractionType,
    summary: string,
    countsAsOutreach?: boolean
  ) => void;
  onMarkConverted: () => void;
}

function formatDateTimeShort(iso: string | null | undefined): string {
  if (!iso) return 'Not contacted';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not contacted';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getInteractionIcon(type: LeadInteraction['type']) {
  switch (type) {
    case 'email':
      return <Mail className="w-3.5 h-3.5 text-blue-600" />;
    case 'whatsapp':
      return <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />;
    case 'call':
      return <PhoneCall className="w-3.5 h-3.5 text-indigo-600" />;
    case 'social_scan':
      return <Globe className="w-3.5 h-3.5 text-slate-600" />;
    case 'status_change':
      return <CheckCircle2 className="w-3.5 h-3.5 text-amber-600" />;
    default:
      return <StickyNote className="w-3.5 h-3.5 text-slate-500" />;
  }
}

export const LeadEngagementDashboard: React.FC<LeadEngagementDashboardProps> = ({
  lead,
  tracker,
  hasUnlimitedPlan,
  onRequireUpgrade,
  onLogInteraction,
  onMarkConverted,
}) => {
  const [touchType, setTouchType] = useState<'call' | 'note'>('call');
  const [touchSummary, setTouchSummary] = useState('');

  const outreachCount = tracker?.outreachCount ?? 0;
  const lastContactedAt = tracker?.lastContactedAt ?? null;
  const isConverted = tracker?.status === 'booked';
  const convertedAt = tracker?.convertedAt ?? null;
  const interactions = [...(tracker?.interactions ?? [])].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  const handleAddTouch = (e: React.FormEvent) => {
    e.preventDefault();
    const text = touchSummary.trim();
    if (!text) return;
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Saving outreach logs & CRM notes requires a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }
    onLogInteraction(touchType, text, touchType === 'call');
    setTouchSummary('');
  };

  return (
    <section
      aria-labelledby="engagement-heading"
      className="pt-4 border-t border-slate-200 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Activity className="w-4 h-4 text-slate-700 shrink-0" />
          <h3
            id="engagement-heading"
            className="text-sm font-semibold text-slate-900"
          >
            Engagement & Pitch Lifecycle
          </h3>
        </div>

        <button
          type="button"
          onClick={onMarkConverted}
          className={`px-3 py-1 text-xs font-semibold rounded-md border transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
            isConverted
              ? 'bg-emerald-600 text-white border-emerald-600'
              : 'bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          {isConverted ? 'Converted (Booked)' : 'Mark as Converted'}
        </button>
      </div>

      {/* Engagement KPI Strip */}
      <div className="grid grid-cols-3 border border-slate-200 rounded-lg bg-slate-50/70 divide-x divide-slate-200">
        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500">
            Outreach Attempts
          </div>
          <div className="text-lg font-bold text-slate-900 mt-0.5 font-mono tabular-nums">
            {outreachCount}
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500">
            Last Contact
          </div>
          <div className="text-xs font-semibold text-slate-800 mt-1 truncate">
            {formatDateTimeShort(lastContactedAt)}
          </div>
        </div>

        <div className="p-3">
          <div className="text-[11px] font-medium text-slate-500">
            Conversion Status
          </div>
          <div
            className={`text-xs font-semibold mt-1 truncate ${
              isConverted ? 'text-emerald-700' : 'text-slate-700'
            }`}
          >
            {isConverted
              ? convertedAt
                ? `Booked · ${formatDateTimeShort(convertedAt)}`
                : 'Converted'
              : 'In Pipeline'}
          </div>
        </div>
      </div>

      {/* Log Quick Touchpoint */}
      <form onSubmit={handleAddTouch} className="flex items-center gap-2">
        <select
          value={touchType}
          onChange={(e) => setTouchType(e.target.value as 'call' | 'note')}
          aria-label="Touchpoint type"
          className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-slate-700 focus:outline-none cursor-pointer"
        >
          <option value="call">Call / Meeting</option>
          <option value="note">Activity Note</option>
        </select>
        <input
          type="text"
          value={touchSummary}
          onChange={(e) => setTouchSummary(e.target.value)}
          placeholder={`Log call outcome or follow-up for ${lead.name}...`}
          className="flex-1 h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
        />
        <button
          type="submit"
          disabled={!touchSummary.trim()}
          className="h-8 px-2.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Log
        </button>
      </form>

      {/* Interaction Timeline */}
      <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
        <div className="px-3 py-2 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between text-[11px] font-medium text-slate-500">
          <span>Interaction Timeline</span>
          <span className="font-mono tabular-nums">
            {interactions.length} event{interactions.length === 1 ? '' : 's'}
          </span>
        </div>

        {interactions.length === 0 ? (
          <div className="px-3.5 py-4 text-xs text-slate-500 flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>
              No outreach logged yet. Launch an email, WhatsApp, or call below to start tracking.
            </span>
          </div>
        ) : (
          <ul className="max-h-44 overflow-y-auto divide-y divide-slate-100">
            {interactions.map((item) => (
              <li
                key={item.id}
                className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className="mt-0.5 shrink-0">
                    {getInteractionIcon(item.type)}
                  </span>
                  <span className="text-slate-800 leading-snug break-words">
                    {item.summary}
                  </span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap shrink-0">
                  {formatDateTimeShort(item.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
