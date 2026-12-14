import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileDown,
  FileText,
  Globe,
  Loader2,
  Palette,
  Printer,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AgencyProfile,
  BusinessLead,
  LeadNotesState,
  TechStackAuditResult,
} from '../types/lead';
import { calculateLeadScore } from '../utils/leadAudit';
import {
  buildAuditReportHtml,
  buildAuditReportSummaryText,
} from '../utils/growthTools';
import {
  AuditPdfTheme,
  generateAndDownloadBrandedAuditPdf,
} from '../utils/auditPdfGenerator';

interface BrandedAuditReportModalProps {
  isOpen: boolean;
  lead: BusinessLead | null;
  agency: AgencyProfile;
  techAudit?: TechStackAuditResult | null;
  tracker?: LeadNotesState;
  onClose: () => void;
}

const THEME_OPTIONS: Array<{
  id: AuditPdfTheme;
  label: string;
  swatch: string;
  headerClass: string;
  ctaBoxClass: string;
  ctaTitleClass: string;
  ctaBtnClass: string;
}> = [
  {
    id: 'slate',
    label: 'Executive Slate',
    swatch: 'bg-slate-900',
    headerClass: 'bg-slate-900',
    ctaBoxClass: 'border-blue-200 bg-blue-50/80',
    ctaTitleClass: 'text-blue-950',
    ctaBtnClass: 'bg-blue-600 hover:bg-blue-700',
  },
  {
    id: 'blue',
    label: 'Royal Blue',
    swatch: 'bg-blue-900',
    headerClass: 'bg-blue-950',
    ctaBoxClass: 'border-blue-200 bg-blue-50/80',
    ctaTitleClass: 'text-blue-950',
    ctaBtnClass: 'bg-blue-600 hover:bg-blue-700',
  },
  {
    id: 'indigo',
    label: 'Agency Indigo',
    swatch: 'bg-indigo-900',
    headerClass: 'bg-indigo-950',
    ctaBoxClass: 'border-indigo-200 bg-indigo-50/80',
    ctaTitleClass: 'text-indigo-950',
    ctaBtnClass: 'bg-indigo-600 hover:bg-indigo-700',
  },
  {
    id: 'emerald',
    label: 'Growth Emerald',
    swatch: 'bg-emerald-900',
    headerClass: 'bg-emerald-950',
    ctaBoxClass: 'border-emerald-200 bg-emerald-50/80',
    ctaTitleClass: 'text-emerald-950',
    ctaBtnClass: 'bg-emerald-600 hover:bg-emerald-700',
  },
];

export const BrandedAuditReportModal: React.FC<BrandedAuditReportModalProps> = ({
  isOpen,
  lead,
  agency,
  techAudit,
  tracker,
  onClose,
}) => {
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [pdfTheme, setPdfTheme] = useState<AuditPdfTheme>('slate');
  const [customNote, setCustomNote] = useState('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfDownloaded, setPdfDownloaded] = useState(false);

  if (!isOpen || !lead) return null;

  const activeTheme =
    THEME_OPTIONS.find((t) => t.id === pdfTheme) ?? THEME_OPTIONS[0];
  const score = calculateLeadScore(lead);
  const healthScore = Math.max(10, 100 - score.score);
  const todayLabel = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const handleDownloadPdf = () => {
    setIsGeneratingPdf(true);
    try {
      generateAndDownloadBrandedAuditPdf({
        lead,
        agency,
        techAudit,
        tracker,
        theme: pdfTheme,
        customSummaryNote: customNote.trim() || undefined,
      });
      setPdfDownloaded(true);
      setTimeout(() => setPdfDownloaded(false), 2400);
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const handleCopySummary = async () => {
    const text = buildAuditReportSummaryText(lead, agency, techAudit);
    await navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 1800);
  };

  const handleDownloadHtml = () => {
    const html = buildAuditReportHtml(lead, agency, techAudit);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSlug = lead.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    link.href = url;
    link.download = `${safeSlug || 'business'}-digital-audit-report.html`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/55 flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col print:max-h-none print:shadow-none print:border-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Action Bar (hidden on print) */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600" />
            <span className="text-sm font-semibold text-slate-900">
              White-Label Branded PDF Audit Report
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedSummary ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {copiedSummary ? 'Copied' : 'Copy Text'}
              </span>
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              title="Download standalone HTML report"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">HTML</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
              title="Print report"
            >
              <Printer className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={isGeneratingPdf}
              onClick={handleDownloadPdf}
              className="px-3.5 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              {isGeneratingPdf ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : pdfDownloaded ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <FileDown className="w-3.5 h-3.5" />
              )}
              {pdfDownloaded ? 'PDF Downloaded!' : 'Download Branded PDF'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close audit report"
              className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* White-Label Theme & Custom Summary Controls (hidden on print) */}
        <div className="px-5 py-3 border-b border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1">
              <Palette className="w-3.5 h-3.5" />
              PDF Theme:
            </span>
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setPdfTheme(t.id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  pdfTheme === t.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span className={`w-2.5 h-2.5 rounded-full ${t.swatch} border border-white/40`} />
                {t.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value.slice(0, 220))}
            placeholder="Optional consultant note to include in PDF..."
            className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-400 focus:outline-none sm:w-64"
          />
        </div>

        {/* Printable Branded Report Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-8 space-y-6 bg-white">
          {/* Dark Branded Header */}
          <div
            className={`rounded-xl text-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${activeTheme.headerClass}`}
          >
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-300">
                Local Digital Growth Audit
              </div>
              <h2 className="text-xl sm:text-2xl font-bold mt-1 truncate">
                {lead.name}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                {lead.category} · {lead.formattedAddress}
              </p>
            </div>
            <div className="sm:text-right shrink-0">
              <div className="text-[11px] text-slate-400">Prepared exclusively by</div>
              <div className="text-base font-bold text-white">
                {agency.agencyName}
              </div>
              <div className="text-xs text-slate-300">
                {agency.senderName} · {todayLabel}
              </div>
            </div>
          </div>

          {customNote.trim() && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                Executive Summary Note
              </div>
              {customNote.trim()}
            </div>
          )}

          {/* 3-Column Scorecard */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Digital Health Score
              </div>
              <div
                className={`text-3xl font-extrabold font-mono tabular-nums mt-1 ${
                  healthScore >= 70
                    ? 'text-emerald-700'
                    : healthScore >= 40
                      ? 'text-amber-700'
                      : 'text-red-700'
                }`}
              >
                {healthScore}/100
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {lead.opportunityLabel}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Maps &amp; Search Visibility
              </div>
              <div className="text-sm font-bold text-slate-900 mt-1.5">
                {lead.hasGmbProfile === false
                  ? 'No Google Profile Found'
                  : lead.gmbStatusLabel}
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Bing Places: {lead.hasBingPlaces ? 'Listed' : 'Not Listed'}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">
                {lead.rating !== null
                  ? `${lead.rating.toFixed(1)}★ (${lead.userRatingCount} reviews)`
                  : 'No public Google reviews'}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-[11px] font-semibold uppercase text-slate-500">
                Website Readiness
              </div>
              <div
                className={`text-sm font-bold mt-1.5 flex items-center gap-1.5 ${
                  lead.hasWebsite ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                <Globe className="w-4 h-4 shrink-0" />
                {lead.hasWebsite
                  ? 'Official Site Active'
                  : lead.websiteType === 'social_only'
                    ? `Only ${lead.socialWebsitePlatform || 'Social'} Link`
                    : 'Missing Official Website'}
              </div>
              <div className="text-xs text-slate-500 mt-1 truncate">
                {lead.websiteUri || 'No domain linked'}
              </div>
            </div>
          </div>

          {/* Priority Gaps */}
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-slate-900">
              Priority Growth Gaps Identified
            </h3>
            {lead.gaps.length === 0 ? (
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Core listing elements are present — prime for conversion &amp; paid ads scaling.
              </div>
            ) : (
              <div className="space-y-2">
                {lead.gaps.map((gap, i) => (
                  <div
                    key={`${gap.code}_${i}`}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start gap-2.5"
                  >
                    <AlertTriangle
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        gap.severity === 'high'
                          ? 'text-red-600'
                          : gap.severity === 'medium'
                            ? 'text-amber-600'
                            : 'text-slate-500'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {gap.label}
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        {gap.pitchAngle}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Website Tech & Pixel Audit Results (if run) */}
          {techAudit && (
            <div className="space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-blue-600" />
                Live Website Tech-Stack, Speed &amp; Ad-Pixel Scan
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">
                    SSL / HTTPS
                  </div>
                  <div
                    className={`font-bold mt-1 ${
                      techAudit.https ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {techAudit.https ? 'Secure (HTTPS)' : 'Missing SSL'}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">
                    Response Speed
                  </div>
                  <div className="font-bold mt-1 text-slate-900 font-mono">
                    {techAudit.loadTimeMs ? `${techAudit.loadTimeMs}ms` : 'Timeout'}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">
                    Meta Pixel
                  </div>
                  <div
                    className={`font-bold mt-1 ${
                      techAudit.pixels.metaPixel ? 'text-emerald-700' : 'text-red-700'
                    }`}
                  >
                    {techAudit.pixels.metaPixel ? 'Installed' : 'Not Found'}
                  </div>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <div className="text-[10px] uppercase text-slate-400 font-semibold">
                    Google Analytics / Ads
                  </div>
                  <div
                    className={`font-bold mt-1 ${
                      techAudit.pixels.googleAnalytics || techAudit.pixels.googleAds
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {techAudit.pixels.googleAnalytics ? 'GA4' : 'No GA4'} ·{' '}
                    {techAudit.pixels.googleAds ? 'Ads' : 'No Ads'}
                  </div>
                </div>
              </div>
              {techAudit.pitchAngles.length > 0 && (
                <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700">
                  {techAudit.pitchAngles.map((angle, idx) => (
                    <li key={idx}>{angle}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Branded Agency CTA Footer */}
          <div
            className={`rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${activeTheme.ctaBoxClass}`}
          >
            <div>
              <div
                className={`text-sm font-bold flex items-center gap-1.5 ${activeTheme.ctaTitleClass}`}
              >
                <Sparkles className="w-4 h-4" />
                Action Plan by {agency.agencyName}
              </div>
              <p className="text-xs text-slate-700 mt-1">
                We specialize in {agency.offerSummary}. Reply directly to{' '}
                <span className="font-semibold">{agency.senderName}</span> to
                walk through these quick wins for {lead.name}.
              </p>
            </div>
            {agency.portfolioUrl && (
              <a
                href={
                  agency.portfolioUrl.startsWith('http')
                    ? agency.portfolioUrl
                    : `https://${agency.portfolioUrl}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className={`px-3.5 py-2 text-xs font-semibold text-white rounded-lg whitespace-nowrap shrink-0 text-center ${activeTheme.ctaBtnClass}`}
              >
                View Portfolio
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
