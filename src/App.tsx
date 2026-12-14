import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APILoadingStatus,
  APIProvider,
  useApiLoadingStatus,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Activity,
  BarChart3,
  Bell,
  BellOff,
  Bookmark,
  Clock,
  Compass,
  Download,
  FileSpreadsheet,
  Flame,
  Home,
  Lock,
  LogOut,
  MailCheck,
  MapPin,
  Menu,
  MessageSquareText,
  Radar,
  Rss,
  Settings2,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AdminInsightsView } from './components/AdminInsightsView';
import { AgencyOnboardingModal } from './components/AgencyOnboardingModal';
import { AgencySettingsModal } from './components/AgencySettingsModal';
import { AuthModal } from './components/AuthModal';
import { BulkEmailVerifierModal } from './components/BulkEmailVerifierModal';
import { ConversionReportView } from './components/ConversionReportView';
import { EnrichmentQueueBar } from './components/EnrichmentQueueBar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GrowthSuiteView } from './components/GrowthSuiteView';
import { HomePage } from './components/HomePage';
import { LeadDetailDrawer } from './components/LeadDetailDrawer';
import { LeadMapPanel } from './components/LeadMapPanel';
import { LeadTable, SortField } from './components/LeadTable';
import { SelectedLocation } from './components/LocationAutocomplete';
import { MultiCityScannerModal } from './components/MultiCityScannerModal';
import { PitchTemplatesView } from './components/PitchTemplatesView';
import { PricingModal } from './components/PricingModal';
import { RedditScraperView } from './components/RedditScraperView';
import { ResetCountdownTimer } from './components/ResetCountdownTimer';
import { SearchFilterBar } from './components/SearchFilterBar';
import { authorizedFetch } from './firebase';
import { useAuthAndAccount } from './hooks/useAuthAndAccount';
import {
  AuditFiltersState,
  BusinessLead,
  FollowUpSequenceItem,
  LeadInteraction,
  LeadInteractionType,
  LeadNotesState,
  LeadStatus,
  LeadTag,
  PreScanLeadTarget,
  RedditLeadPost,
  SavedSearchAlert,
  SearchFiltersState,
  SearchPreset,
  SocialPlatformId,
  TargetMatchMode,
} from './types/lead';
import {
  applyAuditFilters,
  auditPlaceToLead,
  calculateLeadScore,
  countActiveAuditFilters,
  DEFAULT_AUDIT_FILTERS,
  DEFAULT_SEARCH_FILTERS,
  enrichLeadWebsiteSocials,
  exportLeadsToCsv,
  isQuotaError,
  matchesPreScanTargetCriteria,
  mergeMultiEngineLeads,
  PRE_SCAN_TARGET_OPTIONS,
  recomputeLeadPhotosAudit,
  SEARCH_PRESETS,
  searchMultiEngineBusinesses,
} from './utils/leadAudit';
import { generateAndDownloadBrandedAuditPdf } from './utils/auditPdfGenerator';
import {
  loadCustomTagLibrary,
  makeTagId,
  mergeAvailableTags,
  saveCustomTagLibrary,
} from './utils/leadTags';
import { buildThreeStepSequence } from './utils/growthTools';
import {
  getBrowserNotificationPermission,
  playHotLeadChime,
  requestBrowserNotificationPermission,
  sendHotLeadBrowserNotification,
} from './utils/hotLeadAlert';
import {
  configureEnrichmentLimits,
  socialEnrichmentQueue,
} from './utils/rateLimitQueue';
import { logUserSearchEvent } from './utils/searchInsights';

const GOOGLE_MAPS_API_KEY =
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

const DEFAULT_CENTER: google.maps.LatLngLiteral = {
  lat: 30.2672,
  lng: -97.7431,
};

type WorkspaceView =
  | 'discover'
  | 'reddit'
  | 'shortlist'
  | 'growth'
  | 'conversions'
  | 'playbook'
  | 'admin_insights';

const PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'shortFormattedAddress',
  'location',
  'businessStatus',
  'primaryType',
  'primaryTypeDisplayName',
  'types',
  'googleMapsURI',
  'websiteURI',
  'nationalPhoneNumber',
  'internationalPhoneNumber',
  'rating',
  'userRatingCount',
  'regularOpeningHours',
  'photos',
];

const LeadAtlasWorkspace: React.FC<{ hasApiKey: boolean }> = ({ hasApiKey }) => {
  const {
    user,
    authReady,
    authError,
    account,
    accountLoading,
    hasUnlimitedPlan,
    freeSearchesRemaining,
    freeDailyLimit,
    nextResetAt,
    isAdmin,
    paymentInfo,
    agencyProfile,
    savedLeadsMap,
    setSavedLeadsMap,
    notesMap,
    setNotesMap,
    signInWithGoogle,
    signOutUser,
    tryConsumeSearch,
    refreshPaymentStatus,
    submitUtrForVerification,
    fetchAdminPayments,
    adminApproveUtr,
    adminRejectUtr,
    adminRevokePaidPlan,
    adminResetExhaustedLimits,
    saveAgencySettings,
    persistLeadRecord,
    deleteSavedLead,
  } = useAuthAndAccount();

  const placesLib = useMapsLibrary('places');
  const apiStatus = useApiLoadingStatus();

  useEffect(() => {
    configureEnrichmentLimits(hasUnlimitedPlan);
  }, [hasUnlimitedPlan]);

  const [activeView, setActiveView] = useState<WorkspaceView>('discover');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<'list' | 'map'>('list');

  const [categoryQuery, setCategoryQuery] = useState('dental clinic');
  const [selectedIncludedType, setSelectedIncludedType] = useState<
    string | undefined
  >('dentist');
  const [locationText, setLocationText] = useState('Austin, TX');
  const [selectedLocation, setSelectedLocation] =
    useState<SelectedLocation | null>({
      label: 'Austin, TX',
      lat: DEFAULT_CENTER.lat,
      lng: DEFAULT_CENTER.lng,
    });

  const [searchFilters, setSearchFilters] = useState<SearchFiltersState>(
    DEFAULT_SEARCH_FILTERS
  );
  const [auditFilters, setAuditFilters] = useState<AuditFiltersState>(
    DEFAULT_AUDIT_FILTERS
  );

  const [mapCenter, setMapCenter] =
    useState<google.maps.LatLngLiteral>(DEFAULT_CENTER);
  const [mapZoom, setMapZoom] = useState<number>(12);
  const [fitBoundsTrigger, setFitBoundsTrigger] = useState(0);

  const [leads, setLeads] = useState<BusinessLead[]>([]);

  const [sortField, setSortField] = useState<SortField>('rating');
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null);
  const [agencyOnboardingOpen, setAgencyOnboardingOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    'identity' | 'email' | 'whatsapp'
  >('identity');
  const [pricingModalOpen, setPricingModalOpen] = useState(false);
  const [pricingInitialTab, setPricingInitialTab] = useState<'plans' | 'admin'>('plans');
  const [upgradeReason, setUpgradeReason] = useState<string | null>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [isEnrichingSocials, setIsEnrichingSocials] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [noGmbNotice, setNoGmbNotice] = useState<string | null>(null);

  // Growth Suite: 3-Step Follow-Up Sequences, Saved Search Radar, Multi-City Scan & Bulk MX Verifier
  const [sequences, setSequences] = useState<FollowUpSequenceItem[]>([]);
  const [savedAlerts, setSavedAlerts] = useState<SavedSearchAlert[]>([]);
  const [multiCityModalOpen, setMultiCityModalOpen] = useState(false);
  const [multiCityRunning, setMultiCityRunning] = useState(false);
  const [multiCityProgress, setMultiCityProgress] = useState<{
    current: number;
    total: number;
    activeArea: string;
    totalDiscovered: number;
    completedAreas: string[];
  } | null>(null);
  const [emailVerifierModalOpen, setEmailVerifierModalOpen] = useState(false);
  const [checkingAlertId, setCheckingAlertId] = useState<string | null>(null);

  useEffect(() => {
    const uidKey = user?.uid || 'guest';
    try {
      const rawSeq = localStorage.getItem(`leadfind_sequences_${uidKey}`);
      setSequences(rawSeq ? (JSON.parse(rawSeq) as FollowUpSequenceItem[]) : []);
    } catch {
      setSequences([]);
    }
    try {
      const rawAlerts = localStorage.getItem(`leadfind_radar_${uidKey}`);
      setSavedAlerts(rawAlerts ? (JSON.parse(rawAlerts) as SavedSearchAlert[]) : []);
    } catch {
      setSavedAlerts([]);
    }
  }, [user?.uid]);

  useEffect(() => {
    const uidKey = user?.uid || 'guest';
    try {
      localStorage.setItem(`leadfind_sequences_${uidKey}`, JSON.stringify(sequences));
    } catch {
      // Ignore storage quota errors
    }
  }, [sequences, user?.uid]);

  useEffect(() => {
    const uidKey = user?.uid || 'guest';
    try {
      localStorage.setItem(`leadfind_radar_${uidKey}`, JSON.stringify(savedAlerts));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedAlerts, user?.uid]);

  const [redditPosts, setRedditPosts] = useState<RedditLeadPost[]>([]);
  const [redditSourcesUsed, setRedditSourcesUsed] = useState<string[]>([]);
  const [isScanningReddit, setIsScanningReddit] = useState(false);
  const [hasScannedReddit, setHasScannedReddit] = useState(false);
  const [redditError, setRedditError] = useState<string | null>(null);
  const pendingRedditScrapeRef = useRef<{
    query: string;
    subreddits: string[];
    platforms: SocialPlatformId[];
    buyerIntentOnly: boolean;
  } | null>(null);

  const hasActiveSessionResults = hasSearched && leads.length > 0;
  const hasDiscoveryAccess =
    hasUnlimitedPlan || freeSearchesRemaining > 0 || hasActiveSessionResults;
  const canUseFilters = hasDiscoveryAccess;

  const [showHomePage, setShowHomePage] = useState<boolean>(true);
  const enterWorkspaceOnAuthRef = useRef<boolean>(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingQueryLabel, setPendingQueryLabel] = useState<string | null>(null);
  const pendingUpgradeReasonRef = useRef<string | null>(null);
  const searchRunSeqRef = useRef(0);
  const pendingSearchRef = useRef<{
    query: string;
    locationLabel?: string;
    includedType?: string;
    bounds?: google.maps.LatLngBoundsLiteral;
    append?: boolean;
    centerBias?: google.maps.LatLngLiteral;
    filtersOverride?: SearchFiltersState;
  } | null>(null);

  const [soundAlertEnabled, setSoundAlertEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('leadatlas_hot_sound_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [browserNotifyEnabled, setBrowserNotifyEnabled] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem('leadatlas_hot_notify_v1') === 'true' &&
        getBrowserNotificationPermission() === 'granted'
      );
    } catch {
      return false;
    }
  });
  const [hotLeadBanner, setHotLeadBanner] = useState<{
    count: number;
    topLead: BusinessLead;
    topScore: number;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('leadatlas_hot_sound_v1', String(soundAlertEnabled));
    } catch {
      // Ignore storage errors
    }
  }, [soundAlertEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem('leadatlas_hot_notify_v1', String(browserNotifyEnabled));
    } catch {
      // Ignore storage errors
    }
  }, [browserNotifyEnabled]);

  const handleToggleBrowserNotify = async () => {
    if (browserNotifyEnabled) {
      setBrowserNotifyEnabled(false);
      return;
    }
    const perm = await requestBrowserNotificationPermission();
    if (perm === 'granted') {
      setBrowserNotifyEnabled(true);
    } else if (perm === 'denied') {
      setScanError(
        'Browser notifications are blocked in site settings. Audible hot-lead chime remains available.'
      );
    }
  };

  const runPlaceSearch = useCallback(
    async (options: {
      query: string;
      locationLabel?: string;
      includedType?: string;
      bounds?: google.maps.LatLngBoundsLiteral;
      append?: boolean;
      centerBias?: google.maps.LatLngLiteral;
      filtersOverride?: SearchFiltersState;
    }): Promise<BusinessLead[]> => {
      if (!user) {
        pendingSearchRef.current = options;
        const label = options.locationLabel?.trim()
          ? `${options.query.trim() || 'businesses'} in ${options.locationLabel.trim()}`
          : options.query.trim() || 'visible map area';
        setPendingQueryLabel(label);
        setAuthModalOpen(true);
        return [];
      }

      if (!account) {
        pendingSearchRef.current = options;
        return [];
      }

      if (!hasUnlimitedPlan && freeSearchesRemaining <= 0) {
        setUpgradeReason(
          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan to continue scanning immediately."
        );
        setPricingInitialTab('plans');
        setPricingModalOpen(true);
        return [];
      }

      const authResult = await tryConsumeSearch();
      if (!authResult.allowed) {
        if (authResult.dailyLimitReached) {
          setUpgradeReason(
            authResult.error ||
              "Today's 3 free searches are used. Resets at 12:00 AM, or upgrade to continue right now."
          );
          setPricingInitialTab('plans');
          setPricingModalOpen(true);
          return [];
        }
        setScanError(
          authResult.error ||
            'Unable to authorize search right now. Please try again in a moment.'
        );
        return [];
      }

      const activeSearch = options.filtersOverride ?? searchFilters;
      const activeTargets: PreScanLeadTarget[] = hasUnlimitedPlan
        ? activeSearch.targetCriteria ?? []
        : [];
      const activeMatchMode: TargetMatchMode =
        activeSearch.targetMatchMode ?? 'any';
      const trimmedQuery = options.query.trim() || 'local business';
      const fullQuery =
        !options.bounds && options.locationLabel?.trim()
          ? `${trimmedQuery} in ${options.locationLabel.trim()}`
          : trimmedQuery;

      setIsScanning(true);
      setScanError(null);
      setNoGmbNotice(null);
      setHasSearched(true);

      try {
        const targetResultLimit = hasUnlimitedPlan ? 60 : 10;
        const request: google.maps.places.SearchByTextRequest = {
          textQuery: fullQuery,
          fields: PLACE_FIELDS,
          maxResultCount: Math.min(targetResultLimit, 20),
          language: 'en-US',
          rankPreference: activeSearch.rankPreference,
          internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        };

        if (options.includedType) {
          request.includedType = options.includedType;
          if (activeSearch.strictCategory) {
            request.useStrictTypeFiltering = true;
          }
        }

        if (activeSearch.openNow) {
          request.isOpenNow = true;
        }
        if (activeSearch.minRating !== null) {
          request.minRating = activeSearch.minRating;
        }
        if (activeSearch.priceLevels.length > 0) {
          request.priceLevels = activeSearch.priceLevels;
        }
        if (activeSearch.includeServiceArea) {
          request.pureServiceAreaBusinessesIncluded = true;
        }

        if (options.bounds) {
          request.locationRestriction = options.bounds;
        } else if (options.centerBias) {
          request.locationBias = {
            center: options.centerBias,
            radius: activeSearch.radiusMeters,
          };
        }

        const biasCenter = options.centerBias
          ? options.centerBias
          : options.bounds
            ? {
                lat: (options.bounds.north + options.bounds.south) / 2,
                lng: (options.bounds.east + options.bounds.west) / 2,
              }
            : mapCenter;

        const selectedSocialSources = activeSearch.socialProfileSources ?? [];
        const onlySocialMode =
          Boolean(activeSearch.onlySocialProfiles) &&
          selectedSocialSources.length > 0;

        const googlePromise = onlySocialMode
          ? Promise.resolve({ places: [], knownGmbNames: [] as string[] })
          : (async () => {
              try {
                const proxyBody: Record<string, unknown> = {
                  textQuery: fullQuery,
                  maxResultCount: targetResultLimit,
                };
                if (activeTargets.length > 0) {
                  proxyBody.targetCriteria = activeTargets;
                  proxyBody.targetMatchMode = activeMatchMode;
                }
                if (options.includedType) {
                  proxyBody.includedType = options.includedType;
                }
                if (activeSearch.minRating !== null) {
                  proxyBody.minRating = activeSearch.minRating;
                }
                if (activeSearch.openNow) {
                  proxyBody.openNow = true;
                }
                if (options.bounds) {
                  proxyBody.locationRestriction = {
                    rectangle: {
                      low: { latitude: options.bounds.south, longitude: options.bounds.west },
                      high: { latitude: options.bounds.north, longitude: options.bounds.east },
                    },
                  };
                } else if (options.centerBias) {
                  proxyBody.locationBias = {
                    circle: {
                      center: { latitude: options.centerBias.lat, longitude: options.centerBias.lng },
                      radius: activeSearch.radiusMeters || 10000,
                    },
                  };
                } else if (mapCenter) {
                  proxyBody.locationBias = {
                    circle: {
                      center: { latitude: mapCenter.lat, longitude: mapCenter.lng },
                      radius: activeSearch.radiusMeters || 10000,
                    },
                  };
                }

                const res = await authorizedFetch('/api/places/search-text', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                  },
                  body: JSON.stringify({
                    ...proxyBody,
                    searchToken: authResult.searchToken,
                    tzOffsetMinutes: new Date().getTimezoneOffset(),
                  }),
                });
                if (res.ok) {
                  const data = await res.json();
                  if (Array.isArray(data.places)) {
                    return {
                      places: data.places,
                      knownGmbNames: Array.isArray(data.knownGmbNames)
                        ? (data.knownGmbNames as string[])
                        : [],
                    };
                  }
                }
              } catch (proxyErr) {
                console.warn('Backend places proxy error, trying client SDK fallback:', proxyErr);
              }

              if (placesLib?.Place?.searchByText) {
                const sdkRes = await placesLib.Place.searchByText(request);
                return { places: sdkRes.places ?? [], knownGmbNames: [] as string[] };
              }
              return { places: [], knownGmbNames: [] as string[] };
            })();

        const shouldRunMultiEngine =
          activeSearch.includeMultiSearchEngines ||
          selectedSocialSources.length > 0 ||
          activeTargets.includes('no_gmb') ||
          activeTargets.includes('no_bing_places');

        const multiPromise = shouldRunMultiEngine
          ? searchMultiEngineBusinesses({
              uid: user?.uid,
              searchToken: authResult.searchToken,
              query: trimmedQuery,
              locationLabel: options.locationLabel || locationText,
              lat: biasCenter.lat,
              lng: biasCenter.lng,
              radiusMeters: activeSearch.radiusMeters,
              maxResultCount: hasUnlimitedPlan ? 100 : 10,
              targetCriteria: activeTargets.length > 0 ? activeTargets : undefined,
              targetMatchMode: activeTargets.length > 0 ? activeMatchMode : undefined,
              socialProfileSources:
                selectedSocialSources.length > 0
                  ? selectedSocialSources
                  : undefined,
              onlySocialProfiles: onlySocialMode || undefined,
            })
          : Promise.resolve<{ leads: BusinessLead[]; bingMatchedNames: string[] }>({
              leads: [],
              bingMatchedNames: [],
            });

        const [googleSettled, multiSettled] = await Promise.allSettled([
          googlePromise,
          multiPromise,
        ]);

        if (googleSettled.status === 'rejected' && isQuotaError(googleSettled.reason)) {
          throw googleSettled.reason;
        }

        const googlePlaces =
          googleSettled.status === 'fulfilled'
            ? googleSettled.value.places ?? []
            : [];
        const knownGmbNames =
          googleSettled.status === 'fulfilled'
            ? googleSettled.value.knownGmbNames ?? []
            : [];
        const audited = googlePlaces
          .map(auditPlaceToLead)
          .filter((item: BusinessLead | null): item is BusinessLead => item !== null);

        const multiLeads =
          multiSettled.status === 'fulfilled' ? multiSettled.value.leads : [];
        const bingMatchedNames =
          multiSettled.status === 'fulfilled'
            ? multiSettled.value.bingMatchedNames
            : [];

        const mergedPool = mergeMultiEngineLeads(audited, multiLeads, {
          knownGmbNames,
          bingMatchedNames,
        });

        const combinedLeads = mergedPool
          .filter((lead) =>
            matchesPreScanTargetCriteria(lead, activeTargets, activeMatchMode)
          )
          .slice(0, hasUnlimitedPlan ? 120 : 10);

        if (combinedLeads.length === 0) {
          setHotLeadBanner(null);
          if (onlySocialMode) {
            const socialLabels = selectedSocialSources
              .map((s) =>
                s === 'instagram'
                  ? 'Instagram'
                  : s === 'facebook'
                    ? 'Facebook'
                    : 'LinkedIn'
              )
              .join(', ');
            setNoGmbNotice(
              `No publicly indexed ${socialLabels} profiles matched "${fullQuery}" right now. Try a broader niche keyword, include all 3 platforms, or turn off "Only Social Profiles".`
            );
          } else if (activeTargets.length > 0) {
            const targetLabels = activeTargets
              .map(
                (t) =>
                  PRE_SCAN_TARGET_OPTIONS.find((opt) => opt.id === t)?.label ?? t
              )
              .join(activeMatchMode === 'all' ? ' + ' : ' or ');
            setNoGmbNotice(
              `Scanned "${fullQuery}" across Google Maps, Bing Maps & Web Search, but no businesses matched your pre-scan target (${targetLabels}). Try expanding the search radius or switching to All Businesses.`
            );
          } else {
            setNoGmbNotice(
              `No listings matched "${fullQuery}" across Google Maps, Bing Maps, or Web Search. If you searched for a specific business, it likely does not have a Google Business Profile yet, making it a prime prospect to pitch GMB Creation & Verification.`
            );
          }
        } else {
          if (!onlySocialMode && audited.length === 0 && multiLeads.length > 0) {
            setNoGmbNotice(
              `No Google Business Profile matched "${fullQuery}", but ${multiLeads.length} business${multiLeads.length === 1 ? '' : 'es'} surfaced via Bing Maps, Social & Web Search: prime targets to pitch GMB Creation.`
            );
          }

          const hotLeads = combinedLeads
            .map((lead) => ({ lead, score: calculateLeadScore(lead).score }))
            .filter((item) => item.score > 80)
            .sort((a, b) => b.score - a.score);

          if (hotLeads.length > 0) {
            setHotLeadBanner({
              count: hotLeads.length,
              topLead: hotLeads[0].lead,
              topScore: hotLeads[0].score,
            });
            if (soundAlertEnabled) {
              playHotLeadChime();
            }
            if (browserNotifyEnabled) {
              sendHotLeadBrowserNotification(hotLeads.map((h) => h.lead));
            }
          } else {
            setHotLeadBanner(null);
          }
        }

        const preparedLeads = combinedLeads.map((item) =>
          item.socialEnrichment?.status === 'done'
            ? item
            : {
                ...item,
                socialEnrichment: {
                  ...(item.socialEnrichment ?? {
                    email: null,
                    emails: [],
                    socials: {
                      instagram: null,
                      facebook: null,
                      linkedin: null,
                      youtube: null,
                      x: null,
                    },
                  }),
                  status: 'loading' as const,
                },
              }
        );

        const shouldAppend = options.append ?? activeSearch.appendResults;

        if (shouldAppend) {
          setLeads((prev) => {
            const byId: Record<string, BusinessLead> = {};
            prev.forEach((p) => {
              byId[p.id] = p;
            });
            preparedLeads.forEach((p) => {
              byId[p.id] = p;
            });
            return Object.values(byId);
          });
        } else {
          setLeads(preparedLeads);
          setCheckedIds({});
          setSelectedLeadId(preparedLeads[0]?.id ?? null);
          if (preparedLeads.length > 0) {
            setFitBoundsTrigger((c) => c + 1);
          }
        }

        // Persist search activity event for Admin-only Search Insights
        void logUserSearchEvent({
          query: trimmedQuery,
          location:
            options.locationLabel?.trim() ||
            locationText.trim() ||
            'Current Map Area',
          searchType: shouldAppend ? 'multi_city' : 'places',
          resultsCount: preparedLeads.length,
          plan: account?.plan ?? 'free',
          displayName: user?.displayName,
        });

        // Hydrate any pre-scraped emails & owner info immediately into notesMap
        const preScrapedWithEmail = preparedLeads.filter(
          (item) =>
            item.socialEnrichment?.ownerEmail ||
            item.socialEnrichment?.email ||
            (item.socialEnrichment?.emails && item.socialEnrichment.emails.length > 0)
        );
        if (preScrapedWithEmail.length > 0) {
          setNotesMap((prev) => {
            const next = { ...prev };
            for (const item of preScrapedWithEmail) {
              const scrapedEmail =
                item.socialEnrichment?.ownerEmail ||
                item.socialEnrichment?.email ||
                item.socialEnrichment?.emails?.[0];
              if (!scrapedEmail) continue;
              const existing = next[item.id];
              next[item.id] = {
                ...existing,
                status: existing?.status ?? 'new',
                notes: existing?.notes ?? '',
                ownerName: item.socialEnrichment?.ownerName || existing?.ownerName,
                ownerEmail: item.socialEnrichment?.ownerEmail || existing?.ownerEmail,
                customEmail: existing?.customEmail || scrapedEmail,
                updatedAt: existing?.updatedAt || new Date().toISOString(),
              };
            }
            return next;
          });
        }

        // Automatically discover emails, owner info & LinkedIn via the rate-limited queue
        if (!shouldAppend) {
          socialEnrichmentQueue.clearByTag(
            'auto_enrich',
            'Replaced by new search'
          );
        }

        const targetsToEnrich = preparedLeads.filter(
          (item) => item.socialEnrichment?.status === 'loading'
        );
        if (targetsToEnrich.length > 0) {
          const runSeq = shouldAppend
            ? searchRunSeqRef.current
            : ++searchRunSeqRef.current;
          const runTargets = activeTargets;
          const runMatchMode = activeMatchMode;
          void (async () => {
            setIsEnrichingSocials(true);
            try {
              await Promise.all(
                targetsToEnrich.map(async (lead) => {
                  const enrichment = await enrichLeadWebsiteSocials({
                    uid: user?.uid,
                    websiteUri: lead.websiteUri,
                    businessName: lead.name,
                    category: lead.category,
                    address: lead.formattedAddress,
                    priority: 'normal',
                    dedupeKey: lead.id,
                    batchTag: 'auto_enrich',
                  });

                  if (searchRunSeqRef.current !== runSeq) return;

                  if (enrichment.status === 'idle') {
                    setLeads((prev) =>
                      prev.map((l) =>
                        l.id === lead.id
                          ? {
                              ...l,
                              socialEnrichment: {
                                ...(l.socialEnrichment ?? enrichment),
                                status: 'idle',
                                rateLimited: enrichment.rateLimited,
                              },
                            }
                          : l
                      )
                    );
                    return;
                  }

                  const bestEmail =
                    enrichment.ownerEmail ||
                    enrichment.email ||
                    enrichment.emails[0] ||
                    null;
                  const updatedLead: BusinessLead = {
                    ...lead,
                    socialEnrichment: enrichment,
                  };
                  const stillMatchesTarget =
                    (!runTargets.includes('no_email') &&
                      !runTargets.includes('has_email')) ||
                    matchesPreScanTargetCriteria(
                      updatedLead,
                      runTargets,
                      runMatchMode
                    );

                  if (!stillMatchesTarget) {
                    setLeads((prev) => prev.filter((l) => l.id !== lead.id));
                    setSelectedLeadId((cur) => (cur === lead.id ? null : cur));
                    setHotLeadBanner((cur) =>
                      cur && cur.topLead.id === lead.id ? null : cur
                    );
                    return;
                  }

                  setLeads((prev) =>
                    prev.map((l) =>
                      l.id === lead.id ? { ...l, socialEnrichment: enrichment } : l
                    )
                  );
                  if (bestEmail || enrichment.ownerName) {
                    setNotesMap((prev) => ({
                      ...prev,
                      [lead.id]: {
                        ...prev[lead.id],
                        status: prev[lead.id]?.status ?? 'new',
                        notes: prev[lead.id]?.notes ?? '',
                        ownerName: enrichment.ownerName || prev[lead.id]?.ownerName,
                        ownerEmail:
                          enrichment.ownerEmail || prev[lead.id]?.ownerEmail,
                        customEmail:
                          prev[lead.id]?.customEmail || bestEmail || undefined,
                        updatedAt: new Date().toISOString(),
                      },
                    }));
                  }
                })
              );
            } finally {
              if (
                searchRunSeqRef.current === runSeq &&
                !socialEnrichmentQueue.getSnapshot().isActive
              ) {
                setIsEnrichingSocials(false);
              }
            }
          })();
        }
        return preparedLeads;
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setScanError(
            'Google Maps Platform request limit reached. Please try again later.'
          );
        } else {
          setScanError(
            err instanceof Error
              ? err.message
              : 'Unable to retrieve business listings. Please adjust your query or filters.'
          );
        }
        return [];
      } finally {
        setIsScanning(false);
      }
    },
    [
      placesLib,
      searchFilters,
      user,
      account,
      hasUnlimitedPlan,
      freeSearchesRemaining,
      tryConsumeSearch,
      soundAlertEnabled,
      browserNotifyEnabled,
      locationText,
      mapCenter,
    ]
  );

  const requirePaidPlan = useCallback(
    (reason: string): boolean => {
      if (hasUnlimitedPlan) return true;
      if (!user) {
        pendingUpgradeReasonRef.current = reason;
        setPendingQueryLabel('paid agency integrations & export');
        setAuthModalOpen(true);
        return false;
      }
      setUpgradeReason(reason);
      setPricingModalOpen(true);
      return false;
    },
    [hasUnlimitedPlan, user]
  );

  const runRedditScrape = useCallback(
    async (params: {
      query: string;
      subreddits: string[];
      platforms: SocialPlatformId[];
      buyerIntentOnly: boolean;
    }) => {
      if (!user) {
        pendingRedditScrapeRef.current = params;
        setPendingQueryLabel(
          params.query.trim()
            ? `Social leads for "${params.query.trim()}"`
            : 'Social buyer-intent feed'
        );
        setAuthModalOpen(true);
        return;
      }

      if (!account) {
        pendingRedditScrapeRef.current = params;
        return;
      }

      if (!hasUnlimitedPlan && freeSearchesRemaining <= 0) {
        setUpgradeReason(
          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan to continue scanning immediately."
        );
        setPricingInitialTab('plans');
        setPricingModalOpen(true);
        return;
      }

      const authResult = await tryConsumeSearch();
      if (!authResult.allowed) {
        if (authResult.dailyLimitReached) {
          setUpgradeReason(
            authResult.error ||
              "Today's 3 free searches are used. Resets at 12:00 AM, or upgrade to continue right now."
          );
          setPricingInitialTab('plans');
          setPricingModalOpen(true);
          return;
        }
        setRedditError(
          authResult.error ||
            'Unable to authorize social search right now. Please try again in a moment.'
        );
        return;
      }

      setIsScanningReddit(true);
      setRedditError(null);
      setHasScannedReddit(true);

      try {
        const res = await authorizedFetch('/api/social/scrape', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            uid: user.uid,
            searchToken: authResult.searchToken,
            query: params.query,
            subreddits: params.subreddits,
            platforms: params.platforms,
            buyerIntentOnly: params.buyerIntentOnly,
            tzOffsetMinutes: new Date().getTimezoneOffset(),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          posts?: RedditLeadPost[];
          sourcesUsed?: string[];
          dailyLimitReached?: boolean;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          if (data.dailyLimitReached) {
            setUpgradeReason(
              data.error ||
                "Today's 3 free searches are used. Resets at 12:00 AM, or upgrade to continue right now."
            );
            setPricingInitialTab('plans');
            setPricingModalOpen(true);
          } else {
            setRedditError(data.error || 'Unable to scan Reddit right now. Please try again.');
          }
          return;
        }

        const postsFound = Array.isArray(data.posts) ? data.posts : [];
        setRedditPosts(postsFound);
        setRedditSourcesUsed(Array.isArray(data.sourcesUsed) ? data.sourcesUsed : []);

        void logUserSearchEvent({
          query:
            params.query.trim() ||
            (params.subreddits.length > 0
              ? params.subreddits.slice(0, 3).join(', ')
              : 'Social buyer-intent feed'),
          location:
            params.platforms.length > 0
              ? params.platforms.join(', ')
              : 'Social / Online',
          searchType: 'social',
          resultsCount: postsFound.length,
          plan: account?.plan ?? 'free',
          displayName: user?.displayName,
        });
      } catch (err) {
        setRedditError(
          err instanceof Error
            ? err.message
            : 'Network error while scanning Reddit.'
        );
      } finally {
        setIsScanningReddit(false);
      }
    },
    [user, account, hasUnlimitedPlan, freeSearchesRemaining, tryConsumeSearch]
  );

  // Resume pending search or paid upgrade prompt seamlessly right after Google Sign-In
  useEffect(() => {
    if (!user || !account) return;
    if (pendingSearchRef.current) {
      const pending = pendingSearchRef.current;
      pendingSearchRef.current = null;
      setPendingQueryLabel(null);
      setAuthModalOpen(false);
      void runPlaceSearch(pending);
      return;
    }
    if (pendingRedditScrapeRef.current) {
      const pendingReddit = pendingRedditScrapeRef.current;
      pendingRedditScrapeRef.current = null;
      setPendingQueryLabel(null);
      setAuthModalOpen(false);
      void runRedditScrape(pendingReddit);
      return;
    }
    if (pendingUpgradeReasonRef.current) {
      const reason = pendingUpgradeReasonRef.current;
      pendingUpgradeReasonRef.current = null;
      setPendingQueryLabel(null);
      setAuthModalOpen(false);
      if (!hasUnlimitedPlan) {
        setUpgradeReason(reason);
        setPricingModalOpen(true);
      }
    }
  }, [user, account, hasUnlimitedPlan, runPlaceSearch, runRedditScrape]);

  const handleSubmitSearch = () => {
    setActiveView('discover');
    void runPlaceSearch({
      query: categoryQuery,
      locationLabel: locationText,
      includedType: selectedIncludedType,
      centerBias: selectedLocation
        ? { lat: selectedLocation.lat, lng: selectedLocation.lng }
        : mapCenter,
    });
  };

  const handlePresetClick = (preset: SearchPreset) => {
    setCategoryQuery(preset.query);
    setSelectedIncludedType(preset.includedType);
    setActiveView('discover');
    void runPlaceSearch({
      query: preset.query,
      locationLabel: locationText,
      includedType: preset.includedType,
      centerBias: selectedLocation
        ? { lat: selectedLocation.lat, lng: selectedLocation.lng }
        : mapCenter,
    });
  };

  const handleLocationSelected = (loc: SelectedLocation) => {
    setSelectedLocation(loc);
    setMapCenter({ lat: loc.lat, lng: loc.lng });
    setMapZoom(12);
    void runPlaceSearch({
      query: categoryQuery,
      locationLabel: loc.label,
      includedType: selectedIncludedType,
      centerBias: { lat: loc.lat, lng: loc.lng },
    });
  };

  const handleScanBounds = (bounds: google.maps.LatLngBoundsLiteral) => {
    void runPlaceSearch({
      query: categoryQuery,
      includedType: selectedIncludedType,
      bounds,
      append: true,
    });
  };

  const shortlistLeads = useMemo(
    () => Object.values(savedLeadsMap),
    [savedLeadsMap]
  );

  const activeSourceLeads =
    activeView === 'shortlist' ? shortlistLeads : leads;

  const handleScanLeadSocials = useCallback(
    async (lead: BusinessLead) => {
      if (!hasDiscoveryAccess) {
        requirePaidPlan(
          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
        );
        return;
      }
      setLeads((prev) =>
        prev.map((l) =>
          l.id === lead.id
            ? {
                ...l,
                socialEnrichment: {
                  ...(l.socialEnrichment ?? {
                    email: null,
                    emails: [],
                    socials: {
                      instagram: null,
                      facebook: null,
                      linkedin: null,
                      youtube: null,
                      x: null,
                    },
                  }),
                  status: 'loading',
                },
              }
            : l
        )
      );

      const enrichment = await enrichLeadWebsiteSocials({
        uid: user?.uid,
        websiteUri: lead.websiteUri,
        businessName: lead.name,
        category: lead.category,
        address: lead.formattedAddress,
        priority: 'high',
        dedupeKey: lead.id,
      });

      const bestEmail =
        enrichment.ownerEmail || enrichment.email || enrichment.emails[0] || null;
      const updatedLead: BusinessLead = {
        ...lead,
        socialEnrichment: enrichment,
      };

      setLeads((prev) =>
        prev.map((l) =>
          l.id === lead.id ? { ...l, socialEnrichment: enrichment } : l
        )
      );

      if (savedLeadsMap[lead.id]) {
        setSavedLeadsMap((prev) => ({
          ...prev,
          [lead.id]: { ...prev[lead.id], socialEnrichment: enrichment },
        }));
        const tracker: LeadNotesState = notesMap[lead.id] ?? {
          status: 'shortlisted',
          notes: '',
          updatedAt: new Date().toISOString(),
        };
        void persistLeadRecord(updatedLead, {
          ...tracker,
          ownerName: enrichment.ownerName || tracker.ownerName,
          ownerEmail: enrichment.ownerEmail || tracker.ownerEmail,
          customEmail: tracker.customEmail || bestEmail || undefined,
        });
      }

      if (bestEmail || enrichment.ownerName) {
        setNotesMap((prev) => ({
          ...prev,
          [lead.id]: {
            ...prev[lead.id],
            status: prev[lead.id]?.status ?? 'new',
            notes: prev[lead.id]?.notes ?? '',
            ownerName: enrichment.ownerName || prev[lead.id]?.ownerName,
            ownerEmail: enrichment.ownerEmail || prev[lead.id]?.ownerEmail,
            customEmail: prev[lead.id]?.customEmail || bestEmail || undefined,
            updatedAt: new Date().toISOString(),
          },
        }));
      }
    },
    [
      user?.uid,
      hasDiscoveryAccess,
      requirePaidPlan,
      savedLeadsMap,
      notesMap,
      persistLeadRecord,
      setSavedLeadsMap,
      setNotesMap,
    ]
  );

  const [customTagLibrary, setCustomTagLibrary] = useState<LeadTag[]>(() =>
    loadCustomTagLibrary()
  );

  const availableTags = useMemo(
    () => mergeAvailableTags(customTagLibrary, notesMap),
    [customTagLibrary, notesMap]
  );

  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    activeSourceLeads.forEach((lead) => {
      const tags = notesMap[lead.id]?.tags ?? [];
      tags.forEach((tag) => {
        const key = tag.label.trim().toLowerCase();
        if (key) counts[key] = (counts[key] ?? 0) + 1;
      });
    });
    return counts;
  }, [activeSourceLeads, notesMap]);

  const crmStatusCounts = useMemo(() => {
    const counts: Record<'all' | LeadStatus, number> = {
      all: activeSourceLeads.length,
      new: 0,
      shortlisted: 0,
      pitched: 0,
      replied: 0,
      booked: 0,
    };
    activeSourceLeads.forEach((lead) => {
      const st: LeadStatus = notesMap[lead.id]?.status ?? 'new';
      counts[st] += 1;
    });
    return counts;
  }, [activeSourceLeads, notesMap]);

  const filteredLeads = useMemo(() => {
    const base = canUseFilters
      ? applyAuditFilters(activeSourceLeads, auditFilters, notesMap)
      : applyAuditFilters(
          activeSourceLeads,
          {
            ...DEFAULT_AUDIT_FILTERS,
            textFilter: auditFilters.textFilter,
            tagFilter: auditFilters.tagFilter,
          },
          notesMap
        );

    const effectiveSortField: SortField =
      !canUseFilters && (sortField === 'score' || sortField === 'opportunity')
        ? 'rating'
        : sortField;

    const sorted = [...base].sort((a, b) => {
      let cmp = 0;
      if (effectiveSortField === 'score') {
        const scoreA = calculateLeadScore(a).score;
        const scoreB = calculateLeadScore(b).score;
        cmp = scoreA - scoreB;
        if (cmp === 0) {
          cmp = (a.rating ?? -1) - (b.rating ?? -1);
        }
        if (cmp === 0) {
          cmp = a.userRatingCount - b.userRatingCount;
        }
      } else if (effectiveSortField === 'opportunity') {
        const tierScore = (l: BusinessLead) =>
          !l.hasWebsite ? 0 : l.gaps.length > 0 ? 1 : 2;
        cmp = tierScore(a) - tierScore(b);
        if (cmp === 0) cmp = b.gaps.length - a.gaps.length;
      } else if (effectiveSortField === 'name') {
        cmp = a.name.localeCompare(b.name);
      } else if (effectiveSortField === 'rating') {
        cmp = (a.rating ?? -1) - (b.rating ?? -1);
      } else if (effectiveSortField === 'reviews') {
        cmp = a.userRatingCount - b.userRatingCount;
      }
      return sortAsc ? cmp : -cmp;
    });

    return sorted;
  }, [activeSourceLeads, auditFilters, notesMap, sortField, sortAsc, canUseFilters]);

  const metrics = useMemo(() => {
    const total = activeSourceLeads.length;
    const noWebsite = activeSourceLeads.filter((l) => !l.hasWebsite).length;
    const weakGmb = activeSourceLeads.filter(
      (l) => l.gmbStatus !== 'optimized_gbp'
    ).length;
    const noWebsitePct = total > 0 ? Math.round((noWebsite / total) * 100) : 0;
    return {
      total,
      noWebsite,
      noWebsitePct,
      weakGmb,
      shortlisted: shortlistLeads.length,
    };
  }, [activeSourceLeads, shortlistLeads.length]);

  const handleSort = (field: SortField) => {
    if ((field === 'score' || field === 'opportunity') && !canUseFilters) {
      requirePaidPlan(
        "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month) to sort by Gap Score."
      );
      return;
    }
    if (sortField === field) {
      setSortAsc((prev) => !prev);
    } else {
      setSortField(field);
      setSortAsc(field === 'opportunity' || field === 'name');
    }
  };

  const handleSelectSortPreset = (field: SortField) => {
    if ((field === 'score' || field === 'opportunity') && !canUseFilters) {
      requirePaidPlan(
        "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month) to sort by Gap Score."
      );
      return;
    }
    setSortField(field);
    setSortAsc(field === 'opportunity' || field === 'name');
  };

  const handleToggleCheck = (id: string) => {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleCheckAll = () => {
    const allSelected =
      filteredLeads.length > 0 &&
      filteredLeads.every((l) => Boolean(checkedIds[l.id]));
    if (allSelected) {
      const next = { ...checkedIds };
      filteredLeads.forEach((l) => {
        delete next[l.id];
      });
      setCheckedIds(next);
    } else {
      const next = { ...checkedIds };
      filteredLeads.forEach((l) => {
        next[l.id] = true;
      });
      setCheckedIds(next);
    }
  };

  const handleToggleShortlist = (lead: BusinessLead) => {
    if (
      !requirePaidPlan(
        'Saving leads & managing your Outreach Shortlist require a paid plan (₹99/week or ₹199/month).'
      )
    ) {
      return;
    }
    const exists = Boolean(savedLeadsMap[lead.id]);
    if (exists) {
      setSavedLeadsMap((prev) => {
        const next = { ...prev };
        delete next[lead.id];
        return next;
      });
      setNotesMap((prev) => ({
        ...prev,
        [lead.id]: {
          status: 'new',
          notes: prev[lead.id]?.notes ?? '',
          customEmail: prev[lead.id]?.customEmail,
          updatedAt: new Date().toISOString(),
        },
      }));
      void deleteSavedLead(lead.id);
    } else {
      const existingTracker = notesMap[lead.id];
      const nextTracker: LeadNotesState = {
        status:
          existingTracker?.status && existingTracker.status !== 'new'
            ? existingTracker.status
            : 'shortlisted',
        notes: existingTracker?.notes ?? '',
        customEmail:
          existingTracker?.customEmail ||
          lead.socialEnrichment?.email ||
          undefined,
        updatedAt: new Date().toISOString(),
      };
      setSavedLeadsMap((prev) => ({ ...prev, [lead.id]: lead }));
      setNotesMap((prev) => ({
        ...prev,
        [lead.id]: nextTracker,
      }));
      void persistLeadRecord(lead, nextTracker);
    }
  };

  const handleBulkShortlist = () => {
    if (
      !requirePaidPlan(
        'Saving leads & managing your Outreach Shortlist require a paid plan (₹99/week or ₹199/month).'
      )
    ) {
      return;
    }
    const selected = filteredLeads.filter((l) => checkedIds[l.id]);
    if (selected.length === 0) return;
    setSavedLeadsMap((prev) => {
      const next = { ...prev };
      selected.forEach((l) => {
        next[l.id] = l;
      });
      return next;
    });
    setNotesMap((prev) => {
      const next = { ...prev };
      selected.forEach((l) => {
        const nextTracker: LeadNotesState = {
          status:
            prev[l.id]?.status && prev[l.id]?.status !== 'new'
              ? prev[l.id].status
              : 'shortlisted',
          notes: prev[l.id]?.notes ?? '',
          customEmail:
            prev[l.id]?.customEmail || l.socialEnrichment?.email || undefined,
          updatedAt: new Date().toISOString(),
        };
        next[l.id] = nextTracker;
        void persistLeadRecord(l, nextTracker);
      });
      return next;
    });
  };

  const handleUpdateTracker = (
    leadId: string,
    patch: Partial<LeadNotesState>
  ) => {
    if (
      !requirePaidPlan(
        'Saving CRM pipeline status & lead notes requires a paid plan (₹99/week or ₹199/month).'
      )
    ) {
      return;
    }
    const allLookup: Record<string, BusinessLead> = { ...savedLeadsMap };
    leads.forEach((l) => {
      allLookup[l.id] = l;
    });
    const targetLead = allLookup[leadId];

    const now = new Date().toISOString();
    const existing = notesMap[leadId] ?? {
      status: 'new' as LeadStatus,
      notes: '',
      updatedAt: now,
    };

    let nextInteractions = [...(existing.interactions ?? [])];
    let nextConvertedAt = existing.convertedAt ?? null;

    if (patch.status && patch.status !== existing.status) {
      const statusLabel =
        patch.status === 'booked'
          ? 'Converted'
          : patch.status.charAt(0).toUpperCase() + patch.status.slice(1);
      const interaction: LeadInteraction = {
        id: `int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'status_change',
        summary: `Updated pipeline status to ${statusLabel}`,
        timestamp: now,
      };
      nextInteractions = [interaction, ...nextInteractions].slice(0, 50);
      if (patch.status === 'booked' && !nextConvertedAt) {
        nextConvertedAt = now;
      } else if (patch.status !== 'booked') {
        nextConvertedAt = null;
      }
    }

    const nextTracker: LeadNotesState = {
      ...existing,
      ...patch,
      convertedAt: nextConvertedAt,
      interactions: nextInteractions,
      updatedAt: now,
    };

    if (
      targetLead &&
      (nextTracker.status === 'shortlisted' ||
        nextTracker.status === 'pitched' ||
        nextTracker.status === 'replied' ||
        nextTracker.status === 'booked' ||
        (nextTracker.outreachCount ?? 0) > 0 ||
        savedLeadsMap[leadId])
    ) {
      setSavedLeadsMap((sPrev) => ({ ...sPrev, [leadId]: targetLead }));
      void persistLeadRecord(targetLead, nextTracker);
    }

    setNotesMap((prev) => ({
      ...prev,
      [leadId]: nextTracker,
    }));
  };

  const handleToggleLeadTag = (leadId: string, tag: LeadTag) => {
    const allLookup: Record<string, BusinessLead> = { ...savedLeadsMap };
    leads.forEach((l) => {
      allLookup[l.id] = l;
    });
    const targetLead = allLookup[leadId];
    const now = new Date().toISOString();
    const existing = notesMap[leadId] ?? {
      status: 'new' as LeadStatus,
      notes: '',
      updatedAt: now,
    };

    const currentTags = existing.tags ?? [];
    const targetKey = tag.label.trim().toLowerCase();
    const hasTag = currentTags.some(
      (t) => t.label.trim().toLowerCase() === targetKey
    );

    const nextTags = hasTag
      ? currentTags.filter((t) => t.label.trim().toLowerCase() !== targetKey)
      : [
          ...currentTags,
          {
            id: tag.id || makeTagId(tag.label),
            label: tag.label.trim().slice(0, 28),
            color: tag.color,
          },
        ].slice(0, 10);

    const nextTracker: LeadNotesState = {
      ...existing,
      tags: nextTags,
      updatedAt: now,
    };

    setNotesMap((prev) => ({
      ...prev,
      [leadId]: nextTracker,
    }));

    if (user && targetLead && (nextTags.length > 0 || savedLeadsMap[leadId])) {
      setSavedLeadsMap((sPrev) => ({ ...sPrev, [leadId]: targetLead }));
      void persistLeadRecord(targetLead, nextTracker);
    }

    showShortcutNotice(
      hasTag
        ? `Removed tag "${tag.label}"`
        : `Tagged ${targetLead?.name ?? 'lead'} as "${tag.label}"`
    );
  };

  const handleCreateCustomTag = (leadId: string, tag: LeadTag) => {
    const cleanedLabel = tag.label.trim().slice(0, 28);
    if (!cleanedLabel) return;
    const normalizedTag: LeadTag = {
      id: tag.id || makeTagId(cleanedLabel),
      label: cleanedLabel,
      color: tag.color,
    };

    setCustomTagLibrary((prev) => {
      const key = cleanedLabel.toLowerCase();
      const filtered = prev.filter((t) => t.label.trim().toLowerCase() !== key);
      const next = [...filtered, normalizedTag];
      saveCustomTagLibrary(next);
      return next;
    });

    const existingTags = notesMap[leadId]?.tags ?? [];
    const alreadyOnLead = existingTags.some(
      (t) => t.label.trim().toLowerCase() === cleanedLabel.toLowerCase()
    );
    if (!alreadyOnLead) {
      handleToggleLeadTag(leadId, normalizedTag);
    }
  };

  const handleQuickDownloadPdfAudit = (lead: BusinessLead) => {
    generateAndDownloadBrandedAuditPdf({
      lead,
      agency: agencyProfile,
      tracker: notesMap[lead.id],
    });
    showShortcutNotice(`Downloaded branded PDF audit for ${lead.name}`);
  };

  const handleLogInteraction = (
    leadId: string,
    type: LeadInteractionType,
    summary: string,
    countsAsOutreach = false
  ) => {
    if (
      !requirePaidPlan(
        'Logging outreach interactions & CRM touchpoints requires a paid plan (₹99/week or ₹199/month).'
      )
    ) {
      return;
    }
    const allLookup: Record<string, BusinessLead> = { ...savedLeadsMap };
    leads.forEach((l) => {
      allLookup[l.id] = l;
    });
    const targetLead = allLookup[leadId];
    const now = new Date().toISOString();

    const existing = notesMap[leadId] ?? {
      status: 'new' as LeadStatus,
      notes: '',
      outreachCount: 0,
      lastContactedAt: null,
      convertedAt: null,
      interactions: [],
      updatedAt: now,
    };

    const newEvent: LeadInteraction = {
      id: `int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      summary,
      timestamp: now,
    };

    const nextOutreachCount =
      (existing.outreachCount ?? 0) + (countsAsOutreach ? 1 : 0);
    const nextLastContacted = countsAsOutreach
      ? now
      : existing.lastContactedAt ?? null;
    const nextStatus: LeadStatus =
      countsAsOutreach &&
      (existing.status === 'new' || existing.status === 'shortlisted')
        ? 'pitched'
        : existing.status;

    const nextTracker: LeadNotesState = {
      ...existing,
      status: nextStatus,
      outreachCount: nextOutreachCount,
      lastContactedAt: nextLastContacted,
      interactions: [newEvent, ...(existing.interactions ?? [])].slice(0, 50),
      updatedAt: now,
    };

    if (targetLead) {
      setSavedLeadsMap((sPrev) => ({ ...sPrev, [leadId]: targetLead }));
      void persistLeadRecord(targetLead, nextTracker);
    }

    setNotesMap((prev) => ({
      ...prev,
      [leadId]: nextTracker,
    }));
  };

  const handleMarkConverted = (leadId: string) => {
    if (
      !requirePaidPlan(
        'Marking leads as Converted & tracking win rates requires a paid plan (₹99/week or ₹199/month).'
      )
    ) {
      return;
    }
    const allLookup: Record<string, BusinessLead> = { ...savedLeadsMap };
    leads.forEach((l) => {
      allLookup[l.id] = l;
    });
    const targetLead = allLookup[leadId];
    const now = new Date().toISOString();
    const existing = notesMap[leadId] ?? {
      status: 'new' as LeadStatus,
      notes: '',
      outreachCount: 0,
      lastContactedAt: null,
      convertedAt: null,
      interactions: [],
      updatedAt: now,
    };

    const currentlyConverted = existing.status === 'booked';
    const nextStatus: LeadStatus = currentlyConverted ? 'replied' : 'booked';
    const event: LeadInteraction = {
      id: `int-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      type: 'status_change',
      summary: currentlyConverted
        ? 'Reopened prospect from Converted status'
        : 'Marked as Converted (Meeting / Deal Booked)',
      timestamp: now,
    };

    const nextTracker: LeadNotesState = {
      ...existing,
      status: nextStatus,
      convertedAt: currentlyConverted ? null : now,
      interactions: [event, ...(existing.interactions ?? [])].slice(0, 50),
      updatedAt: now,
    };

    if (targetLead) {
      setSavedLeadsMap((sPrev) => ({ ...sPrev, [leadId]: targetLead }));
      void persistLeadRecord(targetLead, nextTracker);
    }

    setNotesMap((prev) => ({
      ...prev,
      [leadId]: nextTracker,
    }));
  };

  const checkedList = useMemo(
    () => filteredLeads.filter((l) => checkedIds[l.id]),
    [filteredLeads, checkedIds]
  );

  const exportTargetLeads =
    checkedList.length > 0 ? checkedList : filteredLeads;

  const handleExportCsv = () => {
    if (
      !requirePaidPlan(
        'Exporting lead lists to CSV spreadsheets requires a paid plan (₹99/week or ₹199/month).'
      )
    ) {
      return;
    }
    if (exportTargetLeads.length === 0) return;
    const slug = (categoryQuery || 'leads')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    exportLeadsToCsv(
      exportTargetLeads,
      notesMap,
      `leadfind-${slug || 'prospects'}.csv`
    );
  };

  const allTrackedLeads = useMemo(() => {
    const combined: Record<string, BusinessLead> = { ...savedLeadsMap };
    leads.forEach((l) => {
      if (!combined[l.id]) {
        combined[l.id] = l;
      }
    });
    return Object.values(combined);
  }, [savedLeadsMap, leads]);

  const drawerLead = useMemo(() => {
    if (!drawerLeadId) return null;
    return (
      leads.find((l) => l.id === drawerLeadId) ||
      savedLeadsMap[drawerLeadId] ||
      null
    );
  }, [drawerLeadId, leads, savedLeadsMap]);

  // Hydrate & verify live Google Maps photos when opened in drawer (and clear stale "No Photos" badges)
  useEffect(() => {
    if (!drawerLead) return;
    if (
      drawerLead.hasGmbProfile === false ||
      drawerLead.id.startsWith('multi_') ||
      drawerLead.id.startsWith('social_')
    ) {
      return;
    }
    if (drawerLead.previewPhotoUri && drawerLead.photosVerified) return;

    let cancelled = false;
    const hydratePhotos = async () => {
      try {
        let count = 0;
        const uris: string[] = [];
        let attributions: { displayName: string; uri: string | null }[] = [];
        let fetched = false;

        if (placesLib?.Place) {
          try {
            const place = new placesLib.Place({ id: drawerLead.id });
            await place.fetchFields({ fields: ['photos'] });
            if (cancelled) return;
            const photos = place.photos ?? [];
            count = photos.length;
            fetched = true;
            for (const p of photos.slice(0, 5)) {
              try {
                const u = p.getURI({ maxWidth: 640, maxHeight: 420 });
                if (u) uris.push(u);
              } catch {
                // Ignore individual photo URI failure
              }
            }
            if (photos[0]?.authorAttributions) {
              attributions = photos[0].authorAttributions.map((attr) => ({
                displayName: attr.displayName || 'Google Maps Contributor',
                uri: attr.uri || null,
              }));
            }
          } catch {
            // Fall through to backend Place Details proxy
          }
        }

        if (!fetched || (count === 0 && !drawerLead.photosVerified)) {
          try {
            const detailRes = await fetch(
              `/api/places/details?placeId=${encodeURIComponent(drawerLead.id)}&includePhotos=1`
            );
            if (detailRes.ok && !cancelled) {
              const detailData = (await detailRes.json()) as {
                photos?: {
                  name?: string;
                  authorAttributions?: { displayName?: string; uri?: string }[];
                }[];
              };
              const apiPhotos = Array.isArray(detailData?.photos)
                ? detailData.photos
                : [];
              if (apiPhotos.length > count || !fetched) {
                count = apiPhotos.length;
                fetched = true;
                uris.length = 0;
                for (const p of apiPhotos.slice(0, 5)) {
                  if (p?.name) {
                    uris.push(
                      `/api/places/photo?name=${encodeURIComponent(p.name)}&maxWidthPx=640`
                    );
                  }
                }
                if (apiPhotos[0]?.authorAttributions) {
                  attributions = apiPhotos[0].authorAttributions.map((attr) => ({
                    displayName: attr.displayName || 'Google Maps Contributor',
                    uri: attr.uri || null,
                  }));
                }
              }
            }
          } catch {
            // Ignore transient details proxy errors
          }
        }

        if (!fetched || cancelled) return;

        setSavedLeadsMap((prev) =>
          prev[drawerLead.id]
            ? {
                ...prev,
                [drawerLead.id]: recomputeLeadPhotosAudit(
                  prev[drawerLead.id],
                  count,
                  uris,
                  attributions
                ),
              }
            : prev
        );
        setLeads((prev) =>
          prev.map((l) =>
            l.id === drawerLead.id
              ? recomputeLeadPhotosAudit(l, count, uris, attributions)
              : l
          )
        );
      } catch {
        // Ignore transient Places photo fetch errors
      }
    };

    void hydratePhotos();
    return () => {
      cancelled = true;
    };
  }, [
    drawerLead?.id,
    drawerLead?.previewPhotoUri,
    drawerLead?.photosVerified,
    drawerLead?.hasGmbProfile,
    placesLib,
    setSavedLeadsMap,
  ]);

  const breadcrumbTitle =
    activeView === 'discover'
      ? 'Discover Leads'
      : activeView === 'reddit'
        ? 'Social & Reddit Leads'
        : activeView === 'shortlist'
          ? 'Outreach Shortlist'
          : activeView === 'growth'
            ? 'Follow-Ups & Search Radar'
            : activeView === 'conversions'
              ? 'Conversion Report'
              : activeView === 'admin_insights'
                ? 'Admin Search Insights'
                : 'Pitch Playbook';

  const hasActiveAuditFilters = countActiveAuditFilters(auditFilters) > 0;

  const openAgencyModal = (tab: 'identity' | 'email' | 'whatsapp' = 'identity') => {
    setSettingsTab(tab);
    setSettingsModalOpen(true);
  };

  const openLeadDrawer = (lead: BusinessLead) => {
    setSelectedLeadId(lead.id);
    setDrawerLeadId(lead.id);
    try {
      if (!localStorage.getItem('leadfind_agency_onboarded')) {
        setAgencyOnboardingOpen(true);
      }
    } catch {}
  };

  const navigateWorkspaceView = (view: WorkspaceView) => {
    if (view === 'admin_insights' && !isAdmin) return;
    setActiveView(view);
  };

  useEffect(() => {
    if (activeView === 'admin_insights' && !isAdmin) {
      setActiveView('discover');
    }
  }, [activeView, isAdmin]);

  useEffect(() => {
    if (!showHomePage) {
      try {
        if (!localStorage.getItem('leadfind_agency_onboarded')) {
          setAgencyOnboardingOpen(true);
        }
      } catch {}
    }
  }, [showHomePage]);

  useEffect(() => {
    if (user && enterWorkspaceOnAuthRef.current) {
      enterWorkspaceOnAuthRef.current = false;
      setShowHomePage(false);
    }
  }, [user]);

  const [shortcutNotice, setShortcutNotice] = useState<string | null>(null);
  const shortcutTimerRef = useRef<number | null>(null);

  const showShortcutNotice = useCallback((message: string) => {
    setShortcutNotice(message);
    if (shortcutTimerRef.current !== null) {
      window.clearTimeout(shortcutTimerRef.current);
    }
    shortcutTimerRef.current = window.setTimeout(() => {
      setShortcutNotice(null);
    }, 2400);
  }, []);

  const handleEnrollSequence = useCallback(
    (
      lead: BusinessLead,
      recipientEmail: string,
      channel: 'email' | 'whatsapp',
      ownerName?: string | null
    ) => {
      const existing = sequences.find((s) => s.leadId === lead.id);
      if (existing) {
        showShortcutNotice(
          `${lead.name} is already in your 3-step follow-up queue`
        );
        return;
      }
      const nextSeq = buildThreeStepSequence(
        lead,
        agencyProfile,
        recipientEmail,
        channel,
        ownerName
      );
      setSequences((prev) => [nextSeq, ...prev]);
      showShortcutNotice(
        `Enrolled ${lead.name} in 3-step follow-up sequence (Day 0 / 3 / 7)`
      );
    },
    [agencyProfile, sequences, showShortcutNotice]
  );

  const handleStartMultiCityScan = useCallback(
    async (query: string, areas: string[]) => {
      if (areas.length === 0) return;
      setActiveView('discover');
      setCategoryQuery(query);
      setMultiCityRunning(true);
      const completedAreas: string[] = [];
      const uniqueIds = new Set<string>();

      try {
        for (let i = 0; i < areas.length; i++) {
          const area = areas[i];
          setLocationText(area);
          setMultiCityProgress({
            current: i + 1,
            total: areas.length,
            activeArea: area,
            totalDiscovered: uniqueIds.size,
            completedAreas: [...completedAreas],
          });
          const batch = await runPlaceSearch({
            query,
            locationLabel: area,
            append: i > 0,
          });
          batch.forEach((b) => uniqueIds.add(b.id));
          completedAreas.push(area);
          setMultiCityProgress({
            current: i + 1,
            total: areas.length,
            activeArea: area,
            totalDiscovered: uniqueIds.size,
            completedAreas: [...completedAreas],
          });
          if (!user || (!hasUnlimitedPlan && freeSearchesRemaining <= 0)) {
            break;
          }
        }
        showShortcutNotice(
          `Multi-City Sweep complete: ${uniqueIds.size} leads across ${completedAreas.length} zones`
        );
      } finally {
        setMultiCityRunning(false);
      }
    },
    [
      freeSearchesRemaining,
      hasUnlimitedPlan,
      runPlaceSearch,
      showShortcutNotice,
      user,
    ]
  );

  const handleSaveCurrentAlert = useCallback(() => {
    const q = categoryQuery.trim() || 'local business';
    const loc = locationText.trim() || 'Current Area';
    const normalizedKeys = Array.from(
      new Set(leads.map((l) => `${l.name.toLowerCase().trim()}|${l.id}`))
    );
    const alert: SavedSearchAlert = {
      id: `radar_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${q} in ${loc}`,
      query: q,
      locationLabel: loc,
      radiusMeters: searchFilters.radiusMeters,
      lat: selectedLocation?.lat ?? null,
      lng: selectedLocation?.lng ?? null,
      socialProfileSources: searchFilters.socialProfileSources ?? [],
      onlySocialProfiles: Boolean(searchFilters.onlySocialProfiles),
      knownLeadKeys: normalizedKeys,
      lastCheckedAt: new Date().toISOString(),
      lastNewCount: 0,
      lastNewNames: [],
      createdAt: new Date().toISOString(),
    };
    setSavedAlerts((prev) => [alert, ...prev]);
    showShortcutNotice(`Saved Radar Alert: "${alert.label}"`);
  }, [
    categoryQuery,
    leads,
    locationText,
    searchFilters.onlySocialProfiles,
    searchFilters.radiusMeters,
    searchFilters.socialProfileSources,
    selectedLocation?.lat,
    selectedLocation?.lng,
    showShortcutNotice,
  ]);

  const handleCheckSavedAlert = useCallback(
    async (alert: SavedSearchAlert) => {
      setCheckingAlertId(alert.id);
      try {
        const discovered = await runPlaceSearch({
          query: alert.query,
          locationLabel: alert.locationLabel,
          append: false,
        });
        const knownSet = new Set(alert.knownLeadKeys);
        const newLeads = discovered.filter(
          (l) => !knownSet.has(`${l.name.toLowerCase().trim()}|${l.id}`)
        );
        const updatedKeys = Array.from(
          new Set([
            ...alert.knownLeadKeys,
            ...discovered.map((l) => `${l.name.toLowerCase().trim()}|${l.id}`),
          ])
        );
        setSavedAlerts((prev) =>
          prev.map((a) =>
            a.id === alert.id
              ? {
                  ...a,
                  knownLeadKeys: updatedKeys,
                  lastCheckedAt: new Date().toISOString(),
                  lastNewCount: newLeads.length,
                  lastNewNames: newLeads.slice(0, 8).map((l) => l.name),
                }
              : a
          )
        );
        showShortcutNotice(
          newLeads.length > 0
            ? `Radar found +${newLeads.length} new business${newLeads.length === 1 ? '' : 'es'} for "${alert.label}"!`
            : `Radar checked "${alert.label}" — no new businesses since last scan.`
        );
      } finally {
        setCheckingAlertId(null);
      }
    },
    [runPlaceSearch, showShortcutNotice]
  );

  useEffect(() => {
    return () => {
      if (shortcutTimerRef.current !== null) {
        window.clearTimeout(shortcutTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName ?? '';
      const isTyping =
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        Boolean(target?.isContentEditable);

      // Esc closes active modals, drawer, mobile nav, or map pin selection
      if (e.key === 'Escape') {
        if (authModalOpen) {
          e.preventDefault();
          setAuthModalOpen(false);
          pendingSearchRef.current = null;
          pendingRedditScrapeRef.current = null;
          pendingUpgradeReasonRef.current = null;
          setPendingQueryLabel(null);
          return;
        }
        if (pricingModalOpen) {
          e.preventDefault();
          setPricingModalOpen(false);
          setPricingInitialTab('plans');
          setUpgradeReason(null);
          return;
        }
        if (settingsModalOpen) {
          e.preventDefault();
          setSettingsModalOpen(false);
          return;
        }
        if (multiCityModalOpen && !multiCityRunning) {
          e.preventDefault();
          setMultiCityModalOpen(false);
          return;
        }
        if (emailVerifierModalOpen) {
          e.preventDefault();
          setEmailVerifierModalOpen(false);
          return;
        }
        if (drawerLeadId) {
          e.preventDefault();
          setDrawerLeadId(null);
          return;
        }
        if (mobileNavOpen) {
          e.preventDefault();
          setMobileNavOpen(false);
          return;
        }
        if (selectedLeadId) {
          e.preventDefault();
          setSelectedLeadId(null);
          return;
        }
        return;
      }

      if (showHomePage) return;

      const anyModalOpen =
        authModalOpen ||
        pricingModalOpen ||
        settingsModalOpen ||
        multiCityModalOpen ||
        emailVerifierModalOpen;

      // Ctrl/Cmd + Enter triggers a business scan even while typing in fields
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (!anyModalOpen && !isScanning && placesLib) {
          e.preventDefault();
          handleSubmitSearch();
          showShortcutNotice('Scanning businesses (Ctrl+Enter)');
        }
        return;
      }

      // Ctrl/Cmd + S saves checked leads or the focused/drawer lead to Shortlist
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (anyModalOpen) return;

        if (!hasUnlimitedPlan) {
          requirePaidPlan(
            'Saving & shortlisting leads into your CRM pipeline requires a paid plan (₹99/week or ₹199/month).'
          );
          return;
        }

        if (checkedList.length > 0) {
          handleBulkShortlist();
          showShortcutNotice(
            `Saved ${checkedList.length} lead${checkedList.length === 1 ? '' : 's'} to Shortlist`
          );
          return;
        }

        const activeId = drawerLeadId || selectedLeadId;
        const activeTarget = activeId
          ? filteredLeads.find((l) => l.id === activeId) ||
            leads.find((l) => l.id === activeId) ||
            savedLeadsMap[activeId] ||
            null
          : null;

        if (activeTarget) {
          const alreadySaved = Boolean(savedLeadsMap[activeTarget.id]);
          handleToggleShortlist(activeTarget);
          showShortcutNotice(
            alreadySaved
              ? `Removed ${activeTarget.name} from Shortlist`
              : `Saved ${activeTarget.name} to Shortlist`
          );
        } else {
          showShortcutNotice('Select or check a lead first to save (Ctrl+S)');
        }
        return;
      }

      // '/' focuses the category search bar when not already typing
      if (e.key === '/' && !isTyping && !anyModalOpen && !drawerLeadId) {
        e.preventDefault();
        setActiveView('discover');
        window.setTimeout(() => {
          const input = document.getElementById(
            'lead-category-input'
          ) as HTMLInputElement | null;
          input?.focus();
          input?.select();
        }, 0);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const planSummaryText = !user
    ? 'Sign in to Search'
    : hasUnlimitedPlan && account?.planExpiresAt
      ? `Pro active until ${new Date(account.planExpiresAt).toLocaleDateString()}`
      : `${freeSearchesRemaining}/${freeDailyLimit} searches left today`;

  if (showHomePage) {
    return (
      <HomePage
        isSignedIn={Boolean(user)}
        userEmail={user?.email ?? null}
        authError={authError}
        onStartFree={() => {
          enterWorkspaceOnAuthRef.current = true;
          void signInWithGoogle();
        }}
        onOpenWorkspace={() => setShowHomePage(false)}
        onOpenRedditScraper={() => {
          setActiveView('reddit');
          setShowHomePage(false);
        }}
        onLaunchSearch={(query, location) => {
          setCategoryQuery(query);
          setSelectedIncludedType(undefined);
          setLocationText(location);
          setActiveView('discover');
          setShowHomePage(false);
          if (user) {
            void runPlaceSearch({ query, locationLabel: location });
          } else {
            pendingSearchRef.current = { query, locationLabel: location };
            setPendingQueryLabel(
              location ? `${query} in ${location}` : query
            );
            setAuthModalOpen(true);
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* Desktop Left Sidebar (240px) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setShowHomePage(true);
            }}
            className="flex flex-col leading-tight whitespace-nowrap min-w-0"
          >
            <span className="text-base font-bold tracking-tight text-slate-900">LeadFind</span>
            <span className="text-[10px] font-medium text-slate-500">by Vine B Digital</span>
          </a>
        </div>

        <nav className="p-3 space-y-1 flex-1 overflow-y-auto" aria-label="Main navigation">
          <button
            type="button"
            onClick={() => setShowHomePage(true)}
            className="w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center gap-2.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
            Home
          </button>

          <button
            type="button"
            onClick={() => setActiveView('discover')}
            className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
              activeView === 'discover'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Compass className="w-4 h-4" />
              Discover Leads
            </span>
            {leads.length > 0 && (
              <span
                className={`text-xs font-mono tabular-nums ${
                  activeView === 'discover' ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {leads.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigateWorkspaceView('reddit')}
            className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
              activeView === 'reddit'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Rss className="w-4 h-4" />
              Social Leads
            </span>
            {redditPosts.length > 0 && (
              <span
                className={`text-xs font-mono tabular-nums ${
                  activeView === 'reddit' ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {redditPosts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigateWorkspaceView('shortlist')}
            className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
              activeView === 'shortlist'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Bookmark className="w-4 h-4" />
              Outreach Shortlist
            </span>
            <span
              className={`text-xs font-mono tabular-nums ${
                activeView === 'shortlist' ? 'text-slate-300' : 'text-slate-400'
              }`}
            >
              {shortlistLeads.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigateWorkspaceView('growth')}
            className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
              activeView === 'growth'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <Radar className="w-4 h-4" />
              Follow-Ups &amp; Radar
            </span>
            {sequences.length + savedAlerts.length > 0 && (
              <span
                className={`text-xs font-mono tabular-nums ${
                  activeView === 'growth' ? 'text-slate-300' : 'text-slate-400'
                }`}
              >
                {sequences.length + savedAlerts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigateWorkspaceView('conversions')}
            className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
              activeView === 'conversions'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <BarChart3 className="w-4 h-4" />
              Conversion Report
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigateWorkspaceView('playbook')}
            className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
              activeView === 'playbook'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="inline-flex items-center gap-2.5">
              <MessageSquareText className="w-4 h-4" />
              Pitch Playbook
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => navigateWorkspaceView('admin_insights')}
              className={`w-full px-3 py-2 text-sm font-medium rounded-lg flex items-center justify-between transition-colors cursor-pointer ${
                activeView === 'admin_insights'
                  ? 'bg-indigo-600 text-white'
                  : 'text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Activity className="w-4 h-4" />
                Search Insights
              </span>
              <span
                className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                  activeView === 'admin_insights'
                    ? 'bg-white/20 text-white'
                    : 'bg-indigo-100 text-indigo-800'
                }`}
              >
                Admin
              </span>
            </button>
          )}

          <div className="pt-5 pb-1.5 px-3 text-xs font-medium text-slate-400">
            Quick Categories
          </div>
          <div className="space-y-0.5">
            {SEARCH_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset)}
                className={`w-full text-left px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  categoryQuery.toLowerCase() === preset.query &&
                  activeView === 'discover'
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-800 truncate">
                {!user
                  ? 'Guest Preview'
                  : hasUnlimitedPlan
                    ? account?.plan === 'weekly_99'
                      ? 'Weekly Pro'
                      : 'Monthly Pro'
                    : 'Free Search'}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (user) {
                    setPricingInitialTab('plans');
                    setPricingModalOpen(true);
                  } else {
                    setAuthModalOpen(true);
                  }
                }}
                className="text-[11px] font-semibold text-blue-700 hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Sparkles className="w-3 h-3" />
                {!user ? 'Sign In' : hasUnlimitedPlan ? 'Manage' : 'Upgrade'}
              </button>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-600">
              {planSummaryText}
            </div>
            {user && !hasUnlimitedPlan && (
              <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 pt-0.5 border-t border-slate-200/70">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 text-blue-600 shrink-0" />
                  12:00 AM reset
                </span>
                <ResetCountdownTimer
                  nextResetAt={nextResetAt}
                  className="font-semibold text-slate-800"
                />
              </div>
            )}
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setPricingInitialTab('admin');
                setPricingModalOpen(true);
              }}
              className="w-full px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg flex items-center justify-between transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Verify UTRs (Admin)
              </span>
              {(paymentInfo.pendingUtrCount ?? 0) > 0 && (
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 rounded">
                  {paymentInfo.pendingUtrCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => openAgencyModal('identity')}
            className="w-full px-3 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between transition-colors cursor-pointer"
          >
            <span className="truncate">{agencyProfile.agencyName}</span>
            <Settings2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          </button>

          {user ? (
            <div className="px-1 flex items-center justify-between gap-2 text-[11px] text-slate-500">
              <span className="truncate">{user.email}</span>
              <button
                type="button"
                onClick={() => void signOutUser()}
                title="Sign out"
                className="text-slate-500 hover:text-slate-900 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <LogOut className="w-3 h-3" />
                Out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Sign in with Google
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Nav */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-950/40"
          onClick={() => setMobileNavOpen(false)}
        >
          <div
            className="w-64 h-full bg-white border-r border-slate-200 p-4 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex flex-col leading-tight">
                <span className="text-base font-bold text-slate-900">LeadFind</span>
                <span className="text-[10px] font-medium text-slate-500">by Vine B Digital</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="py-3 space-y-1 flex-1 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setShowHomePage(true);
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveView('discover');
                  setMobileNavOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100"
              >
                Discover Leads
              </button>
              <button
                type="button"
                onClick={() => {
                  navigateWorkspaceView('reddit');
                  setMobileNavOpen(false);
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100 flex items-center justify-between"
              >
                <span>Social Leads ({redditPosts.length})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  navigateWorkspaceView('shortlist');
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100 flex items-center justify-between"
              >
                <span>Outreach Shortlist ({shortlistLeads.length})</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  navigateWorkspaceView('growth');
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100 flex items-center justify-between"
              >
                <span>
                  Follow-Ups &amp; Radar ({sequences.length + savedAlerts.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  navigateWorkspaceView('conversions');
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100 flex items-center justify-between"
              >
                <span>Conversion Report</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  navigateWorkspaceView('playbook');
                }}
                className="w-full text-left px-3 py-2 text-sm font-medium rounded-lg hover:bg-slate-100 flex items-center justify-between"
              >
                <span>Pitch Playbook</span>
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    navigateWorkspaceView('admin_insights');
                  }}
                  className="w-full text-left px-3 py-2 text-sm font-semibold rounded-lg bg-indigo-50 text-indigo-800 hover:bg-indigo-100 flex items-center justify-between"
                >
                  <span>Search Insights</span>
                  <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-indigo-200 text-indigo-900">
                    Admin
                  </span>
                </button>
              )}
            </div>
            <div className="pt-3 border-t border-slate-200 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  if (user) {
                    setPricingInitialTab('plans');
                    setPricingModalOpen(true);
                  } else {
                    setAuthModalOpen(true);
                  }
                }}
                className="w-full px-3 py-2 text-xs font-semibold bg-blue-50 text-blue-700 rounded-lg text-left space-y-1"
              >
                <div>{user ? `${planSummaryText} · Upgrade` : 'Sign in to Search'}</div>
                {user && !hasUnlimitedPlan && (
                  <div className="text-[10px] font-normal text-blue-800 flex items-center gap-1.5">
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>Resets at 12:00 AM in</span>
                    <ResetCountdownTimer nextResetAt={nextResetAt} className="font-semibold" />
                  </div>
                )}
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileNavOpen(false);
                    setPricingInitialTab('admin');
                    setPricingModalOpen(true);
                  }}
                  className="w-full px-3 py-2 text-xs font-semibold bg-amber-50 text-amber-900 border border-amber-200 rounded-lg text-left flex items-center justify-between"
                >
                  <span>Verify UTRs (Admin)</span>
                  {(paymentInfo.pendingUtrCount ?? 0) > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-200 text-amber-950 rounded">
                      {paymentInfo.pendingUtrCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  openAgencyModal('identity');
                }}
                className="w-full px-3 py-2 text-xs font-medium bg-slate-100 text-slate-800 rounded-lg text-left"
              >
                Agency & Outreach APIs
              </button>
              {user && (
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="w-full px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 text-left"
                >
                  Sign out ({user.email})
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-14 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs sm:text-sm flex items-center gap-2 truncate">
              <span className="text-slate-400 hidden sm:inline">Workspace</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">
                {breadcrumbTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigateWorkspaceView(activeView === 'reddit' ? 'discover' : 'reddit')
              }
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                activeView === 'reddit'
                  ? 'bg-orange-50 border-orange-200 text-orange-800 hover:bg-orange-100'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Rss className="w-3.5 h-3.5 text-orange-600 shrink-0" />
              <span>{activeView === 'reddit' ? 'Maps Search' : 'Social Leads'}</span>
            </button>

            {/* Hot Lead Audible & Desktop Alert Controls */}
            <div className="hidden md:inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 overflow-hidden">
              <button
                type="button"
                onClick={() => {
                  const next = !soundAlertEnabled;
                  setSoundAlertEnabled(next);
                  if (next) playHotLeadChime();
                }}
                title="Toggle audible chime when a Hot Lead (Score > 80) is found"
                className={`px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  soundAlertEnabled
                    ? 'bg-orange-50/80 text-orange-800'
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                {soundAlertEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-orange-600" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>Hot Sound</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void handleToggleBrowserNotify();
                }}
                title="Toggle desktop browser notification when a Hot Lead (Score > 80) is found"
                className={`px-2.5 py-1.5 text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  browserNotifyEnabled
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                {browserNotifyEnabled ? (
                  <Bell className="w-3.5 h-3.5 text-blue-600" />
                ) : (
                  <BellOff className="w-3.5 h-3.5" />
                )}
                <span>Alerts</span>
              </button>
            </div>

            {user && isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setPricingInitialTab('admin');
                  setUpgradeReason(null);
                  setPricingModalOpen(true);
                }}
                title="Admin Console & Verification (only visible to vinebdigital01@gmail.com)"
                className="px-2.5 sm:px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="hidden sm:inline">Admin Console</span>
                <span className="sm:hidden">Admin</span>
                <span className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-100 text-emerald-800 rounded border border-emerald-200">
                  {paymentInfo.activePaidUsersCount ?? 0} Paid
                </span>
                {(paymentInfo.pendingUtrCount ?? 0) > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-200 text-amber-950 rounded">
                    {paymentInfo.pendingUtrCount} Pending
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setPricingInitialTab('plans');
                setUpgradeReason(null);
                setPricingModalOpen(true);
              }}
              className={`px-2.5 sm:px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
                hasUnlimitedPlan
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span className="font-medium hidden sm:inline">
                {hasUnlimitedPlan ? 'Pro Active' : 'Plans & Pricing'}
              </span>
              <span className="sm:hidden">{hasUnlimitedPlan ? 'Pro' : 'Plans'}</span>
            </button>
            {!user && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                disabled={!authReady}
                className="px-2.5 sm:px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Sign in</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openAgencyModal('email')}
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Email & WA APIs
            </button>

            {user && isAdmin && (
              <button
                type="button"
                onClick={() => navigateWorkspaceView('admin_insights')}
                title="Admin Search Insights (only visible to admin)"
                className={`hidden md:inline-flex px-2.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer items-center gap-1.5 ${
                  activeView === 'admin_insights'
                    ? 'bg-indigo-600 border-indigo-600 text-white'
                    : 'bg-indigo-50 border-indigo-200 text-indigo-800 hover:bg-indigo-100'
                }`}
              >
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span>Insights</span>
              </button>
            )}

            {activeView !== 'reddit' && activeView !== 'admin_insights' && (
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={exportTargetLeads.length === 0}
                className="px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap cursor-pointer"
              >
                {!hasUnlimitedPlan ? (
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">
                  {checkedList.length > 0
                    ? `Export Selected (${checkedList.length})`
                    : `Export CSV (${exportTargetLeads.length})`}
                </span>
                <span className="sm:hidden">CSV ({exportTargetLeads.length})</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Workspace Body */}
        <main className="flex-1 p-4 sm:p-6 space-y-5 max-w-[1600px] w-full mx-auto">
          {!hasApiKey && (
            <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-xl text-sm">
              Google Maps API key is missing from environment configuration.
              Please configure{' '}
              <code className="font-mono">VITE_GOOGLE_MAPS_API_KEY</code> or
              enable Google Maps Platform in AI Studio Settings.
            </div>
          )}

          {(apiStatus === APILoadingStatus.FAILED ||
            apiStatus === APILoadingStatus.AUTH_FAILURE) && (
            <div className="bg-red-50 border border-red-200 text-red-900 px-4 py-3 rounded-xl text-sm">
              Unable to load Google Maps Platform services. Please check your
              API key configuration and enabled APIs (Maps JavaScript API and
              Places API New).
            </div>
          )}

          {activeView === 'reddit' ? (
            <RedditScraperView
              agency={agencyProfile}
              posts={redditPosts}
              sourcesUsed={redditSourcesUsed}
              isScanning={isScanningReddit}
              hasScanned={hasScannedReddit}
              error={redditError}
              hasUnlimitedPlan={hasUnlimitedPlan}
              onRequireUpgrade={requirePaidPlan}
              onScanReddit={(params) => void runRedditScrape(params)}
            />
          ) : activeView === 'playbook' ? (
            <PitchTemplatesView
              agency={agencyProfile}
              leads={leads.length > 0 ? leads : shortlistLeads}
              hasUnlimitedPlan={hasUnlimitedPlan}
              onRequireUpgrade={requirePaidPlan}
              onOpenSettings={() => openAgencyModal('email')}
              onGoToDiscover={() => setActiveView('discover')}
            />
          ) : activeView === 'growth' ? (
            <GrowthSuiteView
              agency={agencyProfile}
              sequences={sequences}
              savedAlerts={savedAlerts}
              notesMap={notesMap}
              checkingAlertId={checkingAlertId}
              currentQuery={categoryQuery}
              currentLocation={locationText}
              onUpdateSequence={(seqId, updater) =>
                setSequences((prev) =>
                  prev.map((s) => (s.id === seqId ? updater(s) : s))
                )
              }
              onDeleteSequence={(seqId) =>
                setSequences((prev) => prev.filter((s) => s.id !== seqId))
              }
              onLogSequenceOutreach={(leadId, ch, summary) =>
                handleLogInteraction(leadId, ch, summary, true)
              }
              onSaveCurrentAlert={handleSaveCurrentAlert}
              onCheckAlert={handleCheckSavedAlert}
              onDeleteAlert={(alertId) =>
                setSavedAlerts((prev) => prev.filter((a) => a.id !== alertId))
              }
              onGoToDiscover={() => setActiveView('discover')}
            />
          ) : activeView === 'conversions' ? (
            <ConversionReportView
              leads={allTrackedLeads}
              notesMap={notesMap}
              hasUnlimitedPlan={hasUnlimitedPlan}
              onRequireUpgrade={requirePaidPlan}
              onOpenDrawer={openLeadDrawer}
              onGoToDiscover={() => setActiveView('discover')}
            />
          ) : activeView === 'admin_insights' && isAdmin ? (
            <AdminInsightsView isAdmin={isAdmin} adminEmail={user?.email} />
          ) : (
            <>
              <SearchFilterBar
                showSearchForm={activeView === 'discover'}
                categoryQuery={categoryQuery}
                selectedIncludedType={selectedIncludedType}
                locationText={locationText}
                searchFilters={searchFilters}
                auditFilters={auditFilters}
                isScanning={isScanning}
                placesReady={true}
                totalLeadsCount={activeSourceLeads.length}
                filteredLeadsCount={filteredLeads.length}
                sortField={sortField}
                crmStatusCounts={crmStatusCounts}
                availableTags={availableTags}
                tagCounts={tagCounts}
                onChangeCategory={(q, type) => {
                  setCategoryQuery(q);
                  setSelectedIncludedType(type);
                }}
                onSelectPreset={handlePresetClick}
                onChangeLocationText={setLocationText}
                onSelectLocation={handleLocationSelected}
                onClearLocation={() => setSelectedLocation(null)}
                onChangeSearchFilters={(patch) =>
                  setSearchFilters((prev) => ({ ...prev, ...patch }))
                }
                onResetSearchFilters={() =>
                  setSearchFilters(DEFAULT_SEARCH_FILTERS)
                }
                onSubmitSearch={handleSubmitSearch}
                onChangeAuditFilters={(patch) =>
                  setAuditFilters((prev) => ({ ...prev, ...patch }))
                }
                onResetAuditFilters={() =>
                  setAuditFilters(DEFAULT_AUDIT_FILTERS)
                }
                onSelectSortPreset={handleSelectSortPreset}
                isEnrichingSocials={isEnrichingSocials}
                hasUnlimitedPlan={hasUnlimitedPlan}
                canUseFilters={canUseFilters}
                canShowDiscoveryFeatures={hasDiscoveryAccess}
                onRequireUpgrade={requirePaidPlan}
              />

              {user && !hasUnlimitedPlan && freeSearchesRemaining <= 0 && (
                <div className="bg-amber-50 border border-amber-200 text-amber-950 px-4 py-3 rounded-xl text-xs sm:text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Clock className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>
                      Today&apos;s 3 free searches are used. Free access &amp; filters reset at{' '}
                      <strong>12:00 AM</strong> in{' '}
                      <ResetCountdownTimer
                        nextResetAt={nextResetAt}
                        className="px-1.5 py-0.5 rounded bg-white border border-amber-300 font-bold text-slate-900"
                      />
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUpgradeReason(
                        'Daily free searches exhausted. Upgrade now for immediate searches and full paid tools.'
                      );
                      setPricingInitialTab('plans');
                      setPricingModalOpen(true);
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 shrink-0 cursor-pointer self-start sm:self-auto"
                  >
                    Upgrade Plan
                  </button>
                </div>
              )}

              {scanError && (
                <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
                  {scanError}
                </div>
              )}

              <EnrichmentQueueBar
                onStopQueue={() => {
                  setIsEnrichingSocials(false);
                  setLeads((prev) =>
                    prev.map((l) =>
                      l.socialEnrichment?.status === 'loading'
                        ? {
                            ...l,
                            socialEnrichment: {
                              ...l.socialEnrichment,
                              status: 'idle',
                            },
                          }
                        : l
                    )
                  );
                }}
              />

              {hasDiscoveryAccess && hotLeadBanner && (
                <div className="bg-orange-50 border border-orange-200 text-orange-950 px-4 py-3 rounded-xl text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Flame className="w-4 h-4 fill-orange-500 text-orange-600 shrink-0" />
                    <span>
                      <strong>
                        {hotLeadBanner.count} Hot Lead
                        {hotLeadBanner.count === 1 ? '' : 's'}
                      </strong>{' '}
                      captured (Score &gt; 80) · Top opportunity:{' '}
                      <strong>{hotLeadBanner.topLead.name}</strong> (
                      <span className="font-mono tabular-nums font-semibold">
                        {hotLeadBanner.topScore}/100
                      </span>
                      )
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openLeadDrawer(hotLeadBanner.topLead)}
                      className="px-3 py-1.5 text-xs font-semibold bg-orange-600 text-white rounded-lg hover:bg-orange-700 cursor-pointer"
                    >
                      Inspect & Pitch Now
                    </button>
                    <button
                      type="button"
                      onClick={() => setHotLeadBanner(null)}
                      aria-label="Dismiss hot lead alert"
                      className="p-1 text-orange-700 hover:text-orange-950 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {noGmbNotice && (
                <div className="bg-amber-50 border border-amber-200 text-amber-900 px-4 py-3 rounded-xl text-sm">
                  {noGmbNotice}
                </div>
              )}

              {/* Agency Growth Power Bar: Multi-City Sweep, Bulk MX Email Verifier & Radar */}
              <div className="bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-slate-600 flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Agency Growth Tools:</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMultiCityModalOpen(true)}
                    className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Multi-City Grid Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmailVerifierModalOpen(true)}
                    disabled={activeSourceLeads.length === 0}
                    className="px-3 py-1.5 text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-45 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <MailCheck className="w-3.5 h-3.5" />
                    Verify Lead Emails (MX)
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCurrentAlert}
                    className="px-3 py-1.5 text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Radar className="w-3.5 h-3.5" />
                    Save Radar Alert
                  </button>
                </div>
              </div>

              {/* Live Audit Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-white p-3.5 sm:p-4">
                  <div className="text-xs font-medium text-slate-500">
                    {activeView === 'shortlist'
                      ? 'Shortlisted Prospects'
                      : 'Businesses Discovered'}
                  </div>
                  <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                    {metrics.total}
                  </div>
                </div>

                <div className="bg-white p-3.5 sm:p-4">
                  <div className="text-xs font-medium text-slate-500">
                    Missing Website
                  </div>
                  {hasDiscoveryAccess ? (
                    <div className="mt-1 flex items-baseline gap-2">
                      <span className="text-xl sm:text-2xl font-bold text-red-700 font-mono tabular-nums">
                        {metrics.noWebsite}
                      </span>
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        ({metrics.noWebsitePct}%)
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        requirePaidPlan(
                          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                        )
                      }
                      className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      Pro Audit
                    </button>
                  )}
                </div>

                <div className="bg-white p-3.5 sm:p-4">
                  <div className="text-xs font-medium text-slate-500">
                    Needs GMB Optimization
                  </div>
                  {hasDiscoveryAccess ? (
                    <div className="text-xl sm:text-2xl font-bold text-amber-700 mt-1 font-mono tabular-nums">
                      {metrics.weakGmb}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        requirePaidPlan(
                          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                        )
                      }
                      className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      Pro Audit
                    </button>
                  )}
                </div>

                <div className="bg-white p-3.5 sm:p-4">
                  <div className="text-xs font-medium text-slate-500">
                    Saved in Outreach List
                  </div>
                  {hasDiscoveryAccess ? (
                    <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                      {metrics.shortlisted}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        requirePaidPlan(
                          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month)."
                        )
                      }
                      className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5 text-amber-600" />
                      Pro CRM
                    </button>
                  )}
                </div>
              </div>

              {/* Bulk Actions & Mobile Pane Switcher */}
              <div className="flex items-center justify-between gap-3 xl:hidden">
                <div className="inline-flex p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setMobilePane('list')}
                    className={`px-3 py-1 text-xs font-medium rounded-md ${
                      mobilePane === 'list'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    List ({filteredLeads.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobilePane('map')}
                    className={`px-3 py-1 text-xs font-medium rounded-md ${
                      mobilePane === 'map'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Map
                  </button>
                </div>

                {checkedList.length > 0 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleBulkShortlist}
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      Save ({checkedList.length})
                    </button>
                  </div>
                )}
              </div>

              {checkedList.length > 0 && (
                <div className="hidden xl:flex items-center justify-between bg-white border border-slate-200 rounded-xl px-4 py-2.5">
                  <span className="text-xs font-medium text-slate-700 font-mono tabular-nums">
                    {checkedList.length} lead{checkedList.length === 1 ? '' : 's'} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleBulkShortlist}
                      className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      Save Selected to Shortlist
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {!hasUnlimitedPlan ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                      )}
                      Export Selected CSV
                    </button>
                  </div>
                </div>
              )}

              {/* Split View: High-Density Table + Live Map */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
                <div
                  className={`xl:col-span-7 ${
                    mobilePane === 'map' ? 'hidden xl:block' : 'block'
                  }`}
                >
                  <LeadTable
                    leads={filteredLeads}
                    selectedLeadId={selectedLeadId}
                    checkedIds={checkedIds}
                    notesMap={notesMap}
                    isLoading={isScanning}
                    hasSearched={hasSearched}
                    sortField={sortField}
                    sortAsc={sortAsc}
                    onSort={handleSort}
                    onToggleCheck={handleToggleCheck}
                    onToggleCheckAll={handleToggleCheckAll}
                    onSelectLead={(lead) => setSelectedLeadId(lead.id)}
                    onOpenDrawer={openLeadDrawer}
                    onToggleShortlist={handleToggleShortlist}
                    onQuickStartSearch={handleSubmitSearch}
                    hasActiveFilters={hasActiveAuditFilters}
                    onResetFilters={() =>
                      setAuditFilters(DEFAULT_AUDIT_FILTERS)
                    }
                    hasUnlimitedPlan={hasUnlimitedPlan}
                    canUseFilters={canUseFilters}
                    canShowDiscoveryFeatures={hasDiscoveryAccess}
                    agencyName={agencyProfile.agencyName}
                    activeTagFilter={auditFilters.tagFilter}
                    onFilterByTag={(tagLabel) =>
                      setAuditFilters((prev) => ({ ...prev, tagFilter: tagLabel }))
                    }
                    onDownloadPdfAudit={handleQuickDownloadPdfAudit}
                    onRequireUpgrade={requirePaidPlan}
                  />
                </div>

                <div
                  className={`xl:col-span-5 ${
                    mobilePane === 'list' ? 'hidden xl:block' : 'block'
                  }`}
                >
                  {hasApiKey ? (
                    <div className="xl:sticky xl:top-20 xl:h-[calc(100vh-11rem)] min-h-[520px]">
                      <ErrorBoundary>
                        <LeadMapPanel
                          leads={filteredLeads}
                          selectedLeadId={selectedLeadId}
                          notesMap={notesMap}
                          onSelectLead={(lead) => setSelectedLeadId(lead.id)}
                          onClearSelection={() => setSelectedLeadId(null)}
                          onOpenDrawer={openLeadDrawer}
                          center={mapCenter}
                          zoom={mapZoom}
                          fitBoundsTrigger={fitBoundsTrigger}
                          onScanBounds={handleScanBounds}
                          isScanning={isScanning}
                          hasUnlimitedPlan={hasUnlimitedPlan}
                          canShowDiscoveryFeatures={hasDiscoveryAccess}
                        />
                      </ErrorBoundary>
                    </div>
                  ) : (
                    <div className="h-[380px] sm:h-[520px] bg-white border border-slate-200 rounded-xl flex items-center justify-center p-6 text-sm text-slate-500">
                      Configure a Google Maps API key to render the live map.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </main>

        {/* Quiet Compliance & Attribution Footer + Keyboard Shortcuts Hint */}
        <footer className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-white text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Business data provided by Google Maps Platform. Review{' '}
            <a
              href="https://cloud.google.com/maps-platform/terms?utm_campaign=gmp_mcp_codeassist_v1_aistudio"
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-slate-800"
            >
              Google Maps Platform Terms of Service
            </a>{' '}
            for permitted commercial and caching limits.
          </span>
          <span className="text-[11px] font-mono text-slate-400 hidden lg:inline">
            Shortcuts: Esc Close · Ctrl+Enter Scan · Ctrl+S Save Lead · / Focus Search
          </span>
        </footer>
      </div>

      {/* Keyboard Shortcut Feedback Toast */}
      {shortcutNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg border border-slate-700"
        >
          {shortcutNotice}
        </div>
      )}

      {/* Slide-over Inspector & Pitch Drawer */}
      <LeadDetailDrawer
        lead={drawerLead}
        userId={user?.uid}
        agency={agencyProfile}
        tracker={drawerLead ? notesMap[drawerLead.id] : undefined}
        hasUnlimitedPlan={hasUnlimitedPlan}
        canShowDiscoveryFeatures={hasDiscoveryAccess}
        isEnrolledInSequence={
          drawerLead
            ? sequences.some((s) => s.leadId === drawerLead.id)
            : false
        }
        onRequireUpgrade={requirePaidPlan}
        onClose={() => setDrawerLeadId(null)}
        onUpdateTracker={handleUpdateTracker}
        onLogInteraction={handleLogInteraction}
        onMarkConverted={handleMarkConverted}
        onOpenAgencySettings={(tab) => openAgencyModal(tab ?? 'identity')}
        onScanLeadSocials={handleScanLeadSocials}
        onEnrollSequence={handleEnrollSequence}
        availableTags={availableTags}
        onToggleLeadTag={handleToggleLeadTag}
        onCreateCustomTag={handleCreateCustomTag}
      />

      {/* Multi-City / Pincode Bulk Grid Scanner Modal */}
      <MultiCityScannerModal
        isOpen={multiCityModalOpen}
        defaultQuery={categoryQuery}
        isRunning={multiCityRunning}
        progress={multiCityProgress}
        onStartScan={handleStartMultiCityScan}
        onClose={() => setMultiCityModalOpen(false)}
      />

      {/* Bulk Email MX Verifier Modal */}
      <BulkEmailVerifierModal
        isOpen={emailVerifierModalOpen}
        leads={activeSourceLeads}
        notesMap={notesMap}
        onClose={() => setEmailVerifierModalOpen(false)}
      />

      {/* First-time Agency & Sender Profile Onboarding Modal */}
      <AgencyOnboardingModal
        isOpen={agencyOnboardingOpen}
        currentProfile={agencyProfile}
        onSave={(updated) => {
          void saveAgencySettings(updated);
        }}
        onClose={() => setAgencyOnboardingOpen(false)}
      />

      {/* Agency Offer & Outreach APIs Modal */}
      <AgencySettingsModal
        isOpen={settingsModalOpen}
        agency={agencyProfile}
        initialTab={settingsTab}
        hasUnlimitedPlan={hasUnlimitedPlan}
        onRequireUpgrade={requirePaidPlan}
        onSave={(next) => {
          void saveAgencySettings(next);
        }}
        onClose={() => setSettingsModalOpen(false)}
      />

      {/* Paid Plan Upgrade Modal (₹99/1w, ₹199/1m) */}
      <PricingModal
        isOpen={pricingModalOpen}
        initialTab={pricingInitialTab}
        account={account}
        hasUnlimitedPlan={hasUnlimitedPlan}
        upgradeReason={upgradeReason}
        freeSearchesRemaining={freeSearchesRemaining}
        freeDailyLimit={freeDailyLimit}
        nextResetAt={nextResetAt}
        isAdmin={isAdmin}
        paymentInfo={paymentInfo}
        onSubmitUtr={submitUtrForVerification}
        onRefreshStatus={refreshPaymentStatus}
        onLoadAdminPayments={fetchAdminPayments}
        onApproveUtr={adminApproveUtr}
        onRejectUtr={adminRejectUtr}
        onRevokePaidPlan={adminRevokePaidPlan}
        onResetExhaustedLimits={adminResetExhaustedLimits}
        onClose={() => {
          setPricingModalOpen(false);
          setPricingInitialTab('plans');
          setUpgradeReason(null);
        }}
      />

      {/* Deferred Sign-In Modal Triggered On Search */}
      <AuthModal
        isOpen={authModalOpen}
        onSignIn={() => void signInWithGoogle()}
        onClose={() => {
          setAuthModalOpen(false);
          pendingSearchRef.current = null;
          pendingRedditScrapeRef.current = null;
          pendingUpgradeReasonRef.current = null;
          setPendingQueryLabel(null);
        }}
        authError={authError}
        pendingQueryLabel={pendingQueryLabel}
      />
    </div>
  );
};

export default function App() {
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const hasApiKey = Boolean(GOOGLE_MAPS_API_KEY);

  return (
    <>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {hasApiKey ? (
        <APIProvider
          apiKey={GOOGLE_MAPS_API_KEY}
          libraries={['places', 'marker']}
          language="en"
          region="US"
        >
          <LeadAtlasWorkspace hasApiKey={true} />
        </APIProvider>
      ) : (
        <LeadAtlasWorkspace hasApiKey={false} />
      )}
    </>
  );
}
