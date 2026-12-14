import React, { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  Filter,
  Flame,
  Globe,
  Lock,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Tag,
  X,
} from 'lucide-react';
import {
  AuditFiltersState,
  EmailFilter,
  HoursFilter,
  LeadTag,
  ListingPresenceFilter,
  PhoneFilter,
  PipelineFilter,
  PreScanLeadTarget,
  RatingRangeFilter,
  ReviewRangeFilter,
  SearchFiltersState,
  SearchPreset,
  SmartRecipeId,
  SocialProfilePlatform,
  WebsiteFilter,
} from '../types/lead';
import {
  countActiveAuditFilters,
  countActiveSearchFilters,
  PRE_SCAN_TARGET_OPTIONS,
  SEARCH_PRESETS,
} from '../utils/leadAudit';
import { getLeadTagStyle } from '../utils/leadTags';
import {
  LocationAutocomplete,
  SelectedLocation,
} from './LocationAutocomplete';

interface SearchFilterBarProps {
  showSearchForm: boolean;
  categoryQuery: string;
  selectedIncludedType?: string;
  locationText: string;
  searchFilters: SearchFiltersState;
  auditFilters: AuditFiltersState;
  isScanning: boolean;
  placesReady: boolean;
  totalLeadsCount: number;
  filteredLeadsCount: number;
  sortField: 'score' | 'opportunity' | 'name' | 'rating' | 'reviews';
  crmStatusCounts: Record<'all' | 'new' | 'shortlisted' | 'pitched' | 'replied' | 'booked', number>;
  availableTags?: LeadTag[];
  tagCounts?: Record<string, number>;
  onChangeCategory: (query: string, includedType?: string) => void;
  onSelectPreset: (preset: SearchPreset) => void;
  onChangeLocationText: (text: string) => void;
  onSelectLocation: (loc: SelectedLocation) => void;
  onClearLocation: () => void;
  onChangeSearchFilters: (patch: Partial<SearchFiltersState>) => void;
  onResetSearchFilters: () => void;
  onSubmitSearch: () => void;
  onChangeAuditFilters: (patch: Partial<AuditFiltersState>) => void;
  onResetAuditFilters: () => void;
  onSelectSortPreset: (field: 'score' | 'opportunity' | 'name' | 'rating' | 'reviews') => void;
  isEnrichingSocials?: boolean;
  hasUnlimitedPlan: boolean;
  canUseFilters: boolean;
  canShowDiscoveryFeatures?: boolean;
  onRequireUpgrade: (reason: string) => void;
}

const RADIUS_OPTIONS = [
  { value: 2000, label: '2 km' },
  { value: 5000, label: '5 km' },
  { value: 10000, label: '10 km' },
  { value: 25000, label: '25 km' },
  { value: 50000, label: '50 km' },
];

const PRICE_OPTIONS: {
  value: google.maps.places.PriceLevelString;
  label: string;
}[] = [
  { value: 'INEXPENSIVE', label: '$' },
  { value: 'MODERATE', label: '$$' },
  { value: 'EXPENSIVE', label: '$$$' },
  { value: 'VERY_EXPENSIVE', label: '$$$$' },
];

const RECIPE_TABS: { id: Exclude<SmartRecipeId, 'all'>; label: string; hint: string }[] = [
  {
    id: 'has_email',
    label: 'Has Email',
    hint: 'Only businesses with a scraped or discovered email address',
  },
  { id: 'no_website', label: 'No Website', hint: 'Missing official website URL' },
  {
    id: 'social_only_website',
    label: 'Social Link Only',
    hint: 'Website field only links to Instagram, Facebook, WhatsApp, Linktree, etc.',
  },
  {
    id: 'instagram_profile',
    label: 'Instagram',
    hint: 'Businesses with a scraped or linked public Instagram profile',
  },
  {
    id: 'facebook_profile',
    label: 'Facebook',
    hint: 'Businesses with a scraped or linked public Facebook page',
  },
  {
    id: 'linkedin_profile',
    label: 'LinkedIn',
    hint: 'Founders or companies with a scraped or linked public LinkedIn profile',
  },
  {
    id: 'no_gmb',
    label: 'No GMB Profile',
    hint: 'Businesses discovered via OpenStreetMap, Justdial, Sulekha, IndiaMART & directories with no Google Business Profile',
  },
  {
    id: 'no_bing_places',
    label: 'No Bing Places',
    hint: 'Businesses missing from Bing Places / Bing Maps listings',
  },
  {
    id: 'gmb_weak',
    label: 'Needs GMB Setup',
    hint: 'Incomplete or unoptimized Google Business Profile',
  },
  {
    id: 'hot_web_leads',
    label: 'Hot Web Leads',
    hint: 'No website + has phone number',
  },
  {
    id: 'established_no_site',
    label: 'Established w/ No Site',
    hint: 'No website + 15+ Google reviews',
  },
  { id: 'has_gaps', label: 'Any Missing Gap', hint: 'Missing site, phone, hours, or reviews' },
  {
    id: 'reputation_fix',
    label: 'Reputation Fix',
    hint: 'Rating < 4.0 or < 15 reviews',
  },
];

const SOCIAL_PROFILE_OPTIONS: {
  id: SocialProfilePlatform;
  label: string;
  hint: string;
}[] = [
  {
    id: 'instagram',
    label: 'Instagram',
    hint: 'Scrape publicly indexed Instagram business profiles & handles (free, no API key)',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    hint: 'Scrape publicly indexed Facebook business pages & bio contacts (free, no API key)',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    hint: 'Scrape publicly indexed LinkedIn company pages & founder profiles (free, no API key)',
  },
];

export const SearchFilterBar: React.FC<SearchFilterBarProps> = ({
  showSearchForm,
  categoryQuery,
  selectedIncludedType,
  locationText,
  searchFilters,
  auditFilters,
  isScanning,
  placesReady,
  totalLeadsCount,
  filteredLeadsCount,
  sortField,
  crmStatusCounts,
  availableTags = [],
  tagCounts = {},
  onChangeCategory,
  onSelectPreset,
  onChangeLocationText,
  onSelectLocation,
  onClearLocation,
  onChangeSearchFilters,
  onResetSearchFilters,
  onSubmitSearch,
  onChangeAuditFilters,
  onResetAuditFilters,
  onSelectSortPreset,
  isEnrichingSocials = false,
  hasUnlimitedPlan,
  canUseFilters,
  canShowDiscoveryFeatures,
  onRequireUpgrade,
}) => {
  const showDiscovery = canShowDiscoveryFeatures ?? (hasUnlimitedPlan || canUseFilters);
  const [nicheDropdownOpen, setNicheDropdownOpen] = useState(false);
  const [searchFiltersExpanded, setSearchFiltersExpanded] = useState(false);
  const [auditFiltersExpanded, setAuditFiltersExpanded] = useState(false);
  const nicheRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (nicheRef.current && !nicheRef.current.contains(e.target as Node)) {
        setNicheDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activeSearchFilterCount = countActiveSearchFilters(searchFilters);
  const activeAuditFilterCount = countActiveAuditFilters(auditFilters);

  const matchingPresets = SEARCH_PRESETS.filter((p) => {
    const q = categoryQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      p.label.toLowerCase().includes(q) || p.query.toLowerCase().includes(q)
    );
  });

  const togglePriceLevel = (level: google.maps.places.PriceLevelString) => {
    const exists = searchFilters.priceLevels.includes(level);
    const next = exists
      ? searchFilters.priceLevels.filter((l) => l !== level)
      : [...searchFilters.priceLevels, level];
    onChangeSearchFilters({ priceLevels: next });
  };

  const activeTargetCriteria = hasUnlimitedPlan
    ? searchFilters.targetCriteria ?? []
    : [];

  const handleTogglePreScanTarget = (target: PreScanLeadTarget) => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Pre-scan multi-select lead targeting (Has Email, No Website, Social Link Only, No GMB Profile, No Bing Places, No Phone, No Email) lets Pro users pull only matching prospects directly during the scan. Upgrade to unlock.'
      );
      return;
    }
    const exists = activeTargetCriteria.includes(target);
    let next: PreScanLeadTarget[];
    if (exists) {
      next = activeTargetCriteria.filter((t) => t !== target);
    } else {
      const cleaned =
        target === 'has_email'
          ? activeTargetCriteria.filter((t) => t !== 'no_email')
          : target === 'no_email'
            ? activeTargetCriteria.filter((t) => t !== 'has_email')
            : activeTargetCriteria;
      next = [...cleaned, target];
    }
    onChangeSearchFilters({ targetCriteria: next });
  };

  const activeSocialSources = searchFilters.socialProfileSources ?? [];

  const handleToggleSocialProfileSource = (platform: SocialProfilePlatform) => {
    const exists = activeSocialSources.includes(platform);
    const next = exists
      ? activeSocialSources.filter((p) => p !== platform)
      : [...activeSocialSources, platform];
    onChangeSearchFilters({
      socialProfileSources: next,
      onlySocialProfiles: next.length === 0 ? false : searchFilters.onlySocialProfiles,
      ...(next.length > 0 ? { includeMultiSearchEngines: true } : {}),
    });
  };

  const handleToggleAuditRecipe = (recipeId: Exclude<SmartRecipeId, 'all'>) => {
    if (!canUseFilters) {
      onRequireUpgrade(
        "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month) to filter results anytime."
      );
      return;
    }
    const exists = auditFilters.recipes.includes(recipeId);
    const next = exists
      ? auditFilters.recipes.filter((r) => r !== recipeId)
      : [...auditFilters.recipes, recipeId];
    onChangeAuditFilters({ recipes: next });
  };

  return (
    <div className="space-y-3">
      {/* API Search Bar & Collapsible Search Precision Controls */}
      {showSearchForm && (
        <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setNicheDropdownOpen(false);
              onSubmitSearch();
            }}
            className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5"
          >
            {/* Category / Niche Input + Preset Picker */}
            <div ref={nicheRef} className="relative flex-1 min-w-[220px]">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="lead-category-input"
                type="text"
                value={categoryQuery}
                onFocus={() => setNicheDropdownOpen(true)}
                onChange={(e) => {
                  onChangeCategory(e.target.value, undefined);
                  setNicheDropdownOpen(true);
                }}
                placeholder="Business category (e.g. dentist, salon, plumber)"
                aria-label="Business category or keyword"
                className="w-full h-10 pl-9 pr-9 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              <button
                type="button"
                onClick={() => setNicheDropdownOpen((o) => !o)}
                aria-label="Browse business niches"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
              >
                <ChevronDown className="w-4 h-4" />
              </button>

              {nicheDropdownOpen && (
                <div className="absolute z-40 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
                  <div className="px-3 py-2 border-b border-slate-100 text-[11px] font-medium text-slate-500 flex items-center justify-between">
                    <span>Popular Agency Niches</span>
                    {selectedIncludedType && (
                      <span className="text-blue-600 font-mono">
                        Type: {selectedIncludedType}
                      </span>
                    )}
                  </div>
                  <div className="max-h-64 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:gap-px bg-slate-100">
                    {(matchingPresets.length > 0 ? matchingPresets : SEARCH_PRESETS).map(
                      (preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setNicheDropdownOpen(false);
                            onSelectPreset(preset);
                          }}
                          className={`text-left px-3 py-2 text-xs bg-white hover:bg-slate-50 transition-colors flex items-center justify-between cursor-pointer ${
                            selectedIncludedType === preset.includedType
                              ? 'text-blue-700 font-semibold bg-blue-50/40'
                              : 'text-slate-700'
                          }`}
                        >
                          <span>{preset.label}</span>
                          <span className="text-[11px] text-slate-400">
                            {preset.query}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Location Autocomplete */}
            <LocationAutocomplete
              value={locationText}
              onChangeText={onChangeLocationText}
              onSelectLocation={onSelectLocation}
              onClearLocation={onClearLocation}
            />

            {/* Radius Selector & Search Actions */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <select
                value={searchFilters.radiusMeters}
                onChange={(e) =>
                  onChangeSearchFilters({
                    radiusMeters: Number(e.target.value),
                  })
                }
                aria-label="Search radius"
                className="flex-1 sm:flex-initial min-w-[115px] h-10 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 cursor-pointer"
              >
                {RADIUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Radius: {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setSearchFiltersExpanded((v) => !v)}
                aria-expanded={searchFiltersExpanded}
                className={`flex-1 sm:flex-initial justify-center h-10 px-3.5 text-xs font-medium rounded-lg border transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  searchFiltersExpanded || activeSearchFilterCount > 0
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Search Options
                {activeSearchFilterCount > 0 && (
                  <span className="ml-0.5 font-mono tabular-nums">
                    ({activeSearchFilterCount})
                  </span>
                )}
              </button>

              <button
                type="submit"
                disabled={isScanning || !placesReady}
                className="w-full sm:w-auto h-10 px-5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isScanning ? 'Scanning...' : 'Scan Businesses'}
              </button>
            </div>
          </form>

          {/* Pre-Scan Lead Target Selector (Paid Feature — Multi-Select) + Deep Multi-Source Scraper Bar */}
          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  Lead Target (Before Scan · Multi-Select):
                </span>
                <div
                  className="inline-flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-lg"
                  role="group"
                  aria-label="Pre-scan multi-select lead target filter"
                >
                  <button
                    type="button"
                    onClick={() => onChangeSearchFilters({ targetCriteria: [] })}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeTargetCriteria.length === 0
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Businesses
                  </button>

                  {PRE_SCAN_TARGET_OPTIONS.map((opt) => {
                    const isSelected = activeTargetCriteria.includes(opt.id);
                    const locked = !hasUnlimitedPlan;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={isSelected}
                        title={
                          locked
                            ? 'Pro plan feature: select one or more criteria to fetch only matching leads during the scan'
                            : opt.hint
                        }
                        onClick={() => handleTogglePreScanTarget(opt.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-sm font-semibold'
                            : locked
                              ? 'text-slate-500 hover:text-slate-800 hover:bg-white/70'
                              : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                        }`}
                      >
                        {locked ? (
                          <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                        ) : isSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {hasUnlimitedPlan && activeTargetCriteria.length > 0 && (
                  <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md whitespace-nowrap">
                    {activeTargetCriteria.length} selected
                  </span>
                )}

                {hasUnlimitedPlan && activeTargetCriteria.length > 1 && (
                  <div
                    className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-[11px]"
                    role="group"
                    aria-label="Multiple target matching mode"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSearchFilters({ targetMatchMode: 'any' })
                      }
                      title="Return businesses matching at least one selected option (OR)"
                      className={`px-2 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        searchFilters.targetMatchMode !== 'all'
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Match Any (OR)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSearchFilters({ targetMatchMode: 'all' })
                      }
                      title="Return businesses matching ALL selected options together (AND)"
                      className={`px-2 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        searchFilters.targetMatchMode === 'all'
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Match All (AND)
                    </button>
                  </div>
                )}
              </div>

              {(isScanning || isEnrichingSocials) &&
                hasUnlimitedPlan &&
                (activeTargetCriteria.includes('has_email') ||
                  activeTargetCriteria.includes('no_email') ||
                  activeTargetCriteria.includes('no_gmb') ||
                  activeTargetCriteria.includes('no_bing_places')) && (
                  <span className="text-[11px] font-medium text-blue-700 whitespace-nowrap">
                    {activeTargetCriteria.includes('has_email')
                      ? 'Scraping websites & directories for verified emails...'
                      : activeTargetCriteria.includes('no_gmb') ||
                          activeTargetCriteria.includes('no_bing_places')
                        ? 'Cross-scraping Overpass, OSM, Directories, Google Maps & Bing Places...'
                        : 'Filtering out businesses with discovered emails...'}
                  </span>
                )}
            </div>

            {/* Free Social Profile Scraper Selector (Instagram · Facebook · LinkedIn — Multi-Select) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-700 whitespace-nowrap">
                  Scrape Social Profiles (Free · Multi-Select):
                </span>
                <div
                  className="inline-flex flex-wrap items-center gap-1 p-0.5 bg-slate-100 rounded-lg"
                  role="group"
                  aria-label="Free multi-select social profile scraper platforms"
                >
                  {SOCIAL_PROFILE_OPTIONS.map((opt) => {
                    const isSelected = activeSocialSources.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={isSelected}
                        title={opt.hint}
                        onClick={() => handleToggleSocialProfileSource(opt.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white shadow-sm font-semibold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        {isSelected ? (
                          <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                        ) : (
                          <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {activeSocialSources.length > 0 && (
                  <button
                    type="button"
                    aria-pressed={Boolean(searchFilters.onlySocialProfiles)}
                    title="When enabled, scan returns ONLY scraped Instagram, Facebook, or LinkedIn profiles (skips Google Maps)"
                    onClick={() =>
                      onChangeSearchFilters({
                        onlySocialProfiles: !searchFilters.onlySocialProfiles,
                      })
                    }
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                      searchFilters.onlySocialProfiles
                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {searchFilters.onlySocialProfiles ? (
                      <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    <span>Only Social Profiles</span>
                  </button>
                )}

                {activeSocialSources.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSearchFilters({
                        socialProfileSources: [],
                        onlySocialProfiles: false,
                      })
                    }
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
              </div>

              {isScanning && activeSocialSources.length > 0 && (
                <span className="text-[11px] font-medium text-blue-700 whitespace-nowrap">
                  Scraping public{' '}
                  {activeSocialSources
                    .map((p) =>
                      p === 'instagram'
                        ? 'Instagram'
                        : p === 'facebook'
                          ? 'Facebook'
                          : 'LinkedIn'
                    )
                    .join(', ')}{' '}
                  profiles...
                </span>
              )}
            </div>

            {/* Deep Multi-Source Scraper Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <label
                className="inline-flex items-center gap-2 cursor-pointer select-none"
                title="Deep-scrape OpenStreetMap Overpass, Nominatim, Bing Places, Justdial, Sulekha, IndiaMART, YellowPages, Yelp, Social Pages & Google Web alongside Google Maps"
              >
                <input
                  type="checkbox"
                  checked={searchFilters.includeMultiSearchEngines}
                  onChange={(e) =>
                    onChangeSearchFilters({
                      includeMultiSearchEngines: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="font-medium text-slate-700">
                  Deep Multi-Source Scraper (Max Leads)
                </span>
                <span className="text-[11px] text-slate-400 hidden sm:inline">
                  (Google Maps + Overpass/OSM + Bing Places + Justdial/Directories + Social &amp; Web)
                </span>
              </label>
            </div>
          </div>

          {/* Expandable Google Places API Search Parameters */}
          {searchFiltersExpanded && (
            <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 text-xs">
              {/* Min Rating */}
              <div>
                <div className="font-medium text-slate-700 mb-1.5">
                  Minimum Google Rating
                </div>
                <div className="inline-flex p-0.5 bg-slate-100 rounded-lg">
                  {[
                    { value: null, label: 'Any' },
                    { value: 3.0, label: '3.0+' },
                    { value: 3.5, label: '3.5+' },
                    { value: 4.0, label: '4.0+' },
                    { value: 4.5, label: '4.5+' },
                  ].map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() =>
                        onChangeSearchFilters({ minRating: opt.value })
                      }
                      className={`px-2.5 py-1 rounded-md font-mono tabular-nums transition-colors cursor-pointer ${
                        searchFilters.minRating === opt.value
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Rank Preference */}
              <div>
                <div className="font-medium text-slate-700 mb-1.5">
                  Search Ranking Priority
                </div>
                <div className="inline-flex p-0.5 bg-slate-100 rounded-lg">
                  {(
                    [
                      { value: 'RELEVANCE', label: 'Best Match' },
                      { value: 'DISTANCE', label: 'Nearest First' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        onChangeSearchFilters({ rankPreference: opt.value })
                      }
                      className={`px-3 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                        searchFilters.rankPreference === opt.value
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price Tier */}
              <div>
                <div className="font-medium text-slate-700 mb-1.5">
                  Business Price Tier (Optional)
                </div>
                <div className="inline-flex p-0.5 bg-slate-100 rounded-lg">
                  {PRICE_OPTIONS.map((opt) => {
                    const active = searchFilters.priceLevels.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => togglePriceLevel(opt.value)}
                        className={`px-3 py-1 rounded-md font-mono transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm font-semibold'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Toggles */}
              <div className="space-y-2">
                <div className="font-medium text-slate-700">
                  Listing Constraints
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={searchFilters.openNow}
                      onChange={(e) =>
                        onChangeSearchFilters({ openNow: e.target.checked })
                      }
                      className="rounded border-slate-300 text-slate-900 focus:ring-blue-600"
                    />
                    Open Now
                  </label>

                  <label
                    className={`inline-flex items-center gap-1.5 cursor-pointer ${
                      selectedIncludedType ? 'text-slate-700' : 'text-slate-400'
                    }`}
                    title={
                      selectedIncludedType
                        ? `Strictly match Google place type "${selectedIncludedType}"`
                        : 'Select a niche preset from the dropdown to enable strict type matching'
                    }
                  >
                    <input
                      type="checkbox"
                      disabled={!selectedIncludedType}
                      checked={
                        Boolean(selectedIncludedType) &&
                        searchFilters.strictCategory
                      }
                      onChange={(e) =>
                        onChangeSearchFilters({
                          strictCategory: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 text-slate-900 focus:ring-blue-600 disabled:opacity-50"
                    />
                    Strict Type Match
                  </label>

                  <label
                    className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer"
                    title="Include mobile/service-area businesses like plumbers or cleaners without a public storefront"
                  >
                    <input
                      type="checkbox"
                      checked={searchFilters.includeServiceArea}
                      onChange={(e) =>
                        onChangeSearchFilters({
                          includeServiceArea: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 text-slate-900 focus:ring-blue-600"
                    />
                    Service-Area Businesses
                  </label>

                  <label
                    className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer"
                    title="Keep existing discovered leads when running your next scan"
                  >
                    <input
                      type="checkbox"
                      checked={searchFilters.appendResults}
                      onChange={(e) =>
                        onChangeSearchFilters({
                          appendResults: e.target.checked,
                        })
                      }
                      className="rounded border-slate-300 text-slate-900 focus:ring-blue-600"
                    />
                    Accumulate Scans
                  </label>
                </div>
              </div>

              <div className="md:col-span-2 xl:col-span-4 pt-2 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[11px] text-slate-500">
                  Tip: Use "Accumulate Scans" or "Scan Visible Area" on the map
                  to combine multiple neighborhoods into one exportable list.
                </span>
                <div className="flex items-center gap-3">
                  {activeSearchFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={onResetSearchFilters}
                      className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Options
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onSubmitSearch}
                    disabled={isScanning || !placesReady}
                    className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    Apply & Rescan
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Instant Prospecting & Audit Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-3">
        {/* Top Row: Multi-Select Smart Agency Recipes + Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start"
              role="group"
              aria-label="Multi-select agency prospecting filters"
            >
              <button
                type="button"
                aria-pressed={auditFilters.recipes.length === 0}
                onClick={() => onChangeAuditFilters({ recipes: [] })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  auditFilters.recipes.length === 0
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Businesses
              </button>
              {RECIPE_TABS.map((tab) => {
                const isLockedTab = !canUseFilters;
                const isSelected =
                  canUseFilters && auditFilters.recipes.includes(tab.id);
                return (
                  <button
                    key={tab.id}
                    type="button"
                    title={tab.hint}
                    aria-pressed={isSelected}
                    onClick={() => handleToggleAuditRecipe(tab.id)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-slate-900 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                    }`}
                  >
                    {isLockedTab ? (
                      <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                    ) : isSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-white shrink-0" />
                    ) : (
                      <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {canUseFilters && auditFilters.recipes.length > 1 && (
              <div
                className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg text-[11px]"
                role="group"
                aria-label="Multiple filter matching mode"
              >
                <button
                  type="button"
                  onClick={() =>
                    onChangeAuditFilters({ recipeMatchMode: 'any' })
                  }
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    auditFilters.recipeMatchMode !== 'all'
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Any (OR)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChangeAuditFilters({ recipeMatchMode: 'all' })
                  }
                  className={`px-2 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    auditFilters.recipeMatchMode === 'all'
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All (AND)
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 self-start lg:self-auto">
            <button
              type="button"
              onClick={() => {
                if (!canUseFilters) {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month) to use Hot Prospects filtering."
                  );
                  return;
                }
                onChangeAuditFilters({
                  onlyHotProspects: !auditFilters.onlyHotProspects,
                });
              }}
              aria-pressed={canUseFilters && auditFilters.onlyHotProspects}
              title="Show only high-priority prospects with Lead Gap Score above 80"
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md border inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                canUseFilters && auditFilters.onlyHotProspects
                  ? 'bg-red-600 text-white border-red-600 shadow-sm'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-red-300 hover:text-red-700'
              }`}
            >
              {!canUseFilters ? (
                <Lock className="w-3 h-3 text-amber-600 shrink-0" />
              ) : (
                <Flame
                  className={`w-3.5 h-3.5 shrink-0 ${
                    auditFilters.onlyHotProspects ? 'text-white' : 'text-red-600'
                  }`}
                />
              )}
              <span>Only Hot Prospects (81+)</span>
            </button>

            <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
              Showing {filteredLeadsCount} of {totalLeadsCount}
            </span>

            {showDiscovery && isEnrichingSocials && totalLeadsCount > 0 && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 whitespace-nowrap">
                <Globe className="w-3.5 h-3.5 animate-spin shrink-0" />
                Finding emails &amp; owners...
              </span>
            )}

            {activeAuditFilterCount > 0 && (
              <button
                type="button"
                onClick={onResetAuditFilters}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset ({activeAuditFilterCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => setAuditFiltersExpanded((v) => !v)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Filter className="w-3.5 h-3.5" />
              {auditFiltersExpanded ? 'Hide Filters' : 'More Filters'}
            </button>
          </div>
        </div>

        {/* CRM Status Filter + Sort Order Row */}
        <div className="pt-2.5 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
              CRM Status:
            </span>
            <div
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
              role="group"
              aria-label="Filter leads by CRM status"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'new', label: 'New' },
                  { id: 'shortlisted', label: 'Shortlisted' },
                  { id: 'pitched', label: 'Pitched' },
                  { id: 'replied', label: 'Replied' },
                  { id: 'booked', label: 'Converted' },
                ] as { id: PipelineFilter; label: string }[]
              ).map((st) => {
                const lockedPipeline = !canUseFilters && st.id !== 'all';
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      if (lockedPipeline) {
                        onRequireUpgrade(
                          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month) to filter CRM statuses anytime."
                        );
                        return;
                      }
                      onChangeAuditFilters({ pipeline: st.id });
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                      auditFilters.pipeline === st.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lockedPipeline && <Lock className="w-2.5 h-2.5 text-amber-600 shrink-0" />}
                    <span>{st.label}</span>
                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                      {crmStatusCounts[st.id]}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-auto">
            <label
              htmlFor="lead-sort-select"
              className="text-xs font-medium text-slate-500 whitespace-nowrap"
            >
              Sort by:
            </label>
            <select
              id="lead-sort-select"
              value={canUseFilters ? sortField : sortField === 'score' || sortField === 'opportunity' ? 'rating' : sortField}
              onChange={(e) => {
                const next = e.target.value as
                  | 'score'
                  | 'opportunity'
                  | 'name'
                  | 'rating'
                  | 'reviews';
                if (!canUseFilters && (next === 'score' || next === 'opportunity')) {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month) for Lead Score sorting."
                  );
                  return;
                }
                onSelectSortPreset(next);
              }}
              className="h-8 px-2.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="score">
                {canUseFilters ? 'Hot Prospects First (Score 0-100)' : '🔒 Hot Prospects First (Pro)'}
              </option>
              <option value="opportunity">
                {canUseFilters ? 'Missing Website & Gaps' : '🔒 Missing Website & Gaps (Pro)'}
              </option>
              <option value="rating">Highest Rated</option>
              <option value="reviews">Most Reviews</option>
              <option value="name">Business Name (A-Z)</option>
            </select>
          </div>
        </div>

        {/* Color-Coded CRM Tag Filter Row */}
        {availableTags.length > 0 && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 whitespace-nowrap inline-flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-slate-400" />
              CRM Tags:
            </span>
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="Filter leads by custom CRM tag"
            >
              <button
                type="button"
                onClick={() => onChangeAuditFilters({ tagFilter: 'all' })}
                className={`px-2 py-0.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                  !auditFilters.tagFilter || auditFilters.tagFilter === 'all'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                All Tags
              </button>
              {availableTags.map((tag) => {
                const style = getLeadTagStyle(tag.color);
                const key = tag.label.trim().toLowerCase();
                const count = tagCounts[key] ?? 0;
                const isSelected =
                  (auditFilters.tagFilter || 'all').toLowerCase() === key;
                return (
                  <button
                    key={tag.id || tag.label}
                    type="button"
                    onClick={() =>
                      onChangeAuditFilters({
                        tagFilter: isSelected ? 'all' : tag.label,
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                      isSelected
                        ? style.activeClass
                        : count > 0
                          ? style.badgeClass
                          : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isSelected ? 'bg-white' : style.dotClass
                      }`}
                    />
                    <span>{tag.label}</span>
                    {count > 0 && (
                      <span
                        className={`text-[10px] font-mono tabular-nums ${
                          isSelected ? 'text-white/85' : 'opacity-75'
                        }`}
                      >
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Precision Audit Filter Controls */}
        {auditFiltersExpanded && (
          <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2">
            {/* Instant local keyword filter */}
            <div className="relative">
              <input
                type="text"
                value={auditFilters.textFilter}
                onChange={(e) =>
                  onChangeAuditFilters({ textFilter: e.target.value })
                }
                placeholder="Filter results..."
                aria-label="Filter discovered businesses by name, address, or phone"
                className="w-full h-9 pl-3 pr-7 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
              {auditFilters.textFilter && (
                <button
                  type="button"
                  onClick={() => onChangeAuditFilters({ textFilter: '' })}
                  aria-label="Clear results search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={canUseFilters ? auditFilters.listingPresence : 'all'}
              onChange={(e) => {
                const val = e.target.value as ListingPresenceFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ listingPresence: val });
              }}
              aria-label="Filter by GMB and Bing Places listing status"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">GMB / Bing: Any</option>
              <option value="no_gmb">{canUseFilters ? 'No GMB Profile' : '🔒 No GMB Profile (Pro)'}</option>
              <option value="no_bing_places">{canUseFilters ? 'No Bing Places' : '🔒 No Bing Places (Pro)'}</option>
              <option value="missing_both">{canUseFilters ? 'Missing Both GMB & Bing' : '🔒 Missing Both (Pro)'}</option>
            </select>

            <select
              value={canUseFilters ? auditFilters.email : 'all'}
              onChange={(e) => {
                const val = e.target.value as EmailFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ email: val });
              }}
              aria-label="Filter by email availability"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">Email: Any</option>
              <option value="has_email">{canUseFilters ? 'Has Email Only' : '🔒 Has Email Only (Pro)'}</option>
              <option value="no_email">{canUseFilters ? 'No Email' : '🔒 No Email (Pro)'}</option>
            </select>

            <select
              value={canUseFilters ? auditFilters.website : 'all'}
              onChange={(e) => {
                const val = e.target.value as WebsiteFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ website: val });
              }}
              aria-label="Filter by website status"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">Website: Any</option>
              <option value="no_website">{canUseFilters ? 'No Website Only' : '🔒 No Website Only (Pro)'}</option>
              <option value="social_only">{canUseFilters ? 'Social Link Only (IG/FB/WA)' : '🔒 Social Link Only (Pro)'}</option>
              <option value="has_website">{canUseFilters ? 'Has Official Website' : '🔒 Has Official Website (Pro)'}</option>
            </select>

            <select
              value={canUseFilters ? auditFilters.phone : 'all'}
              onChange={(e) => {
                const val = e.target.value as PhoneFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ phone: val });
              }}
              aria-label="Filter by phone availability"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">Phone: Any</option>
              <option value="has_phone">{canUseFilters ? 'Has Phone (Call/WA)' : '🔒 Has Phone (Pro)'}</option>
              <option value="no_phone">{canUseFilters ? 'Missing Phone' : '🔒 Missing Phone (Pro)'}</option>
            </select>

            <select
              value={canUseFilters ? auditFilters.hours : 'all'}
              onChange={(e) => {
                const val = e.target.value as HoursFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ hours: val });
              }}
              aria-label="Filter by opening hours"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">Hours: Any</option>
              <option value="missing_hours">{canUseFilters ? 'Missing Hours' : '🔒 Missing Hours (Pro)'}</option>
              <option value="has_hours">{canUseFilters ? 'Has Hours' : '🔒 Has Hours (Pro)'}</option>
            </select>

            <select
              value={canUseFilters ? auditFilters.reviews : 'all'}
              onChange={(e) => {
                const val = e.target.value as ReviewRangeFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ reviews: val });
              }}
              aria-label="Filter by review count"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">Reviews: Any</option>
              <option value="0_10">{canUseFilters ? '0-10 Reviews' : '🔒 0-10 Reviews (Pro)'}</option>
              <option value="10_50">{canUseFilters ? '10-50 Reviews' : '🔒 10-50 Reviews (Pro)'}</option>
              <option value="50_plus">{canUseFilters ? '50+ Reviews' : '🔒 50+ Reviews (Pro)'}</option>
            </select>

            <select
              value={canUseFilters ? auditFilters.ratingRange : 'all'}
              onChange={(e) => {
                const val = e.target.value as RatingRangeFilter;
                if (!canUseFilters && val !== 'all') {
                  onRequireUpgrade(
                    "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                  );
                  return;
                }
                onChangeAuditFilters({ ratingRange: val });
              }}
              aria-label="Filter by rating range"
              className="h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
            >
              <option value="all">Rating: Any</option>
              <option value="under_4">{canUseFilters ? 'Below 4.0 ★' : '🔒 Below 4.0 ★ (Pro)'}</option>
              <option value="4_plus">{canUseFilters ? '4.0+ ★' : '🔒 4.0+ ★ (Pro)'}</option>
              <option value="unrated">{canUseFilters ? 'Unrated Only' : '🔒 Unrated Only (Pro)'}</option>
            </select>
          </div>
        )}
      </div>
    </div>
  );
};
