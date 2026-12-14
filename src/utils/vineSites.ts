import { AgencyProfile, BusinessLead, LeadNotesState } from '../types/lead';

export const DEFAULT_VINE_SITES_URL =
  'https://ais-pre-3d35czgxldxb5vrdaxabsz-735409414734.asia-east1.run.app/onboarding';

export const CUSTOM_DOMAIN_VINE_SITES_URL = 'https://vineb.site/onboarding';

const STORAGE_KEY = 'leadfind_vine_sites_url_v1';

export function sanitizeVineSitesBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return DEFAULT_VINE_SITES_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return DEFAULT_VINE_SITES_URL;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return DEFAULT_VINE_SITES_URL;
  }
}

export function getVineSitesBaseUrl(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return sanitizeVineSitesBaseUrl(saved);
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_VINE_SITES_URL;
}

export function setVineSitesBaseUrl(url: string): string {
  const clean = sanitizeVineSitesBaseUrl(url);
  try {
    localStorage.setItem(STORAGE_KEY, clean);
  } catch {
    // Ignore storage access errors
  }
  return clean;
}

function summarizeOpeningHours(weekdays: string[]): string | undefined {
  if (!Array.isArray(weekdays) || weekdays.length === 0) return undefined;
  const cleaned = weekdays
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (cleaned.length === 0) return undefined;
  const joined = cleaned.slice(0, 3).join(' | ');
  return joined.length > 180 ? `${joined.slice(0, 177)}...` : joined;
}

export interface VineSitesHandoffOptions {
  autoGenerate?: boolean;
  mode?: 'chat' | 'wizard';
  baseUrlOverride?: string;
}

export function buildVineSitesHandoffUrl(
  lead: BusinessLead,
  agencyOrName: Pick<AgencyProfile, 'agencyName'> | string,
  tracker?: LeadNotesState,
  options: VineSitesHandoffOptions = {}
): string {
  const base = sanitizeVineSitesBaseUrl(
    options.baseUrlOverride || getVineSitesBaseUrl()
  );
  const params = new URLSearchParams();
  params.set('source', 'leadfind');

  if (lead.name?.trim()) params.set('businessName', lead.name.trim());
  if (lead.category?.trim()) params.set('category', lead.category.trim());

  const address = (lead.formattedAddress || lead.shortAddress || '').trim();
  if (
    address &&
    !address.toLowerCase().includes('unavailable') &&
    !address.toLowerCase().includes('service-area')
  ) {
    params.set('address', address);
  }

  const phone = (lead.internationalPhone || lead.nationalPhone || '').trim();
  if (phone) params.set('phone', phone);

  const email = (
    tracker?.ownerEmail ||
    tracker?.customEmail ||
    lead.socialEnrichment?.ownerEmail ||
    lead.socialEnrichment?.email ||
    lead.socialEnrichment?.emails?.[0] ||
    ''
  ).trim();
  if (email && email.includes('@')) params.set('email', email);

  if (lead.websiteUri?.trim()) {
    params.set('website', lead.websiteUri.trim());
  }

  if (typeof lead.rating === 'number' && Number.isFinite(lead.rating)) {
    params.set('rating', lead.rating.toFixed(1));
  }

  if (typeof lead.userRatingCount === 'number' && lead.userRatingCount > 0) {
    params.set('reviews', String(lead.userRatingCount));
  }

  const hours = summarizeOpeningHours(lead.weekdayDescriptions);
  if (hours) params.set('hours', hours);

  const instagram =
    lead.socialEnrichment?.socials?.instagram ||
    (lead.socialProfilePlatform === 'instagram' ? lead.socialProfileUrl : null) ||
    (lead.socialWebsitePlatform === 'Instagram' ? lead.websiteUri : null);
  if (instagram?.trim()) params.set('instagram', instagram.trim());

  const facebook =
    lead.socialEnrichment?.socials?.facebook ||
    (lead.socialProfilePlatform === 'facebook' ? lead.socialProfileUrl : null) ||
    (lead.socialWebsitePlatform === 'Facebook' ? lead.websiteUri : null);
  if (facebook?.trim()) params.set('facebook', facebook.trim());

  const linkedin =
    lead.socialEnrichment?.socials?.linkedin ||
    lead.socialEnrichment?.linkedinCompanyUrl ||
    (lead.socialProfilePlatform === 'linkedin' ? lead.socialProfileUrl : null) ||
    (lead.socialWebsitePlatform === 'LinkedIn' ? lead.websiteUri : null);
  if (linkedin?.trim()) params.set('linkedin', linkedin.trim());

  const agencyName =
    typeof agencyOrName === 'string'
      ? agencyOrName.trim()
      : agencyOrName?.agencyName?.trim();
  params.set('agencyName', agencyName || 'Vine B Digital');

  if (options.mode === 'wizard') {
    params.set('mode', 'wizard');
  } else {
    params.set('mode', 'chat');
  }

  if (options.autoGenerate !== false) {
    params.set('autoGenerate', '1');
  }

  const separator = base.includes('?') ? '&' : '?';
  return `${base}${separator}${params.toString()}`;
}
