import React, { useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  MessageCircle,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { authorizedFetch } from '../firebase';
import {
  AgencyProfile,
  FollowUpSequenceItem,
  FollowUpStep,
  LeadNotesState,
  SavedSearchAlert,
} from '../types/lead';
import {
  getEmailProviderLabel,
  sanitizePhoneForWhatsApp,
} from '../utils/leadAudit';

interface GrowthSuiteViewProps {
  agency: AgencyProfile;
  sequences: FollowUpSequenceItem[];
  savedAlerts: SavedSearchAlert[];
  notesMap: Record<string, LeadNotesState>;
  checkingAlertId: string | null;
  currentQuery: string;
  currentLocation: string;
  onUpdateSequence: (
    seqId: string,
    updater: (seq: FollowUpSequenceItem) => FollowUpSequenceItem
  ) => void;
  onDeleteSequence: (seqId: string) => void;
  onLogSequenceOutreach: (
    leadId: string,
    channel: 'email' | 'whatsapp',
    summary: string
  ) => void;
  onSaveCurrentAlert: () => void;
  onCheckAlert: (alert: SavedSearchAlert) => Promise<void>;
  onDeleteAlert: (alertId: string) => void;
  onGoToDiscover: () => void;
}

export const GrowthSuiteView: React.FC<GrowthSuiteViewProps> = ({
  agency,
  sequences,
  savedAlerts,
  notesMap,
  checkingAlertId,
  currentQuery,
  currentLocation,
  onUpdateSequence,
  onDeleteSequence,
  onLogSequenceOutreach,
  onSaveCurrentAlert,
  onCheckAlert,
  onDeleteAlert,
  onGoToDiscover,
}) => {
  const [activeTab, setActiveTab] = useState<'sequences' | 'radar'>('sequences');
  const [sendingStepKey, setSendingStepKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const nowMs = Date.now();

  const handleDispatchStep = async (
    seq: FollowUpSequenceItem,
    step: FollowUpStep
  ) => {
    const key = `${seq.id}_${step.stepNumber}`;
    setNotice(null);

    if (step.channel === 'whatsapp') {
      const digits = sanitizePhoneForWhatsApp(seq.recipientPhone);
      if (!digits) {
        setNotice({
          type: 'error',
          text: `No phone number saved for ${seq.leadName}.`,
        });
        return;
      }
      if (agency.whatsappProvider === 'wa_link') {
        const waHref = `https://wa.me/${digits}?text=${encodeURIComponent(step.body)}`;
        const link = document.createElement('a');
        link.href = waHref;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        setSendingStepKey(key);
        try {
          const res = await authorizedFetch('/api/outreach/whatsapp', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              provider: agency.whatsappProvider,
              toPhone: digits,
              message: step.body,
              leadName: seq.leadName,
              config: {
                phoneNumberId: agency.whatsappPhoneNumberId,
                accessToken: agency.whatsappAccessToken,
                webhookUrl: agency.whatsappWebhookUrl,
                webhookToken: agency.whatsappWebhookToken,
              },
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          if (!res.ok || !data.ok) {
            setNotice({
              type: 'error',
              text: data.error || 'Failed to dispatch WhatsApp follow-up.',
            });
            return;
          }
        } finally {
          setSendingStepKey(null);
        }
      }
    } else {
      const toEmail = seq.recipientEmail.trim();
      if (!toEmail || !toEmail.includes('@')) {
        setNotice({
          type: 'error',
          text: `No valid email address found for ${seq.leadName}.`,
        });
        return;
      }

      if (agency.emailProvider === 'mailto') {
        const mailHref = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(
          step.subject
        )}&body=${encodeURIComponent(step.body)}`;
        const link = document.createElement('a');
        link.href = mailHref;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } else {
        setSendingStepKey(key);
        try {
          const res = await authorizedFetch('/api/outreach/email', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              provider: agency.emailProvider,
              to: toEmail,
              subject: step.subject,
              body: step.body,
              leadName: seq.leadName,
              senderName: agency.senderName,
              config: {
                resendApiKey: agency.resendApiKey,
                brevoApiKey: agency.brevoApiKey,
                mailjetApiKey: agency.mailjetApiKey,
                mailjetApiSecret: agency.mailjetApiSecret,
                mailtrapApiToken: agency.mailtrapApiToken,
                smtp2goApiKey: agency.smtp2goApiKey,
                fromEmail: agency.resendFromEmail,
                replyTo: agency.resendReplyTo,
                webhookUrl: agency.emailWebhookUrl,
                webhookToken: agency.emailWebhookToken,
              },
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          if (!res.ok || !data.ok) {
            setNotice({
              type: 'error',
              text: data.error || 'Failed to send sequence email.',
            });
            return;
          }
        } finally {
          setSendingStepKey(null);
        }
      }
    }

    const sentIso = new Date().toISOString();
    onUpdateSequence(seq.id, (cur) => {
      const updatedSteps = cur.steps.map((s) =>
        s.stepNumber === step.stepNumber ? { ...s, sentAt: sentIso } : s
      );
      const allSent = updatedSteps.every((s) => Boolean(s.sentAt));
      return {
        ...cur,
        steps: updatedSteps,
        status: allSent ? 'completed' : cur.status,
      };
    });
    onLogSequenceOutreach(
      seq.leadId,
      step.channel,
      `Sequence ${step.label} sent via ${
        step.channel === 'email'
          ? getEmailProviderLabel(agency.emailProvider)
          : 'WhatsApp'
      }`
    );
    setNotice({
      type: 'success',
      text: `${step.label} sent to ${seq.leadName}!`,
    });
  };

  const activeCount = sequences.filter((s) => {
    const crm = notesMap[s.leadId]?.status;
    return s.status === 'active' && crm !== 'replied' && crm !== 'booked';
  }).length;

  return (
    <div className="space-y-5">
      {/* Header & Sub-Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-blue-600" />
            Follow-Up Sequences &amp; New Business Radar
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Run 3-step Day 0 / Day 3 / Day 7 follow-up queues (auto-stops on reply or conversion) and track saved city searches for newly opened businesses.
          </p>
        </div>

        <div className="inline-flex p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setActiveTab('sequences')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'sequences'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            Follow-Up Queue ({activeCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('radar')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'radar'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            Saved Search Radar ({savedAlerts.length})
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between ${
            notice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs underline cursor-pointer ml-3"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeTab === 'sequences' ? (
        <div className="space-y-3">
          {sequences.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                No Leads Enrolled in Follow-Up Sequences Yet
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Open any lead in the Discover or Shortlist table and click{' '}
                <span className="font-semibold text-slate-700">
                  Enroll in 3-Step Follow-Up
                </span>{' '}
                to queue automated Day 0, Day 3, and Day 7 pitches that stop automatically when the client replies.
              </p>
              <button
                type="button"
                onClick={onGoToDiscover}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                Browse Leads to Enroll
              </button>
            </div>
          ) : (
            sequences.map((seq) => {
              const crmStatus = notesMap[seq.leadId]?.status ?? 'new';
              const autoStopped =
                crmStatus === 'replied' ||
                crmStatus === 'booked' ||
                seq.status === 'stopped_replied';
              const effectiveStatus = autoStopped ? 'stopped_replied' : seq.status;
              const nextPendingStep = seq.steps.find((s) => !s.sentAt) || null;

              return (
                <div
                  key={seq.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900 truncate">
                          {seq.leadName}
                        </h3>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                            effectiveStatus === 'stopped_replied'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : effectiveStatus === 'completed'
                                ? 'bg-slate-100 text-slate-700 border-slate-200'
                                : effectiveStatus === 'paused'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {effectiveStatus === 'stopped_replied'
                            ? `Auto-Stopped (${crmStatus === 'booked' ? 'Converted' : 'Replied'})`
                            : effectiveStatus === 'completed'
                              ? 'All 3 Steps Sent'
                              : effectiveStatus === 'paused'
                                ? 'Paused'
                                : 'Active Drip'}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span>{seq.category}</span>
                        {seq.recipientEmail && (
                          <span className="font-mono text-slate-700">
                            {seq.recipientEmail}
                          </span>
                        )}
                        {seq.recipientPhone && (
                          <span className="font-mono text-slate-600">
                            {seq.recipientPhone}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!autoStopped && effectiveStatus !== 'completed' && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSequence(seq.id, (cur) => ({
                              ...cur,
                              status: cur.status === 'paused' ? 'active' : 'paused',
                            }))
                          }
                          className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {effectiveStatus === 'paused' ? (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="w-3.5 h-3.5" />
                              Pause
                            </>
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteSequence(seq.id)}
                        aria-label={`Remove sequence for ${seq.leadName}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* 3-Step Timeline */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {seq.steps.map((step) => {
                      const isSent = Boolean(step.sentAt);
                      const isDue = !isSent && new Date(step.dueAt).getTime() <= nowMs;
                      const isNext = nextPendingStep?.stepNumber === step.stepNumber;
                      const isSending = sendingStepKey === `${seq.id}_${step.stepNumber}`;

                      return (
                        <div
                          key={step.stepNumber}
                          className={`p-3.5 rounded-xl border space-y-2 flex flex-col justify-between ${
                            isSent
                              ? 'bg-emerald-50/40 border-emerald-200'
                              : isDue && effectiveStatus === 'active'
                                ? 'bg-blue-50/40 border-blue-200'
                                : 'bg-slate-50/70 border-slate-200'
                          }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-slate-900">
                                {step.label}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500 inline-flex items-center gap-1">
                                {step.channel === 'email' ? (
                                  <Mail className="w-3 h-3" />
                                ) : (
                                  <MessageCircle className="w-3 h-3" />
                                )}
                                {step.channel === 'email' ? 'Email' : 'WhatsApp'}
                              </span>
                            </div>
                            <div className="text-[11px] font-medium text-slate-700 truncate">
                              {step.subject}
                            </div>
                            <p className="text-[11px] text-slate-500 line-clamp-3 whitespace-pre-line">
                              {step.body}
                            </p>
                          </div>

                          <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                            {isSent ? (
                              <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Sent {new Date(step.sentAt!).toLocaleDateString()}
                              </span>
                            ) : (
                              <>
                                <span className="text-[10px] font-mono text-slate-500">
                                  {isDue
                                    ? 'Due now'
                                    : `Due ${new Date(step.dueAt).toLocaleDateString()}`}
                                </span>
                                <button
                                  type="button"
                                  disabled={
                                    isSending ||
                                    effectiveStatus !== 'active' ||
                                    !isNext
                                  }
                                  onClick={() => void handleDispatchStep(seq, step)}
                                  className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  {isSending ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Send className="w-3 h-3" />
                                  )}
                                  {isSending ? 'Sending...' : 'Send Now'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-700">
              Current active search:{' '}
              <span className="font-bold text-slate-900">
                {currentQuery || 'dental clinic'}
              </span>{' '}
              in{' '}
              <span className="font-bold text-slate-900">
                {currentLocation || 'Current Map Area'}
              </span>
            </div>
            <button
              type="button"
              onClick={onSaveCurrentAlert}
              className="px-3.5 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Current Search to Radar
            </button>
          </div>

          {savedAlerts.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-2">
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 mx-auto flex items-center justify-center">
                <BellRing className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-slate-900">
                No Saved Search Radars Yet
              </h3>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Save any niche + city search to track newly opened businesses or freshly indexed social profiles without a website or GMB listing.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {savedAlerts.map((alert) => {
                const isChecking = checkingAlertId === alert.id;
                return (
                  <div
                    key={alert.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-slate-900 truncate">
                            {alert.label}
                          </h3>
                          {alert.lastNewCount > 0 && (
                            <span className="px-2 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 rounded">
                              +{alert.lastNewCount} NEW
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          Radius {(alert.radiusMeters / 1000).toFixed(0)} km · Tracking{' '}
                          <span className="font-mono font-semibold text-slate-700">
                            {alert.knownLeadKeys.length}
                          </span>{' '}
                          known businesses
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Last checked:{' '}
                          {new Date(alert.lastCheckedAt).toLocaleString()}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteAlert(alert.id)}
                        aria-label={`Delete saved alert ${alert.label}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {alert.lastNewNames.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                        <span className="font-semibold">Newly surfaced: </span>
                        {alert.lastNewNames.slice(0, 5).join(', ')}
                        {alert.lastNewNames.length > 5
                          ? ` +${alert.lastNewNames.length - 5} more`
                          : ''}
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isChecking}
                        onClick={() => void onCheckAlert(alert)}
                        className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {isChecking ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5" />
                        )}
                        {isChecking ? 'Checking for New Leads...' : 'Check Radar Now'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
