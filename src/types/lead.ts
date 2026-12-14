export type GapCode =
  | 'no_website'
  | 'no_phone'
  | 'no_hours'
  | 'low_reviews'
  | 'low_rating'
  | 'few_photos';

export interface DigitalGap {
  code: GapCode;
  label: string;
  severity: 'high' | 'medium' | 'low';
  pitchAngle: string;
}

export type LeadStatus =
  | 'new'
  | 'shortlisted'
  | 'pitched'
  | 'replied'
  | 'booked';

export type SmartRecipeId =
  | 'all'
  | 'has_email'
  | 'no_website'
  | 'social_only_website'
  | 'no_gmb'
  | 'no_bing_places'
  | 'instagram_profile'
  | 'facebook_profile'
  | 'linkedin_profile'
  | 'gmb_weak'
  | 'hot_web_leads'
  | 'established_no_site'
  | 'has_gaps'
  | 'reputation_fix';

export type SocialProfilePlatform = 'instagram' | 'facebook' | 'linkedin';

export type WebsiteFilter = 'all' | 'no_website' | 'social_only' | 'has_website';
export type PhoneFilter = 'all' | 'has_phone' | 'no_phone';
export type EmailFilter = 'all' | 'has_email' | 'no_email';
export type ListingPresenceFilter =
  | 'all'
  | 'no_gmb'
  | 'no_bing_places'
  | 'missing_both';
export type HoursFilter = 'all' | 'missing_hours' | 'has_hours';
export type ReviewRangeFilter = 'all' | '0_10' | '10_50' | '50_plus';
export type RatingRangeFilter = 'all' | 'under_4' | '4_plus' | 'unrated';
export type PipelineFilter = 'all' | LeadStatus;

export type PriorityTier = 'hot' | 'warm' | 'low';

export interface ScoreFactor {
  label: string;
  points: number;
}

export type GmbStatus = 'optimized_gbp' | 'incomplete_gbp' | 'unclaimed_risk';

export type WebsiteType = 'official' | 'social_only' | 'none';

export interface SocialLinks {
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
  youtube: string | null;
  x: string | null;
}

export interface SearchSourceLink {
  title: string;
  url: string;
  engine: string;
}

export interface LinkedInDecisionMaker {
  name: string;
  role: string;
  profileUrl: string;
  headline?: string | null;
  confidence: 'high' | 'medium';
  sourceEngine?: string;
}

export interface SocialEnrichmentState {
  status: 'idle' | 'loading' | 'done';
  websiteReachable?: boolean;
  ownerName?: string | null;
  ownerRole?: string | null;
  ownerEmail?: string | null;
  discoveredWebsite?: string | null;
  discoveredPhotoUri?: string | null;
  linkedinCompanyUrl?: string | null;
  linkedinProfiles?: LinkedInDecisionMaker[];
  email: string | null;
  emails: string[];
  socials: SocialLinks;
  searchSources?: SearchSourceLink[];
  rateLimited?: boolean;
}

export type PreScanLeadTarget =
  | 'has_email'
  | 'no_website'
  | 'social_only_website'
  | 'no_gmb'
  | 'no_bing_places'
  | 'no_phone'
  | 'no_email';
export type TargetMatchMode = 'any' | 'all';

export interface SearchFiltersState {
  radiusMeters: number;
  minRating: number | null;
  openNow: boolean;
  strictCategory: boolean;
  rankPreference: 'RELEVANCE' | 'DISTANCE';
  priceLevels: google.maps.places.PriceLevelString[];
  includeServiceArea: boolean;
  appendResults: boolean;
  includeMultiSearchEngines: boolean;
  socialProfileSources: SocialProfilePlatform[];
  onlySocialProfiles: boolean;
  targetCriteria: PreScanLeadTarget[];
  targetMatchMode: TargetMatchMode;
}

export interface AuditFiltersState {
  recipes: Exclude<SmartRecipeId, 'all'>[];
  recipeMatchMode: TargetMatchMode;
  onlyHotProspects: boolean;
  textFilter: string;
  website: WebsiteFilter;
  phone: PhoneFilter;
  email: EmailFilter;
  listingPresence: ListingPresenceFilter;
  hours: HoursFilter;
  reviews: ReviewRangeFilter;
  ratingRange: RatingRangeFilter;
  pipeline: PipelineFilter;
  tagFilter: string;
}

export type PitchChannel = 'whatsapp' | 'email' | 'call';

export type PitchServiceFocus =
  | 'auto'
  | 'website'
  | 'gmb'
  | 'social'
  | 'ads'
  | 'reviews'
  | 'automation'
  | 'retainer';

export interface PhotoAttributionItem {
  displayName: string;
  uri: string | null;
}

export interface BusinessLead {
  id: string;
  name: string;
  category: string;
  formattedAddress: string;
  shortAddress: string;
  lat: number | null;
  lng: number | null;
  isServiceAreaOnly: boolean;
  businessStatus: string | null;
  websiteUri: string | null;
  websiteType?: WebsiteType;
  socialWebsitePlatform?: string | null;
  nationalPhone: string | null;
  internationalPhone: string | null;
  rating: number | null;
  userRatingCount: number;
  hasOpeningHours: boolean;
  weekdayDescriptions: string[];
  photosCount: number;
  photosVerified?: boolean;
  previewPhotoUri: string | null;
  photoUris?: string[];
  previewPhotoAttributions: PhotoAttributionItem[];
  googleMapsUri: string | null;
  placeAttributions: string[];
  gaps: DigitalGap[];
  hasWebsite: boolean;
  opportunityTier: 'prime_web' | 'profile_gap' | 'complete';
  opportunityLabel: string;
  gmbStatus: GmbStatus;
  gmbStatusLabel: string;
  gmbMissingChecks: string[];
  hasGmbProfile?: boolean;
  hasBingPlaces?: boolean;
  socialProfilePlatform?: SocialProfilePlatform | null;
  socialProfileUrl?: string | null;
  socialHandle?: string | null;
  discoverySource?: string;
  bingMapsUri?: string | null;
  socialEnrichment?: SocialEnrichmentState;
  discoveredAt: string;
}

export type EmailProviderType =
  | 'mailto'
  | 'resend'
  | 'brevo'
  | 'mailjet'
  | 'mailtrap'
  | 'smtp2go'
  | 'custom_webhook';
export type WhatsAppProviderType = 'wa_link' | 'meta_cloud' | 'custom_webhook';

export interface AgencyProfile {
  agencyName: string;
  senderName: string;
  offerSummary: string;
  portfolioUrl: string;
  emailProvider: EmailProviderType;
  resendApiKey: string;
  resendFromEmail: string;
  resendReplyTo: string;
  brevoApiKey: string;
  mailjetApiKey: string;
  mailjetApiSecret: string;
  mailtrapApiToken: string;
  smtp2goApiKey: string;
  emailWebhookUrl: string;
  emailWebhookToken: string;
  whatsappProvider: WhatsAppProviderType;
  whatsappPhoneNumberId: string;
  whatsappAccessToken: string;
  whatsappWebhookUrl: string;
  whatsappWebhookToken: string;
}

export type LeadInteractionType =
  | 'email'
  | 'whatsapp'
  | 'call'
  | 'note'
  | 'status_change'
  | 'social_scan';

export interface LeadInteraction {
  id: string;
  type: LeadInteractionType;
  summary: string;
  timestamp: string;
}

export type LeadTagColor =
  | 'slate'
  | 'red'
  | 'orange'
  | 'amber'
  | 'emerald'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink';

export interface LeadTag {
  id: string;
  label: string;
  color: LeadTagColor;
}

export interface LeadNotesState {
  status: LeadStatus;
  notes: string;
  tags?: LeadTag[];
  customEmail?: string;
  ownerName?: string;
  ownerEmail?: string;
  outreachCount?: number;
  lastContactedAt?: string | null;
  convertedAt?: string | null;
  interactions?: LeadInteraction[];
  updatedAt: string;
}

export interface SearchPreset {
  id: string;
  label: string;
  query: string;
  includedType?: string;
}

export type UserPlanType = 'free' | 'weekly_99' | 'monthly_199';

export interface UserAccountState {
  uid: string;
  email: string;
  displayName: string;
  freeSearchesUsed: number;
  plan: UserPlanType;
  planExpiresAt: string | null;
  lastPaymentRef: string | null;
}

export type SocialPlatformId =
  | 'reddit'
  | 'hackernews'
  | 'mastodon'
  | 'devto'
  | 'lemmy'
  | 'web_social';

export interface RedditLeadPost {
  id: string;
  platform?: SocialPlatformId;
  platformLabel?: string;
  title: string;
  selftext: string;
  author: string;
  subreddit: string;
  permalink: string;
  createdAt: string;
  score: number;
  numComments: number;
  source: string;
  isHiringPost: boolean;
  isForHirePost: boolean;
  intentScore: number;
  intentTier: 'hot' | 'warm' | 'low';
  emails: string[];
  websites: string[];
  budgetSnippet: string | null;
  matchedServices: string[];
}

export interface TechStackAuditResult {
  url: string;
  finalUrl: string;
  reachable: boolean;
  https: boolean;
  statusCode: number | null;
  loadTimeMs: number | null;
  speedTier: 'fast' | 'average' | 'slow' | 'unreachable';
  mobileViewport: boolean;
  hasTitle: boolean;
  hasMetaDescription: boolean;
  pageTitle: string | null;
  cms: string | null;
  technologies: string[];
  pixels: {
    metaPixel: boolean;
    googleAnalytics: boolean;
    googleTagManager: boolean;
    googleAds: boolean;
    tiktokPixel: boolean;
    hotjar: boolean;
    whatsappWidget: boolean;
  };
  pitchAngles: string[];
  checkedAt: string;
}

export interface EmailVerificationResult {
  email: string;
  status: 'valid' | 'risky' | 'invalid';
  reason: string;
  hasMx: boolean;
  mxHost: string | null;
  isDisposable: boolean;
  isRoleBased: boolean;
}

export interface FollowUpStep {
  stepNumber: 1 | 2 | 3;
  dayOffset: number;
  label: string;
  channel: 'email' | 'whatsapp';
  subject: string;
  body: string;
  dueAt: string;
  sentAt: string | null;
}

export interface FollowUpSequenceItem {
  id: string;
  leadId: string;
  leadName: string;
  category: string;
  recipientEmail: string;
  recipientPhone: string | null;
  status: 'active' | 'paused' | 'completed' | 'stopped_replied';
  enrolledAt: string;
  steps: FollowUpStep[];
}

export interface SavedSearchAlert {
  id: string;
  label: string;
  query: string;
  locationLabel: string;
  radiusMeters: number;
  lat: number | null;
  lng: number | null;
  socialProfileSources: SocialProfilePlatform[];
  onlySocialProfiles: boolean;
  createdAt: string;
  lastCheckedAt: string;
  knownLeadKeys: string[];
  lastNewCount: number;
  lastNewNames: string[];
}

