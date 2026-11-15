import express, { Request, Response } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  discoverLinkedInDecisionMakers,
  LinkedInDecisionMaker,
} from './linkedinDiscovery';

dotenv.config();

const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

let googleSearchCooldownUntil = 0;

function isGeminiQuotaError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? `${err.name} ${err.message}`
      : typeof err === 'string'
        ? err
        : JSON.stringify(err ?? '');
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota') ||
    msg.includes('rate-limits')
  );
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }

  // Block private IPv4 ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }

  return false;
}

function validatePublicHttpUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (isPrivateOrLocalHostname(parsed.hostname)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

interface ExtractedSocials {
  instagram: string | null;
  facebook: string | null;
  linkedin: string | null;
  youtube: string | null;
  x: string | null;
}

interface SearchSourceLink {
  title: string;
  url: string;
  engine: string;
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function isNoiseEmail(email: string): boolean {
  const lower = email.toLowerCase().trim();
  return (
    !lower.includes('@') ||
    lower.endsWith('.png') ||
    lower.endsWith('.jpg') ||
    lower.endsWith('.jpeg') ||
    lower.endsWith('.gif') ||
    lower.endsWith('.svg') ||
    lower.endsWith('.webp') ||
    lower.endsWith('.css') ||
    lower.endsWith('.js') ||
    lower.includes('sentry.io') ||
    lower.includes('wixpress.com') ||
    lower.includes('example.com') ||
    lower.includes('yourdomain.com') ||
    lower.includes('domain.com') ||
    lower.includes('email.com') ||
    lower.includes('duckduckgo.com') ||
    lower.includes('w3.org') ||
    lower.includes('schema.org') ||
    lower.includes('noreply@') ||
    lower.includes('no-reply@')
  );
}

function scoreEmailLikelihood(email: string, ownerName?: string | null): number {
  const local = email.split('@')[0]?.toLowerCase() ?? '';
  let score = 10;
  if (ownerName) {
    const tokens = ownerName
      .toLowerCase()
      .replace(/\b(dr|mr|ms|mrs|prof)\b\.?/g, '')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    if (tokens.some((t) => local.includes(t))) {
      score += 50;
    }
  }
  const genericPrefixes = [
    'info',
    'contact',
    'hello',
    'support',
    'admin',
    'sales',
    'office',
    'help',
    'care',
    'appointments',
    'booking',
    'reception',
    'frontdesk',
    'enquiry',
    'inquiry',
  ];
  if (genericPrefixes.some((g) => local === g || local.startsWith(`${g}.`))) {
    score -= 5;
  } else if (/^[a-z]+[._-]?[a-z]+$/.test(local)) {
    score += 15;
  }
  return score;
}

function extractSocialsAndEmail(text: string): {
  emails: string[];
  socials: ExtractedSocials;
} {
  const socials: ExtractedSocials = {
    instagram: null,
    facebook: null,
    linkedin: null,
    youtube: null,
    x: null,
  };

  const urlRegex = /https?:\/\/[^\s"'<>\\)]+/gi;
  const matchedUrls = text.match(urlRegex) ?? [];

  for (const raw of matchedUrls) {
    const clean = raw.replace(/[),.;]+$/, '');
    const lower = clean.toLowerCase();

    if (
      !socials.instagram &&
      lower.includes('instagram.com/') &&
      !lower.includes('instagram.com/p/') &&
      !lower.includes('instagram.com/reel/') &&
      !lower.includes('instagram.com/share')
    ) {
      socials.instagram = clean;
    } else if (
      !socials.facebook &&
      (lower.includes('facebook.com/') || lower.includes('fb.com/')) &&
      !lower.includes('sharer.php') &&
      !lower.includes('/tr?') &&
      !lower.includes('facebook.com/plugins')
    ) {
      socials.facebook = clean;
    } else if (
      !socials.linkedin &&
      lower.includes('linkedin.com/') &&
      !lower.includes('linkedin.com/sharearticle')
    ) {
      socials.linkedin = clean;
    } else if (
      !socials.youtube &&
      (lower.includes('youtube.com/') || lower.includes('youtu.be/'))
    ) {
      socials.youtube = clean;
    } else if (
      !socials.x &&
      (lower.includes('twitter.com/') || lower.includes('x.com/')) &&
      !lower.includes('/intent/') &&
      !lower.includes('/share')
    ) {
      socials.x = clean;
    }
  }

  const emailSet: Record<string, true> = {};
  const mailtoMatches =
    text.match(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi) ??
    [];
  for (const m of mailtoMatches) {
    const addr = m.replace(/^mailto:/i, '').toLowerCase().trim();
    if (!isNoiseEmail(addr)) {
      emailSet[addr] = true;
    }
  }

  const genericEmails =
    text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
  for (const e of genericEmails) {
    const lower = e.toLowerCase().trim();
    if (!isNoiseEmail(lower)) {
      emailSet[lower] = true;
    }
  }

  return {
    emails: Object.keys(emailSet).slice(0, 12),
    socials,
  };
}

function extractPreviewImageFromHtml(html: string, baseUrl: URL): string | null {
  const metaPatterns = [
    /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i,
    /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image(?::src)?["']/i,
  ];
  for (const re of metaPatterns) {
    const m = html.match(re);
    const raw = m?.[1]?.trim();
    if (raw) {
      try {
        const resolved = new URL(raw, baseUrl.origin).toString();
        const valid = validatePublicHttpUrl(resolved);
        if (valid && !valid.pathname.toLowerCase().endsWith('.svg')) {
          return valid.toString();
        }
      } catch {
        // Ignore malformed image URL
      }
    }
  }
  const ldImg = html.match(/"image"\s*:\s*"(https?:\/\/[^"]+)"/i);
  if (ldImg?.[1]) {
    const valid = validatePublicHttpUrl(ldImg[1].trim());
    if (valid && !valid.pathname.toLowerCase().endsWith('.svg')) {
      return valid.toString();
    }
  }
  return null;
}

function extractOwnerCandidateFromHtml(html: string): {
  ownerName: string | null;
  ownerRole: string | null;
} {
  // Check JSON-LD first for founder / author / Person
  const ldMatches =
    html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) ??
    [];
  for (const block of ldMatches) {
    const inner = block
      .replace(/^<script[^>]*>/i, '')
      .replace(/<\/script>$/i, '');
    const founderMatch = inner.match(
      /"(?:founder|author|physician|employee|director)"\s*:\s*\{[^}]*"name"\s*:\s*"([A-Z][a-zA-Z.'\s-]{2,45})"/i
    );
    if (founderMatch?.[1]) {
      return {
        ownerName: founderMatch[1].trim(),
        ownerRole: 'Founder / Principal',
      };
    }
  }

  const plainText = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');

  const roleMatch = plainText.match(
    /(?:Founded by|Owner|Founder|Managing Director|Chief Executive|Principal)\s*[:-]?\s*((?:Dr\.?\s+)?[A-Z][a-z]{1,18}\s+[A-Z][a-z]{1,22})/
  );
  if (roleMatch?.[1]) {
    return {
      ownerName: roleMatch[1].trim(),
      ownerRole: 'Owner / Founder',
    };
  }

  const drMatch = plainText.match(
    /(Dr\.?\s+[A-Z][a-z]{2,18}\s+[A-Z][a-z]{2,22})\s*(?:,?\s*(?:DDS|DMD|MD|Owner|Founder|Director))/
  );
  if (drMatch?.[1]) {
    return {
      ownerName: drMatch[1].trim(),
      ownerRole: 'Principal / Owner',
    };
  }

  return { ownerName: null, ownerRole: null };
}

function discoverInternalContactUrls(baseUrl: URL, html: string): string[] {
  const candidates = new Set<string>();
  const hrefRegex = /href=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(html)) !== null) {
    const href = match[1]?.trim();
    if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) {
      continue;
    }
    const lower = href.toLowerCase();
    if (
      lower.includes('contact') ||
      lower.includes('about') ||
      lower.includes('team') ||
      lower.includes('doctor') ||
      lower.includes('founder')
    ) {
      try {
        const resolved = new URL(href, baseUrl.origin);
        if (resolved.origin === baseUrl.origin && resolved.pathname !== baseUrl.pathname) {
          candidates.add(resolved.toString());
        }
      } catch {
        // Ignore malformed relative href
      }
    }
    if (candidates.size >= 3) break;
  }

  if (candidates.size === 0) {
    ['/contact', '/contact-us', '/about'].forEach((p) => {
      candidates.add(new URL(p, baseUrl.origin).toString());
    });
  }

  return Array.from(candidates).slice(0, 3);
}

async function fetchUrlWithTimeout(url: string, timeoutMs = 4500): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/json',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return '';
    return (await res.text()).slice(0, 400000);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function decodeDdgHref(rawHref: string): string {
  try {
    const full = rawHref.startsWith('//') ? `https:${rawHref}` : rawHref;
    const u = new URL(full, 'https://html.duckduckgo.com');
    const uddg = u.searchParams.get('uddg');
    if (uddg && uddg.startsWith('http')) return uddg;
    if (full.startsWith('http')) return full;
    return '';
  } catch {
    return '';
  }
}

async function searchDuckDuckGoHtml(searchQuery: string): Promise<{
  results: { title: string; url: string; snippet: string }[];
  emails: string[];
  socials: ExtractedSocials;
}> {
  const html = await fetchUrlWithTimeout(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(searchQuery)}`,
    5500
  );
  if (!html) {
    return {
      results: [],
      emails: [],
      socials: { instagram: null, facebook: null, linkedin: null, youtube: null, x: null },
    };
  }

  const results: { title: string; url: string; snippet: string }[] = [];
  const blocks = html.split(/result__title/i).slice(1);
  for (const block of blocks) {
    if (results.length >= 8) break;
    const linkMatch = block.match(
      /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
    );
    if (!linkMatch) continue;
    const resolvedUrl = decodeDdgHref(linkMatch[1] || '');
    const title = (linkMatch[2] || '').replace(/<[^>]+>/g, '').trim();
    const snippetMatch = block.match(
      /<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i
    );
    const snippet = (snippetMatch?.[1] || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (resolvedUrl && title) {
      results.push({ title, url: resolvedUrl, snippet });
    }
  }

  const combinedText = results
    .map((r) => `${r.url} ${r.title} ${r.snippet}`)
    .join('\n');
  const extracted = extractSocialsAndEmail(combinedText);

  return {
    results,
    emails: extracted.emails,
    socials: extracted.socials,
  };
}

function extractJsonObjectFromText<T>(text: string): T | null {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}

function extractJsonArrayFromText<T>(text: string): T[] {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end <= start) return [];
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

const DATA_DIR = path.resolve(__dirname, '.data');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const PAYMENT_REQUESTS_FILE = path.join(DATA_DIR, 'payment_requests.json');
const SEARCH_RATE_LIMIT_FILE = path.join(DATA_DIR, 'search_rate_limits.json');
const FREE_DAILY_SEARCH_LIMIT = 3;
const SEARCH_HOURLY_LIMIT = 10;
const SEARCH_WINDOW_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const pendingSearchTokens = new Map<string, number>();

let FIREBASE_WEB_API_KEY = process.env.VITE_FIREBASE_API_KEY || '';
try {
  const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (fs.existsSync(fbCfgPath)) {
    const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as { apiKey?: string };
    if (fbCfg?.apiKey) FIREBASE_WEB_API_KEY = fbCfg.apiKey;
  }
} catch {
  // Ignore missing config
}

const ADMIN_EMAIL = 'vinebdigital01@gmail.com';

function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === ADMIN_EMAIL;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token || !FIREBASE_WEB_API_KEY) return null;
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!r.ok) return null;
    const data = (await r.json()) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean }[];
    };
    const u = data.users?.[0];
    if (!u?.localId) return null;
    return {
      uid: u.localId,
      email: (u.email || '').trim().toLowerCase(),
      emailVerified: Boolean(u.emailVerified),
    };
  } catch {
    return null;
  }
}

interface ServerSubscriptionRecord {
  uid: string;
  email: string;
  plan: 'weekly_99' | 'monthly_199';
  amountInr: 99 | 199;
  paymentRef: string;
  paymentToken: string;
  verifiedBy: 'razorpay_api' | 'admin_utr_approved';
  activatedAt: string;
  expiresAt: string;
  updatedAt: string;
}

interface PaymentUtrRequest {
  utr: string;
  uid: string;
  email: string;
  plan: 'weekly_99' | 'monthly_199';
  amountInr: 99 | 199;
  status: 'pending' | 'approved' | 'rejected';
  note?: string;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
}

function readJsonStore<T>(filePath: string): Record<string, T> {
  try {
    if (!fs.existsSync(filePath)) return {};
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, T>;
  } catch {
    return {};
  }
}

function writeJsonStore<T>(filePath: string, store: Record<string, T>): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, filePath);
}

function readSubscriptions(): Record<string, ServerSubscriptionRecord> {
  return readJsonStore<ServerSubscriptionRecord>(SUBSCRIPTIONS_FILE);
}

function writeSubscriptions(store: Record<string, ServerSubscriptionRecord>): void {
  writeJsonStore(SUBSCRIPTIONS_FILE, store);
}

function readPaymentRequests(): Record<string, PaymentUtrRequest> {
  return readJsonStore<PaymentUtrRequest>(PAYMENT_REQUESTS_FILE);
}

function writePaymentRequests(store: Record<string, PaymentUtrRequest>): void {
  writeJsonStore(PAYMENT_REQUESTS_FILE, store);
}

function getActiveSubscription(uid?: string | null): ServerSubscriptionRecord | null {
  if (!uid || typeof uid !== 'string') return null;
  const cleanUid = uid.trim();
  if (!cleanUid) return null;
  const store = readSubscriptions();
  const record = store[cleanUid];
  if (!record) return null;
  // Require strict server-side verified provenance; purge any legacy auto-activated entries
  if (
    (record.plan !== 'weekly_99' && record.plan !== 'monthly_199') ||
    !record.expiresAt ||
    (record.verifiedBy !== 'razorpay_api' && record.verifiedBy !== 'admin_utr_approved')
  ) {
    delete store[cleanUid];
    try {
      writeSubscriptions(store);
    } catch {
      // Ignore cleanup errors
    }
    return null;
  }
  const expiresMs = new Date(record.expiresAt).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    delete store[cleanUid];
    try {
      writeSubscriptions(store);
    } catch {
      // Ignore cleanup write errors
    }
    return null;
  }
  return record;
}

function isValidUpiUtr(rawRef: string): { valid: boolean; normalized: string; reason?: string } {
  const normalized = rawRef.trim().replace(/\s+/g, '');
  if (!/^\d{12}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      reason: 'Enter a valid 12-digit numeric UPI UTR / Reference number (e.g. 431298451209).',
    };
  }
  if (
    /(\d)\1{6,}/.test(normalized) ||
    '01234567890123456789'.includes(normalized) ||
    '98765432109876543210'.includes(normalized)
  ) {
    return {
      valid: false,
      normalized,
      reason: 'That looks like a placeholder sequence, not a real 12-digit UPI UTR.',
    };
  }
  return { valid: true, normalized };
}

function getLatestRequestForUid(uid: string): PaymentUtrRequest | null {
  const all = Object.values(readPaymentRequests()).filter((r) => r.uid === uid);
  if (all.length === 0) return null;
  all.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  return all[0];
}

const CURRENT_FREE_RESET_VERSION = 2;

interface SearchRateLimitRecord {
  dailyCount: number;
  lastResetAtMs: number;
  nextResetAtMs: number;
  hourlyTimestamps: number[];
  resetVersion?: number;
  lastSearchAtMs?: number;
}

function readSearchRateLimits(): Record<string, SearchRateLimitRecord | number[]> {
  return readJsonStore<SearchRateLimitRecord | number[]>(SEARCH_RATE_LIMIT_FILE);
}

function writeSearchRateLimits(
  store: Record<string, SearchRateLimitRecord | number[]>
): void {
  writeJsonStore(SEARCH_RATE_LIMIT_FILE, store);
}

function normalizeTzOffsetMinutes(raw?: unknown): number {
  const parsed = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(parsed)) return -330; // Default IST (+05:30)
  return Math.max(-840, Math.min(720, Math.round(parsed)));
}

function computeNextMidnightMs(nowMs: number, tzOffsetMinutes: number): number {
  const offsetMs = tzOffsetMinutes * 60 * 1000;
  const localNowMs = nowMs - offsetMs;
  const localNextMidnightMs = (Math.floor(localNowMs / DAY_MS) + 1) * DAY_MS;
  return localNextMidnightMs + offsetMs;
}

function resetExhaustedSearchLimitsInStore(options?: {
  allUsers?: boolean;
  onlyOutdatedEpoch?: boolean;
}): number {
  const store = readSearchRateLimits();
  const now = Date.now();
  let resetCount = 0;

  for (const [key, raw] of Object.entries(store)) {
    if (Array.isArray(raw)) {
      store[key] = {
        dailyCount: 0,
        lastResetAtMs: now,
        nextResetAtMs: computeNextMidnightMs(now, -330),
        hourlyTimestamps: [],
        resetVersion: CURRENT_FREE_RESET_VERSION,
      };
      resetCount += 1;
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const versionOk =
      typeof raw.resetVersion === 'number' &&
      raw.resetVersion >= CURRENT_FREE_RESET_VERSION;
    const isExhausted =
      typeof raw.dailyCount === 'number' &&
      raw.dailyCount >= FREE_DAILY_SEARCH_LIMIT;

    if (options?.onlyOutdatedEpoch && versionOk) {
      continue;
    }

    if (options?.allUsers || isExhausted) {
      store[key] = {
        dailyCount: 0,
        lastResetAtMs: now,
        nextResetAtMs:
          typeof raw.nextResetAtMs === 'number' && raw.nextResetAtMs > now
            ? raw.nextResetAtMs
            : computeNextMidnightMs(now, -330),
        hourlyTimestamps: [],
        resetVersion: CURRENT_FREE_RESET_VERSION,
      };
      resetCount += 1;
    } else if (!versionOk) {
      store[key] = {
        ...raw,
        resetVersion: CURRENT_FREE_RESET_VERSION,
      };
    }
  }

  try {
    writeSearchRateLimits(store);
  } catch {
    // Ignore write error
  }
  return resetCount;
}

function syncUserLimitRecord(
  store: Record<string, SearchRateLimitRecord | number[]>,
  rateKey: string,
  tzOffsetMinutes: number,
  now = Date.now()
): { record: SearchRateLimitRecord; changed: boolean } {
  const raw = store[rateKey];
  let record: SearchRateLimitRecord;
  let changed = false;

  if (Array.isArray(raw)) {
    const validHourly = raw.filter(
      (ts) => typeof ts === 'number' && ts > now - SEARCH_WINDOW_MS && ts <= now + 1000
    );
    record = {
      dailyCount: 0,
      lastResetAtMs: now,
      nextResetAtMs: computeNextMidnightMs(now, tzOffsetMinutes),
      hourlyTimestamps: validHourly,
      resetVersion: CURRENT_FREE_RESET_VERSION,
    };
    changed = true;
  } else if (
    raw &&
    typeof raw === 'object' &&
    typeof raw.nextResetAtMs === 'number' &&
    Number.isFinite(raw.nextResetAtMs)
  ) {
    const rawDaily =
      typeof raw.dailyCount === 'number' && raw.dailyCount >= 0
        ? Math.floor(raw.dailyCount)
        : 0;
    const rawVersion =
      typeof raw.resetVersion === 'number' ? raw.resetVersion : 1;

    // Immediate reset for any user who exhausted their searches before CURRENT_FREE_RESET_VERSION
    if (
      rawVersion < CURRENT_FREE_RESET_VERSION &&
      rawDaily >= FREE_DAILY_SEARCH_LIMIT
    ) {
      record = {
        dailyCount: 0,
        lastResetAtMs: now,
        nextResetAtMs:
          raw.nextResetAtMs > now
            ? raw.nextResetAtMs
            : computeNextMidnightMs(now, tzOffsetMinutes),
        hourlyTimestamps: [],
        resetVersion: CURRENT_FREE_RESET_VERSION,
      };
      changed = true;
    } else {
      record = {
        dailyCount: rawDaily,
        lastResetAtMs:
          typeof raw.lastResetAtMs === 'number' && Number.isFinite(raw.lastResetAtMs)
            ? raw.lastResetAtMs
            : now,
        nextResetAtMs: raw.nextResetAtMs,
        hourlyTimestamps: Array.isArray(raw.hourlyTimestamps)
          ? raw.hourlyTimestamps.filter(
              (ts) => typeof ts === 'number' && ts <= now + 1000
            )
          : [],
        resetVersion: CURRENT_FREE_RESET_VERSION,
        lastSearchAtMs:
          typeof raw.lastSearchAtMs === 'number' && Number.isFinite(raw.lastSearchAtMs)
            ? raw.lastSearchAtMs
            : undefined,
      };
      if (rawVersion < CURRENT_FREE_RESET_VERSION) {
        changed = true;
      }
    }
  } else {
    record = {
      dailyCount: 0,
      lastResetAtMs: now,
      nextResetAtMs: computeNextMidnightMs(now, tzOffsetMinutes),
      hourlyTimestamps: [],
      resetVersion: CURRENT_FREE_RESET_VERSION,
    };
    changed = true;
  }

  // Daily 12:00 AM reset applies to ALL users (both free and paid)
  if (now >= record.nextResetAtMs) {
    record = {
      dailyCount: 0,
      lastResetAtMs: now,
      nextResetAtMs: computeNextMidnightMs(now, tzOffsetMinutes),
      hourlyTimestamps: [],
      resetVersion: CURRENT_FREE_RESET_VERSION,
    };
    changed = true;
  }

  store[rateKey] = record;
  return { record, changed };
}

function getSearchQuotaState(
  rateKey: string,
  isPaid: boolean,
  tzOffsetMinutes: number
): {
  freeDailyLimit: number;
  freeSearchesUsed: number;
  freeSearchesRemaining: number;
  nextResetAt: string;
} {
  const now = Date.now();
  const store = readSearchRateLimits();
  const { record, changed } = syncUserLimitRecord(store, rateKey, tzOffsetMinutes, now);
  if (changed) {
    try {
      writeSearchRateLimits(store);
    } catch {
      // Ignore write error
    }
  }
  const used = isPaid ? 0 : Math.min(FREE_DAILY_SEARCH_LIMIT, record.dailyCount);
  const remaining = isPaid
    ? FREE_DAILY_SEARCH_LIMIT
    : Math.max(0, FREE_DAILY_SEARCH_LIMIT - used);
  return {
    freeDailyLimit: FREE_DAILY_SEARCH_LIMIT,
    freeSearchesUsed: used,
    freeSearchesRemaining: remaining,
    nextResetAt: new Date(record.nextResetAtMs).toISOString(),
  };
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const raw = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : req.ip;
  return (raw || 'unknown').trim();
}

function consumeSearchRateLimit(
  rateKey: string,
  isPaid: boolean,
  tzOffsetMinutes: number
): {
  allowed: boolean;
  dailyLimitReached?: boolean;
  retryAfterSeconds: number;
  freeSearchesUsed: number;
  freeSearchesRemaining: number;
  nextResetAt: string;
  searchToken?: string;
} {
  const now = Date.now();
  for (const [tok, exp] of pendingSearchTokens.entries()) {
    if (exp <= now) pendingSearchTokens.delete(tok);
  }

  const store = readSearchRateLimits();
  const { record } = syncUserLimitRecord(store, rateKey, tzOffsetMinutes, now);
  const nextResetIso = new Date(record.nextResetAtMs).toISOString();

  if (!isPaid) {
    if (record.dailyCount >= FREE_DAILY_SEARCH_LIMIT) {
      store[rateKey] = record;
      try {
        writeSearchRateLimits(store);
      } catch {
        // Ignore write error
      }
      return {
        allowed: false,
        dailyLimitReached: true,
        retryAfterSeconds: Math.max(1, Math.ceil((record.nextResetAtMs - now) / 1000)),
        freeSearchesUsed: record.dailyCount,
        freeSearchesRemaining: 0,
        nextResetAt: nextResetIso,
      };
    }

    record.dailyCount += 1;
    record.lastSearchAtMs = now;
    store[rateKey] = record;
    try {
      writeSearchRateLimits(store);
    } catch {
      // Ignore write error
    }

    const searchToken = crypto.randomBytes(16).toString('hex');
    pendingSearchTokens.set(searchToken, now + 2 * 60 * 1000);
    return {
      allowed: true,
      retryAfterSeconds: 0,
      freeSearchesUsed: record.dailyCount,
      freeSearchesRemaining: Math.max(0, FREE_DAILY_SEARCH_LIMIT - record.dailyCount),
      nextResetAt: nextResetIso,
      searchToken,
    };
  }

  // Paid plan: rolling 1-hour anti-abuse safeguard (also cleared every 12:00 AM reset)
  const effectiveWindowStart = Math.max(now - SEARCH_WINDOW_MS, record.lastResetAtMs);
  const recent = record.hourlyTimestamps.filter(
    (ts) => typeof ts === 'number' && ts > effectiveWindowStart && ts <= now + 1000
  );

  if (recent.length >= SEARCH_HOURLY_LIMIT) {
    const oldestInWindow = recent[0];
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + SEARCH_WINDOW_MS - now) / 1000)
    );
    record.hourlyTimestamps = recent;
    store[rateKey] = record;
    try {
      writeSearchRateLimits(store);
    } catch {
      // Ignore cleanup write error
    }
    return {
      allowed: false,
      retryAfterSeconds,
      freeSearchesUsed: 0,
      freeSearchesRemaining: FREE_DAILY_SEARCH_LIMIT,
      nextResetAt: nextResetIso,
    };
  }

  recent.push(now);
  record.hourlyTimestamps = recent;
  record.lastSearchAtMs = now;
  store[rateKey] = record;
  try {
    writeSearchRateLimits(store);
  } catch {
    // Ignore write error
  }

  const searchToken = crypto.randomBytes(16).toString('hex');
  pendingSearchTokens.set(searchToken, now + 2 * 60 * 1000);
  return {
    allowed: true,
    retryAfterSeconds: 0,
    freeSearchesUsed: 0,
    freeSearchesRemaining: FREE_DAILY_SEARCH_LIMIT,
    nextResetAt: nextResetIso,
    searchToken,
  };
}

function consumeValidSearchToken(token?: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const exp = pendingSearchTokens.get(token);
  if (!exp) return false;
  pendingSearchTokens.delete(token);
  return exp > Date.now();
}

function hasActiveFreeEnrichmentAccess(
  uid: string | undefined,
  tzOffsetMinutes: number
): boolean {
  if (!uid) return false;
  const now = Date.now();
  const store = readSearchRateLimits();
  const { record, changed } = syncUserLimitRecord(store, `uid:${uid}`, tzOffsetMinutes, now);
  if (changed) {
    try {
      writeSearchRateLimits(store);
    } catch {
      // Ignore write error
    }
  }
  if (record.dailyCount < FREE_DAILY_SEARCH_LIMIT) {
    return true;
  }
  // Allow enrichment calls for the just-completed 3rd free scan for 15 minutes
  return (
    record.dailyCount === FREE_DAILY_SEARCH_LIMIT &&
    typeof record.lastSearchAtMs === 'number' &&
    now - record.lastSearchAtMs < 15 * 60 * 1000
  );
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'leadfind-api' });
  });

  // Backend search authorization & daily 12:00 AM reset enforcement
  app.post('/api/search/authorize', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    const { uid: bodyUidRaw, tzOffsetMinutes: rawTz } = (req.body || {}) as {
      uid?: unknown;
      tzOffsetMinutes?: unknown;
    };
    const bodyUid = typeof bodyUidRaw === 'string' ? bodyUidRaw.trim() : '';
    const uid = verifiedUser?.uid || bodyUid;
    if (!uid) {
      res.status(401).json({ ok: false, error: 'Sign in required to run a search.' });
      return;
    }

    const tzOffsetMinutes = normalizeTzOffsetMinutes(rawTz);
    const isPaid = Boolean(getActiveSubscription(uid));
    const result = consumeSearchRateLimit(`uid:${uid}`, isPaid, tzOffsetMinutes);

    if (!result.allowed) {
      if (result.dailyLimitReached) {
        res.status(429).json({
          ok: false,
          dailyLimitReached: true,
          freeSearchesUsed: result.freeSearchesUsed,
          freeSearchesRemaining: 0,
          nextResetAt: result.nextResetAt,
          retryAfterSeconds: result.retryAfterSeconds,
          error:
            "Today's 3 free searches are used. Your free limit resets at 12:00 AM, or upgrade to a paid plan to continue right now.",
        });
        return;
      }

      res.status(429).json({
        ok: false,
        rateLimited: true,
        retryAfterSeconds: result.retryAfterSeconds,
        nextResetAt: result.nextResetAt,
        error: 'Search temporarily paused due to high scan activity. Please try again in a few minutes.',
      });
      return;
    }

    res.json({
      ok: true,
      searchToken: result.searchToken,
      freeSearchesUsed: result.freeSearchesUsed,
      freeSearchesRemaining: result.freeSearchesRemaining,
      nextResetAt: result.nextResetAt,
    });
  });

  // Server-authoritative payment status & daily search quota check
  app.get('/api/payments/status', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    const queryUid = typeof req.query.uid === 'string' ? req.query.uid.trim() : '';
    const uid = verifiedUser?.uid || queryUid;
    if (!uid) {
      res.status(400).json({ ok: false, error: 'Authentication or uid is required.' });
      return;
    }

    const tzOffsetMinutes = normalizeTzOffsetMinutes(req.query.tzOffsetMinutes);
    const active = getActiveSubscription(uid);
    const quota = getSearchQuotaState(`uid:${uid}`, Boolean(active), tzOffsetMinutes);
    const latestRequest = getLatestRequestForUid(uid);
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
    const razorpayEnabled = Boolean(
      razorpayKeyId && process.env.RAZORPAY_KEY_SECRET?.trim()
    );
    const adminUser = Boolean(verifiedUser && isAdminEmail(verifiedUser.email));
    const pendingUtrCount = adminUser
      ? Object.values(readPaymentRequests()).filter((r) => r.status === 'pending').length
      : 0;

    res.json({
      ok: true,
      serverVerified: true,
      hasActivePlan: Boolean(active),
      plan: active ? active.plan : 'free',
      amountInr: active ? active.amountInr : null,
      planExpiresAt: active ? active.expiresAt : null,
      lastPaymentRef: active ? active.paymentRef : null,
      verifiedBy: active ? active.verifiedBy : null,
      freeDailyLimit: quota.freeDailyLimit,
      freeSearchesUsed: quota.freeSearchesUsed,
      freeSearchesRemaining: quota.freeSearchesRemaining,
      nextResetAt: quota.nextResetAt,
      isAdmin: adminUser,
      pendingUtrCount,
      razorpayEnabled,
      razorpayKeyId: razorpayEnabled ? razorpayKeyId : null,
      upiId: process.env.UPI_ID?.trim() || 's5305704393562990@slc',
      upiPayeeName: process.env.UPI_PAYEE_NAME?.trim() || 'VINEBDIGITAL',
      latestRequest: latestRequest
        ? {
            utr: latestRequest.utr,
            plan: latestRequest.plan,
            amountInr: latestRequest.amountInr,
            status: latestRequest.status,
            note: latestRequest.note ?? null,
            submittedAt: latestRequest.submittedAt,
            reviewedAt: latestRequest.reviewedAt ?? null,
          }
        : null,
    });
  });

  // Submit a 12-digit UPI UTR for real verification (stays PENDING — never auto-activates!)
  app.post('/api/payments/submit-utr', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({
        ok: false,
        error: 'Please sign in with Google again so your session token can be verified.',
      });
      return;
    }

    const { plan, paymentRef } = req.body as {
      plan?: string;
      paymentRef?: string;
    };

    if (plan !== 'weekly_99' && plan !== 'monthly_199') {
      res.status(400).json({ ok: false, error: 'Select a valid paid plan (weekly_99 or monthly_199).' });
      return;
    }

    const utrCheck = isValidUpiUtr(typeof paymentRef === 'string' ? paymentRef : '');
    if (!utrCheck.valid) {
      res.status(400).json({ ok: false, error: utrCheck.reason });
      return;
    }

    const requests = readPaymentRequests();
    const existing = requests[utrCheck.normalized];
    if (existing) {
      if (existing.uid !== verifiedUser.uid) {
        res.status(409).json({
          ok: false,
          error: 'This 12-digit UTR has already been submitted on another account.',
        });
        return;
      }
      if (existing.status === 'pending') {
        res.status(409).json({
          ok: false,
          error: `UTR ${utrCheck.normalized} is already queued and awaiting bank/UPI verification.`,
        });
        return;
      }
      if (existing.status === 'rejected') {
        res.status(400).json({
          ok: false,
          error: existing.note || `UTR ${utrCheck.normalized} was rejected as not received. Enter a valid UTR.`,
        });
        return;
      }
      res.status(409).json({
        ok: false,
        error: `UTR ${utrCheck.normalized} has already been used.`,
      });
      return;
    }

    const amountInr: 99 | 199 = plan === 'weekly_99' ? 99 : 199;
    const nowIso = new Date().toISOString();
    const entry: PaymentUtrRequest = {
      utr: utrCheck.normalized,
      uid: verifiedUser.uid,
      email: verifiedUser.email,
      plan,
      amountInr,
      status: 'pending',
      submittedAt: nowIso,
    };
    requests[utrCheck.normalized] = entry;
    writePaymentRequests(requests);

    res.json({
      ok: true,
      hasActivePlan: false,
      status: 'pending',
      message: `UTR ${utrCheck.normalized} submitted for ₹${amountInr}. Paid features unlock once the payment is verified.`,
      request: entry,
    });
  });

  // Block legacy unverified direct-activate endpoint
  app.post('/api/payments/verify', (_req: Request, res: Response) => {
    res.status(403).json({
      ok: false,
      error: 'Unverified UTR auto-activation is disabled. Submit your 12-digit UTR for verification.',
    });
  });

  // Optional Live Razorpay Order Creation (when RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET are set)
  app.post('/api/payments/razorpay/create-order', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in required.' });
      return;
    }
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      res.status(501).json({ ok: false, error: 'Razorpay gateway keys are not configured on server.' });
      return;
    }
    const { plan } = req.body as { plan?: string };
    if (plan !== 'weekly_99' && plan !== 'monthly_199') {
      res.status(400).json({ ok: false, error: 'Invalid plan selected.' });
      return;
    }
    const amountPaise = plan === 'weekly_99' ? 9900 : 19900;
    try {
      const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const r = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `la_${verifiedUser.uid.slice(0, 14)}_${Date.now()}`,
          notes: { uid: verifiedUser.uid, email: verifiedUser.email, plan },
        }),
      });
      const data = (await r.json()) as { id?: string; amount?: number; currency?: string; error?: { description?: string } };
      if (!r.ok || !data.id) {
        res.status(502).json({ ok: false, error: data.error?.description || 'Failed to create Razorpay order.' });
        return;
      }
      res.json({ ok: true, orderId: data.id, amount: data.amount, currency: data.currency || 'INR', keyId });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Razorpay error.' });
    }
  });

  // Optional Live Razorpay Cryptographic Signature + Payment API Verification
  app.post('/api/payments/razorpay/verify', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in required.' });
      return;
    }
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      res.status(501).json({ ok: false, error: 'Razorpay gateway keys are not configured.' });
      return;
    }
    const { plan, razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body as {
      plan?: string;
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      razorpay_signature?: string;
    };
    if (
      (plan !== 'weekly_99' && plan !== 'monthly_199') ||
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      res.status(400).json({ ok: false, error: 'Missing Razorpay payment signature fields.' });
      return;
    }

    const expectedSig = crypto
      .createHmac('sha256', keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest('hex');

    if (expectedSig.length !== razorpay_signature.length || !crypto.timingSafeEqual(Buffer.from(expectedSig), Buffer.from(razorpay_signature))) {
      res.status(400).json({ ok: false, error: 'Razorpay payment signature verification failed.' });
      return;
    }

    const expectedPaise = plan === 'weekly_99' ? 9900 : 19900;
    try {
      const basicAuth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const r = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
        headers: { Authorization: `Basic ${basicAuth}` },
      });
      const payment = (await r.json()) as { status?: string; amount?: number; order_id?: string };
      if (!r.ok || payment.status !== 'captured' || payment.amount !== expectedPaise || payment.order_id !== razorpay_order_id) {
        res.status(400).json({ ok: false, error: 'Razorpay payment not captured or amount mismatch.' });
        return;
      }
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to confirm payment with Razorpay.' });
      return;
    }

    const amountInr: 99 | 199 = plan === 'weekly_99' ? 99 : 199;
    const durationDays = plan === 'weekly_99' ? 7 : 30;
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
    const store = readSubscriptions();
    store[verifiedUser.uid] = {
      uid: verifiedUser.uid,
      email: verifiedUser.email,
      plan,
      amountInr,
      paymentRef: razorpay_payment_id,
      paymentToken: crypto.randomBytes(24).toString('hex'),
      verifiedBy: 'razorpay_api',
      activatedAt: nowIso,
      expiresAt,
      updatedAt: nowIso,
    };
    writeSubscriptions(store);

    res.json({
      ok: true,
      hasActivePlan: true,
      plan,
      amountInr,
      planExpiresAt: expiresAt,
      lastPaymentRef: razorpay_payment_id,
    });
  });

  // Run one-time reset on server boot for any users who exhausted their free searches prior to CURRENT_FREE_RESET_VERSION
  resetExhaustedSearchLimitsInStore({ onlyOutdatedEpoch: true });

  // Admin: List pending/reviewed UTR requests + active subscriptions + exhausted free limit count
  app.get('/api/admin/payments', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const requests = Object.values(readPaymentRequests()).sort(
      (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
    );
    const subscriptions = Object.values(readSubscriptions()).filter((s) =>
      getActiveSubscription(s.uid) !== null
    );
    const limitsStore = readSearchRateLimits();
    const now = Date.now();
    const exhaustedFreeCount = Object.values(limitsStore).filter((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      if (raw.nextResetAtMs <= now) return false;
      return typeof raw.dailyCount === 'number' && raw.dailyCount >= FREE_DAILY_SEARCH_LIMIT;
    }).length;
    res.json({ ok: true, requests, subscriptions, exhaustedFreeCount });
  });

  // Admin: Reset free search limits immediately for exhausted users (or all users)
  app.post('/api/admin/limits/reset', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { all } = (req.body || {}) as { all?: boolean };
    const resetCount = resetExhaustedSearchLimitsInStore({ allUsers: Boolean(all) });
    res.json({ ok: true, resetCount });
  });

  // Admin: Approve a verified 12-digit UTR & activate that user's paid plan
  app.post('/api/admin/payments/approve', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { utr } = req.body as { utr?: string };
    const cleanUtr = (utr || '').trim();
    const requests = readPaymentRequests();
    const entry = requests[cleanUtr];
    if (!entry) {
      res.status(404).json({ ok: false, error: 'UTR request not found.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const durationDays = entry.plan === 'weekly_99' ? 7 : 30;
    const expiresAt = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();

    entry.status = 'approved';
    entry.reviewedAt = nowIso;
    entry.reviewedBy = verifiedUser.email;
    requests[cleanUtr] = entry;
    writePaymentRequests(requests);

    const subs = readSubscriptions();
    subs[entry.uid] = {
      uid: entry.uid,
      email: entry.email,
      plan: entry.plan,
      amountInr: entry.amountInr,
      paymentRef: entry.utr,
      paymentToken: crypto.randomBytes(24).toString('hex'),
      verifiedBy: 'admin_utr_approved',
      activatedAt: nowIso,
      expiresAt,
      updatedAt: nowIso,
    };
    writeSubscriptions(subs);

    res.json({ ok: true, approved: entry, subscription: subs[entry.uid] });
  });

  // Admin: Reject a fake / unreceived UTR
  app.post('/api/admin/payments/reject', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { utr, note } = req.body as { utr?: string; note?: string };
    const cleanUtr = (utr || '').trim();
    const requests = readPaymentRequests();
    const entry = requests[cleanUtr];
    if (!entry) {
      res.status(404).json({ ok: false, error: 'UTR request not found.' });
      return;
    }

    entry.status = 'rejected';
    entry.note = (note || 'UTR not matched in bank/UPI statement.').slice(0, 200);
    entry.reviewedAt = new Date().toISOString();
    entry.reviewedBy = verifiedUser.email;
    requests[cleanUtr] = entry;
    writePaymentRequests(requests);

    const subs = readSubscriptions();
    if (subs[entry.uid]?.paymentRef === cleanUtr) {
      delete subs[entry.uid];
      writeSubscriptions(subs);
    }

    res.json({ ok: true, rejected: entry });
  });

  // Admin: Revoke one user or remove ALL users from paid plans
  app.post('/api/admin/payments/revoke', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { uid, all } = req.body as { uid?: string; all?: boolean };
    if (all) {
      writeSubscriptions({});
      res.json({ ok: true, clearedAll: true });
      return;
    }
    const cleanUid = (uid || '').trim();
    const subs = readSubscriptions();
    delete subs[cleanUid];
    writeSubscriptions(subs);
    res.json({ ok: true, revokedUid: cleanUid });
  });

  // AI-powered lead audit & note summarizer + tailored ice-breaker generator
  app.post('/api/ai/lead-summary', async (req: Request, res: Response) => {
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: 'Gemini AI service is not configured on the server (missing GEMINI_API_KEY).',
      });
      return;
    }

    const { uid, lead, notes, agencyName, senderName, offerSummary } = req.body as {
      uid?: string;
      lead?: {
        name?: string;
        category?: string;
        shortAddress?: string;
        rating?: number | null;
        userRatingCount?: number;
        hasWebsite?: boolean;
        websiteUri?: string | null;
        hasPhone?: boolean;
        hasOpeningHours?: boolean;
        photosCount?: number;
        gmbStatusLabel?: string;
        gmbMissingChecks?: string[];
        missingGaps?: string[];
        socialMissing?: string[];
        priorityScore?: number;
      };
      notes?: string;
      agencyName?: string;
      senderName?: string;
      offerSummary?: string;
    };

    if (!getActiveSubscription(uid)) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error: 'Active paid plan (₹99/week or ₹199/month) verified on server is required for AI Lead Audit & Ice-Breakers.',
      });
      return;
    }

    if (!lead || !lead.name) {
      res.status(400).json({ ok: false, error: 'Business lead details are required.' });
      return;
    }

    const missingAssets: string[] = [];
    if (!lead.hasWebsite) missingAssets.push('No official website');
    if (!lead.hasPhone) missingAssets.push('No phone number on Google Maps');
    if (!lead.hasOpeningHours) missingAssets.push('Missing opening hours');
    if ((lead.photosCount ?? 0) < 3) missingAssets.push(`Only ${lead.photosCount ?? 0} listing photos`);
    if (lead.gmbMissingChecks && lead.gmbMissingChecks.length > 0) {
      missingAssets.push(...lead.gmbMissingChecks);
    }
    if (lead.socialMissing && lead.socialMissing.length > 0) {
      missingAssets.push(`Missing/unlinked socials: ${lead.socialMissing.join(', ')}`);
    }

    const prompt = [
      `Business Name: ${lead.name}`,
      `Category: ${lead.category || 'Local Business'}`,
      `Location: ${lead.shortAddress || 'Local area'}`,
      `Priority Score: ${lead.priorityScore ?? 'N/A'}/100`,
      `Rating: ${lead.rating !== null && lead.rating !== undefined ? `${lead.rating.toFixed(1)} stars (${lead.userRatingCount ?? 0} reviews)` : `Unrated (${lead.userRatingCount ?? 0} reviews)`}`,
      `GMB Status: ${lead.gmbStatusLabel || 'Audited'}`,
      `Website URL: ${lead.websiteUri || 'NONE (Missing Website)'}`,
      `Missing Digital Assets / Gaps: ${missingAssets.length > 0 ? missingAssets.join('; ') : 'Minimal profile gaps (website & core GBP info present)'}`,
      `Agency User Notes: ${notes?.trim() ? notes.trim() : 'No manual call/CRM notes added yet.'}`,
      `Pitching Agency: ${agencyName || 'Digital Agency'} (${senderName || 'Team'}) offering ${offerSummary || 'websites, GMB SEO, and social growth'}.`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction:
            'You are a sharp B2B local-agency sales strategist. Summarize the business prospect audit and any CRM notes into: ' +
            '(1) summary: 2 concise, high-signal sentences highlighting the highest-leverage opportunity and key context from notes (if any); ' +
            '(2) iceBreaker: 1-2 natural, friendly, conversational sentences directly referencing the business name, category, and specific missing digital assets (for example: "I noticed you don\'t have a website for your dental clinic yet, and we can help you launch a fast mobile site that turns Google Maps views into bookings."); ' +
            '(3) recommendedService: a short 2-4 word service label to lead with (e.g. "Website Design", "GMB Optimization", "Social Media Setup", "Review Growth"). Keep tone human, direct, and clean.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Concise 2-sentence audit & CRM notes summary.',
              },
              iceBreaker: {
                type: Type.STRING,
                description: 'Natural 1-2 sentence opening pitch line referencing missing digital assets.',
              },
              recommendedService: {
                type: Type.STRING,
                description: 'Short label for top recommended service.',
              },
            },
            required: ['summary', 'iceBreaker', 'recommendedService'],
          },
        },
      });

      const raw = (response.text ?? '{}').trim();
      const parsed = JSON.parse(raw) as {
        summary?: string;
        iceBreaker?: string;
        recommendedService?: string;
      };

      res.json({
        ok: true,
        summary: parsed.summary || 'Audit summary generated.',
        iceBreaker:
          parsed.iceBreaker ||
          `I noticed ${lead.name} has room to grow its local online presence, and I would love to share a quick idea.`,
        recommendedService: parsed.recommendedService || 'Digital Growth Audit',
      });
    } catch (err) {
      if (isGeminiQuotaError(err)) {
        res.status(429).json({
          ok: false,
          quotaExceeded: true,
          error:
            'Gemini API rate limit or quota reached. Please wait a moment or check your API key billing/quota in Settings > Secrets.',
        });
        return;
      }
      res.status(500).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to generate AI lead summary right now.',
      });
    }
  });

  // Multi-Engine Deep Owner Email, Social Profiles & Official Site Discovery
  // Combines website multi-page crawl (/contact, /about, /team), DuckDuckGo Search, LinkedIn discovery, and Gemini Google Search Grounding
  app.post('/api/enrich/social', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    const { uid, websiteUri, businessName, category, address, tzOffsetMinutes } = req.body as {
      uid?: string;
      websiteUri?: string | null;
      businessName?: string;
      category?: string;
      address?: string;
      tzOffsetMinutes?: number;
    };
    const resolvedUid = verifiedUser?.uid || (typeof uid === 'string' ? uid.trim() : '');
    const hasPaid = Boolean(getActiveSubscription(resolvedUid));
    const hasFreeAccess = hasActiveFreeEnrichmentAccess(
      resolvedUid,
      normalizeTzOffsetMinutes(tzOffsetMinutes)
    );

    if (!hasPaid && !hasFreeAccess) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error:
          "Today's 3 free searches are used. Wait for the 12:00 AM daily reset or upgrade to a paid plan (₹99/week or ₹199/month).",
      });
      return;
    }

    const parsedUrl =
      websiteUri && typeof websiteUri === 'string'
        ? validatePublicHttpUrl(websiteUri)
        : null;

    if (!parsedUrl && !businessName?.trim()) {
      res.status(400).json({
        ok: false,
        error: 'Provide either a website URL or businessName for multi-engine enrichment.',
      });
      return;
    }

    let websiteReachable = false;
    let ownerName: string | null = null;
    let ownerRole: string | null = null;
    let ownerEmail: string | null = null;
    let discoveredWebsite: string | null = parsedUrl ? parsedUrl.toString() : null;
    let discoveredPhotoUri: string | null = null;
    const emailMap = new Map<string, true>();
    const socials: ExtractedSocials = {
      instagram: null,
      facebook: null,
      linkedin: null,
      youtube: null,
      x: null,
    };
    const sourcesMap = new Map<string, SearchSourceLink>();

    const mergeSocials = (s: Partial<ExtractedSocials>) => {
      if (!socials.instagram && s.instagram) socials.instagram = s.instagram;
      if (!socials.facebook && s.facebook) socials.facebook = s.facebook;
      if (!socials.linkedin && s.linkedin) socials.linkedin = s.linkedin;
      if (!socials.youtube && s.youtube) socials.youtube = s.youtube;
      if (!socials.x && s.x) socials.x = s.x;
    };

    // Task A: Multi-page website crawl (homepage + /contact /about /team)
    const crawlTarget = async (targetUrl: URL) => {
      const homeHtml = await fetchUrlWithTimeout(targetUrl.toString(), 4800);
      if (!homeHtml) return;
      websiteReachable = true;
      if (!discoveredPhotoUri) {
        discoveredPhotoUri = extractPreviewImageFromHtml(homeHtml, targetUrl);
      }
      sourcesMap.set(targetUrl.toString(), {
        title: `${businessName || targetUrl.hostname} Website`,
        url: targetUrl.toString(),
        engine: 'Official Website',
      });

      const homeData = extractSocialsAndEmail(homeHtml);
      homeData.emails.forEach((e) => emailMap.set(e.toLowerCase(), true));
      mergeSocials(homeData.socials);
      if (!ownerName) {
        const ownerFromHome = extractOwnerCandidateFromHtml(homeHtml);
        if (ownerFromHome.ownerName) {
          ownerName = ownerFromHome.ownerName;
          ownerRole = ownerFromHome.ownerRole;
        }
      }

      const subUrls = discoverInternalContactUrls(targetUrl, homeHtml);
      const subPages = await Promise.all(
        subUrls.map(async (u) => ({ url: u, html: await fetchUrlWithTimeout(u, 3800) }))
      );
      for (const page of subPages) {
        if (!page.html) continue;
        const subData = extractSocialsAndEmail(page.html);
        subData.emails.forEach((e) => emailMap.set(e.toLowerCase(), true));
        mergeSocials(subData.socials);
        if (!ownerName) {
          const ownerFromSub = extractOwnerCandidateFromHtml(page.html);
          if (ownerFromSub.ownerName) {
            ownerName = ownerFromSub.ownerName;
            ownerRole = ownerFromSub.ownerRole;
          }
        }
        if (subData.emails.length > 0) {
          sourcesMap.set(page.url, {
            title: 'Contact / About Page',
            url: page.url,
            engine: 'Website Subpage',
          });
        }
      }
    };

    const crawlTask = async () => {
      if (!parsedUrl) return;
      await crawlTarget(parsedUrl);
    };

    // Task B: DuckDuckGo Search Engine sweep for owner / email / social links
    const ddgTask = async () => {
      if (!businessName?.trim()) return;
      const cityHint = address?.split(',').slice(-2, -1)[0]?.trim() || address?.split(',')[0]?.trim() || '';
      const q = `${businessName.trim()} ${cityHint} owner`.trim();
      const ddg = await searchDuckDuckGoHtml(q);
      ddg.emails.forEach((e) => emailMap.set(e.toLowerCase(), true));
      mergeSocials(ddg.socials);

      const snippetCorpus = ddg.results.map((r) => `${r.title} — ${r.snippet}`).join('\n');
      if (!ownerName) {
        for (const r of ddg.results) {
          const liOwner = r.title.match(
            /^([A-Z][a-zA-Z.'-]+(?:\s+[A-Z][a-zA-Z.'-]+){1,2})\s*[-–|]\s*(?:Company\s+)?(Owner|Founder|Co-Founder|CEO|Managing Director|Director|Partner|Principal|President|Dentist|Doctor)/i
          );
          if (liOwner?.[1]) {
            ownerName = liOwner[1].trim();
            ownerRole = liOwner[2]?.trim() || 'Owner';
            break;
          }
        }
      }
      if (!ownerName && snippetCorpus) {
        const candidate = extractOwnerCandidateFromHtml(snippetCorpus);
        if (candidate.ownerName) {
          ownerName = candidate.ownerName;
          ownerRole = candidate.ownerRole;
        }
      }

      ddg.results.slice(0, 5).forEach((r) => {
        const lower = r.url.toLowerCase();
        const engine = lower.includes('bing.com')
          ? 'Bing'
          : lower.includes('linkedin.com')
            ? 'LinkedIn (Web)'
            : 'DuckDuckGo / Web';
        sourcesMap.set(r.url, { title: r.title, url: r.url, engine });
        if (
          !discoveredWebsite &&
          !lower.includes('yelp.') &&
          !lower.includes('facebook.') &&
          !lower.includes('instagram.') &&
          !lower.includes('linkedin.') &&
          !lower.includes('yellowpages.') &&
          !lower.includes('mapquest.') &&
          !lower.includes('youtube.')
        ) {
          const validSite = validatePublicHttpUrl(r.url);
          if (validSite) discoveredWebsite = validSite.origin;
        }
      });
    };

    // Task C: Gemini Live Google Search Grounding for owner name, owner email, website, & socials
    let searchGroundingLimited = Date.now() < googleSearchCooldownUntil;
    const googleSearchTask = async () => {
      if (!ai || !businessName?.trim() || Date.now() < googleSearchCooldownUntil) {
        return;
      }
      try {
        const domainHint = parsedUrl ? parsedUrl.hostname : 'unknown';
        const prompt =
          `Find real, publicly available owner & contact details across Google Search, Bing, LinkedIn, official website, and business directories for:\n` +
          `Business: ${businessName.trim()}\n` +
          `Category: ${category || 'Local Business'}\n` +
          `Address/Area: ${address || 'Local'}\n` +
          `Known Website: ${parsedUrl ? parsedUrl.toString() : 'None listed'} (Domain: ${domainHint})\n\n` +
          `Return ONLY valid JSON with these keys:\n` +
          `{\n` +
          `  "ownerName": string | null,\n` +
          `  "ownerRole": string | null,\n` +
          `  "ownerEmail": string | null,\n` +
          `  "emails": string[],\n` +
          `  "officialWebsite": string | null,\n` +
          `  "instagram": string | null,\n` +
          `  "facebook": string | null,\n` +
          `  "linkedin": string | null,\n` +
          `  "youtube": string | null,\n` +
          `  "x": string | null\n` +
          `}\n` +
          `Rules: ONLY include facts and email addresses actually verified in search results. Never guess or fabricate an email.`;

        const gRes = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });

        const rawText = gRes.text ?? '';
        const parsed = extractJsonObjectFromText<{
          ownerName?: string | null;
          ownerRole?: string | null;
          ownerEmail?: string | null;
          emails?: string[];
          officialWebsite?: string | null;
          instagram?: string | null;
          facebook?: string | null;
          linkedin?: string | null;
          youtube?: string | null;
          x?: string | null;
        }>(rawText);

        if (parsed) {
          if (!ownerName && parsed.ownerName && typeof parsed.ownerName === 'string') {
            ownerName = parsed.ownerName.trim();
            ownerRole =
              typeof parsed.ownerRole === 'string' && parsed.ownerRole.trim()
                ? parsed.ownerRole.trim()
                : 'Owner / Decision Maker';
          }
          if (
            parsed.ownerEmail &&
            typeof parsed.ownerEmail === 'string' &&
            !isNoiseEmail(parsed.ownerEmail)
          ) {
            ownerEmail = parsed.ownerEmail.toLowerCase().trim();
            emailMap.set(ownerEmail, true);
          }
          if (Array.isArray(parsed.emails)) {
            parsed.emails.forEach((e) => {
              if (typeof e === 'string' && !isNoiseEmail(e)) {
                emailMap.set(e.toLowerCase().trim(), true);
              }
            });
          }
          if (!discoveredWebsite && parsed.officialWebsite) {
            const validSite = validatePublicHttpUrl(parsed.officialWebsite);
            if (validSite) discoveredWebsite = validSite.toString();
          }
          mergeSocials({
            instagram: parsed.instagram ?? null,
            facebook: parsed.facebook ?? null,
            linkedin: parsed.linkedin ?? null,
            youtube: parsed.youtube ?? null,
            x: parsed.x ?? null,
          });
        } else if (rawText) {
          const fallback = extractSocialsAndEmail(rawText);
          fallback.emails.forEach((e) => emailMap.set(e.toLowerCase(), true));
          mergeSocials(fallback.socials);
        }

        const chunks = gRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
        for (const chunk of chunks) {
          const uri = chunk?.web?.uri;
          const title = chunk?.web?.title;
          if (uri && !sourcesMap.has(uri)) {
            sourcesMap.set(uri, {
              title: title || 'Search Source',
              url: uri,
              engine: 'Google Search',
            });
          }
        }
      } catch (err) {
        if (isGeminiQuotaError(err)) {
          googleSearchCooldownUntil = Date.now() + 5 * 60 * 1000;
          searchGroundingLimited = true;
        }
      }
    };

    // Task D: Specialized LinkedIn Profile & Key Decision-Maker Discovery
    let linkedinProfiles: LinkedInDecisionMaker[] = [];
    let linkedinCompanyUrl: string | null = null;
    const linkedinTask = async () => {
      if (!businessName?.trim()) return;
      const liResult = await discoverLinkedInDecisionMakers({
        businessName: businessName.trim(),
        category,
        address,
        websiteDomain: parsedUrl ? parsedUrl.hostname : null,
        searchDdg: searchDuckDuckGoHtml,
        ai,
        canUseGeminiSearch: Date.now() >= googleSearchCooldownUntil,
        onGeminiQuotaHit: () => {
          googleSearchCooldownUntil = Date.now() + 5 * 60 * 1000;
          searchGroundingLimited = true;
        },
      });
      linkedinProfiles = liResult.profiles;
      linkedinCompanyUrl = liResult.companyLinkedInUrl;
      if (liResult.quotaLimited) {
        searchGroundingLimited = true;
      }
      if (liResult.primaryDecisionMaker) {
        const primary = liResult.primaryDecisionMaker;
        if (!ownerName || primary.confidence === 'high') {
          ownerName = primary.name;
          ownerRole = primary.role;
        }
        if (!socials.linkedin) {
          socials.linkedin = liResult.companyLinkedInUrl || primary.profileUrl;
        }
      } else if (!socials.linkedin && liResult.companyLinkedInUrl) {
        socials.linkedin = liResult.companyLinkedInUrl;
      }
      liResult.sources.forEach((src) => {
        if (!sourcesMap.has(src.url)) {
          sourcesMap.set(src.url, src);
        }
      });
    };

    await Promise.all([crawlTask(), ddgTask(), googleSearchTask(), linkedinTask()]);

    // If Google Maps had no website URL, but web search discovered one, crawl it now for owner & emails
    if (!parsedUrl && discoveredWebsite && !websiteReachable) {
      const discoveredParsed = validatePublicHttpUrl(discoveredWebsite);
      if (discoveredParsed) {
        await crawlTarget(discoveredParsed);
      }
    }

    const allEmails = Array.from(emailMap.keys()).sort(
      (a, b) => scoreEmailLikelihood(b, ownerName) - scoreEmailLikelihood(a, ownerName)
    );

    if (!ownerEmail && allEmails.length > 0) {
      ownerEmail = allEmails[0];
    }

    res.json({
      ok: true,
      websiteReachable,
      searchGroundingLimited,
      ownerName,
      ownerRole,
      ownerEmail,
      email: ownerEmail || allEmails[0] || null,
      emails: allEmails.slice(0, 8),
      discoveredWebsite,
      discoveredPhotoUri,
      linkedinCompanyUrl,
      linkedinProfiles,
      socials,
      searchSources: Array.from(sourcesMap.values()).slice(0, 10),
    });
  });

  // Multi-Engine Business Discovery (Bing Maps, Google Web Search, DuckDuckGo & OSM Directories)
  app.post('/api/search/multi-engine', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    const { uid, searchToken, query, locationLabel, lat, lng, tzOffsetMinutes } = req.body as {
      uid?: string;
      searchToken?: string;
      query?: string;
      locationLabel?: string;
      lat?: number | null;
      lng?: number | null;
      tzOffsetMinutes?: number;
    };
    const resolvedUid = verifiedUser?.uid || (typeof uid === 'string' ? uid.trim() : '');
    const isPaidUser = Boolean(getActiveSubscription(resolvedUid));
    if (!consumeValidSearchToken(searchToken)) {
      const rateKey = resolvedUid ? `uid:${resolvedUid}` : `ip:${getClientIp(req)}`;
      const limitCheck = consumeSearchRateLimit(
        rateKey,
        isPaidUser,
        normalizeTzOffsetMinutes(tzOffsetMinutes)
      );
      if (!limitCheck.allowed) {
        res.status(429).json({
          ok: false,
          dailyLimitReached: Boolean(limitCheck.dailyLimitReached),
          rateLimited: !limitCheck.dailyLimitReached,
          retryAfterSeconds: limitCheck.retryAfterSeconds,
          nextResetAt: limitCheck.nextResetAt,
          freeSearchesUsed: limitCheck.freeSearchesUsed,
          freeSearchesRemaining: limitCheck.freeSearchesRemaining,
          error: limitCheck.dailyLimitReached
            ? "Today's 3 free searches are used. Your free limit resets at 12:00 AM, or upgrade to a paid plan to continue right now."
            : 'Search temporarily paused due to high scan activity. Please try again in a few minutes.',
        });
        return;
      }
    }

    const trimmedQuery = (query || '').trim();
    const trimmedLoc = (locationLabel || '').trim();
    if (!trimmedQuery) {
      res.status(400).json({ ok: false, error: 'Search query is required.' });
      return;
    }

    interface RawMultiLead {
      name: string;
      category?: string;
      address?: string;
      lat?: number | null;
      lng?: number | null;
      phone?: string | null;
      website?: string | null;
      ownerName?: string | null;
      ownerEmail?: string | null;
      email?: string | null;
      rating?: number | null;
      reviewCount?: number;
      sourceEngine?: string;
      sourceUrl?: string | null;
    }

    const collected: RawMultiLead[] = [];
    const seenNames = new Set<string>();
    const addCandidate = (item: RawMultiLead) => {
      const cleanName = (item.name || '').trim();
      if (!cleanName || cleanName.length < 2) return;
      const norm = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!norm || seenNames.has(norm)) return;
      seenNames.add(norm);
      collected.push({ ...item, name: cleanName });
    };

    // 1. Gemini Live Google Search Grounding across Bing Maps, directories & web results
    let searchGroundingLimited = Date.now() < googleSearchCooldownUntil;
    const geminiDiscoveryTask = async () => {
      if (!ai || Date.now() < googleSearchCooldownUntil) return;
      try {
        const prompt =
          `Search across Bing Maps, Google Web Search, YellowPages, Justdial, Yelp, and local business directories for up to 8 real "${trimmedQuery}" businesses in "${trimmedLoc || 'nearby area'}".\n` +
          `Focus especially on finding local businesses, their owners/founders if listed, public contact emails, phone numbers, addresses, and whether they have an official website or not.\n` +
          `Return ONLY a JSON array of objects:\n` +
          `[\n` +
          `  {\n` +
          `    "name": string,\n` +
          `    "category": string,\n` +
          `    "address": string,\n` +
          `    "phone": string | null,\n` +
          `    "website": string | null,\n` +
          `    "ownerName": string | null,\n` +
          `    "ownerEmail": string | null,\n` +
          `    "email": string | null,\n` +
          `    "rating": number | null,\n` +
          `    "reviewCount": number,\n` +
          `    "sourceEngine": "Bing Maps & Web" | "Google Web Search" | "Business Directory",\n` +
          `    "sourceUrl": string | null\n` +
          `  }\n` +
          `]\n` +
          `Never invent businesses, phone numbers, or emails. Set website/email/ownerName to null if not publicly verified.`;

        const gRes = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });

        const parsed = extractJsonArrayFromText<RawMultiLead>(gRes.text ?? '');
        parsed.forEach((entry) => {
          if (entry && typeof entry.name === 'string') {
            addCandidate(entry);
          }
        });
      } catch (err) {
        if (isGeminiQuotaError(err)) {
          googleSearchCooldownUntil = Date.now() + 5 * 60 * 1000;
          searchGroundingLimited = true;
        }
      }
    };

    // 2. OpenStreetMap / Nominatim local map POIs (captures businesses listed on OpenStreetMap/Bing maps without GMB)
    const osmTask = async () => {
      try {
        const osmUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          `${trimmedQuery} ${trimmedLoc}`
        )}&format=jsonv2&addressdetails=1&extratags=1&limit=6`;
        const r = await fetch(osmUrl, {
          headers: {
            'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
            Accept: 'application/json',
          },
        });
        if (!r.ok) return;
        const rows = (await r.json()) as {
          place_id?: number;
          name?: string;
          display_name?: string;
          lat?: string;
          lon?: string;
          type?: string;
          extratags?: Record<string, string>;
        }[];
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          const tags = row.extratags ?? {};
          const rawName = row.name || row.display_name?.split(',')[0] || '';
          if (!rawName || rawName.toLowerCase() === trimmedLoc.toLowerCase()) continue;
          const parsedLat = row.lat ? Number(row.lat) : null;
          const parsedLng = row.lon ? Number(row.lon) : null;
          addCandidate({
            name: rawName,
            category:
              tags.amenity || tags.shop || tags.office || row.type || trimmedQuery,
            address: row.display_name || trimmedLoc,
            lat: Number.isFinite(parsedLat) ? parsedLat : null,
            lng: Number.isFinite(parsedLng) ? parsedLng : null,
            phone: tags.phone || tags['contact:phone'] || null,
            website: tags.website || tags['contact:website'] || null,
            email: tags.email || tags['contact:email'] || null,
            ownerName: tags.operator || null,
            sourceEngine: 'Bing / OpenStreetMap',
            sourceUrl: `https://www.bing.com/maps?q=${encodeURIComponent(`${rawName} ${trimmedLoc}`)}`,
          });
        }
      } catch {
        // Ignore OSM transient failures
      }
    };

    // 3. DuckDuckGo local web search directory sweep
    const ddgTask = async () => {
      const ddg = await searchDuckDuckGoHtml(
        `${trimmedQuery} ${trimmedLoc}`.trim()
      );
      for (const r of ddg.results.slice(0, 6)) {
        const cleanTitle = r.title.split('|')[0]?.split(' - ')[0]?.trim();
        if (
          !cleanTitle ||
          cleanTitle.length > 80 ||
          /^(top\s+\d+|the\s+best\s+\d+|best\s+\d+|\d+\s+best)/i.test(cleanTitle)
        ) {
          continue;
        }
        const lowerUrl = r.url.toLowerCase();
        if (
          lowerUrl.includes('yelp.com/search') ||
          lowerUrl.includes('expertise.com') ||
          lowerUrl.includes('threebestrated.') ||
          lowerUrl.includes('opencare.com')
        ) {
          continue;
        }
        const snippetEmail = extractSocialsAndEmail(`${r.snippet} ${r.url}`).emails[0] ?? null;
        const phoneMatch = r.snippet.match(/(\+?\d[\d\s().-]{7,16}\d)/);
        const ownerMatch = extractOwnerCandidateFromHtml(`${r.title} ${r.snippet}`);
        addCandidate({
          name: cleanTitle,
          category: trimmedQuery,
          address: trimmedLoc || 'Local Area',
          phone: phoneMatch?.[1] ?? null,
          website:
            lowerUrl.includes('yelp.') ||
            lowerUrl.includes('facebook.') ||
            lowerUrl.includes('yellowpages.') ||
            lowerUrl.includes('justdial.')
              ? null
              : r.url,
          ownerName: ownerMatch.ownerName,
          email: snippetEmail,
          sourceEngine: 'DuckDuckGo Search',
          sourceUrl: r.url,
        });
      }
    };

    await Promise.all([geminiDiscoveryTask(), osmTask(), ddgTask()]);

    const baseLat = typeof lat === 'number' ? lat : null;
    const baseLng = typeof lng === 'number' ? lng : null;

    const leads = collected.slice(0, 10).map((item, idx) => {
      const safeSlug = item.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 48);
      const id = `multi_${safeSlug || 'biz'}_${idx}`;

      const cleanWebsite =
        item.website && validatePublicHttpUrl(item.website)
          ? validatePublicHttpUrl(item.website)!.toString()
          : null;
      const cleanEmail =
        item.ownerEmail && !isNoiseEmail(item.ownerEmail)
          ? item.ownerEmail.toLowerCase().trim()
          : item.email && !isNoiseEmail(item.email)
            ? item.email.toLowerCase().trim()
            : null;
      const emailList = [item.ownerEmail, item.email]
        .filter((v): v is string => typeof v === 'string' && !isNoiseEmail(v))
        .map((v) => v.toLowerCase().trim())
        .filter((v, i, arr) => arr.indexOf(v) === i);

      // Small deterministic spiral offset around center only if source lacked real coordinates
      const angle = idx * 1.4;
      const ring = 0.004 + idx * 0.002;
      const offsetLat =
        typeof item.lat === 'number'
          ? item.lat
          : baseLat !== null
            ? Number((baseLat + Math.cos(angle) * ring).toFixed(6))
            : null;
      const offsetLng =
        typeof item.lng === 'number'
          ? item.lng
          : baseLng !== null
            ? Number((baseLng + Math.sin(angle) * ring).toFixed(6))
            : null;

      return {
        id,
        name: item.name,
        category: item.category || trimmedQuery,
        formattedAddress: item.address || trimmedLoc || 'Address from web search',
        shortAddress: item.address || trimmedLoc || 'Web search listing',
        lat: offsetLat,
        lng: offsetLng,
        phone: item.phone || null,
        websiteUri: cleanWebsite,
        rating: typeof item.rating === 'number' ? item.rating : null,
        userRatingCount: typeof item.reviewCount === 'number' ? item.reviewCount : 0,
        ownerName: item.ownerName || null,
        ownerEmail: cleanEmail,
        emails: emailList,
        sourceEngine: item.sourceEngine || 'Bing Maps & Web',
        bingMapsUri: `https://www.bing.com/maps?q=${encodeURIComponent(
          `${item.name} ${item.address || trimmedLoc}`
        )}`,
        sourceUrl: item.sourceUrl || null,
      };
    });

    res.json({
      ok: true,
      searchGroundingLimited,
      leads,
    });
  });

  // Send real outreach email using user-attached Resend API key or custom webhook
  app.post('/api/outreach/email', async (req: Request, res: Response) => {
    const {
      uid,
      provider,
      to,
      subject,
      body,
      leadName,
      config,
    } = req.body as {
      uid?: string;
      provider?: 'resend' | 'custom_webhook';
      to?: string;
      subject?: string;
      body?: string;
      leadName?: string;
      config?: {
        resendApiKey?: string;
        fromEmail?: string;
        replyTo?: string;
        webhookUrl?: string;
        webhookToken?: string;
      };
    };

    if (!getActiveSubscription(uid)) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error: 'Active paid plan (₹99/week or ₹199/month) verified on server is required for Email API outreach.',
      });
      return;
    }

    if (!to || !subject || !body) {
      res.status(400).json({ ok: false, error: 'Recipient email, subject, and body are required.' });
      return;
    }

    if (provider === 'resend') {
      const apiKey = config?.resendApiKey?.trim();
      const from = config?.fromEmail?.trim();
      if (!apiKey || !from) {
        res.status(400).json({
          ok: false,
          error: 'Resend API key and verified From Email are required in Integrations.',
        });
        return;
      }

      try {
        const resendPayload: Record<string, unknown> = {
          from,
          to: [to.trim()],
          subject,
          text: body,
        };
        if (config?.replyTo?.trim()) {
          resendPayload.reply_to = config.replyTo.trim();
        }

        const r = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(resendPayload),
        });
        const data = (await r.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
        if (!r.ok) {
          res.status(r.status).json({
            ok: false,
            error: data.message || `Resend returned status ${r.status}`,
          });
          return;
        }
        res.json({ ok: true, provider: 'resend', messageId: data.id ?? 'sent' });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect to Resend API.',
        });
        return;
      }
    }

    if (provider === 'custom_webhook') {
      const parsedWebhook = config?.webhookUrl ? validatePublicHttpUrl(config.webhookUrl) : null;
      if (!parsedWebhook) {
        res.status(400).json({ ok: false, error: 'Valid public Email Webhook URL is required.' });
        return;
      }

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (config?.webhookToken?.trim()) {
          headers.Authorization = `Bearer ${config.webhookToken.trim()}`;
        }
        const r = await fetch(parsedWebhook.toString(), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            channel: 'email',
            to: to.trim(),
            fromEmail: config?.fromEmail?.trim() || undefined,
            subject,
            body,
            leadName,
          }),
        });
        if (!r.ok) {
          const text = await r.text().catch(() => '');
          res.status(r.status).json({
            ok: false,
            error: text || `Webhook returned status ${r.status}`,
          });
          return;
        }
        res.json({ ok: true, provider: 'custom_webhook', messageId: 'webhook_dispatched' });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to reach custom email webhook.',
        });
        return;
      }
    }

    res.status(400).json({ ok: false, error: 'Unsupported email provider selected.' });
  });

  // Send real WhatsApp message via user-attached Meta Cloud API or custom WhatsApp webhook
  app.post('/api/outreach/whatsapp', async (req: Request, res: Response) => {
    const {
      uid,
      provider,
      toPhone,
      message,
      leadName,
      config,
    } = req.body as {
      uid?: string;
      provider?: 'meta_cloud' | 'custom_webhook';
      toPhone?: string;
      message?: string;
      leadName?: string;
      config?: {
        phoneNumberId?: string;
        accessToken?: string;
        webhookUrl?: string;
        webhookToken?: string;
      };
    };

    if (!getActiveSubscription(uid)) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error: 'Active paid plan (₹99/week or ₹199/month) verified on server is required for WhatsApp API outreach.',
      });
      return;
    }

    if (!toPhone || !message) {
      res.status(400).json({ ok: false, error: 'Phone number and message are required.' });
      return;
    }

    const normalizedDigits = toPhone.replace(/[^\d]/g, '');
    if (normalizedDigits.length < 7) {
      res.status(400).json({ ok: false, error: 'Valid phone number with country code is required.' });
      return;
    }

    if (provider === 'meta_cloud') {
      const phoneNumberId = config?.phoneNumberId?.trim();
      const accessToken = config?.accessToken?.trim();
      if (!phoneNumberId || !accessToken) {
        res.status(400).json({
          ok: false,
          error: 'Meta Phone Number ID and Access Token are required in Integrations.',
        });
        return;
      }

      try {
        const r = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: normalizedDigits,
              type: 'text',
              text: { body: message },
            }),
          }
        );
        const data = (await r.json().catch(() => ({}))) as {
          messages?: { id?: string }[];
          error?: { message?: string };
        };
        if (!r.ok) {
          res.status(r.status).json({
            ok: false,
            error: data.error?.message || `WhatsApp API returned status ${r.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          provider: 'meta_cloud',
          messageId: data.messages?.[0]?.id ?? 'sent',
        });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect to WhatsApp Cloud API.',
        });
        return;
      }
    }

    if (provider === 'custom_webhook') {
      const parsedWebhook = config?.webhookUrl ? validatePublicHttpUrl(config.webhookUrl) : null;
      if (!parsedWebhook) {
        res.status(400).json({ ok: false, error: 'Valid public WhatsApp Webhook URL is required.' });
        return;
      }

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (config?.webhookToken?.trim()) {
          headers.Authorization = `Bearer ${config.webhookToken.trim()}`;
        }
        const r = await fetch(parsedWebhook.toString(), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            channel: 'whatsapp',
            toPhone: normalizedDigits,
            message,
            leadName,
          }),
        });
        if (!r.ok) {
          const text = await r.text().catch(() => '');
          res.status(r.status).json({
            ok: false,
            error: text || `Webhook returned status ${r.status}`,
          });
          return;
        }
        res.json({ ok: true, provider: 'custom_webhook', messageId: 'webhook_dispatched' });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to reach WhatsApp webhook.',
        });
        return;
      }
    }

    res.status(400).json({ ok: false, error: 'Unsupported WhatsApp provider selected.' });
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`LeadFind by Vine B Digital server listening on http://0.0.0.0:${PORT}`);
  });
}

void createServer();
