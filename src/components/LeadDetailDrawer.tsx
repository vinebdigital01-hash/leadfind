import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Image as ImageIcon,
  Linkedin,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  User,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { authorizedFetch } from '../firebase';
import {
  AgencyProfile,
  BusinessLead,
  EmailVerificationResult,
  LeadInteractionType,
  LeadNotesState,
  LeadStatus,
  LeadTag,
  PitchChannel,
  PitchServiceFocus,
  TechStackAuditResult,
} from '../types/lead';
import {
  AGENCY_PITCH_SERVICES,
  buildPitchCopy,
  calculateLeadScore,
  getEmailProviderLabel,
  sanitizePhoneForWhatsApp,
} from '../utils/leadAudit';
import { runTechStackAudit, verifyEmailsBatch } from '../utils/growthTools';
import { buildVineSitesHandoffUrl } from '../utils/vineSites';
import { BrandedAuditReportModal } from './BrandedAuditReportModal';
import { LeadEngagementDashboard } from './LeadEngagementDashboard';
import { LeadTagPicker } from './LeadTagPicker';

interface LeadDetailDrawerProps {
  lead: BusinessLead | null;
  userId?: string | null;
  agency: AgencyProfile;
  tracker: LeadNotesState | undefined;
  hasUnlimitedPlan: boolean;
  canShowDiscoveryFeatures?: boolean;
  isEnrolledInSequence?: boolean;
  onRequireUpgrade: (reason: string) => void;
  onClose: () => void;
  onUpdateTracker: (leadId: string, patch: Partial<LeadNotesState>) => void;
  onLogInteraction: (
    leadId: string,
    type: LeadInteractionType,
    summary: string,
    countsAsOutreach?: boolean
  ) => void;
  onMarkConverted: (leadId: string) => void;
  onOpenAgencySettings: (tab?: 'identity' | 'email' | 'whatsapp') => void;
  onScanLeadSocials: (lead: BusinessLead) => Promise<void>;
  onEnrollSequence?: (
    lead: BusinessLead,
    recipientEmail: string,
    channel: 'email' | 'whatsapp',
    ownerName?: string | null
  ) => void;
  availableTags?: LeadTag[];
  onToggleLeadTag?: (leadId: string, tag: LeadTag) => void;
  onCreateCustomTag?: (leadId: string, tag: LeadTag) => void;
}

const STATUS_OPTIONS: { value: LeadStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'shortlisted', label: 'Shortlisted' },
  { value: 'pitched', label: 'Pitched' },
  { value: 'replied', label: 'Replied' },
  { value: 'booked', label: 'Converted' },
];

const aiSummaryCache = new Map<
  string,
  { summary: string; iceBreaker: string; recommendedService: string }
>();

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({
  lead,
  userId,
  agency,
  tracker,
  hasUnlimitedPlan,
  canShowDiscoveryFeatures,
  isEnrolledInSequence,
  onRequireUpgrade,
  onClose,
  onUpdateTracker,
  onLogInteraction,
  onMarkConverted,
  onOpenAgencySettings,
  onScanLeadSocials,
  onEnrollSequence,
  availableTags = [],
  onToggleLeadTag,
  onCreateCustomTag,
}) => {
  const showDiscovery = canShowDiscoveryFeatures ?? hasUnlimitedPlan;
  const [channel, setChannel] = useState<PitchChannel>('whatsapp');
  const [serviceFocus, setServiceFocus] = useState<PitchServiceFocus>('auto');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [copied, setCopied] = useState(false);
  const [photoIdx, setPhotoIdx] = useState(0);
  const [failedPhotoUrls, setFailedPhotoUrls] = useState<Record<string, boolean>>({});

  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [isSendingWa, setIsSendingWa] = useState(false);
  const [dispatchNotice, setDispatchNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [aiBrief, setAiBrief] = useState<{
    summary: string;
    iceBreaker: string;
    recommendedService: string;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiCopied, setAiCopied] = useState(false);
  const [draftStatus, setDraftStatus] = useState<LeadStatus>('new');
  const [draftNotes, setDraftNotes] = useState('');
  const [notesSavedToast, setNotesSavedToast] = useState(false);

  const [techAudit, setTechAudit] = useState<TechStackAuditResult | null>(null);
  const [techAuditLoading, setTechAuditLoading] = useState(false);
  const [techAuditError, setTechAuditError] = useState<string | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [emailVerifyResult, setEmailVerifyResult] =
    useState<EmailVerificationResult | null>(null);
  const [emailVerifyLoading, setEmailVerifyLoading] = useState(false);

  useEffect(() => {
    if (!lead) return;
    setPhotoIdx(0);
    setFailedPhotoUrls({});
    setDispatchNotice(null);
    setNotesSavedToast(false);
    setTechAudit(null);
    setTechAuditError(null);
    setTechAuditLoading(false);
    setReportModalOpen(false);
    setEmailVerifyResult(null);
    setEmailVerifyLoading(false);
    setDraftStatus(tracker?.status ?? 'new');
    setDraftNotes(tracker?.notes ?? '');
    const initialEmail =
      tracker?.ownerEmail ||
      tracker?.customEmail ||
      lead.socialEnrichment?.ownerEmail ||
      lead.socialEnrichment?.email ||
      '';
    setRecipientEmail(initialEmail);
  }, [
    lead?.id,
    lead?.socialEnrichment?.ownerEmail,
    lead?.socialEnrichment?.email,
  ]);

  const handleRunTechAudit = async () => {
    const targetUrl =
      lead?.websiteUri || lead?.socialEnrichment?.discoveredWebsite || '';
    if (!targetUrl) {
      setTechAuditError(
        'This lead has no website URL to inspect. Pitch them a new website using the Branded Audit Report!'
      );
      return;
    }
    setTechAuditLoading(true);
    setTechAuditError(null);
    try {
      const response = await runTechStackAudit(targetUrl);
      if (response.ok && response.audit) {
        setTechAudit(response.audit);
      } else {
        setTechAuditError(
          response.error || 'Unable to complete live tech & pixel audit.'
        );
      }
    } catch (err) {
      setTechAuditError(
        err instanceof Error
          ? err.message
          : 'Unable to complete live tech & pixel audit.'
      );
    } finally {
      setTechAuditLoading(false);
    }
  };

  const handleVerifySingleEmail = async () => {
    const target = recipientEmail.trim();
    if (!target || !target.includes('@')) return;
    setEmailVerifyLoading(true);
    setEmailVerifyResult(null);
    try {
      const response = await verifyEmailsBatch([target], { priority: 'high' });
      if (response.ok && response.results[0]) {
        setEmailVerifyResult(response.results[0]);
      } else {
        setEmailVerifyResult({
          email: target,
          status: 'invalid',
          hasMx: false,
          mxHost: null,
          isDisposable: false,
          isRoleBased: false,
          reason:
            response.error ||
            'Could not reach MX verifier. Sign in and retry.',
        });
      }
    } catch {
      setEmailVerifyResult({
        email: target,
        status: 'invalid',
        hasMx: false,
        mxHost: null,
        isDisposable: false,
        isRoleBased: false,
        reason: 'Could not reach MX verifier. Sign in and retry.',
      });
    } finally {
      setEmailVerifyLoading(false);
    }
  };

  useEffect(() => {
    if (!lead) return;
    const resolvedOwner =
      tracker?.ownerName || lead.socialEnrichment?.ownerName || null;
    const generated = buildPitchCopy(
      lead,
      channel,
      agency,
      serviceFocus,
      resolvedOwner
    );
    setCustomSubject(generated.subject ?? '');
    setCustomBody(generated.body);
  }, [
    lead?.id,
    channel,
    agency,
    serviceFocus,
    lead?.socialEnrichment?.status,
    lead?.socialEnrichment?.ownerName,
    tracker?.ownerName,
  ]);

  const fetchAiSummary = async (
    targetLead: BusinessLead,
    notesText: string,
    forceRefresh = false
  ) => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'AI audit summaries & tailored ice-breakers require a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }
    const cacheKey = `${targetLead.id}::${notesText.trim()}`;
    if (!forceRefresh && aiSummaryCache.has(cacheKey)) {
      setAiBrief(aiSummaryCache.get(cacheKey)!);
      setAiError(null);
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const score = calculateLeadScore(targetLead).score;
      const socials = targetLead.socialEnrichment?.socials;
      const socialMissing: string[] = [];
      if (targetLead.socialEnrichment?.status === 'done') {
        if (!socials?.instagram) socialMissing.push('Instagram');
        if (!socials?.facebook) socialMissing.push('Facebook');
        if (!socials?.linkedin) socialMissing.push('LinkedIn');
      }

      const res = await authorizedFetch('/api/ai/lead-summary', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          uid: userId,
          lead: {
            name: targetLead.name,
            category: targetLead.category,
            shortAddress: targetLead.shortAddress,
            rating: targetLead.rating,
            userRatingCount: targetLead.userRatingCount,
            hasWebsite: targetLead.hasWebsite,
            websiteUri: targetLead.websiteUri,
            hasPhone: Boolean(
              targetLead.nationalPhone || targetLead.internationalPhone
            ),
            hasOpeningHours: targetLead.hasOpeningHours,
            photosCount: targetLead.photosCount,
            photosVerified: Boolean(targetLead.photosVerified),
            gmbStatusLabel: targetLead.gmbStatusLabel,
            gmbMissingChecks: targetLead.gmbMissingChecks,
            missingGaps: targetLead.gaps.map((g) => g.label),
            socialMissing,
            priorityScore: score,
          },
          notes: notesText,
          agencyName: agency.agencyName,
          senderName: agency.senderName,
          offerSummary: agency.offerSummary,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        requiresUpgrade?: boolean;
        summary?: string;
        iceBreaker?: string;
        recommendedService?: string;
        error?: string;
      };
      if (res.status === 402 || data.requiresUpgrade) {
        onRequireUpgrade(
          data.error ||
            'AI audit summaries and pitch briefs require a paid plan (₹99/week or ₹199/month).'
        );
        return;
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to generate AI brief.');
      }
      const nextBrief = {
        summary: data.summary || '',
        iceBreaker: data.iceBreaker || '',
        recommendedService: data.recommendedService || 'Digital Audit',
      };
      aiSummaryCache.set(cacheKey, nextBrief);
      setAiBrief(nextBrief);
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : 'Unable to reach AI summary service.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    if (!lead) {
      setAiBrief(null);
      setAiError(null);
      return;
    }
    if (!hasUnlimitedPlan) {
      setAiBrief(null);
      setAiError(null);
      return;
    }
    if (!lead.socialEnrichment || lead.socialEnrichment.status === 'idle') {
      void onScanLeadSocials(lead);
    }
    let active = true;
    setAiBrief(null);
    setAiError(null);
    const run = async () => {
      if (!active) return;
      await fetchAiSummary(lead, tracker?.notes ?? '');
    };
    void run();
    return () => {
      active = false;
    };
  }, [lead?.id, hasUnlimitedPlan]);

  if (!lead) return null;

  const currentStatus: LeadStatus = hasUnlimitedPlan ? (tracker?.status ?? 'new') : draftStatus;
  const leadScore = calculateLeadScore(lead);
  const scoreToneClass =
    leadScore.tier === 'hot'
      ? 'text-red-700'
      : leadScore.tier === 'warm'
        ? 'text-amber-700'
        : 'text-slate-600';

  const waPhone = sanitizePhoneForWhatsApp(
    lead.internationalPhone || lead.nationalPhone
  );
  const waHref = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(customBody)}`
    : null;
  const mailHref = `mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(
    customSubject || `Quick audit for ${lead.name}`
  )}&body=${encodeURIComponent(customBody)}`;
  const telHref =
    lead.internationalPhone || lead.nationalPhone
      ? `tel:${(lead.internationalPhone || lead.nationalPhone)!.replace(/\s+/g, '')}`
      : null;

  const socials = lead.socialEnrichment?.socials;
  const isScanningSocials = lead.socialEnrichment?.status === 'loading';
  const ownerName =
    tracker?.ownerName || lead.socialEnrichment?.ownerName || null;
  const ownerRole = lead.socialEnrichment?.ownerRole || null;
  const ownerEmail =
    tracker?.ownerEmail ||
    lead.socialEnrichment?.ownerEmail ||
    lead.socialEnrichment?.email ||
    null;
  const discoveredWebsite =
    lead.socialEnrichment?.discoveredWebsite || null;
  const allEmails = Array.from(
    new Set(
      [
        ownerEmail,
        ...(lead.socialEnrichment?.emails ?? []),
        tracker?.customEmail || null,
      ].filter((e): e is string => Boolean(e && e.trim()))
    )
  );
  const linkedinProfiles = lead.socialEnrichment?.linkedinProfiles ?? [];
  const linkedinCompanyUrl = lead.socialEnrichment?.linkedinCompanyUrl ?? null;
  const searchSources = lead.socialEnrichment?.searchSources ?? [];
  const ownerQuery = encodeURIComponent(
    `"${lead.name}" ${lead.shortAddress || ''} owner email`.trim()
  );
  const linkedinOwnerQuery = encodeURIComponent(
    `site:linkedin.com/in "${lead.name}" (Owner OR Founder OR CEO OR Director)`
  );
  const bingMapsHref =
    lead.bingMapsUri ||
    `https://www.bing.com/maps?q=${encodeURIComponent(
      `${lead.name} ${lead.shortAddress || ''}`.trim()
    )}`;

  const handleCopy = async () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Copying & launching outreach pitches requires a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }
    const textToCopy =
      channel === 'email' && customSubject
        ? `Subject: ${customSubject}\n\n${customBody}`
        : customBody;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback ignored if blocked
    }
  };

  const handleLaunchApiEmail = async () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Email outreach & API integrations (Mail App, Resend & Webhooks) require a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }

    const to = recipientEmail.trim();
    if (!to) {
      setDispatchNotice({
        type: 'error',
        text: 'Enter recipient email address first (or scan business website above).',
      });
      return;
    }

    if (agency.emailProvider === 'mailto') {
      window.location.href = mailHref;
      onLogInteraction(lead.id, 'email', `Launched email app pitch to ${to}`, true);
      if (currentStatus === 'new' || currentStatus === 'shortlisted') {
        onUpdateTracker(lead.id, { status: 'pitched', customEmail: to });
      } else {
        onUpdateTracker(lead.id, { customEmail: to });
      }
      return;
    }

    setIsSendingEmail(true);
    setDispatchNotice(null);
    try {
      const res = await authorizedFetch('/api/outreach/email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          uid: userId,
          provider: agency.emailProvider,
          to,
          subject: customSubject || `Quick audit for ${lead.name}`,
          body: customBody,
          leadName: lead.name,
          config: {
            senderName: agency.senderName || agency.agencyName,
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
      const data = (await res.json()) as {
        ok?: boolean;
        requiresUpgrade?: boolean;
        messageId?: string;
        error?: string;
      };
      if (res.status === 402 || data.requiresUpgrade) {
        onRequireUpgrade(
          data.error ||
            'Active paid plan (₹99/week or ₹199/month) verified on server is required.'
        );
        return;
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to launch email.');
      }
      const viaLabel = getEmailProviderLabel(agency.emailProvider);
      setDispatchNotice({
        type: 'success',
        text: `Email launched via ${viaLabel} (Ref: ${data.messageId || 'sent'})`,
      });
      onLogInteraction(lead.id, 'email', `Sent email via ${viaLabel} to ${to}`, true);
      onUpdateTracker(lead.id, {
        customEmail: to,
        status:
          currentStatus === 'new' || currentStatus === 'shortlisted'
            ? 'pitched'
            : currentStatus,
      });
    } catch (err) {
      setDispatchNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Email dispatch failed.',
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleLaunchApiWhatsApp = async () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'WhatsApp outreach & API integrations (WhatsApp Web, Meta Cloud & Webhooks) require a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }

    const phone = lead.internationalPhone || lead.nationalPhone;
    if (!phone) {
      setDispatchNotice({
        type: 'error',
        text: 'No phone number listed on Google Maps for this business.',
      });
      return;
    }

    if (agency.whatsappProvider === 'wa_link') {
      if (waHref) {
        window.open(waHref, '_blank', 'noopener,noreferrer');
      }
      onLogInteraction(
        lead.id,
        'whatsapp',
        `Launched WhatsApp Web pitch to ${phone}`,
        true
      );
      if (currentStatus === 'new' || currentStatus === 'shortlisted') {
        onUpdateTracker(lead.id, { status: 'pitched' });
      }
      return;
    }

    setIsSendingWa(true);
    setDispatchNotice(null);
    try {
      const res = await authorizedFetch('/api/outreach/whatsapp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          uid: userId,
          provider: agency.whatsappProvider,
          toPhone: phone,
          message: customBody,
          leadName: lead.name,
          config: {
            phoneNumberId: agency.whatsappPhoneNumberId,
            accessToken: agency.whatsappAccessToken,
            webhookUrl: agency.whatsappWebhookUrl,
            webhookToken: agency.whatsappWebhookToken,
          },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        requiresUpgrade?: boolean;
        messageId?: string;
        error?: string;
      };
      if (res.status === 402 || data.requiresUpgrade) {
        onRequireUpgrade(
          data.error ||
            'Active paid plan (₹99/week or ₹199/month) verified on server is required.'
        );
        return;
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to send WhatsApp message.');
      }
      const viaLabel =
        agency.whatsappProvider === 'meta_cloud'
          ? 'Meta Cloud API'
          : 'WhatsApp Webhook';
      setDispatchNotice({
        type: 'success',
        text: `WhatsApp launched via ${viaLabel} (ID: ${data.messageId || 'sent'})`,
      });
      onLogInteraction(
        lead.id,
        'whatsapp',
        `Sent WhatsApp via ${viaLabel} to ${phone}`,
        true
      );
      if (currentStatus === 'new' || currentStatus === 'shortlisted') {
        onUpdateTracker(lead.id, { status: 'pitched' });
      }
    } catch (err) {
      setDispatchNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'WhatsApp dispatch failed.',
      });
    } finally {
      setIsSendingWa(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <aside
        className="w-full max-w-4xl bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        aria-label={`Prospect details for ${lead.name}`}
      >
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-x-1.5">
              <span>{lead.category}</span>
              <span aria-hidden="true">·</span>
              {showDiscovery ? (
                <>
                  <span className={`font-mono tabular-nums font-semibold ${scoreToneClass}`}>
                    {leadScore.score}/100 ({leadScore.tierLabel})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      lead.hasWebsite
                        ? 'text-emerald-700 font-semibold'
                        : lead.websiteType === 'social_only'
                          ? 'text-amber-700 font-semibold'
                          : 'text-red-700 font-semibold'
                    }
                  >
                    {lead.opportunityLabel}
                  </span>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onRequireUpgrade(
                      '0-100 Digital Gap Score & Audit Breakdown require a paid plan (₹99/week or ₹199/month).'
                    )
                  }
                  className="inline-flex items-center gap-1 text-amber-700 font-semibold hover:underline cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                  Unlock Gap Score (Pro)
                </button>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900 mt-0.5 truncate">
              {lead.name}
            </h2>
            <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              <span className="truncate">{lead.formattedAddress}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close prospect panel"
            className="p-2 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {/* Place Photo Gallery + Website Fallback */}
          {(() => {
            const candidatePhotos = Array.from(
              new Set(
                [
                  ...(lead.photoUris ?? []),
                  lead.previewPhotoUri,
                  lead.socialEnrichment?.discoveredPhotoUri,
                ].filter((u): u is string => Boolean(u && !failedPhotoUrls[u]))
              )
            );
            const activeUrl =
              candidatePhotos[photoIdx % Math.max(1, candidatePhotos.length)] ?? null;

            if (!activeUrl) return null;

            return (
              <div className="rounded-lg border border-slate-200 overflow-hidden bg-slate-50">
                <div className="relative h-40 w-full bg-slate-100">
                  <img
                    src={activeUrl}
                    alt={`${lead.name} storefront or business photo`}
                    referrerPolicy={
                      activeUrl.includes('googleapis.com') ||
                      activeUrl.includes('googleusercontent.com')
                        ? 'strict-origin-when-cross-origin'
                        : 'no-referrer'
                    }
                    onError={() =>
                      setFailedPhotoUrls((prev) => ({ ...prev, [activeUrl]: true }))
                    }
                    className="w-full h-full object-cover"
                  />
                  {candidatePhotos.length > 1 && (
                    <div className="absolute top-2 left-2 flex items-center gap-1 bg-slate-950/75 text-white text-[11px] px-1.5 py-0.5 rounded">
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoIdx(
                            (i) =>
                              (i - 1 + candidatePhotos.length) %
                              candidatePhotos.length
                          )
                        }
                        aria-label="Previous business photo"
                        className="p-0.5 hover:text-slate-200 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono tabular-nums px-0.5">
                        {(photoIdx % candidatePhotos.length) + 1}/
                        {candidatePhotos.length}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPhotoIdx((i) => (i + 1) % candidatePhotos.length)
                        }
                        aria-label="Next business photo"
                        className="p-0.5 hover:text-slate-200 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  {lead.previewPhotoAttributions.length > 0 && (
                    <div className="absolute bottom-1.5 right-2 bg-slate-950/75 text-white text-[11px] px-2 py-0.5 rounded">
                      Photo:{' '}
                      {lead.previewPhotoAttributions[0].uri ? (
                        <a
                          href={lead.previewPhotoAttributions[0].uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline"
                        >
                          {lead.previewPhotoAttributions[0].displayName}
                        </a>
                      ) : (
                        lead.previewPhotoAttributions[0].displayName
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 1-Click Vine Sites Demo Website Builder Handoff */}
          <div className="rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-blue-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>Build Live Demo in Vine Sites</span>
                {!lead.hasWebsite && (
                  <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-indigo-100 text-indigo-800">
                    Prime Pitch
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 mt-0.5">
                Pre-fills name, category, address, phone, rating, hours &amp; socials directly in Vine Sites.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={buildVineSitesHandoffUrl(lead, agency, tracker, {
                  mode: 'chat',
                  autoGenerate: true,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                Auto-Build Demo
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
              <a
                href={buildVineSitesHandoffUrl(lead, agency, tracker, {
                  mode: 'wizard',
                  autoGenerate: false,
                })}
                target="_blank"
                rel="noopener noreferrer"
                title="Open pre-filled 6-Step Wizard in Vine Sites without auto-generating"
                className="px-2.5 py-1.5 text-xs font-semibold bg-white text-indigo-800 border border-indigo-200 rounded-lg hover:bg-indigo-50 transition-colors whitespace-nowrap"
              >
                Wizard
              </a>
            </div>
          </div>

          {/* Agency Growth Action Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              className="px-3 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              Audit Report PDF
            </button>
            <button
              type="button"
              onClick={() => void handleRunTechAudit()}
              disabled={
                techAuditLoading ||
                (!lead.websiteUri && !lead.socialEnrichment?.discoveredWebsite)
              }
              title={
                lead.websiteUri || lead.socialEnrichment?.discoveredWebsite
                  ? 'Scan website SSL, speed, CMS, Meta Pixel, GA4 & ad trackers'
                  : 'No website URL found to scan'
              }
              className="px-3 py-2 text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-45 disabled:cursor-not-allowed transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {techAuditLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Cpu className="w-3.5 h-3.5 shrink-0" />
              )}
              {techAuditLoading
                ? 'Scanning Stack...'
                : techAudit
                  ? 'Re-Scan Tech/Pixels'
                  : 'Tech & Pixel Audit'}
            </button>
            <button
              type="button"
              onClick={() => {
                if (!onEnrollSequence) return;
                onEnrollSequence(
                  lead,
                  recipientEmail.trim(),
                  channel === 'whatsapp' ? 'whatsapp' : 'email',
                  tracker?.ownerName || lead.socialEnrichment?.ownerName || null
                );
              }}
              className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                isEnrolledInSequence
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {isEnrolledInSequence ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  In 3-Step Sequence
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  3-Step Follow-Up
                </>
              )}
            </button>
          </div>

          {/* Digital Presence & Google Business Profile Audit */}
          <section aria-labelledby="audit-heading">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3
                id="audit-heading"
                className="text-sm font-semibold text-slate-900"
              >
                Website, GMB &amp; Digital Audit
              </h3>
              <div className="flex items-center gap-3">
                {lead.googleMapsUri && (
                  <a
                    href={lead.googleMapsUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-1"
                  >
                    Google Maps
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <a
                  href={bingMapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                  Bing Maps
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>

            <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-sm">
              {/* GMB Status */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <MapPin className="w-4 h-4 text-slate-400" />
                  Google Business Profile
                </span>
                <span
                  className={`text-xs font-semibold ${
                    lead.gmbStatus === 'unclaimed_risk'
                      ? 'text-red-700'
                      : lead.gmbStatus === 'incomplete_gbp'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {lead.gmbStatusLabel}
                </span>
              </div>

              {/* Website check */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <Globe className="w-4 h-4 text-slate-400" />
                  Website
                </span>
                {lead.websiteType === 'social_only' && lead.websiteUri ? (
                  <a
                    href={lead.websiteUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-700 font-semibold hover:underline truncate max-w-[270px] inline-flex items-center gap-1"
                    title="No official website — only a social/directory link is listed on Google Maps"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    Only {lead.socialWebsitePlatform || 'Social'} Link (No Official Site)
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : lead.websiteUri ? (
                  <a
                    href={lead.websiteUri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-700 font-medium hover:underline truncate max-w-[260px] inline-flex items-center gap-1"
                  >
                    {lead.websiteUri.replace(/^https?:\/\/(www\.)?/, '')}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Missing Website (Prime Target)
                  </span>
                )}
              </div>

              {/* Phone check */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <Phone className="w-4 h-4 text-slate-400" />
                  Phone Number
                </span>
                {lead.nationalPhone || lead.internationalPhone ? (
                  <span className="font-mono text-xs text-slate-800 tabular-nums">
                    {lead.nationalPhone || lead.internationalPhone}
                  </span>
                ) : (
                  <span className="text-xs font-medium text-amber-700">
                    Not listed on Google Maps
                  </span>
                )}
              </div>

              {/* Hours check */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <Clock className="w-4 h-4 text-slate-400" />
                  Opening Hours
                </span>
                {lead.hasOpeningHours ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Listed ({lead.weekdayDescriptions.length || 7} days)
                  </span>
                ) : (
                  <span className="text-xs font-medium text-amber-700">
                    Missing business hours
                  </span>
                )}
              </div>

              {/* Reviews check */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <Star className="w-4 h-4 text-slate-400" />
                  Rating & Reviews
                </span>
                <span className="font-mono text-xs text-slate-800 tabular-nums">
                  {lead.rating !== null ? `${lead.rating.toFixed(1)} ★` : 'No rating'} ·{' '}
                  {lead.userRatingCount} reviews
                </span>
              </div>

              {/* Photos check */}
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-slate-600">
                  <ImageIcon className="w-4 h-4 text-slate-400" />
                  Listing Photos
                </span>
                {lead.hasGmbProfile === false ? (
                  <span className="text-xs text-slate-500">
                    N/A (No GBP listing)
                  </span>
                ) : lead.photosCount > 0 ? (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      lead.photosCount < 3
                        ? 'text-amber-700 font-medium'
                        : 'text-slate-800'
                    }`}
                  >
                    {lead.photosCount >= 10
                      ? `${lead.photosCount}+ photos`
                      : `${lead.photosCount} photo${lead.photosCount === 1 ? '' : 's'}`}
                  </span>
                ) : lead.photosVerified ? (
                  <span className="font-mono text-xs tabular-nums text-amber-700 font-medium">
                    0 photos (verified on GBP)
                  </span>
                ) : (
                  <span className="text-xs text-slate-500">
                    Unverified — check Google Maps
                  </span>
                )}
              </div>
            </div>

            {/* Live Tech-Stack, Speed & Ad-Pixel Audit Panel */}
            {(techAuditLoading || techAuditError || techAudit) && (
              <div className="mt-3 border border-blue-200 rounded-lg p-3.5 bg-blue-50/40 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-blue-600" />
                    Live Tech Stack, Speed &amp; Ad-Pixel Audit
                  </span>
                  {techAudit && (
                    <span className="text-[11px] font-mono text-slate-600">
                      {techAudit.loadTimeMs}ms · {techAudit.speedTier.toUpperCase()}
                    </span>
                  )}
                </div>

                {techAuditLoading && (
                  <div className="flex items-center gap-2 text-xs text-blue-700">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Inspecting SSL, response speed, CMS, Meta Pixel, GA4 &amp; ad scripts...
                  </div>
                )}

                {techAuditError && (
                  <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-2.5 py-2">
                    {techAuditError}
                  </div>
                )}

                {techAudit && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="p-2 rounded bg-white border border-slate-200">
                        <div className="text-slate-400">SSL / HTTPS</div>
                        <div
                          className={`font-semibold mt-0.5 ${
                            techAudit.https ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {techAudit.https ? 'Secure' : 'Missing SSL'}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-white border border-slate-200">
                        <div className="text-slate-400">Load Speed</div>
                        <div
                          className={`font-semibold mt-0.5 font-mono ${
                            techAudit.speedTier === 'fast'
                              ? 'text-emerald-700'
                              : techAudit.speedTier === 'average'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {techAudit.loadTimeMs}ms ({techAudit.speedTier})
                        </div>
                      </div>
                      <div className="p-2 rounded bg-white border border-slate-200">
                        <div className="text-slate-400">Mobile Ready</div>
                        <div
                          className={`font-semibold mt-0.5 ${
                            techAudit.mobileViewport
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {techAudit.mobileViewport ? 'Viewport OK' : 'Not Mobile'}
                        </div>
                      </div>
                      <div className="p-2 rounded bg-white border border-slate-200">
                        <div className="text-slate-400">CMS / Stack</div>
                        <div className="font-semibold text-slate-800 mt-0.5 truncate">
                          {techAudit.cms ||
                            techAudit.technologies[0] ||
                            'Custom HTML'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          { label: 'Meta Pixel', active: techAudit.pixels.metaPixel },
                          { label: 'GA4', active: techAudit.pixels.googleAnalytics },
                          { label: 'GTM', active: techAudit.pixels.googleTagManager },
                          { label: 'Google Ads', active: techAudit.pixels.googleAds },
                          { label: 'TikTok Pixel', active: techAudit.pixels.tiktokPixel },
                          { label: 'Hotjar', active: techAudit.pixels.hotjar },
                          { label: 'WhatsApp Chat', active: techAudit.pixels.whatsappWidget },
                        ] as const
                      ).map((px) => (
                        <span
                          key={px.label}
                          className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                            px.active
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-white text-slate-500 border-slate-200'
                          }`}
                        >
                          {px.active ? '✓' : '✕'} {px.label}
                        </span>
                      ))}
                    </div>

                    {techAudit.pitchAngles.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-md p-2.5 space-y-1">
                        <div className="text-[11px] font-semibold text-slate-700">
                          Ready-to-Use Pitch Angles:
                        </div>
                        {techAudit.pitchAngles.map((angle, idx) => (
                          <div
                            key={idx}
                            className="text-[11px] text-slate-600 leading-relaxed"
                          >
                            • {angle}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Owner Email, Socials & Multi-Search-Engine Discovery */}
            <div className="mt-3 border border-slate-200 rounded-lg p-3.5 bg-white space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                  <Share2 className="w-3.5 h-3.5 text-slate-500" />
                  Owner Email, Socials &amp; Search Engines
                </span>
                <button
                  type="button"
                  onClick={() => void onScanLeadSocials(lead)}
                  disabled={isScanningSocials}
                  className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isScanningSocials ? 'animate-spin' : ''}`}
                  />
                  {isScanningSocials ? 'Searching Web & Site...' : 'Rescan'}
                </button>
              </div>

              {(ownerName || ownerEmail || discoveredWebsite) && (
                <div className="p-2.5 rounded-md bg-slate-50 border border-slate-200/80 space-y-1.5 text-xs">
                  {ownerName && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                        Owner / Principal
                      </span>
                      <span className="font-semibold text-slate-900 text-right">
                        {ownerName}
                        {ownerRole ? (
                          <span className="text-slate-500 font-normal">
                            {' '}({ownerRole})
                          </span>
                        ) : null}
                      </span>
                    </div>
                  )}

                  {ownerEmail && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <Mail className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        Owner / Best Email
                      </span>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono text-[11px] font-semibold text-emerald-800 truncate">
                          {ownerEmail}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setRecipientEmail(ownerEmail);
                            setChannel('email');
                            if (hasUnlimitedPlan) {
                              onUpdateTracker(lead.id, { customEmail: ownerEmail });
                            }
                          }}
                          className="px-1.5 py-0.5 text-[10px] font-medium bg-emerald-100 text-emerald-800 rounded hover:bg-emerald-200 cursor-pointer shrink-0"
                        >
                          Use
                        </button>
                      </div>
                    </div>
                  )}

                  {!lead.websiteUri && discoveredWebsite && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-slate-600">
                        <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        Found Website (Web)
                      </span>
                      <a
                        href={discoveredWebsite}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-700 font-medium hover:underline truncate max-w-[210px] inline-flex items-center gap-1"
                      >
                        {discoveredWebsite.replace(/^https?:\/\/(www\.)?/, '')}
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              {allEmails.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    Discovered Emails (click to load into Email composer)
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {allEmails.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setRecipientEmail(em);
                          setChannel('email');
                          if (hasUnlimitedPlan) {
                            onUpdateTracker(lead.id, { customEmail: em });
                          }
                        }}
                        className={`px-2 py-1 text-[11px] font-mono rounded border transition-colors cursor-pointer ${
                          recipientEmail === em
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!showDiscovery ? (
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md bg-slate-50 border border-slate-200/80 text-xs">
                  <span className="text-slate-600">
                    Deep-scan website, Google, Bing, DuckDuckGo &amp; LinkedIn for owner name, verified email, and social profiles.
                  </span>
                  <button
                    type="button"
                    onClick={() => void onScanLeadSocials(lead)}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Lock className="w-3 h-3" />
                    Find Owner Email &amp; Socials
                  </button>
                </div>
              ) : lead.socialEnrichment?.status === 'done' ? (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {(
                    [
                      { key: 'instagram', label: 'Instagram', url: socials?.instagram },
                      { key: 'facebook', label: 'Facebook', url: socials?.facebook },
                      { key: 'linkedin', label: 'LinkedIn', url: socials?.linkedin },
                      { key: 'youtube', label: 'YouTube', url: socials?.youtube },
                      { key: 'x', label: 'X / Twitter', url: socials?.x },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between px-2.5 py-1.5 bg-slate-50 border border-slate-200/80 rounded"
                    >
                      <span className="text-slate-600">{item.label}</span>
                      {item.url ? (
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-emerald-700 font-medium hover:underline inline-flex items-center gap-0.5"
                        >
                          Found <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      ) : (
                        <span className="text-amber-700 font-medium">Missing</span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Scanning official website, Google, Bing, DuckDuckGo &amp; LinkedIn automatically for owner email and social handles...
                </p>
              )}

              {/* Specialized LinkedIn Decision-Maker Profiles */}
              {lead.socialEnrichment?.status === 'done' &&
                (linkedinProfiles.length > 0 || linkedinCompanyUrl) && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1.5">
                        <Linkedin className="w-3.5 h-3.5 text-[#0A66C2]" />
                        LinkedIn Decision-Maker Discovery
                      </span>
                      {linkedinCompanyUrl && (
                        <a
                          href={linkedinCompanyUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] font-medium text-[#0A66C2] hover:underline inline-flex items-center gap-1"
                        >
                          Company Page
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>

                    {linkedinProfiles.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {linkedinProfiles.map((prof) => {
                          const isSelectedOwner =
                            ownerName?.toLowerCase() === prof.name.toLowerCase();
                          return (
                            <div
                              key={prof.profileUrl}
                              className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                                isSelectedOwner
                                  ? 'bg-blue-50/70 border-blue-200'
                                  : 'bg-slate-50 border-slate-200/90'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="font-semibold text-slate-900 truncate">
                                    {prof.name}
                                  </div>
                                  <div className="text-[11px] text-slate-600 inline-flex items-center gap-1 truncate max-w-full">
                                    <Briefcase className="w-3 h-3 shrink-0 text-slate-400" />
                                    <span className="truncate">{prof.role}</span>
                                  </div>
                                </div>
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                                    prof.confidence === 'high'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                                  }`}
                                >
                                  {prof.confidence === 'high' ? 'High Match' : 'Match'}
                                </span>
                              </div>

                              {prof.headline && (
                                <p className="text-[11px] text-slate-500 line-clamp-2 leading-snug">
                                  {prof.headline}
                                </p>
                              )}

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <a
                                  href={prof.profileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] font-medium text-[#0A66C2] hover:underline inline-flex items-center gap-1"
                                >
                                  View Profile
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdateTracker(lead.id, { ownerName: prof.name })
                                  }
                                  className={`px-2 py-0.5 text-[10px] font-semibold rounded border transition-colors cursor-pointer ${
                                    isSelectedOwner
                                      ? 'bg-slate-900 text-white border-slate-900'
                                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                  }`}
                                >
                                  {isSelectedOwner ? 'Active in Pitch' : 'Address in Pitch'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

              {searchSources.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    Verified Search Engine Citations
                  </div>
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {searchSources.slice(0, 8).map((src, idx) => (
                      <a
                        key={`${src.url}-${idx}`}
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center justify-between gap-2 text-[11px] text-slate-600 hover:text-blue-700 hover:underline truncate"
                      >
                        <span className="truncate">{src.title || src.url}</span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {src.engine}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* 1-Click All Search Engines Lookup Bar */}
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="inline-flex items-center gap-1 text-slate-500 font-medium mr-1">
                  <Search className="w-3 h-3" />
                  Search All Engines:
                </span>
                {[
                  {
                    label: 'LinkedIn Owners',
                    href: `https://www.google.com/search?q=${linkedinOwnerQuery}`,
                  },
                  {
                    label: 'Google',
                    href: `https://www.google.com/search?q=${ownerQuery}`,
                  },
                  {
                    label: 'Bing',
                    href: `https://www.bing.com/search?q=${ownerQuery}`,
                  },
                  {
                    label: 'Bing Maps',
                    href: bingMapsHref,
                  },
                  {
                    label: 'DuckDuckGo',
                    href: `https://duckduckgo.com/?q=${ownerQuery}`,
                  },
                  {
                    label: 'Yahoo',
                    href: `https://search.yahoo.com/search?p=${ownerQuery}`,
                  },
                ].map((eng) => (
                  <a
                    key={eng.label}
                    href={eng.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded font-medium inline-flex items-center gap-1 transition-colors"
                  >
                    {eng.label}
                    <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                  </a>
                ))}
              </div>
            </div>

            {/* Lead Priority Score Breakdown */}
            <div className="mt-3 border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-800">
                  Lead Priority Score
                </span>
                {showDiscovery ? (
                  <span className={`font-mono text-xs font-bold tabular-nums ${scoreToneClass}`}>
                    {leadScore.score} / 100 · {leadScore.tierLabel}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onRequireUpgrade(
                        '0-100 Digital Gap Score & Audit Breakdown require a paid plan (₹99/week or ₹199/month).'
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:underline cursor-pointer"
                  >
                    <Lock className="w-3 h-3 text-amber-600" />
                    Unlock Score (Pro)
                  </button>
                )}
              </div>
              {!showDiscovery ? (
                <div className="text-xs text-slate-500 pt-1 border-t border-slate-200/80">
                  Upgrade to calculate the 0-100 digital gap score, missing asset weighting, and recommended pitch angle.
                </div>
              ) : leadScore.breakdown.length > 0 ? (
                <ul className="space-y-1 pt-1 border-t border-slate-200/80 text-xs text-slate-600">
                  {leadScore.breakdown.map((factor) => (
                    <li
                      key={factor.label}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>{factor.label}</span>
                      <span className="font-mono tabular-nums font-medium text-slate-800">
                        +{factor.points}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-xs text-slate-500 pt-1 border-t border-slate-200/80">
                  No major profile gaps detected on this listing.
                </div>
              )}
            </div>
          </section>

          {/* Side-by-Side: AI Note Summarizer & Real-Time Pitch Preview */}
          <section className="pt-4 border-t border-slate-200">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
              {/* Left Column: AI Notes Summary & Ice-Breaker */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      AI Notes Summary &amp; Ice-Breaker
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchAiSummary(lead, draftNotes, true)}
                    disabled={aiLoading}
                    className="text-xs font-medium text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${aiLoading ? 'animate-spin' : ''}`}
                    />
                    {aiLoading ? 'Generating...' : 'Summarize w/ Notes'}
                  </button>
                </div>

                {!hasUnlimitedPlan && !aiBrief ? (
                  <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/80 space-y-2.5 text-xs text-slate-600">
                    <p>
                      Write your call/meeting notes below, then click{' '}
                      <strong className="text-slate-800">Generate AI Brief</strong>{' '}
                      to turn gaps and notes into a custom ice-breaker.
                    </p>
                    <button
                      type="button"
                      onClick={() => void fetchAiSummary(lead, draftNotes, true)}
                      className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-md hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Lock className="w-3 h-3" />
                      Generate AI Brief
                    </button>
                  </div>
                ) : aiLoading && !aiBrief ? (
                  <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50 space-y-2 animate-pulse">
                    <div className="h-3 bg-slate-200 rounded w-3/4" />
                    <div className="h-3 bg-slate-200 rounded w-5/6" />
                    <div className="h-10 bg-slate-200/80 rounded w-full mt-2" />
                  </div>
                ) : aiError ? (
                  <div className="px-3 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                    {aiError}
                  </div>
                ) : aiBrief ? (
                  <div className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/80 space-y-3">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                          Prospect &amp; Notes Brief
                        </span>
                        <span className="text-[11px] font-medium text-blue-700">
                          Best Angle: {aiBrief.recommendedService}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {aiBrief.summary}
                      </p>
                    </div>

                    <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                        Suggested Ice-Breaker Pitch
                      </div>
                      <p className="text-xs text-slate-900 bg-white border border-slate-200 rounded-md p-2.5 leading-relaxed">
                        "{aiBrief.iceBreaker}"
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            if (!hasUnlimitedPlan) {
                              onRequireUpgrade(
                                'Copying AI outreach openers requires a paid plan (₹99/week or ₹199/month).'
                              );
                              return;
                            }
                            try {
                              await navigator.clipboard.writeText(aiBrief.iceBreaker);
                              setAiCopied(true);
                              setTimeout(() => setAiCopied(false), 1600);
                            } catch {
                              // Ignore clipboard errors
                            }
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 text-slate-700 rounded hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {aiCopied ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              {!hasUnlimitedPlan ? (
                                <Lock className="w-3 h-3 text-amber-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              Copy Ice-Breaker
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!hasUnlimitedPlan) {
                              onRequireUpgrade(
                                'Launching outreach pitches from AI openers requires a paid plan (₹99/week or ₹199/month).'
                              );
                              return;
                            }
                            const firstName = ownerName ? ownerName.split(/\s+/)[0] : '';
                            setCustomBody(
                              `Hi ${firstName || `${lead.name} team`},\n\n${aiBrief.iceBreaker}\n\n${agency.senderName}\n${agency.agencyName}`
                            );
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium bg-slate-900 text-white rounded hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {!hasUnlimitedPlan ? (
                            <Lock className="w-3 h-3" />
                          ) : (
                            <Sparkles className="w-3 h-3" />
                          )}
                          Use as Pitch Opener
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Right Column: Real-Time Pitch Preview */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-emerald-600 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Real-Time Pitch Preview
                    </h3>
                  </div>

                  <div className="inline-flex p-0.5 bg-slate-100 rounded-md">
                    {(
                      [
                        { id: 'whatsapp', label: 'WhatsApp' },
                        { id: 'email', label: 'Email' },
                        { id: 'call', label: 'Call' },
                      ] as { id: PitchChannel; label: string }[]
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setChannel(tab.id)}
                        className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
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

                <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
                  {/* Active lead variable context bar */}
                  <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <span>
                      Lead: <strong className="text-slate-900">{lead.name}</strong>
                    </span>
                    {ownerName && (
                      <span>
                        Contact:{' '}
                        <strong className="text-blue-700">{ownerName}</strong>
                      </span>
                    )}
                    <span className="ml-auto font-mono text-[10px] text-slate-500">
                      {customBody.length} chars
                    </span>
                  </div>

                  {channel === 'whatsapp' ? (
                    <div className="p-3 bg-[#efeae2]/60 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span className="font-medium text-slate-800 inline-flex items-center gap-1">
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                          {lead.name}
                          {lead.nationalPhone || lead.internationalPhone
                            ? ` (${lead.nationalPhone || lead.internationalPhone})`
                            : ' (No WhatsApp Phone)'}
                        </span>
                        <span className="text-[10px] font-mono text-emerald-700">
                          {agency.whatsappProvider === 'meta_cloud'
                            ? 'Meta Cloud API'
                            : agency.whatsappProvider === 'custom_webhook'
                              ? 'WA Webhook'
                              : 'WhatsApp App'}
                        </span>
                      </div>
                      <div className="bg-[#d9fdd3] border border-emerald-200/80 rounded-lg rounded-tl-sm px-3 py-2.5 text-xs text-slate-900 whitespace-pre-wrap leading-relaxed shadow-xs max-h-56 overflow-y-auto">
                        {customBody}
                        <div className="mt-1.5 text-right text-[10px] text-slate-500 font-mono">
                          {agency.senderName} · {agency.agencyName}
                        </div>
                      </div>
                    </div>
                  ) : channel === 'email' ? (
                    <div className="p-3.5 space-y-2.5 text-xs">
                      <div className="space-y-1 pb-2 border-b border-slate-100 text-[11px]">
                        <div className="flex items-center gap-2 text-slate-500">
                          <span className="w-12 shrink-0">From:</span>
                          <span className="text-slate-800 font-medium truncate">
                            {agency.emailProvider !== 'mailto' && agency.resendFromEmail
                              ? agency.resendFromEmail.includes('<')
                                ? agency.resendFromEmail
                                : `${agency.senderName} <${agency.resendFromEmail}>`
                              : `${agency.senderName} (${agency.agencyName})`}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-slate-500">
                          <span className="w-12 shrink-0">To:</span>
                          <span
                            className={`font-mono truncate ${
                              recipientEmail.trim()
                                ? 'text-slate-900 font-medium'
                                : 'text-amber-700'
                            }`}
                          >
                            {recipientEmail.trim() ||
                              ownerEmail ||
                              'Add recipient email in composer below'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-slate-500">
                          <span className="w-12 shrink-0">Subject:</span>
                          <span className="text-slate-900 font-semibold truncate">
                            {customSubject || `Quick audit for ${lead.name}`}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">
                        {customBody}
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 bg-slate-50/60 space-y-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span className="font-medium text-slate-800 inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-blue-600" />
                          Dial: {lead.nationalPhone || lead.internationalPhone || 'No number listed'}
                        </span>
                        {ownerName && (
                          <span className="text-[11px] text-slate-600">
                            Ask for <strong className="text-slate-900">{ownerName}</strong>
                          </span>
                        )}
                      </div>
                      <div className="bg-white border border-slate-200 rounded-md p-2.5 text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-52 overflow-y-auto font-normal">
                        {customBody}
                      </div>
                    </div>
                  )}

                  <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[10px] text-slate-500 flex items-center justify-between">
                    <span>Updates live as you edit notes, recipient, or template below</span>
                    {hasUnlimitedPlan ? (
                      <span className="font-mono">{leadScore.score}/100 Score</span>
                    ) : (
                      <span className="font-mono text-amber-700">Live Preview</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Pipeline Status & Notes */}
          <section className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                CRM Status & Notes
              </h3>
              {notesSavedToast && (
                <span className="text-[11px] font-medium text-emerald-700">
                  Saved to CRM
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setDraftStatus(opt.value);
                    if (hasUnlimitedPlan) {
                      onUpdateTracker(lead.id, { status: opt.value });
                    }
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                    currentStatus === opt.value
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {onToggleLeadTag && onCreateCustomTag && (
              <div className="pt-2 border-t border-slate-100">
                <LeadTagPicker
                  leadTags={tracker?.tags ?? []}
                  availableTags={availableTags}
                  onToggleTag={(tag) => onToggleLeadTag(lead.id, tag)}
                  onCreateTag={(tag) => onCreateCustomTag(lead.id, tag)}
                />
              </div>
            )}
            <textarea
              rows={2}
              value={draftNotes}
              onChange={(e) => {
                const val = e.target.value;
                setDraftNotes(val);
                if (hasUnlimitedPlan) {
                  onUpdateTracker(lead.id, { notes: val });
                }
              }}
              placeholder="Add call notes, decision maker name, or follow-up date..."
              className="w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  if (!hasUnlimitedPlan) {
                    onRequireUpgrade(
                      'Saving CRM pipeline status & lead notes requires a paid plan (₹99/week or ₹199/month).'
                    );
                    return;
                  }
                  onUpdateTracker(lead.id, {
                    status: draftStatus,
                    notes: draftNotes,
                  });
                  setNotesSavedToast(true);
                  setTimeout(() => setNotesSavedToast(false), 1800);
                }}
                className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {!hasUnlimitedPlan && <Lock className="w-3 h-3" />}
                Save Status &amp; Notes
              </button>
            </div>
          </section>

          {/* Engagement Statistics & Interaction Timeline */}
          <LeadEngagementDashboard
            lead={lead}
            tracker={tracker}
            hasUnlimitedPlan={hasUnlimitedPlan}
            onRequireUpgrade={onRequireUpgrade}
            onLogInteraction={(type, summary, counts) =>
              onLogInteraction(lead.id, type, summary, counts)
            }
            onMarkConverted={() => onMarkConverted(lead.id)}
          />

          {/* Direct Pitch Composer & API Launcher */}
          <section className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Agency Pitch & 1-Click Launch
              </h3>
              <button
                type="button"
                onClick={() =>
                  onOpenAgencySettings(
                    channel === 'email'
                      ? 'email'
                      : channel === 'whatsapp'
                        ? 'whatsapp'
                        : 'email'
                  )
                }
                className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                Connect Resend / WhatsApp API
              </button>
            </div>

            {/* Agency Service Selector + Channel Tabs */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <select
                value={serviceFocus}
                onChange={(e) =>
                  setServiceFocus(e.target.value as PitchServiceFocus)
                }
                aria-label="Select agency service to pitch"
                className="h-9 px-2.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-800 flex-1 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                {AGENCY_PITCH_SERVICES.map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    Pitch: {svc.label}
                  </option>
                ))}
              </select>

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
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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

            {channel === 'email' && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="drawer-recipient-email"
                    className="text-xs font-medium text-slate-600 w-12 shrink-0"
                  >
                    To:
                  </label>
                  <input
                    id="drawer-recipient-email"
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRecipientEmail(val);
                      setEmailVerifyResult(null);
                      if (hasUnlimitedPlan) {
                        onUpdateTracker(lead.id, { customEmail: val });
                      }
                    }}
                    placeholder="owner@business.com (auto-filled when website scanned)"
                    className="flex-1 h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => void handleVerifySingleEmail()}
                    disabled={emailVerifyLoading || !recipientEmail.includes('@')}
                    title="Verify domain MX records and check for disposable or role inbox"
                    className="h-9 px-2.5 text-xs font-semibold bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-45 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {emailVerifyLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MailCheck className="w-3.5 h-3.5 text-emerald-600" />
                    )}
                    Verify MX
                  </button>
                </div>
                {emailVerifyResult && (
                  <div
                    className={`px-2.5 py-1.5 rounded-md text-[11px] flex items-center justify-between gap-2 border ${
                      emailVerifyResult.status === 'valid'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : emailVerifyResult.status === 'risky'
                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      {emailVerifyResult.reason}
                    </span>
                    {emailVerifyResult.mxHost && (
                      <span className="font-mono text-[10px] opacity-80 truncate max-w-[160px]">
                        MX: {emailVerifyResult.mxHost}
                      </span>
                    )}
                  </div>
                )}
                <input
                  type="text"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  aria-label="Email subject line"
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            )}

            <textarea
              rows={7}
              value={customBody}
              onChange={(e) => setCustomBody(e.target.value)}
              aria-label="Pitch message body"
              className="w-full px-3 py-2.5 text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 focus:bg-white"
            />

            {dispatchNotice && (
              <div
                className={`px-3 py-2 rounded-lg text-xs border ${
                  dispatchNotice.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {dispatchNotice.text}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied
                  </>
                ) : (
                  <>
                    {!hasUnlimitedPlan ? (
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    Copy
                  </>
                )}
              </button>

              {channel === 'email' ? (
                <>
                  <button
                    type="button"
                    onClick={() => void handleLaunchApiEmail()}
                    disabled={isSendingEmail}
                    className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {!hasUnlimitedPlan ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    {isSendingEmail
                      ? 'Launching Email...'
                      : agency.emailProvider === 'mailto'
                        ? 'Launch Email App'
                        : `Launch via ${getEmailProviderLabel(agency.emailProvider)}`}
                  </button>
                  {agency.emailProvider !== 'mailto' && (
                    <a
                      href={mailHref}
                      onClick={(e) => {
                        if (!hasUnlimitedPlan) {
                          e.preventDefault();
                          onRequireUpgrade(
                            'Email outreach requires a paid plan (₹99/week or ₹199/month).'
                          );
                          return;
                        }
                        onLogInteraction(
                          lead.id,
                          'email',
                          `Opened email app pitch for ${lead.name}`,
                          true
                        );
                        if (currentStatus === 'new' || currentStatus === 'shortlisted') {
                          onUpdateTracker(lead.id, { status: 'pitched' });
                        }
                      }}
                      className="px-3 py-2 text-xs font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                    >
                      {!hasUnlimitedPlan ? (
                        <Lock className="w-3.5 h-3.5 text-amber-600" />
                      ) : (
                        <Mail className="w-3.5 h-3.5" />
                      )}
                      Mailto
                    </a>
                  )}
                </>
              ) : (
                <>
                  {(waHref || agency.whatsappProvider !== 'wa_link') && (
                    <button
                      type="button"
                      onClick={() => void handleLaunchApiWhatsApp()}
                      disabled={isSendingWa}
                      className="px-3.5 py-2 text-xs font-medium bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {!hasUnlimitedPlan ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <MessageCircle className="w-3.5 h-3.5" />
                      )}
                      {isSendingWa
                        ? 'Sending WhatsApp...'
                        : agency.whatsappProvider === 'meta_cloud'
                          ? 'Send via WhatsApp API'
                          : agency.whatsappProvider === 'custom_webhook'
                            ? 'Send via WhatsApp Webhook'
                            : 'Launch WhatsApp'}
                    </button>
                  )}

                  <a
                    href={mailHref}
                    onClick={(e) => {
                      if (!hasUnlimitedPlan) {
                        e.preventDefault();
                        onRequireUpgrade(
                          'Email outreach requires a paid plan (₹99/week or ₹199/month).'
                        );
                        return;
                      }
                      onLogInteraction(
                        lead.id,
                        'email',
                        `Opened email pitch for ${lead.name}`,
                        true
                      );
                      if (currentStatus === 'new' || currentStatus === 'shortlisted') {
                        onUpdateTracker(lead.id, { status: 'pitched' });
                      }
                    }}
                    className="px-3 py-2 text-xs font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    {!hasUnlimitedPlan ? (
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <Mail className="w-3.5 h-3.5" />
                    )}
                    Email
                  </a>
                </>
              )}

              {telHref && (
                <a
                  href={telHref}
                  onClick={(e) => {
                    if (!hasUnlimitedPlan) {
                      e.preventDefault();
                      onRequireUpgrade(
                        'Phone call outreach & dialing requires a paid plan (₹99/week or ₹199/month).'
                      );
                      return;
                    }
                    onLogInteraction(
                      lead.id,
                      'call',
                      `Initiated call to ${lead.nationalPhone || lead.internationalPhone}`,
                      true
                    );
                  }}
                  className="px-3 py-2 text-xs font-medium bg-white text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  {!hasUnlimitedPlan ? (
                    <Lock className="w-3.5 h-3.5 text-amber-600" />
                  ) : (
                    <Phone className="w-3.5 h-3.5" />
                  )}
                  Call
                </a>
              )}
            </div>
          </section>

          {lead.placeAttributions.length > 0 && (
            <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-400">
              Data attributions: {lead.placeAttributions.join(', ')}
            </div>
          )}
        </div>
      </aside>

      <BrandedAuditReportModal
        isOpen={reportModalOpen}
        lead={lead}
        agency={agency}
        tracker={tracker}
        techAudit={techAudit}
        onClose={() => setReportModalOpen(false)}
      />
    </div>
  );
};
