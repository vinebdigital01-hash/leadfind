import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  FileDown,
  Flame,
  Globe,
  Lock,
  Mail,
  MessageSquareText,
  Phone,
  Search,
  Star,
  Wand2,
} from 'lucide-react';
import { BusinessLead, LeadNotesState, LeadStatus } from '../types/lead';
import { calculateLeadScore } from '../utils/leadAudit';
import { getLeadTagStyle } from '../utils/leadTags';
import { buildVineSitesHandoffUrl } from '../utils/vineSites';

export type SortField = 'score' | 'opportunity' | 'name' | 'rating' | 'reviews';

const CRM_STATUS_DISPLAY: Record<LeadStatus, { label: string; className: string }> = {
  new: { label: 'New', className: 'text-slate-400' },
  shortlisted: { label: 'Shortlisted', className: 'text-blue-700 font-medium' },
  pitched: { label: 'Pitched', className: 'text-indigo-700 font-medium' },
  replied: { label: 'Replied', className: 'text-amber-700 font-medium' },
  booked: { label: 'Converted', className: 'text-emerald-700 font-semibold' },
};

interface LeadTableProps {
  leads: BusinessLead[];
  selectedLeadId: string | null;
  checkedIds: Record<string, boolean>;
  notesMap: Record<string, LeadNotesState>;
  isLoading: boolean;
  hasSearched: boolean;
  sortField: SortField;
  sortAsc: boolean;
  onSort: (field: SortField) => void;
  onToggleCheck: (id: string) => void;
  onToggleCheckAll: () => void;
  onSelectLead: (lead: BusinessLead) => void;
  onOpenDrawer: (lead: BusinessLead) => void;
  onToggleShortlist: (lead: BusinessLead) => void;
  onQuickStartSearch: () => void;
  onResetFilters?: () => void;
  hasActiveFilters?: boolean;
  hasUnlimitedPlan: boolean;
  canUseFilters?: boolean;
  canShowDiscoveryFeatures?: boolean;
  agencyName?: string;
  activeTagFilter?: string;
  onFilterByTag?: (tagLabel: string) => void;
  onDownloadPdfAudit?: (lead: BusinessLead) => void;
  onRequireUpgrade: (reason: string) => void;
}

export const LeadTable: React.FC<LeadTableProps> = ({
  leads,
  selectedLeadId,
  checkedIds,
  notesMap,
  isLoading,
  hasSearched,
  sortField,
  onSort,
  onToggleCheck,
  onToggleCheckAll,
  onSelectLead,
  onOpenDrawer,
  onToggleShortlist,
  onQuickStartSearch,
  onResetFilters,
  hasActiveFilters = false,
  hasUnlimitedPlan,
  canUseFilters,
  canShowDiscoveryFeatures,
  agencyName = 'Vine B Digital',
  activeTagFilter = 'all',
  onFilterByTag,
  onDownloadPdfAudit,
  onRequireUpgrade,
}) => {
  const allowFilterSort = canUseFilters ?? hasUnlimitedPlan;
  const showDiscovery = canShowDiscoveryFeatures ?? hasUnlimitedPlan;

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;
  const totalPages = Math.ceil(leads.length / pageSize) || 1;

  useEffect(() => {
    setCurrentPage(1);
  }, [leads.length]);

  const pagedLeads = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return leads.slice(start, start + pageSize);
  }, [leads, currentPage, pageSize]);

  const allChecked =
    pagedLeads.length > 0 && pagedLeads.every((lead) => Boolean(checkedIds[lead.id]));

  if (isLoading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-500">
            Scanning Google Maps, Bing Maps &amp; web search engines...
          </span>
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="px-4 h-14 flex items-center gap-4 animate-pulse"
            >
              <div className="w-4 h-4 bg-slate-200 rounded" />
              <div className="flex-1 space-y-1.5">
                <div className="h-3.5 bg-slate-200 rounded w-1/3" />
                <div className="h-2.5 bg-slate-100 rounded w-1/2" />
              </div>
              <div className="w-24 h-3 bg-slate-200 rounded" />
              <div className="w-16 h-3 bg-slate-100 rounded" />
              <div className="w-20 h-7 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (leads.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center flex flex-col items-center justify-center min-h-[380px]">
        <div className="w-11 h-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 mb-3">
          <Search className="w-5 h-5" />
        </div>
        <h3 className="text-base font-semibold text-slate-900">
          {hasSearched
            ? 'No matching businesses for this filter'
            : 'Ready to scan local businesses'}
        </h3>
        <p className="text-sm text-slate-500 mt-1.5 max-w-md leading-relaxed">
          {hasSearched
            ? 'Try resetting your active filters, expanding the search radius, or scanning a different business category.'
            : 'Choose a business category and city above, then run a scan to spot businesses missing a website, phone number, or Google profile details.'}
        </p>
        {hasSearched && hasActiveFilters && onResetFilters ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-5 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Reset Audit Filters
          </button>
        ) : !hasSearched ? (
          <button
            type="button"
            onClick={onQuickStartSearch}
            className="mt-5 px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Run Sample Scan
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
      {/* Mobile Card List (< md) */}
      <div className="md:hidden divide-y divide-slate-200">
        {pagedLeads.map((lead) => {
          const isSelected = lead.id === selectedLeadId;
          const isChecked = Boolean(checkedIds[lead.id]);
          const tracker = notesMap[lead.id];
          const statusKey: LeadStatus = tracker?.status ?? 'new';
          const statusDisplay = CRM_STATUS_DISPLAY[statusKey];
          const isShortlisted =
            statusKey === 'shortlisted' ||
            statusKey === 'pitched' ||
            statusKey === 'replied' ||
            statusKey === 'booked';
          const scoreResult = calculateLeadScore(lead);
          const isHighPriorityHot = scoreResult.score > 80;
          const scoreColorClass =
            scoreResult.tier === 'hot'
              ? 'text-red-700'
              : scoreResult.tier === 'warm'
                ? 'text-amber-700'
                : 'text-slate-500';
          const email =
            tracker?.ownerEmail ||
            lead.socialEnrichment?.ownerEmail ||
            tracker?.customEmail ||
            lead.socialEnrichment?.email;

          return (
            <div
              key={lead.id}
              onClick={() => onSelectLead(lead)}
              className={`p-4 space-y-2.5 transition-colors cursor-pointer ${
                isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => onToggleCheck(lead.id)}
                    aria-label={`Select ${lead.name}`}
                    className="w-4 h-4 mt-1 rounded border-slate-300 text-slate-900 focus:ring-blue-600 cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-sm text-slate-900">
                        {lead.name}
                      </span>
                      {showDiscovery && isHighPriorityHot && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-orange-700 text-[10px] font-semibold">
                          <Flame className="w-3 h-3 fill-orange-500 text-orange-600" />
                          Hot
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {lead.category} · {lead.shortAddress}
                    </div>
                    {lead.socialProfileUrl && (
                      <a
                        href={lead.socialProfileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline max-w-full truncate"
                      >
                        <span className="truncate">
                          {lead.socialProfilePlatform === 'instagram'
                            ? 'Instagram'
                            : lead.socialProfilePlatform === 'facebook'
                              ? 'Facebook'
                              : 'LinkedIn'}
                          {lead.socialHandle ? ` · ${lead.socialHandle}` : ' Profile'}
                        </span>
                        <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                      </a>
                    )}
                    {tracker?.tags && tracker.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {tracker.tags.map((tag) => {
                          const style = getLeadTagStyle(tag.color);
                          const isActiveTag =
                            activeTagFilter.toLowerCase() ===
                            tag.label.toLowerCase();
                          return (
                            <button
                              key={tag.id || tag.label}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFilterByTag?.(
                                  isActiveTag ? 'all' : tag.label
                                );
                              }}
                              title={`Filter pipeline by tag "${tag.label}"`}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                                isActiveTag ? style.activeClass : style.badgeClass
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isActiveTag ? 'bg-white' : style.dotClass
                                }`}
                              />
                              <span>{tag.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {showDiscovery ? (
                  <div className="text-right shrink-0">
                    <div className={`font-mono text-sm font-bold tabular-nums ${scoreColorClass}`}>
                      {scoreResult.score}/100
                    </div>
                    <div className={`text-[11px] font-medium ${scoreColorClass}`}>
                      {scoreResult.tierLabel}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequireUpgrade(
                        '0-100 Digital Gap Scoring & Lead Priority Ranking require a paid plan (₹99/week or ₹199/month).'
                      );
                    }}
                    className="px-2 py-1 text-[11px] font-semibold bg-amber-50 border border-amber-200 text-amber-800 rounded-md inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Lock className="w-3 h-3" />
                    Score (Pro)
                  </button>
                )}
              </div>

              <div className="pl-6 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  {showDiscovery && (
                    <span className={statusDisplay.className}>
                      Status: {statusDisplay.label}
                    </span>
                  )}
                  <span
                    className={
                      lead.hasWebsite
                        ? 'text-emerald-700'
                        : lead.websiteType === 'social_only'
                          ? 'text-amber-700 font-semibold'
                          : 'text-red-700 font-semibold'
                    }
                  >
                    {lead.websiteType === 'social_only'
                      ? `Only ${lead.socialWebsitePlatform || 'Social'} Link`
                      : lead.hasWebsite
                        ? 'Has Website'
                        : 'No Website'}
                  </span>
                  {lead.rating !== null && (
                    <span className="font-mono text-slate-700 tabular-nums">
                      {lead.rating.toFixed(1)} ★ ({lead.userRatingCount})
                    </span>
                  )}
                </div>

                {showDiscovery ? (
                  lead.socialEnrichment?.status === 'loading' && !email ? (
                    <div className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                      <Mail className="w-3 h-3 animate-pulse shrink-0" />
                      Finding email &amp; owner...
                    </div>
                  ) : (
                    <>
                      {email && (
                        <div className="font-mono text-blue-700 inline-flex items-center gap-1 truncate max-w-full">
                          <Mail className="w-3 h-3 shrink-0" />
                          <span className="truncate">{email}</span>
                        </div>
                      )}
                      {(() => {
                        const s = lead.socialEnrichment?.socials;
                        const found = [
                          s?.instagram ? 'IG' : null,
                          s?.facebook ? 'FB' : null,
                          s?.linkedin ? 'LI' : null,
                          s?.youtube ? 'YT' : null,
                          s?.x ? 'X' : null,
                        ].filter(Boolean);
                        return found.length > 0 ? (
                          <div className="text-[10px] text-slate-500">
                            Socials: {found.join(' · ')}
                          </div>
                        ) : null;
                      })()}
                    </>
                  )
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRequireUpgrade(
                        'Owner Email, Decision-Maker & Social Profile Discovery require a paid plan (₹99/week or ₹199/month).'
                      );
                    }}
                    className="text-[11px] font-medium text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                    Unlock Owner Email &amp; Socials
                  </button>
                )}

                {lead.nationalPhone && (
                  <div className="font-mono text-slate-600 tabular-nums">
                    {lead.nationalPhone}
                  </div>
                )}

                <div
                  className="pt-1.5 flex items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onToggleShortlist(lead)}
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
                      hasUnlimitedPlan && isShortlisted
                        ? 'bg-blue-50 border-blue-200 text-blue-700'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {!hasUnlimitedPlan ? (
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                    ) : (
                      <Bookmark className={`w-3.5 h-3.5 ${isShortlisted ? 'fill-blue-600' : ''}`} />
                    )}
                    {hasUnlimitedPlan && isShortlisted ? 'Saved' : 'Save'}
                  </button>
                  <a
                    href={buildVineSitesHandoffUrl(lead, agencyName, tracker, {
                      mode: 'chat',
                      autoGenerate: true,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Auto-build a demo website in Vine Sites with this lead's details"
                    className={`min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-lg border inline-flex items-center gap-1.5 ${
                      !lead.hasWebsite
                        ? 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-700'
                        : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                    }`}
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Demo Site
                  </a>
                  {onDownloadPdfAudit && (
                    <button
                      type="button"
                      onClick={() => onDownloadPdfAudit(lead)}
                      title={`Download branded PDF audit report for ${lead.name}`}
                      aria-label={`Download branded PDF audit report for ${lead.name}`}
                      className="min-h-[40px] px-2.5 py-1.5 text-xs font-medium rounded-lg border bg-white border-slate-200 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5 text-blue-600" />
                      PDF
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenDrawer(lead)}
                    className="min-h-[40px] flex-1 px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <MessageSquareText className="w-3.5 h-3.5" />
                    Audit &amp; Pitch
                  </button>
                </div>
              </div>
            </div>
          );
        })}
        {totalPages > 1 && (
          <div className="px-3 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="font-medium text-slate-700">
              Page {currentPage} of {totalPages} ({leads.length} leads)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 font-medium cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 font-medium cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Desktop & Tablet High-Density Table (md+) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-500">
              <th className="pl-4 pr-2 py-2.5 w-9">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={onToggleCheckAll}
                  aria-label="Select all visible leads"
                  className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-blue-600 cursor-pointer"
                />
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onSort('name')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  Business
                  {sortField === 'name' && <ArrowUpDown className="w-3 h-3" />}
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onSort('score')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  {!allowFilterSort && <Lock className="w-3 h-3 text-amber-600" />}
                  Priority Score
                  {allowFilterSort && sortField === 'score' && <ArrowUpDown className="w-3 h-3" />}
                </button>
              </th>
              <th className="px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onSort('opportunity')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  {!allowFilterSort && <Lock className="w-3 h-3 text-amber-600" />}
                  Website & Missing Gaps
                  {allowFilterSort && sortField === 'opportunity' && <ArrowUpDown className="w-3 h-3" />}
                </button>
              </th>
              <th className="px-3 py-2.5">Phone</th>
              <th className="px-3 py-2.5 text-right">
                <button
                  type="button"
                  onClick={() => onSort('rating')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ml-auto"
                >
                  Rating
                  {sortField === 'rating' && <ArrowUpDown className="w-3 h-3" />}
                </button>
              </th>
              <th className="px-3 py-2.5 text-right">
                <button
                  type="button"
                  onClick={() => onSort('reviews')}
                  className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer whitespace-nowrap ml-auto"
                >
                  Reviews
                  {sortField === 'reviews' && <ArrowUpDown className="w-3 h-3" />}
                </button>
              </th>
              <th className="pl-3 pr-4 py-2.5 text-right whitespace-nowrap">
                Outreach
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {pagedLeads.map((lead) => {
              const isSelected = lead.id === selectedLeadId;
              const isChecked = Boolean(checkedIds[lead.id]);
              const tracker = notesMap[lead.id];
              const statusKey: LeadStatus = tracker?.status ?? 'new';
              const statusDisplay = CRM_STATUS_DISPLAY[statusKey];
              const isShortlisted =
                statusKey === 'shortlisted' ||
                statusKey === 'pitched' ||
                statusKey === 'replied' ||
                statusKey === 'booked';

              const secondaryGaps = lead.gaps.filter(
                (g) => g.code !== 'no_website'
              );
              const scoreResult = calculateLeadScore(lead);
              const isHighPriorityHot = scoreResult.score > 80;
              const scoreColorClass =
                scoreResult.tier === 'hot'
                  ? 'text-red-700'
                  : scoreResult.tier === 'warm'
                    ? 'text-amber-700'
                    : 'text-slate-500';

              return (
                <tr
                  key={lead.id}
                  onClick={() => onSelectLead(lead)}
                  className={`transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/70'
                      : 'hover:bg-slate-50/80'
                  }`}
                >
                  <td
                    className="pl-4 pr-2 py-3 align-top"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => onToggleCheck(lead.id)}
                      aria-label={`Select ${lead.name}`}
                      className="w-4 h-4 mt-0.5 rounded border-slate-300 text-slate-900 focus:ring-blue-600 cursor-pointer"
                    />
                  </td>

                  <td className="px-3 py-3 align-top max-w-[240px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-medium text-slate-900 truncate">
                        {lead.name}
                      </span>
                      {showDiscovery && isHighPriorityHot && (
                        <span
                          title={`Hot opportunity: priority score ${scoreResult.score}/100`}
                          aria-label={`Hot prospect, score ${scoreResult.score} out of 100`}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-orange-700 text-[10px] font-semibold whitespace-nowrap shrink-0"
                        >
                          <Flame
                            className="w-3 h-3 fill-orange-500 text-orange-600 shrink-0"
                            aria-hidden="true"
                          />
                          Hot
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      <span>{lead.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{lead.shortAddress}</span>
                    </div>
                    <div className="text-[11px] mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      {showDiscovery && (
                        <span className={statusDisplay.className}>
                          Status: {statusDisplay.label}
                        </span>
                      )}
                      {showDiscovery && (tracker?.outreachCount ?? 0) > 0 && (
                        <span className="text-slate-400 font-normal font-mono tabular-nums">
                          · {tracker!.outreachCount} touch
                          {tracker!.outreachCount === 1 ? '' : 'es'}
                        </span>
                      )}
                      {lead.discoverySource && (
                        <span className="text-[10px] font-medium px-1.5 py-0.2 bg-slate-100 text-slate-600 rounded border border-slate-200/80 whitespace-nowrap">
                          {lead.discoverySource}
                        </span>
                      )}
                      {lead.socialProfileUrl && (
                        <a
                          href={lead.socialProfileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          title={`Open ${lead.socialProfileUrl}`}
                          className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.2 bg-blue-50 text-blue-700 border border-blue-200/80 rounded hover:bg-blue-100 whitespace-nowrap max-w-[160px] truncate"
                        >
                          <span className="truncate">
                            {lead.socialHandle || lead.socialProfilePlatform}
                          </span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                        </a>
                      )}
                    </div>
                    {tracker?.tags && tracker.tags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {tracker.tags.map((tag) => {
                          const style = getLeadTagStyle(tag.color);
                          const isActiveTag =
                            activeTagFilter.toLowerCase() ===
                            tag.label.toLowerCase();
                          return (
                            <button
                              key={tag.id || tag.label}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onFilterByTag?.(
                                  isActiveTag ? 'all' : tag.label
                                );
                              }}
                              title={`Filter pipeline by tag "${tag.label}"`}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border transition-colors cursor-pointer ${
                                isActiveTag ? style.activeClass : style.badgeClass
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  isActiveTag ? 'bg-white' : style.dotClass
                                }`}
                              />
                              <span>{tag.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-3 align-top whitespace-nowrap">
                    {showDiscovery ? (
                      <div className="flex flex-col">
                        <div className="inline-flex items-center gap-1.5">
                          <span
                            className={`font-mono text-xs font-bold tabular-nums ${scoreColorClass}`}
                          >
                            {scoreResult.score}/100
                          </span>
                        </div>
                        <span className={`text-[11px] font-medium ${scoreColorClass}`}>
                          {scoreResult.tierLabel}
                        </span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequireUpgrade(
                            '0-100 Digital Gap Scoring & Lead Priority Ranking require a paid plan (₹99/week or ₹199/month).'
                          );
                        }}
                        className="px-2 py-1 text-[11px] font-medium bg-amber-50 border border-amber-200 text-amber-800 rounded inline-flex items-center gap-1 cursor-pointer hover:bg-amber-100"
                      >
                        <Lock className="w-3 h-3 shrink-0" />
                        Pro
                      </button>
                    )}
                  </td>

                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-col gap-0.5">
                      {!lead.hasWebsite ? (
                        lead.socialEnrichment?.discoveredWebsite ? (
                          <a
                            href={lead.socialEnrichment.discoveredWebsite}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap max-w-[190px] truncate"
                            title="Website discovered via web search (missing from Google Maps)"
                          >
                            <Globe className="w-3.5 h-3.5 shrink-0" />
                            Web: {lead.socialEnrichment.discoveredWebsite.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
                            <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                          </a>
                        ) : lead.websiteType === 'social_only' && lead.websiteUri ? (
                          <a
                            href={lead.websiteUri}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 hover:underline whitespace-nowrap max-w-[190px] truncate"
                            title={`Google Maps links to ${lead.socialWebsitePlatform || 'a social page'} instead of an official website`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            Only {lead.socialWebsitePlatform || 'Social'} Link
                            <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                          </a>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            No Website
                          </span>
                        )
                      ) : (
                        <a
                          href={lead.websiteUri!}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline whitespace-nowrap max-w-[170px] truncate"
                        >
                          <Globe className="w-3.5 h-3.5 shrink-0" />
                          {lead.websiteUri!.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                        </a>
                      )}

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium whitespace-nowrap">
                        <span
                          className={
                            lead.hasGmbProfile === false ||
                            lead.gmbStatus === 'unclaimed_risk'
                              ? 'text-red-700'
                              : lead.gmbStatus === 'incomplete_gbp'
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }
                        >
                          {lead.hasGmbProfile === false
                            ? 'No GMB'
                            : `GMB: ${lead.gmbStatusLabel}`}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={
                            lead.hasBingPlaces
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }
                        >
                          {lead.hasBingPlaces ? 'On Bing' : 'No Bing'}
                        </span>
                      </div>

                      {!showDiscovery ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRequireUpgrade(
                              'Owner Email, Decision-Maker & Social Profile Discovery require a paid plan (₹99/week or ₹199/month).'
                            );
                          }}
                          className="text-[11px] font-medium text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer text-left"
                        >
                          <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                          Owner Email &amp; Socials (Pro)
                        </button>
                      ) : lead.socialEnrichment?.status === 'loading' &&
                      !tracker?.ownerEmail &&
                      !lead.socialEnrichment?.ownerEmail &&
                      !lead.socialEnrichment?.email ? (
                        <div className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                          <Mail className="w-3 h-3 animate-pulse shrink-0" />
                          Finding email &amp; owner...
                        </div>
                      ) : (tracker?.ownerName ||
                        lead.socialEnrichment?.ownerName ||
                        tracker?.ownerEmail ||
                        lead.socialEnrichment?.ownerEmail ||
                        tracker?.customEmail ||
                        lead.socialEnrichment?.email ||
                        lead.socialEnrichment?.status === 'done') && (
                        <div className="text-[11px] text-slate-700 truncate max-w-[240px] space-y-0.5">
                          {(tracker?.ownerName || lead.socialEnrichment?.ownerName) && (
                            <div className="font-medium text-slate-800 truncate">
                              Owner: {tracker?.ownerName || lead.socialEnrichment?.ownerName}
                            </div>
                          )}
                          {(() => {
                            const s = lead.socialEnrichment?.socials;
                            const found = [
                              s?.instagram ? 'IG' : null,
                              s?.facebook ? 'FB' : null,
                              s?.linkedin ? 'LI' : null,
                              s?.youtube ? 'YT' : null,
                              s?.x ? 'X' : null,
                            ].filter(Boolean);
                            const email =
                              tracker?.ownerEmail ||
                              lead.socialEnrichment?.ownerEmail ||
                              tracker?.customEmail ||
                              lead.socialEnrichment?.email;
                            if (!email && found.length === 0) {
                              return (
                                <span className="text-slate-400">
                                  No public email listed
                                </span>
                              );
                            }
                            return (
                              <div className="space-y-0.5">
                                {email && (
                                  <div className="font-mono text-[11px] font-medium text-blue-700 inline-flex items-center gap-1 truncate max-w-full">
                                    <Mail className="w-3 h-3 shrink-0 text-blue-600" />
                                    <span className="truncate">{email}</span>
                                  </div>
                                )}
                                {found.length > 0 && (
                                  <div className="text-[10px] text-slate-500">
                                    Socials: {found.join(' · ')}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {showDiscovery && (secondaryGaps.length > 0 ? (
                        <div className="text-xs text-slate-500 whitespace-nowrap truncate max-w-[200px]">
                          {secondaryGaps.map((g) => g.label).join(' · ')}
                        </div>
                      ) : (
                        lead.hasWebsite && (
                          <div className="inline-flex items-center gap-1 text-xs text-slate-500">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            Profile complete
                          </div>
                        )
                      ))}
                    </div>
                  </td>

                  <td className="px-3 py-3 align-top whitespace-nowrap">
                    {lead.nationalPhone ? (
                      <span className="font-mono text-xs text-slate-700 tabular-nums">
                        {lead.nationalPhone}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-amber-700 inline-flex items-center gap-1">
                        <Phone className="w-3 h-3" />
                        Missing
                      </span>
                    )}
                  </td>

                  <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                    {lead.rating !== null ? (
                      <span className="inline-flex items-center justify-end gap-1 text-xs font-medium text-slate-800 tabular-nums font-mono">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400" />
                        {lead.rating.toFixed(1)}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">-</span>
                    )}
                  </td>

                  <td className="px-3 py-3 align-top text-right whitespace-nowrap font-mono text-xs text-slate-600 tabular-nums">
                    {lead.userRatingCount}
                  </td>

                  <td
                    className="pl-3 pr-4 py-3 align-top text-right whitespace-nowrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="inline-flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onToggleShortlist(lead)}
                        title={
                          !hasUnlimitedPlan
                            ? 'Save to shortlist (Pro)'
                            : isShortlisted
                              ? 'Saved in shortlist'
                              : 'Save to shortlist'
                        }
                        aria-label={
                          !hasUnlimitedPlan
                            ? `Upgrade to save ${lead.name} to shortlist`
                            : isShortlisted
                              ? `Remove ${lead.name} from shortlist`
                              : `Save ${lead.name} to shortlist`
                        }
                        className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
                          hasUnlimitedPlan && isShortlisted
                            ? 'bg-blue-50 border-blue-200 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-500 hover:text-slate-900 hover:border-slate-300'
                        }`}
                      >
                        {!hasUnlimitedPlan ? (
                          <Lock className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Bookmark
                            className={`w-3.5 h-3.5 ${
                              isShortlisted ? 'fill-blue-600' : ''
                            }`}
                          />
                        )}
                      </button>

                      <a
                        href={buildVineSitesHandoffUrl(lead, agencyName, tracker, {
                          mode: 'chat',
                          autoGenerate: true,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Build live demo website for ${lead.name} in Vine Sites`}
                        aria-label={`Build live demo website for ${lead.name} in Vine Sites`}
                        className={`p-1.5 rounded-md border transition-colors inline-flex items-center ${
                          !lead.hasWebsite
                            ? 'bg-indigo-50 border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                            : 'bg-white border-slate-200 text-slate-500 hover:text-indigo-700 hover:border-indigo-200'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                      </a>

                      {onDownloadPdfAudit && (
                        <button
                          type="button"
                          onClick={() => onDownloadPdfAudit(lead)}
                          title={`Download branded PDF audit report for ${lead.name}`}
                          aria-label={`Download branded PDF audit report for ${lead.name}`}
                          className="p-1.5 rounded-md border bg-white border-slate-200 text-slate-600 hover:text-blue-700 hover:border-blue-200 hover:bg-blue-50 transition-colors cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenDrawer(lead)}
                        className="px-2.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageSquareText className="w-3.5 h-3.5" />
                        Pitch
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {totalPages > 1 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
            <div>
              Showing <span className="font-semibold text-slate-900">{(currentPage - 1) * pageSize + 1}</span> to{' '}
              <span className="font-semibold text-slate-900">{Math.min(currentPage * pageSize, leads.length)}</span> of{' '}
              <span className="font-semibold text-slate-900">{leads.length}</span> results
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-slate-700 shadow-sm transition-colors cursor-pointer"
              >
                Previous
              </button>
              <div className="flex items-center gap-1">
                {Array.from({ length: totalPages }).map((_, i) => {
                  const pNum = i + 1;
                  return (
                    <button
                      key={pNum}
                      type="button"
                      onClick={() => setCurrentPage(pNum)}
                      className={`w-7 h-7 rounded-md font-medium text-xs transition-colors cursor-pointer ${
                        currentPage === pNum
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {pNum}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-slate-700 shadow-sm transition-colors cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
