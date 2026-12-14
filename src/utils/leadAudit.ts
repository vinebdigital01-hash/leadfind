import {
  AgencyProfile,
  AuditFiltersState,
  BusinessLead,
  DigitalGap,
  EmailProviderType,
  GmbStatus,
  LeadNotesState,
  PhotoAttributionItem,
  PitchChannel,
  PitchServiceFocus,
  PreScanLeadTarget,
  SearchFiltersState,
  SearchPreset,
  SearchSourceLink,
  SmartRecipeId,
  SocialEnrichmentState,
  SocialProfilePlatform,
  TargetMatchMode,
  WebsiteType,
} from '../types/lead';
import { authorizedFetch } from '../firebase';
import {
  isQueueCancelledError,
  isRateLimitError,
  parseRetryAfterSeconds,
  QueuePriority,
  RateLimitError,
  socialEnrichmentQueue,
} from './rateLimitQueue';

const SOCIAL_SITE_RULES: { label: string; hosts: string[] }[] = [
  { label: 'Instagram', hosts: ['instagram.com', 'instagr.am'] },
  { label: 'Facebook', hosts: ['facebook.com', 'fb.com', 'fb.me'] },
  {
    label: 'Link-in-Bio',
    hosts: ['linktr.ee', 'bio.link', 'beacons.ai', 'linkin.bio', 'taplink.cc', 'campsite.bio'],
  },
  { label: 'WhatsApp', hosts: ['wa.me', 'api.whatsapp.com', 'chat.whatsapp.com', 'whatsapp.com'] },
  { label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
  { label: 'LinkedIn', hosts: ['linkedin.com'] },
  { label: 'X / Twitter', hosts: ['x.com', 'twitter.com'] },
  { label: 'TikTok', hosts: ['tiktok.com'] },
  { label: 'Threads', hosts: ['threads.net', 'threads.com'] },
  { label: 'Pinterest', hosts: ['pinterest.com', 'pin.it'] },
  { label: 'Snapchat', hosts: ['snapchat.com'] },
  { label: 'Telegram', hosts: ['t.me', 'telegram.me', 'telegram.org'] },
  { label: 'Justdial', hosts: ['justdial.com'] },
  { label: 'IndiaMART', hosts: ['indiamart.com'] },
  { label: 'Sulekha', hosts: ['sulekha.com'] },
  { label: 'Yelp', hosts: ['yelp.com'] },
];

export function classifyWebsiteUri(url: string | null | undefined): {
  websiteType: WebsiteType;
  socialWebsitePlatform: string | null;
  hasOfficialWebsite: boolean;
} {
  if (!url || !url.trim()) {
    return { websiteType: 'none', socialWebsitePlatform: null, hasOfficialWebsite: false };
  }
  try {
    const parsed = new URL(url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    for (const rule of SOCIAL_SITE_RULES) {
      if (rule.hosts.some((h) => host === h || host.endsWith(`.${h}`))) {
        return {
          websiteType: 'social_only',
          socialWebsitePlatform: rule.label,
          hasOfficialWebsite: false,
        };
      }
    }
    return { websiteType: 'official', socialWebsitePlatform: null, hasOfficialWebsite: true };
  } catch {
    return { websiteType: 'none', socialWebsitePlatform: null, hasOfficialWebsite: false };
  }
}

export const SEARCH_PRESETS: SearchPreset[] = [
  { id: 'dentist', label: 'Dental Clinics', query: 'dental clinic', includedType: 'dentist' },
  { id: 'doctor', label: 'Doctors & Clinics', query: 'medical clinic', includedType: 'doctor' },
  { id: 'restaurant', label: 'Restaurants', query: 'restaurant', includedType: 'restaurant' },
  { id: 'bakery', label: 'Bakeries & Cafes', query: 'bakery cafe', includedType: 'bakery' },
  { id: 'salon', label: 'Salons & Spas', query: 'beauty salon', includedType: 'beauty_salon' },
  { id: 'gym', label: 'Gyms & Fitness', query: 'gym fitness center', includedType: 'gym' },
  { id: 'real_estate', label: 'Real Estate', query: 'real estate agency', includedType: 'real_estate_agency' },
  { id: 'lawyer', label: 'Law Firms', query: 'law firm', includedType: 'lawyer' },
  { id: 'accounting', label: 'Accountants & Tax', query: 'accounting firm', includedType: 'accounting' },
  { id: 'auto_repair', label: 'Auto Repair', query: 'car repair', includedType: 'car_repair' },
  { id: 'plumber', label: 'Plumbers', query: 'plumber', includedType: 'plumber' },
  { id: 'electrician', label: 'Electricians', query: 'electrician', includedType: 'electrician' },
  { id: 'roofing', label: 'Roofing Contractors', query: 'roofing contractor', includedType: 'roofing_contractor' },
  { id: 'vet', label: 'Vet & Pet Care', query: 'veterinary care', includedType: 'veterinary_care' },
  { id: 'lodging', label: 'Hotels & Stays', query: 'hotel', includedType: 'lodging' },
  { id: 'pharmacy', label: 'Pharmacies', query: 'pharmacy', includedType: 'pharmacy' },
  { id: 'clothing', label: 'Boutiques & Apparel', query: 'clothing store', includedType: 'clothing_store' },
  { id: 'florist', label: 'Florists & Events', query: 'florist', includedType: 'florist' },
];

export const AGENCY_PITCH_SERVICES: {
  id: PitchServiceFocus;
  label: string;
  shortDesc: string;
}[] = [
  {
    id: 'auto',
    label: 'Smart Auto-Match (By Top Gap)',
    shortDesc: 'Automatically pitches website or GMB fixes based on audit gaps',
  },
  {
    id: 'website',
    label: 'Website Design & Landing Page',
    shortDesc: 'Mobile-first website + booking/lead capture page',
  },
  {
    id: 'gmb',
    label: 'Google Business Profile (GMB) & Local SEO',
    shortDesc: 'Claim, verify, optimize hours/photos & rank in Maps top 3',
  },
  {
    id: 'social',
    label: 'Social Media & Reels Management',
    shortDesc: 'Instagram, Facebook & short-form local content growth',
  },
  {
    id: 'ads',
    label: 'Meta & Google Performance Ads',
    shortDesc: 'Done-for-you local lead generation & call campaigns',
  },
  {
    id: 'reviews',
    label: 'Reviews & Reputation Management',
    shortDesc: 'Automated 5-star Google review generation & reply handling',
  },
  {
    id: 'automation',
    label: 'WhatsApp & CRM Booking Automation',
    shortDesc: 'Instant WhatsApp lead replies, reminders & appointment bots',
  },
  {
    id: 'retainer',
    label: 'Full-Stack Agency Growth Retainer',
    shortDesc: 'Website + GMB SEO + Social Media + Paid Ads bundle',
  },
];

export const PRE_SCAN_TARGET_OPTIONS: {
  id: PreScanLeadTarget;
  label: string;
  hint: string;
}[] = [
  {
    id: 'has_email',
    label: 'Has Email (Scraped)',
    hint: 'Scrape business websites & directories and return ONLY leads with a discovered email address',
  },
  {
    id: 'no_website',
    label: 'No Website',
    hint: 'Only businesses missing an official website (includes social-only links)',
  },
  {
    id: 'social_only_website',
    label: 'Social Link Only',
    hint: 'Only businesses whose Website field links to Instagram, Facebook, WhatsApp, Linktree, YouTube, etc. instead of an official site',
  },
  {
    id: 'no_gmb',
    label: 'No GMB Profile',
    hint: 'Scrape OpenStreetMap, Justdial, Sulekha, IndiaMART, Bing & web directories to find businesses NOT listed on Google Business Profile',
  },
  {
    id: 'no_bing_places',
    label: 'No Bing Places',
    hint: 'Only businesses missing from Bing Places / Bing Maps listings',
  },
  {
    id: 'no_phone',
    label: 'No Phone Number',
    hint: 'Only businesses without a public phone number',
  },
  {
    id: 'no_email',
    label: 'No Email',
    hint: 'Only businesses without a publicly discovered email address',
  },
];

export function matchesPreScanTargetCriteria(
  lead: BusinessLead,
  criteria: PreScanLeadTarget[] | undefined,
  matchMode: TargetMatchMode = 'any'
): boolean {
  if (!criteria || criteria.length === 0) return true;

  const hasPhone = Boolean(lead.nationalPhone || lead.internationalPhone);
  const hasEmail = Boolean(
    lead.socialEnrichment?.ownerEmail ||
      lead.socialEnrichment?.email ||
      (lead.socialEnrichment?.emails && lead.socialEnrichment.emails.length > 0)
  );
  const isSocialOnlyWebsite =
    lead.websiteType === 'social_only' ||
    classifyWebsiteUri(lead.websiteUri).websiteType === 'social_only';
  const hasGmb = lead.hasGmbProfile !== false;
  const hasBing = Boolean(lead.hasBingPlaces);

  const check = (criterion: PreScanLeadTarget): boolean => {
    if (criterion === 'has_email') return hasEmail;
    if (criterion === 'no_website') return !lead.hasWebsite;
    if (criterion === 'social_only_website') return isSocialOnlyWebsite;
    if (criterion === 'no_gmb') return !hasGmb;
    if (criterion === 'no_bing_places') return !hasBing;
    if (criterion === 'no_phone') return !hasPhone;
    if (criterion === 'no_email') return !hasEmail;
    return true;
  };

  return matchMode === 'all' ? criteria.every(check) : criteria.some(check);
}

export const DEFAULT_SEARCH_FILTERS: SearchFiltersState = {
  radiusMeters: 10000,
  minRating: null,
  openNow: false,
  strictCategory: false,
  rankPreference: 'RELEVANCE',
  priceLevels: [],
  includeServiceArea: false,
  appendResults: false,
  includeMultiSearchEngines: true,
  targetCriteria: [],
  targetMatchMode: 'any',
  socialProfileSources: [],
  onlySocialProfiles: false,
};

export const DEFAULT_AUDIT_FILTERS: AuditFiltersState = {
  recipes: [],
  recipeMatchMode: 'any',
  onlyHotProspects: false,
  textFilter: '',
  website: 'all',
  phone: 'all',
  email: 'all',
  listingPresence: 'all',
  hours: 'all',
  reviews: 'all',
  ratingRange: 'all',
  pipeline: 'all',
  tagFilter: 'all',
};

export const DEFAULT_AGENCY_PROFILE: AgencyProfile = {
  agencyName: 'Vine B Digital',
  senderName: 'Vineet',
  offerSummary: 'high-converting websites, Google Business Profile SEO & social media growth',
  portfolioUrl: '',
  emailProvider: 'mailto',
  resendApiKey: '',
  resendFromEmail: '',
  resendReplyTo: '',
  brevoApiKey: '',
  mailjetApiKey: '',
  mailjetApiSecret: '',
  mailtrapApiToken: '',
  smtp2goApiKey: '',
  emailWebhookUrl: '',
  emailWebhookToken: '',
  whatsappProvider: 'wa_link',
  whatsappPhoneNumberId: '',
  whatsappAccessToken: '',
  whatsappWebhookUrl: '',
  whatsappWebhookToken: '',
};

export function getEmailProviderLabel(provider: EmailProviderType): string {
  switch (provider) {
    case 'resend':
      return 'Resend API';
    case 'brevo':
      return 'Brevo API';
    case 'mailjet':
      return 'Mailjet API';
    case 'mailtrap':
      return 'Mailtrap API';
    case 'smtp2go':
      return 'SMTP2GO API';
    case 'custom_webhook':
      return 'Email Webhook';
    default:
      return 'Mail App';
  }
}

export function getEmailProviderShortLabel(provider: EmailProviderType): string {
  switch (provider) {
    case 'resend':
      return 'Resend';
    case 'brevo':
      return 'Brevo';
    case 'mailjet':
      return 'Mailjet';
    case 'mailtrap':
      return 'Mailtrap';
    case 'smtp2go':
      return 'SMTP2GO';
    case 'custom_webhook':
      return 'Webhook';
    default:
      return 'Mail App';
  }
}

export function auditPlaceToLead(place: any): BusinessLead | null {
  if (!place || !place.id) {
    return null;
  }

  let lat: number | null = null;
  let lng: number | null = null;
  if (place.location) {
    if (typeof place.location.lat === 'function') {
      lat = place.location.lat();
      lng = place.location.lng();
    } else if (typeof place.location.latitude === 'number') {
      lat = place.location.latitude;
      lng = place.location.longitude;
    } else if (typeof place.location.lat === 'number') {
      lat = place.location.lat;
      lng = place.location.lng;
    }
  }

  const isServiceAreaOnly = lat === null || lng === null;
  const websiteUri = place.websiteURI || place.websiteUri || null;
  const nationalPhone = place.nationalPhoneNumber || null;
  const internationalPhone = place.internationalPhoneNumber || null;
  const rating = typeof place.rating === 'number' ? place.rating : null;
  const userRatingCount =
    typeof place.userRatingCount === 'number' ? place.userRatingCount : 0;
  const weekdayDescriptions = place.regularOpeningHours?.weekdayDescriptions ?? [];
  const hasOpeningHours = Boolean(
    place.regularOpeningHours &&
      ((place.regularOpeningHours.periods && place.regularOpeningHours.periods.length > 0) ||
        weekdayDescriptions.length > 0)
  );
  const photos = Array.isArray(place.photos) ? place.photos : [];
  const photosCount = photos.length;
  const photosVerified = Boolean(place.photosVerified || photosCount > 0);

  let previewPhotoUri: string | null = null;
  const photoUris: string[] = [];
  let previewPhotoAttributions: { displayName: string; uri: string | null }[] = [];
  if (photos.length > 0) {
    for (const p of photos.slice(0, 5)) {
      try {
        if (typeof p.getURI === 'function') {
          const uri = p.getURI({ maxWidth: 640, maxHeight: 420 });
          if (uri) photoUris.push(uri);
        } else if (p.name) {
          const uri = `/api/places/photo?name=${encodeURIComponent(p.name)}&maxWidthPx=640`;
          photoUris.push(uri);
        }
      } catch {
        // Ignore individual photo URI failure
      }
    }
    previewPhotoUri = photoUris[0] ?? null;
    const authorAttributions = photos[0]?.authorAttributions ?? [];
    previewPhotoAttributions = authorAttributions.map((attr: any) => ({
      displayName: attr.displayName || 'Google Maps Contributor',
      uri: attr.uri || null,
    }));
  }

  const gaps: DigitalGap[] = [];
  const gmbMissingChecks: string[] = [];
  const siteClass = classifyWebsiteUri(websiteUri);
  const hasPhone = Boolean(nationalPhone || internationalPhone);
  let gbpMissingWeight = 0;

  if (!websiteUri) {
    gaps.push({
      code: 'no_website',
      label: 'No Website',
      severity: 'high',
      pitchAngle: 'Missing an official website link on Google Maps, losing high-intent searchers.',
    });
  } else if (siteClass.websiteType === 'social_only') {
    gaps.push({
      code: 'no_website',
      label: `Only ${siteClass.socialWebsitePlatform} Link`,
      severity: 'high',
      pitchAngle: `Google Maps links to a ${siteClass.socialWebsitePlatform} page instead of an official website — losing search trust and direct bookings.`,
    });
  }

  if (!hasPhone) {
    gaps.push({
      code: 'no_phone',
      label: 'No Phone',
      severity: 'high',
      pitchAngle: 'No public phone number listed for instant customer inquiries or bookings.',
    });
    gmbMissingChecks.push('Phone contact missing on GBP');
    gbpMissingWeight += 2;
  }

  if (!hasOpeningHours) {
    gaps.push({
      code: 'no_hours',
      label: 'No Hours',
      severity: 'medium',
      pitchAngle: 'Opening hours are missing, causing potential walk-in drop-off.',
    });
    gmbMissingChecks.push('Business hours not configured');
    gbpMissingWeight += 1;
  }

  if (userRatingCount < 15) {
    gaps.push({
      code: 'low_reviews',
      label: `${userRatingCount} Reviews`,
      severity: 'medium',
      pitchAngle: `Only ${userRatingCount} Google reviews compared to top local competitors.`,
    });
    if (userRatingCount < 5) {
      gmbMissingChecks.push('Very low GBP review signals (<5)');
      gbpMissingWeight += 1;
    }
  }

  if (rating !== null && rating < 4.0) {
    gaps.push({
      code: 'low_rating',
      label: `${rating.toFixed(1)} Rating`,
      severity: 'medium',
      pitchAngle: `Average rating (${rating.toFixed(1)}) is below the 4.0 trust threshold.`,
    });
    if (rating < 3.8) {
      gmbMissingChecks.push('Low average rating (<3.8★)');
      gbpMissingWeight += 1;
    }
  }

  if (
    (photosCount > 0 && photosCount < 3) ||
    (photosCount === 0 && photosVerified)
  ) {
    gaps.push({
      code: 'few_photos',
      label: photosCount === 0 ? 'No Photos' : `${photosCount} Photo${photosCount === 1 ? '' : 's'}`,
      severity: 'low',
      pitchAngle: 'Minimal storefront/service photos on their Google Business Profile.',
    });
    if (photosCount === 0 && photosVerified) {
      gmbMissingChecks.push('Zero listing photos uploaded');
      gbpMissingWeight += 2;
    }
  }

  const hasWebsite = siteClass.hasOfficialWebsite;
  if (!hasWebsite && gbpMissingWeight > 0) {
    gmbMissingChecks.push(
      siteClass.websiteType === 'social_only'
        ? `Only ${siteClass.socialWebsitePlatform} link on GBP (no official site)`
        : 'Website not linked to GBP'
    );
    gbpMissingWeight += 1;
  }

  const opportunityTier = !hasWebsite
    ? 'prime_web'
    : gaps.length > 0
      ? 'profile_gap'
      : 'complete';

  const opportunityLabel =
    siteClass.websiteType === 'social_only'
      ? `Only ${siteClass.socialWebsitePlatform}`
      : !hasWebsite
        ? 'No Website'
        : gaps.length > 0
          ? `${gaps.length} Profile Gap${gaps.length > 1 ? 's' : ''}`
          : 'Complete Profile';

  let gmbStatus: GmbStatus = 'optimized_gbp';
  let gmbStatusLabel = 'Optimized GMB';
  if (
    (!hasWebsite && !hasPhone) ||
    (!hasPhone && !hasOpeningHours) ||
    gbpMissingWeight >= 3
  ) {
    gmbStatus = 'unclaimed_risk';
    gmbStatusLabel = 'Unclaimed / Weak GMB';
  } else if (gbpMissingWeight >= 2) {
    gmbStatus = 'incomplete_gbp';
    gmbStatusLabel = 'Incomplete GMB';
  }

  const placeAttributions = (place.attributions ?? [])
    .map((a: { provider?: string }) => a.provider || '')
    .filter(Boolean);

  return {
    id: place.id,
    name:
      typeof place.displayName === 'string'
        ? place.displayName
        : place.displayName?.text || place.name || 'Unnamed Business',
    category:
      (typeof place.primaryTypeDisplayName === 'string'
        ? place.primaryTypeDisplayName
        : place.primaryTypeDisplayName?.text) ||
      formatPrimaryType(place.primaryType) ||
      'Local Business',
    formattedAddress:
      place.formattedAddress ||
      (isServiceAreaOnly ? 'Service-area business (no storefront)' : 'Address unavailable'),
    shortAddress:
      place.shortFormattedAddress ||
      place.formattedAddress ||
      (isServiceAreaOnly ? 'Service-area only' : 'Address unavailable'),
    lat,
    lng,
    isServiceAreaOnly,
    businessStatus: place.businessStatus || null,
    websiteUri,
    websiteType: siteClass.websiteType,
    socialWebsitePlatform: siteClass.socialWebsitePlatform,
    nationalPhone,
    internationalPhone,
    rating,
    userRatingCount,
    hasOpeningHours,
    weekdayDescriptions,
    photosCount,
    photosVerified,
    previewPhotoUri,
    photoUris,
    previewPhotoAttributions,
    googleMapsUri: place.googleMapsURI || place.googleMapsUri || null,
    placeAttributions,
    gaps,
    hasWebsite,
    opportunityTier,
    opportunityLabel,
    gmbStatus,
    gmbStatusLabel,
    gmbMissingChecks,
    hasGmbProfile: true,
    hasBingPlaces: false,
    discoverySource: 'Google Maps',
    bingMapsUri: `https://www.bing.com/maps?q=${encodeURIComponent(
      `${place.displayName || ''} ${place.shortFormattedAddress || place.formattedAddress || ''}`.trim()
    )}`,
    socialEnrichment: (() => {
      const scrapedEmails = Array.isArray(place.scrapedEmails)
        ? place.scrapedEmails.filter(
            (e: unknown): e is string => typeof e === 'string' && e.includes('@')
          )
        : [];
      const scrapedSocials = place.scrapedSocials || {};
      const hasScrapedEmail = scrapedEmails.length > 0;
      return {
        status: hasScrapedEmail ? ('done' as const) : ('idle' as const),
        websiteReachable: hasScrapedEmail
          ? Boolean(place.scrapedWebsiteReachable ?? true)
          : undefined,
        ownerName:
          typeof place.scrapedOwnerName === 'string'
            ? place.scrapedOwnerName
            : null,
        ownerRole:
          typeof place.scrapedOwnerRole === 'string'
            ? place.scrapedOwnerRole
            : null,
        ownerEmail: scrapedEmails[0] || null,
        discoveredWebsite: null,
        email: scrapedEmails[0] || null,
        emails: scrapedEmails,
        socials: {
          instagram:
            scrapedSocials.instagram ||
            (siteClass.socialWebsitePlatform === 'Instagram' ? websiteUri : null),
          facebook:
            scrapedSocials.facebook ||
            (siteClass.socialWebsitePlatform === 'Facebook' ? websiteUri : null),
          linkedin:
            scrapedSocials.linkedin ||
            (siteClass.socialWebsitePlatform === 'LinkedIn' ? websiteUri : null),
          youtube:
            scrapedSocials.youtube ||
            (siteClass.socialWebsitePlatform === 'YouTube' ? websiteUri : null),
          x:
            scrapedSocials.x ||
            (siteClass.socialWebsitePlatform === 'X / Twitter' ? websiteUri : null),
        },
        searchSources: [],
      };
    })(),
    discoveredAt: new Date().toISOString(),
  };
}

/**
 * Re-synchronizes a lead's photo audit badges, GMB status, and opportunity labels
 * whenever live Place Details photo hydration finishes so stale "No Photos" flags
 * are immediately cleared when real GBP photos exist.
 */
export function recomputeLeadPhotosAudit(
  lead: BusinessLead,
  verifiedPhotosCount: number,
  photoUris: string[],
  attributions: PhotoAttributionItem[]
): BusinessLead {
  const nextCount = Math.max(lead.photosCount, verifiedPhotosCount);
  const nextGaps = lead.gaps.filter((g) => g.code !== 'few_photos');
  const nextMissingChecks = lead.gmbMissingChecks.filter(
    (c) => c !== 'Zero listing photos uploaded'
  );

  if (nextCount < 3) {
    nextGaps.push({
      code: 'few_photos',
      label:
        nextCount === 0
          ? 'No Photos'
          : `${nextCount} Photo${nextCount === 1 ? '' : 's'}`,
      severity: 'low',
      pitchAngle:
        'Minimal storefront/service photos on their Google Business Profile.',
    });
    if (nextCount === 0) {
      nextMissingChecks.push('Zero listing photos uploaded');
    }
  }

  const hasPhone = Boolean(lead.nationalPhone || lead.internationalPhone);
  let gbpMissingWeight = 0;
  if (!hasPhone) gbpMissingWeight += 2;
  if (!lead.hasOpeningHours) gbpMissingWeight += 1;
  if (lead.userRatingCount < 5) gbpMissingWeight += 1;
  if (lead.rating !== null && lead.rating < 3.8) gbpMissingWeight += 1;
  if (nextCount === 0) gbpMissingWeight += 2;
  if (!lead.hasWebsite && gbpMissingWeight > 0) gbpMissingWeight += 1;

  let gmbStatus: GmbStatus = 'optimized_gbp';
  let gmbStatusLabel = 'Optimized GMB';
  if (lead.hasGmbProfile === false) {
    gmbStatus = 'unclaimed_risk';
    gmbStatusLabel = 'No GMB Profile';
  } else if (
    (!lead.hasWebsite && !hasPhone) ||
    (!hasPhone && !lead.hasOpeningHours) ||
    gbpMissingWeight >= 3
  ) {
    gmbStatus = 'unclaimed_risk';
    gmbStatusLabel = 'Unclaimed / Weak GMB';
  } else if (gbpMissingWeight >= 2) {
    gmbStatus = 'incomplete_gbp';
    gmbStatusLabel = 'Incomplete GMB';
  }

  const opportunityTier: BusinessLead['opportunityTier'] = !lead.hasWebsite
    ? 'prime_web'
    : nextGaps.length > 0
      ? 'profile_gap'
      : 'complete';

  const opportunityLabel =
    lead.websiteType === 'social_only'
      ? `Only ${lead.socialWebsitePlatform || 'Social'}`
      : !lead.hasWebsite
        ? 'No Website'
        : nextGaps.length > 0
          ? `${nextGaps.length} Profile Gap${nextGaps.length > 1 ? '' : 's'}`
          : 'Complete Profile';

  return {
    ...lead,
    photosCount: nextCount,
    photosVerified: true,
    previewPhotoUri: photoUris[0] ?? lead.previewPhotoUri,
    photoUris: photoUris.length > 0 ? photoUris : lead.photoUris,
    previewPhotoAttributions:
      attributions.length > 0 ? attributions : lead.previewPhotoAttributions,
    gaps: nextGaps,
    gmbMissingChecks: nextMissingChecks,
    gmbStatus,
    gmbStatusLabel,
    opportunityTier,
    opportunityLabel,
  };
}

function createEmptySocialEnrichment(
  status: 'idle' | 'done' = 'done',
  rateLimited = false
): SocialEnrichmentState {
  return {
    status,
    rateLimited: rateLimited || undefined,
    websiteReachable: false,
    ownerName: null,
    ownerRole: null,
    ownerEmail: null,
    discoveredWebsite: null,
    discoveredPhotoUri: null,
    linkedinCompanyUrl: null,
    linkedinProfiles: [],
    email: null,
    emails: [],
    socials: {
      instagram: null,
      facebook: null,
      linkedin: null,
      youtube: null,
      x: null,
    },
    searchSources: [],
  };
}

export async function enrichLeadWebsiteSocials(params: {
  uid?: string | null;
  websiteUri?: string | null;
  businessName?: string;
  category?: string;
  address?: string;
  priority?: QueuePriority;
  dedupeKey?: string;
  batchTag?: string;
}): Promise<SocialEnrichmentState> {
  const {
    priority = 'normal',
    dedupeKey,
    batchTag,
    ...apiPayload
  } = params;

  const computedDedupeKey =
    dedupeKey ||
    [
      (apiPayload.websiteUri || '').trim().toLowerCase(),
      (apiPayload.businessName || '').trim().toLowerCase(),
      (apiPayload.address || '').trim().toLowerCase(),
    ]
      .filter(Boolean)
      .join('|') ||
    undefined;

  try {
    return await socialEnrichmentQueue.enqueue(
      async () => {
        const res = await authorizedFetch('/api/enrich/social', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            ...apiPayload,
            tzOffsetMinutes: new Date().getTimezoneOffset(),
          }),
        });

        if (res.status === 429) {
          const errBody = (await res.json().catch(() => null)) as {
            retryAfterSeconds?: unknown;
            error?: string;
          } | null;
          const retryAfter = parseRetryAfterSeconds(res, errBody, 15);
          throw new RateLimitError(retryAfter, errBody?.error, 429);
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          websiteReachable?: boolean;
          ownerName?: string | null;
          ownerRole?: string | null;
          ownerEmail?: string | null;
          discoveredWebsite?: string | null;
          discoveredPhotoUri?: string | null;
          linkedinCompanyUrl?: string | null;
          linkedinProfiles?: SocialEnrichmentState['linkedinProfiles'];
          email?: string | null;
          emails?: string[];
          socials?: {
            instagram?: string | null;
            facebook?: string | null;
            linkedin?: string | null;
            youtube?: string | null;
            x?: string | null;
          };
          searchSources?: SearchSourceLink[];
        };

        return {
          status: 'done',
          websiteReachable: Boolean(data.websiteReachable),
          ownerName: data.ownerName ?? null,
          ownerRole: data.ownerRole ?? null,
          ownerEmail: data.ownerEmail ?? null,
          discoveredWebsite: data.discoveredWebsite ?? null,
          discoveredPhotoUri: data.discoveredPhotoUri ?? null,
          linkedinCompanyUrl: data.linkedinCompanyUrl ?? null,
          linkedinProfiles: Array.isArray(data.linkedinProfiles)
            ? data.linkedinProfiles
            : [],
          email: data.ownerEmail ?? data.email ?? null,
          emails: data.emails ?? [],
          socials: {
            instagram: data.socials?.instagram ?? null,
            facebook: data.socials?.facebook ?? null,
            linkedin: data.socials?.linkedin ?? null,
            youtube: data.socials?.youtube ?? null,
            x: data.socials?.x ?? null,
          },
          searchSources: data.searchSources ?? [],
        };
      },
      {
        priority,
        dedupeKey: computedDedupeKey,
        label: apiPayload.businessName || apiPayload.websiteUri || 'Business lead',
        tag: batchTag,
      }
    );
  } catch (err) {
    if (isQueueCancelledError(err)) {
      return createEmptySocialEnrichment('idle', false);
    }
    if (isRateLimitError(err)) {
      return createEmptySocialEnrichment('idle', true);
    }
    return createEmptySocialEnrichment('done', false);
  }
}

export async function searchMultiEngineBusinesses(params: {
  uid?: string;
  searchToken?: string;
  query: string;
  locationLabel?: string;
  lat?: number | null;
  lng?: number | null;
  radiusMeters?: number;
  maxResultCount?: number;
  targetCriteria?: PreScanLeadTarget[];
  targetMatchMode?: TargetMatchMode;
  socialProfileSources?: SocialProfilePlatform[];
  onlySocialProfiles?: boolean;
}): Promise<{ leads: BusinessLead[]; bingMatchedNames: string[] }> {
  try {
    const res = await authorizedFetch('/api/search/multi-engine', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });
    if (!res.ok) return { leads: [], bingMatchedNames: [] };
    const data = (await res.json()) as {
      ok?: boolean;
      bingMatchedNames?: string[];
      leads?: {
        id: string;
        name: string;
        category: string;
        formattedAddress: string;
        shortAddress: string;
        lat: number | null;
        lng: number | null;
        phone: string | null;
        websiteUri: string | null;
        rating: number | null;
        userRatingCount: number;
        ownerName: string | null;
        ownerRole?: string | null;
        ownerEmail: string | null;
        emails: string[];
        sourceEngine: string;
        hasBingPlaces?: boolean;
        socialProfilePlatform?: SocialProfilePlatform | null;
        socialProfileUrl?: string | null;
        socialHandle?: string | null;
        bingMapsUri: string | null;
        sourceUrl: string | null;
      }[];
    };
    if (!data.ok || !Array.isArray(data.leads)) {
      return { leads: [], bingMatchedNames: [] };
    }

    const mapped: BusinessLead[] = data.leads.map((item): BusinessLead => {
      const siteClass = classifyWebsiteUri(item.websiteUri);
      const hasWebsite = siteClass.hasOfficialWebsite;
      const hasPhone = Boolean(item.phone);
      const gaps: DigitalGap[] = [];
      const gmbMissingChecks: string[] = [
        'Not found in Google Maps scan (prime GMB creation & verification pitch)',
      ];

      if (!item.websiteUri) {
        gaps.push({
          code: 'no_website',
          label: 'No Website',
          severity: 'high',
          pitchAngle:
            'No official website found across OpenStreetMap, Bing, Google Web, or local directories.',
        });
      } else if (siteClass.websiteType === 'social_only') {
        gaps.push({
          code: 'no_website',
          label: `Only ${siteClass.socialWebsitePlatform} Link`,
          severity: 'high',
          pitchAngle: `Directory links to a ${siteClass.socialWebsitePlatform} page instead of an official website.`,
        });
      }
      if (!hasPhone) {
        gaps.push({
          code: 'no_phone',
          label: 'No Phone',
          severity: 'high',
          pitchAngle: 'No phone number listed across web directories.',
        });
      }
      if (item.userRatingCount < 15) {
        gaps.push({
          code: 'low_reviews',
          label: `${item.userRatingCount} Reviews`,
          severity: 'medium',
          pitchAngle: 'Low review volume on public search profiles.',
        });
      }

      const gmbStatus: GmbStatus = 'unclaimed_risk';
      const gmbStatusLabel = 'No GMB Profile';

      if (!hasWebsite && !hasPhone) {
        gmbMissingChecks.push('Missing both official website and public phone number');
      } else if (!hasWebsite) {
        gmbMissingChecks.push('Official website missing across web directories');
      } else if (!hasPhone) {
        gmbMissingChecks.push('Phone number missing across web directories');
      }

      const opportunityTier: BusinessLead['opportunityTier'] = !hasWebsite
        ? 'prime_web'
        : gaps.length > 0
          ? 'profile_gap'
          : 'complete';

      const opportunityLabel =
        siteClass.websiteType === 'social_only'
          ? `Only ${siteClass.socialWebsitePlatform}`
          : !hasWebsite
            ? 'No Website'
            : `${gaps.length} Profile Gap${gaps.length === 1 ? '' : 's'}`;

      return {
        id: item.id,
        name: item.name,
        category: item.category || 'Local Business',
        formattedAddress: item.formattedAddress,
        shortAddress: item.shortAddress,
        lat: item.lat,
        lng: item.lng,
        isServiceAreaOnly: item.lat === null || item.lng === null,
        businessStatus: 'OPERATIONAL',
        websiteUri: item.websiteUri,
        websiteType: siteClass.websiteType,
        socialWebsitePlatform: siteClass.socialWebsitePlatform,
        nationalPhone: item.phone,
        internationalPhone: item.phone,
        rating: item.rating,
        userRatingCount: item.userRatingCount || 0,
        hasOpeningHours: false,
        weekdayDescriptions: [],
        photosCount: 0,
        previewPhotoUri: null,
        previewPhotoAttributions: [],
        googleMapsUri: null,
        placeAttributions: [item.sourceEngine],
        gaps,
        hasWebsite,
        opportunityTier,
        opportunityLabel,
        gmbStatus,
        gmbStatusLabel,
        gmbMissingChecks,
        hasGmbProfile: false,
        hasBingPlaces: Boolean(item.hasBingPlaces),
        discoverySource: item.sourceEngine,
        socialProfilePlatform: item.socialProfilePlatform ?? null,
        socialProfileUrl: item.socialProfileUrl ?? null,
        socialHandle: item.socialHandle ?? null,
        bingMapsUri: item.bingMapsUri,
        socialEnrichment: (() => {
          const igUrl =
            item.socialProfilePlatform === 'instagram'
              ? item.socialProfileUrl ?? item.websiteUri
              : siteClass.socialWebsitePlatform === 'Instagram'
                ? item.websiteUri
                : null;
          const fbUrl =
            item.socialProfilePlatform === 'facebook'
              ? item.socialProfileUrl ?? item.websiteUri
              : siteClass.socialWebsitePlatform === 'Facebook'
                ? item.websiteUri
                : null;
          const liUrl =
            item.socialProfilePlatform === 'linkedin'
              ? item.socialProfileUrl ?? item.websiteUri
              : siteClass.socialWebsitePlatform === 'LinkedIn'
                ? item.websiteUri
                : null;
          const hasProfileOrContact = Boolean(
            item.ownerName ||
              item.ownerEmail ||
              item.emails.length > 0 ||
              item.socialProfilePlatform
          );
          return {
            status: hasProfileOrContact ? ('done' as const) : ('idle' as const),
            websiteReachable: hasWebsite,
            ownerName: item.ownerName,
            ownerRole:
              item.ownerRole || (item.ownerName ? 'Owner / Founder' : null),
            ownerEmail: item.ownerEmail,
            discoveredWebsite: hasWebsite ? item.websiteUri : null,
            email: item.ownerEmail || item.emails[0] || null,
            emails: item.emails,
            socials: {
              instagram: igUrl,
              facebook: fbUrl,
              linkedin: liUrl,
              youtube:
                siteClass.socialWebsitePlatform === 'YouTube'
                  ? item.websiteUri
                  : null,
              x:
                siteClass.socialWebsitePlatform === 'X / Twitter'
                  ? item.websiteUri
                  : null,
            },
            searchSources: item.sourceUrl
              ? [
                  {
                    title: `${item.name} (${item.sourceEngine})`,
                    url: item.sourceUrl,
                    engine: item.sourceEngine,
                  },
                ]
              : [],
          };
        })(),
        discoveredAt: new Date().toISOString(),
      };
    });

    return {
      leads: mapped,
      bingMatchedNames: Array.isArray(data.bingMatchedNames)
        ? data.bingMatchedNames
        : [],
    };
  } catch {
    return { leads: [], bingMatchedNames: [] };
  }
}

export function mergeMultiEngineLeads(
  googleLeads: BusinessLead[],
  multiLeads: BusinessLead[],
  options?: { knownGmbNames?: string[]; bingMatchedNames?: string[] }
): BusinessLead[] {
  const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const normPhone = (s: string | null) =>
    (s || '').replace(/[^\d]/g, '').slice(-10);

  const knownGmbSet = new Set(
    (options?.knownGmbNames ?? []).map(normName).filter((n) => n.length >= 3)
  );
  const bingNameSet = new Set(
    (options?.bingMatchedNames ?? []).map(normName).filter((n) => n.length >= 3)
  );

  const matchesSet = (nameNorm: string, set: Set<string>): boolean => {
    if (!nameNorm || set.size === 0) return false;
    if (set.has(nameNorm)) return true;
    for (const candidate of set) {
      if (
        candidate.length >= 5 &&
        nameNorm.length >= 5 &&
        (candidate.includes(nameNorm) || nameNorm.includes(candidate))
      ) {
        return true;
      }
    }
    return false;
  };

  const merged = googleLeads.map((gl) => {
    const gNorm = normName(gl.name);
    if (gNorm.length >= 3) knownGmbSet.add(gNorm);
    return {
      ...gl,
      hasGmbProfile: true,
      hasBingPlaces: Boolean(gl.hasBingPlaces || matchesSet(gNorm, bingNameSet)),
    };
  });

  for (const ml of multiLeads) {
    const mlName = normName(ml.name);
    const mlPhone = normPhone(ml.nationalPhone || ml.internationalPhone);
    const matchIdx = merged.findIndex((g) => {
      if (normName(g.name) === mlName) return true;
      const gPhone = normPhone(g.nationalPhone || g.internationalPhone);
      return Boolean(mlPhone && mlPhone.length >= 7 && gPhone === mlPhone);
    });

    const isBingListed = Boolean(ml.hasBingPlaces || matchesSet(mlName, bingNameSet));

    if (matchIdx >= 0) {
      const target = merged[matchIdx];
      const existingEnrich = target.socialEnrichment;
      const incomingEnrich = ml.socialEnrichment;
      const combinedEmails = Array.from(
        new Set([
          ...(existingEnrich?.emails ?? []),
          ...(incomingEnrich?.emails ?? []),
        ])
      );
      merged[matchIdx] = {
        ...target,
        hasGmbProfile: true,
        hasBingPlaces: Boolean(target.hasBingPlaces || isBingListed),
        socialProfilePlatform:
          target.socialProfilePlatform ?? ml.socialProfilePlatform ?? null,
        socialProfileUrl:
          target.socialProfileUrl ?? ml.socialProfileUrl ?? null,
        socialHandle: target.socialHandle ?? ml.socialHandle ?? null,
        discoverySource: ml.socialProfilePlatform
          ? `Google Maps + ${ml.discoverySource || 'Social'}`
          : isBingListed
            ? 'Google Maps + Bing Places'
            : 'Google Maps + Web/OSM',
        bingMapsUri: target.bingMapsUri || ml.bingMapsUri,
        socialEnrichment: {
          status:
            existingEnrich?.status === 'done' || incomingEnrich?.status === 'done'
              ? 'done'
              : 'idle',
          websiteReachable:
            existingEnrich?.websiteReachable ?? incomingEnrich?.websiteReachable,
          ownerName: existingEnrich?.ownerName || incomingEnrich?.ownerName || null,
          ownerRole: existingEnrich?.ownerRole || incomingEnrich?.ownerRole || null,
          ownerEmail:
            existingEnrich?.ownerEmail || incomingEnrich?.ownerEmail || null,
          discoveredWebsite:
            existingEnrich?.discoveredWebsite ||
            incomingEnrich?.discoveredWebsite ||
            null,
          email:
            existingEnrich?.email ||
            incomingEnrich?.email ||
            combinedEmails[0] ||
            null,
          emails: combinedEmails,
          socials: {
            instagram:
              existingEnrich?.socials?.instagram ||
              incomingEnrich?.socials?.instagram ||
              null,
            facebook:
              existingEnrich?.socials?.facebook ||
              incomingEnrich?.socials?.facebook ||
              null,
            linkedin:
              existingEnrich?.socials?.linkedin ||
              incomingEnrich?.socials?.linkedin ||
              null,
            youtube:
              existingEnrich?.socials?.youtube ||
              incomingEnrich?.socials?.youtube ||
              null,
            x:
              existingEnrich?.socials?.x ||
              incomingEnrich?.socials?.x ||
              null,
          },
          searchSources: [
            ...(existingEnrich?.searchSources ?? []),
            ...(incomingEnrich?.searchSources ?? []),
          ],
        },
      };
    } else {
      const matchedKnownGmb = matchesSet(mlName, knownGmbSet);
      merged.push({
        ...ml,
        hasGmbProfile: matchedKnownGmb,
        hasBingPlaces: isBingListed,
        gmbStatusLabel: matchedKnownGmb ? 'GMB Matched (Web)' : ml.gmbStatusLabel,
      });
    }
  }

  return merged;
}

export function calculateLeadScore(lead: {
  hasWebsite: boolean;
  nationalPhone: string | null;
  internationalPhone: string | null;
  hasOpeningHours: boolean;
  photosCount: number;
  photosVerified?: boolean;
  rating: number | null;
  userRatingCount: number;
}): {
  score: number;
  tier: 'hot' | 'warm' | 'low';
  tierLabel: string;
  breakdown: { label: string; points: number }[];
} {
  const breakdown: { label: string; points: number }[] = [];

  if (!lead.hasWebsite) {
    breakdown.push({ label: 'Missing Website', points: 45 });
  }

  if (!lead.nationalPhone && !lead.internationalPhone) {
    breakdown.push({ label: 'Missing Phone Contact', points: 15 });
  }

  if (!lead.hasOpeningHours) {
    breakdown.push({ label: 'Missing Opening Hours', points: 10 });
  }

  if (
    (lead.photosCount > 0 && lead.photosCount < 3) ||
    (lead.photosCount === 0 && lead.photosVerified === true)
  ) {
    breakdown.push({ label: 'Minimal Profile Photos (<3)', points: 5 });
  }

  if (lead.rating !== null && lead.rating < 4.0) {
    breakdown.push({ label: `Low Rating (${lead.rating.toFixed(1)}★)`, points: 15 });
  } else if (!lead.hasWebsite && lead.rating !== null && lead.rating >= 4.0) {
    breakdown.push({
      label: `Strong Reputation w/ No Site (${lead.rating.toFixed(1)}★)`,
      points: 10,
    });
  }

  if (lead.userRatingCount < 15) {
    breakdown.push({
      label: `Low Review Volume (${lead.userRatingCount})`,
      points: 10,
    });
  }

  const rawScore = breakdown.reduce((sum, item) => sum + item.points, 0);
  const score = Math.min(100, rawScore);

  const tier: 'hot' | 'warm' | 'low' =
    score >= 65 ? 'hot' : score >= 35 ? 'warm' : 'low';
  const tierLabel =
    tier === 'hot'
      ? 'Hot Prospect'
      : tier === 'warm'
        ? 'Warm Lead'
        : 'Low Priority';

  return { score, tier, tierLabel, breakdown };
}

export function applyAuditFilters(
  leads: BusinessLead[],
  filters: AuditFiltersState,
  notesMap: Record<string, LeadNotesState>
): BusinessLead[] {
  const needle = filters.textFilter.trim().toLowerCase();

  return leads.filter((lead) => {
    const hasPhone = Boolean(lead.nationalPhone || lead.internationalPhone);
    const tracker = notesMap[lead.id];
    const hasEmail = Boolean(
      lead.socialEnrichment?.ownerEmail ||
        lead.socialEnrichment?.email ||
        (lead.socialEnrichment?.emails && lead.socialEnrichment.emails.length > 0) ||
        tracker?.customEmail ||
        tracker?.ownerEmail
    );
    const status = tracker?.status ?? 'new';

    const isSocialOnlyWebsite =
      lead.websiteType === 'social_only' ||
      classifyWebsiteUri(lead.websiteUri).websiteType === 'social_only';
    const hasGmb = lead.hasGmbProfile !== false;
    const hasBing = Boolean(lead.hasBingPlaces);

    // Multi-select smart recipe filters
    if (filters.recipes.length > 0) {
      const matchesRecipe = (recipeId: Exclude<SmartRecipeId, 'all'>): boolean => {
        if (recipeId === 'has_email') return hasEmail;
        if (recipeId === 'no_website') return !lead.hasWebsite;
        if (recipeId === 'social_only_website') return isSocialOnlyWebsite;
        if (recipeId === 'instagram_profile') {
          return (
            lead.socialProfilePlatform === 'instagram' ||
            Boolean(lead.socialEnrichment?.socials?.instagram) ||
            lead.socialWebsitePlatform === 'Instagram'
          );
        }
        if (recipeId === 'facebook_profile') {
          return (
            lead.socialProfilePlatform === 'facebook' ||
            Boolean(lead.socialEnrichment?.socials?.facebook) ||
            lead.socialWebsitePlatform === 'Facebook'
          );
        }
        if (recipeId === 'linkedin_profile') {
          return (
            lead.socialProfilePlatform === 'linkedin' ||
            Boolean(lead.socialEnrichment?.socials?.linkedin) ||
            lead.socialWebsitePlatform === 'LinkedIn'
          );
        }
        if (recipeId === 'no_gmb') return !hasGmb;
        if (recipeId === 'no_bing_places') return !hasBing;
        if (recipeId === 'gmb_weak') return lead.gmbStatus !== 'optimized_gbp';
        if (recipeId === 'hot_web_leads') return !lead.hasWebsite && hasPhone;
        if (recipeId === 'established_no_site') {
          return !lead.hasWebsite && lead.userRatingCount >= 15;
        }
        if (recipeId === 'has_gaps') return lead.gaps.length > 0;
        if (recipeId === 'reputation_fix') {
          return (
            (lead.rating !== null && lead.rating < 4.0) ||
            lead.userRatingCount < 15
          );
        }
        return true;
      };
      const passedRecipes =
        filters.recipeMatchMode === 'all'
          ? filters.recipes.every(matchesRecipe)
          : filters.recipes.some(matchesRecipe);
      if (!passedRecipes) return false;
    }

    if (filters.onlyHotProspects && calculateLeadScore(lead).score <= 80) {
      return false;
    }

    // Precision filters
    if (filters.website === 'no_website' && lead.hasWebsite) return false;
    if (filters.website === 'social_only' && !isSocialOnlyWebsite) return false;
    if (filters.website === 'has_website' && !lead.hasWebsite) return false;

    if (filters.phone === 'has_phone' && !hasPhone) return false;
    if (filters.phone === 'no_phone' && hasPhone) return false;

    if (filters.email === 'has_email' && !hasEmail) return false;
    if (filters.email === 'no_email' && hasEmail) return false;

    if (filters.listingPresence === 'no_gmb' && hasGmb) return false;
    if (filters.listingPresence === 'no_bing_places' && hasBing) return false;
    if (filters.listingPresence === 'missing_both' && (hasGmb || hasBing)) {
      return false;
    }

    if (filters.hours === 'missing_hours' && lead.hasOpeningHours) return false;
    if (filters.hours === 'has_hours' && !lead.hasOpeningHours) return false;

    if (filters.reviews === '0_10' && lead.userRatingCount > 10) return false;
    if (
      filters.reviews === '10_50' &&
      (lead.userRatingCount < 10 || lead.userRatingCount > 50)
    ) {
      return false;
    }
    if (filters.reviews === '50_plus' && lead.userRatingCount < 50) return false;

    if (filters.ratingRange === 'under_4') {
      if (lead.rating === null || lead.rating >= 4.0) return false;
    } else if (filters.ratingRange === '4_plus') {
      if (lead.rating === null || lead.rating < 4.0) return false;
    } else if (filters.ratingRange === 'unrated') {
      if (lead.rating !== null) return false;
    }

    // Exact CRM Status filter (New, Shortlisted, Pitched, Replied, Booked)
    if (filters.pipeline !== 'all' && status !== filters.pipeline) {
      return false;
    }

    // Custom CRM Tag filter
    if (filters.tagFilter && filters.tagFilter !== 'all') {
      const targetTag = filters.tagFilter.trim().toLowerCase();
      const leadTags = tracker?.tags ?? [];
      if (!leadTags.some((t) => t.label.trim().toLowerCase() === targetTag)) {
        return false;
      }
    }

    if (needle) {
      const hay = [
        lead.name,
        lead.category,
        lead.formattedAddress,
        lead.nationalPhone ?? '',
        lead.websiteUri ?? '',
        lead.socialHandle ?? '',
        lead.socialEnrichment?.email ?? '',
        ...(lead.socialEnrichment?.emails ?? []),
        tracker?.customEmail ?? '',
        ...(tracker?.tags ?? []).map((t) => t.label),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(needle)) return false;
    }

    return true;
  });
}

export function countActiveAuditFilters(filters: AuditFiltersState): number {
  let count = 0;
  if (filters.recipes.length > 0) count += filters.recipes.length;
  if (filters.onlyHotProspects) count++;
  if (filters.textFilter.trim()) count++;
  if (filters.website !== 'all') count++;
  if (filters.phone !== 'all') count++;
  if (filters.email !== 'all') count++;
  if (filters.listingPresence !== 'all') count++;
  if (filters.hours !== 'all') count++;
  if (filters.reviews !== 'all') count++;
  if (filters.ratingRange !== 'all') count++;
  if (filters.pipeline !== 'all') count++;
  if (filters.tagFilter && filters.tagFilter !== 'all') count++;
  return count;
}

export function countActiveSearchFilters(filters: SearchFiltersState): number {
  let count = 0;
  if (filters.minRating !== null) count++;
  if (filters.openNow) count++;
  if (filters.strictCategory) count++;
  if (filters.rankPreference !== 'RELEVANCE') count++;
  if (filters.priceLevels.length > 0) count++;
  if (filters.includeServiceArea) count++;
  return count;
}

function formatPrimaryType(primaryType: string | null | undefined): string {
  if (!primaryType) return '';
  return primaryType
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function buildPitchCopy(
  lead: BusinessLead,
  channel: PitchChannel,
  agency: AgencyProfile,
  serviceFocus: PitchServiceFocus = 'auto',
  ownerNameOverride?: string | null
): { subject?: string; body: string } {
  const missingWebsite = !lead.hasWebsite;
  const activeOwnerName = (
    ownerNameOverride ||
    lead.socialEnrichment?.ownerName ||
    ''
  ).trim();
  const ownerFirstName = activeOwnerName
    ? activeOwnerName.split(/\s+/)[0]
    : '';
  const socials = lead.socialEnrichment?.socials;
  const missingSocials: string[] = [];
  if (!socials?.instagram) missingSocials.push('Instagram');
  if (!socials?.facebook) missingSocials.push('Facebook');
  if (!socials?.linkedin) missingSocials.push('LinkedIn');

  const resolvedFocus: PitchServiceFocus =
    serviceFocus === 'auto'
      ? missingWebsite
        ? 'website'
        : lead.gmbStatus !== 'optimized_gbp'
          ? 'gmb'
          : (lead.rating !== null && lead.rating < 4.0) || lead.userRatingCount < 15
            ? 'reviews'
            : missingSocials.length >= 2
              ? 'social'
              : 'retainer'
      : serviceFocus;

  const ratingSnippet =
    lead.rating !== null
      ? `your ${lead.rating.toFixed(1)}-star reputation (${lead.userRatingCount} reviews)`
      : 'your local presence';

  const secondaryGaps = lead.gaps
    .filter((g) => g.code !== 'no_website')
    .slice(0, 2)
    .map((g) => g.label.toLowerCase());

  const portfolioLine = agency.portfolioUrl
    ? `Recent work: ${agency.portfolioUrl}`
    : '';

  const serviceAngles: Record<
    Exclude<PitchServiceFocus, 'auto'>,
    {
      subject: string;
      observation: string;
      offer: string;
      cta: string;
    }
  > = {
    website: {
      subject: missingWebsite
        ? `Quick question about ${lead.name}'s website & Google Maps listing`
        : `Website conversion ideas for ${lead.name}`,
      observation: missingWebsite
        ? `I noticed on Google Maps that ${lead.name} doesn't have an official website linked yet${
            secondaryGaps.length > 0 ? ` (and is missing ${secondaryGaps.join(' & ')})` : ''
          }.`
        : `I checked ${lead.name}'s website & Google profile and saw quick ways to capture more mobile visitors and direct bookings.`,
      offer: `We build fast, mobile-ready websites with built-in WhatsApp/call booking tailored for ${lead.category.toLowerCase()} businesses, usually launched within 7 days.`,
      cta: `Would you be open to seeing a free 1-page homepage mockup we put together for ${lead.name}?`,
    },
    gmb: {
      subject: `Google Business Profile audit for ${lead.name}`,
      observation: `I audited ${lead.name}'s Google Business Profile (${lead.gmbStatusLabel}) and noticed ${
        lead.gmbMissingChecks.length > 0
          ? lead.gmbMissingChecks.slice(0, 3).join(', ').toLowerCase()
          : 'opportunities to rank higher in local Google Maps searches'
      }.`,
      offer: `We optimize Google Business Profiles (categories, verified hours, photos, Q&A, and local SEO) so nearby customers searching on Maps call you first instead of competitors.`,
      cta: `Can I send over a 3-point checklist showing what to fix on ${lead.name}'s Google profile this week?`,
    },
    social: {
      subject: `Instagram & local social growth idea for ${lead.name}`,
      observation:
        missingSocials.length > 0
          ? `While auditing ${lead.name}, I noticed you don't have active ${missingSocials.join(' / ')} links visible on your web/Maps presence yet.`
          : `While checking ${lead.name}'s online presence, I saw huge untapped demand for local Reels & social proof in your area.`,
      offer: `We manage monthly Reels, local brand creatives, and social content calendars tailored for ${lead.category.toLowerCase()} businesses so local buyers trust you before they even walk in.`,
      cta: `Would you like me to share 3 content ideas tailored specifically for ${lead.name}?`,
    },
    ads: {
      subject: `More local leads for ${lead.name} (Meta & Google Ads)`,
      observation: `${lead.name} already has ${ratingSnippet}, which makes you a prime candidate to scale local inbound calls with targeted ads.`,
      offer: `We run hyper-local Meta (Instagram/Facebook) & Google Search ads that send qualified inquiries directly to your phone/WhatsApp, focused strictly on ROI and booked customers.`,
      cta: `Open to a quick 5-minute breakdown of what local lead cost looks like in your area?`,
    },
    reviews: {
      subject: `Helping ${lead.name} boost Google reviews & 5-star trust`,
      observation: `I spotted ${lead.name} on Google Maps (${
        lead.rating !== null ? `${lead.rating.toFixed(1)}★, ` : ''
      }${lead.userRatingCount} reviews). Boosting recent 5-star reviews is the fastest lever to outrank nearby competitors.`,
      offer: `We set up an automated WhatsApp/SMS review feedback flow that turns happy customers into steady 5-star Google reviews while catching negative feedback privately.`,
      cta: `Can I share how this review link system works for ${lead.category.toLowerCase()} businesses?`,
    },
    automation: {
      subject: `WhatsApp instant-reply & booking setup for ${lead.name}`,
      observation: `Many ${lead.category.toLowerCase()} businesses lose 30–40% of inquiries simply when staff are busy and can't reply on WhatsApp or missed calls right away.`,
      offer: `We set up automated WhatsApp greeting menus, instant service pricing replies, and appointment reminders so every lead gets answered in under 10 seconds.`,
      cta: `Want to test a 60-second live demo of how it feels for a customer messaging ${lead.name}?`,
    },
    retainer: {
      subject: `All-in-one digital growth plan for ${lead.name}`,
      observation: `I ran a full digital audit on ${lead.name} across Google Business Profile, website presence, and social channels. You have strong local demand with clear room to capture more bookings.`,
      offer: `We act as your complete growth partner (${agency.offerSummary}), combining Website, Google Maps SEO, Social Media, and Lead-Gen Ads under one predictable plan.`,
      cta: `Can I send over a custom 1-page audit & growth roadmap for ${lead.name}?`,
    },
  };

  const angle = serviceAngles[resolvedFocus as Exclude<PitchServiceFocus, 'auto'>];
  const greetingName = ownerFirstName ? ownerFirstName : `${lead.name} team`;
  const emailGreetingName = ownerFirstName ? ownerFirstName : `${lead.name} Team`;

  if (channel === 'whatsapp') {
    return {
      body: [
        `Hi ${greetingName},`,
        ``,
        `I'm ${agency.senderName} from ${agency.agencyName}. Came across ${lead.name} while researching ${lead.category.toLowerCase()} businesses nearby, and I loved ${ratingSnippet}.`,
        ``,
        angle.observation,
        ``,
        angle.offer,
        portfolioLine,
        angle.cta,
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n'),
    };
  }

  if (channel === 'email') {
    return {
      subject: angle.subject,
      body: [
        `Hi ${emailGreetingName},`,
        ``,
        `I'm ${agency.senderName} at ${agency.agencyName}. While reviewing ${lead.category.toLowerCase()} businesses in your area, ${lead.name} caught my attention with ${ratingSnippet}.`,
        ``,
        angle.observation,
        ``,
        angle.offer,
        portfolioLine ? `\n${portfolioLine}` : '',
        ``,
        angle.cta,
        ``,
        `Best regards,`,
        `${agency.senderName}`,
        `${agency.agencyName}`,
      ]
        .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
        .join('\n'),
    };
  }

  return {
    body: [
      `OPENER:`,
      ownerFirstName
        ? `"Hi ${ownerFirstName}, is this the ${lead.socialEnrichment?.ownerRole || 'owner'} at ${lead.name}? Hey, this is ${agency.senderName} calling from ${agency.agencyName}."`
        : `"Hi, is this the owner or manager at ${lead.name}? Hey, this is ${agency.senderName} calling from ${agency.agencyName}."`,
      ``,
      `HOOK (15 sec):`,
      `"I was just reviewing ${lead.category.toLowerCase()} businesses in your area on Google Maps and noticed ${ratingSnippet}."`,
      ``,
      `DIAGNOSIS:`,
      `"${angle.observation}"`,
      ``,
      `PITCH & CTA:`,
      `"${angle.offer} ${angle.cta}"`,
    ].join('\n'),
  };
}

export function sanitizePhoneForWhatsApp(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.length < 7) return null;
  return digits;
}

export function isQuotaError(err: unknown): boolean {
  const text =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');
  return (
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('OVER_QUERY_LIMIT') ||
    text.includes('QuotaExceededError') ||
    text.includes('OverQuotaMapError') ||
    text.includes('429')
  );
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportLeadsToCsv(
  leads: BusinessLead[],
  notesMap: Record<string, LeadNotesState>,
  filename = 'leadfind-prospects.csv'
): void {
  const headers = [
    'Business Name',
    'Category',
    'Discovery Engine',
    'Priority Score (0-100)',
    'Priority Tier',
    'GMB Profile Status',
    'Website Status',
    'Website URL',
    'Owner / Decision Maker',
    'Owner Email',
    'All Discovered Emails',
    'Instagram',
    'Facebook',
    'LinkedIn',
    'YouTube',
    'X (Twitter)',
    'Missing Signals',
    'Phone (National)',
    'Phone (International)',
    'Rating',
    'Review Count',
    'Opening Hours Listed',
    'Photos Count',
    'CRM Status',
    'CRM Tags',
    'Notes',
    'Full Address',
    'Google Maps URL',
    'Bing Maps URL',
    'Place ID',
    'Latitude',
    'Longitude',
  ];

  const rows = leads.map((lead) => {
    const tracker = notesMap[lead.id];
    const missingSignals = lead.gaps.map((g) => g.label).join(' | ');
    const leadScore = calculateLeadScore(lead);
    const ownerName =
      tracker?.ownerName || lead.socialEnrichment?.ownerName || '';
    const ownerEmail =
      tracker?.ownerEmail ||
      lead.socialEnrichment?.ownerEmail ||
      tracker?.customEmail ||
      lead.socialEnrichment?.email ||
      '';
    const allEmails = (lead.socialEnrichment?.emails ?? []).join(' | ');
    const socials = lead.socialEnrichment?.socials;
    return [
      lead.name,
      lead.category,
      lead.discoverySource || 'Google Maps',
      leadScore.score,
      leadScore.tierLabel,
      lead.gmbStatusLabel,
      lead.websiteType === 'social_only'
        ? `SOCIAL ONLY (${lead.socialWebsitePlatform || 'Social'})`
        : lead.hasWebsite
          ? 'Has Website'
          : 'NO WEBSITE',
      lead.websiteUri ?? lead.socialEnrichment?.discoveredWebsite ?? '',
      ownerName,
      ownerEmail,
      allEmails || ownerEmail,
      socials?.instagram ?? '',
      socials?.facebook ?? '',
      socials?.linkedin ?? '',
      socials?.youtube ?? '',
      socials?.x ?? '',
      missingSignals || 'None',
      lead.nationalPhone ?? '',
      lead.internationalPhone ?? '',
      lead.rating !== null ? lead.rating.toFixed(1) : '',
      lead.userRatingCount,
      lead.hasOpeningHours ? 'Yes' : 'No',
      lead.photosCount,
      tracker?.status ?? 'new',
      (tracker?.tags ?? []).map((t) => t.label).join('; '),
      tracker?.notes ?? '',
      lead.formattedAddress,
      lead.googleMapsUri ?? '',
      lead.bingMapsUri ?? '',
      lead.id,
      lead.lat !== null ? lead.lat.toFixed(6) : '',
      lead.lng !== null ? lead.lng.toFixed(6) : '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
