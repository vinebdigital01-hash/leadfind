import express, { Request, Response } from 'express';
import os from 'os';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import dns from 'dns/promises';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  discoverLinkedInDecisionMakers,
  LinkedInDecisionMaker,
} from './linkedinDiscovery';
import firebaseAppletConfig from './firebase-applet-config.json';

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

const __dirname =
  typeof import.meta?.url === 'string' && import.meta.url.startsWith('file:')
    ? path.dirname(fileURLToPath(import.meta.url))
    : process.cwd();
const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NETLIFY
);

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
  const clean = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '0.0.0.0' ||
    clean === '::1' ||
    clean === '::' ||
    clean === 'metadata.google.internal' ||
    clean.endsWith('.local') ||
    clean.endsWith('.internal') ||
    clean.endsWith('.localhost')
  ) {
    return true;
  }

  // Block IPv4-mapped IPv6 addresses & private/link-local/ULA IPv6 ranges
  if (clean.includes(':')) {
    if (
      clean.startsWith('::ffff:') ||
      clean.startsWith('fe80:') ||
      clean.startsWith('fc') ||
      clean.startsWith('fd')
    ) {
      return true;
    }
  }

  // Block pure integer / hex / octal IP representations (e.g. 2130706433 or 0x7f000001)
  if (/^\d+$/.test(clean) || /^0x[0-9a-f]+$/i.test(clean)) {
    return true;
  }

  // Block private IPv4 ranges
  const ipv4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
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
    if (parsed.username || parsed.password) {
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

function scoreEmailQuality(email: string, domainHost?: string): number {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  let score = scoreEmailLikelihood(email);
  if (domainHost) {
    const cleanHost = domainHost.toLowerCase().replace(/^www\./, '');
    if (domain === cleanHost || domain.endsWith(`.${cleanHost}`)) {
      score += 25;
    }
  }
  if (
    ['info', 'contact', 'hello', 'sales', 'enquiry', 'inquiry', 'office'].includes(
      local
    )
  ) {
    score += 10;
  }
  if (
    ['privacy', 'legal', 'dpo', 'abuse', 'postmaster', 'webmaster', 'security'].includes(
      local
    )
  ) {
    score -= 20;
  }
  return score;
}

function decodeCloudflareEmail(hex: string): string | null {
  const clean = hex.trim();
  if (!/^[0-9a-fA-F]{6,}$/.test(clean) || clean.length % 2 !== 0) return null;
  try {
    const key = parseInt(clean.slice(0, 2), 16);
    let out = '';
    for (let i = 2; i < clean.length; i += 2) {
      out += String.fromCharCode(parseInt(clean.slice(i, i + 2), 16) ^ key);
    }
    return out.trim().toLowerCase();
  } catch {
    return null;
  }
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
  const addEmailCandidate = (raw: string) => {
    const cleaned = raw
      .replace(/^mailto:/i, '')
      .split('?')[0]
      .replace(/^[<("'`\s]+|[>)"'`.,;:\s]+$/g, '')
      .toLowerCase()
      .trim();
    if (
      cleaned &&
      /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,20}$/.test(cleaned) &&
      !isNoiseEmail(cleaned)
    ) {
      emailSet[cleaned] = true;
    }
  };

  // Normalize common HTML entity / URL-encoded @ and . characters before extraction
  const normalizedText = text
    .replace(/&#64;|&#x40;|%40/gi, '@')
    .replace(/&#46;|&#x2e;/gi, '.')
    .replace(/\\u0040/gi, '@');

  // 1. Decode Cloudflare email-protection spans (data-cfemail / /cdn-cgi/l/email-protection#)
  const cfMatches =
    normalizedText.matchAll(
      /(?:data-cfemail=["']([0-9a-fA-F]{6,})["']|\/cdn-cgi\/l\/email-protection#([0-9a-fA-F]{6,}))/gi
    );
  for (const m of cfMatches) {
    const hex = m[1] || m[2];
    if (hex) {
      const decoded = decodeCloudflareEmail(hex);
      if (decoded) addEmailCandidate(decoded);
    }
  }

  // 2. Explicit mailto: links (highest signal)
  const mailtoMatches =
    normalizedText.match(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi) ??
    [];
  for (const m of mailtoMatches) {
    addEmailCandidate(m);
  }

  // 3. JSON-LD "email" fields
  const ldEmailMatches =
    normalizedText.matchAll(/"email"\s*:\s*"([^"]{5,120})"/gi);
  for (const m of ldEmailMatches) {
    if (m[1]) addEmailCandidate(m[1]);
  }

  // 4. Plain-text & HTML emails
  const genericEmails =
    normalizedText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
  for (const e of genericEmails) {
    addEmailCandidate(e);
  }

  // 5. Common human-readable obfuscated emails: "hello [at] company [dot] com"
  const obfuscatedMatches = normalizedText.matchAll(
    /\b([a-zA-Z0-9._%+-]{2,40})\s*(?:\[at\]|\(at\)|\sat\s)\s*([a-zA-Z0-9.-]{2,50})\s*(?:\[dot\]|\(dot\)|\sdot\s)\s*([a-zA-Z]{2,10})\b/gi
  );
  for (const m of obfuscatedMatches) {
    if (m[1] && m[2] && m[3]) {
      addEmailCandidate(`${m[1]}@${m[2]}.${m[3]}`);
    }
  }

  const rankedEmails = Object.keys(emailSet)
    .sort((a, b) => scoreEmailQuality(b) - scoreEmailQuality(a))
    .slice(0, 12);

  return {
    emails: rankedEmails,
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

function discoverInternalContactUrls(baseUrl: URL, html: string, maxLinks = 4): string[] {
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
      lower.includes('founder') ||
      lower.includes('support') ||
      lower.includes('reach') ||
      lower.includes('connect') ||
      lower.includes('impressum') ||
      lower.includes('privacy')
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
    if (candidates.size >= maxLinks) break;
  }

  if (candidates.size === 0) {
    ['/contact', '/contact-us', '/about'].forEach((p) => {
      candidates.add(new URL(p, baseUrl.origin).toString());
    });
  }

  return Array.from(candidates).slice(0, maxLinks);
}

async function scrapeEmailsForWebsiteUrl(
  rawUrl: string,
  options?: { timeoutMs?: number; maxSubpages?: number }
): Promise<{
  reachable: boolean;
  emails: string[];
  socials: ExtractedSocials;
  ownerName: string | null;
  ownerRole: string | null;
}> {
  const emptySocials: ExtractedSocials = {
    instagram: null,
    facebook: null,
    linkedin: null,
    youtube: null,
    x: null,
  };
  const validUrl = validatePublicHttpUrl(rawUrl);
  if (!validUrl) {
    return { reachable: false, emails: [], socials: emptySocials, ownerName: null, ownerRole: null };
  }

  const timeoutMs = options?.timeoutMs ?? 3200;
  const maxSubpages = options?.maxSubpages ?? 2;
  const homeHtml = await fetchUrlWithTimeout(validUrl.toString(), timeoutMs);
  if (!homeHtml) {
    return { reachable: false, emails: [], socials: emptySocials, ownerName: null, ownerRole: null };
  }

  const emailSet = new Set<string>();
  const homeExtracted = extractSocialsAndEmail(homeHtml);
  homeExtracted.emails.forEach((e) => emailSet.add(e));
  const socials: ExtractedSocials = { ...homeExtracted.socials };
  const homeOwner = extractOwnerCandidateFromHtml(homeHtml);
  let ownerName = homeOwner.ownerName;
  let ownerRole = homeOwner.ownerRole;

  // If homepage didn't expose an email yet, check discovered /contact & /about subpages
  if (emailSet.size === 0 && maxSubpages > 0) {
    const subUrls = discoverInternalContactUrls(validUrl, homeHtml, maxSubpages);
    const subHtmls = await Promise.all(
      subUrls.map((u) => fetchUrlWithTimeout(u, Math.min(timeoutMs, 2600)))
    );
    for (const html of subHtmls) {
      if (!html) continue;
      const subData = extractSocialsAndEmail(html);
      subData.emails.forEach((e) => emailSet.add(e));
      if (!socials.instagram && subData.socials.instagram) socials.instagram = subData.socials.instagram;
      if (!socials.facebook && subData.socials.facebook) socials.facebook = subData.socials.facebook;
      if (!socials.linkedin && subData.socials.linkedin) socials.linkedin = subData.socials.linkedin;
      if (!socials.youtube && subData.socials.youtube) socials.youtube = subData.socials.youtube;
      if (!socials.x && subData.socials.x) socials.x = subData.socials.x;
      if (!ownerName) {
        const subOwner = extractOwnerCandidateFromHtml(html);
        if (subOwner.ownerName) {
          ownerName = subOwner.ownerName;
          ownerRole = subOwner.ownerRole;
        }
      }
    }
  }

  const domainHost = validUrl.hostname.replace(/^www\./, '');
  const emails = Array.from(emailSet)
    .sort((a, b) => scoreEmailQuality(b, domainHost) - scoreEmailQuality(a, domainHost))
    .slice(0, 8);

  return {
    reachable: true,
    emails,
    socials,
    ownerName,
    ownerRole,
  };
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await worker(current);
    }
  });
  await Promise.all(runners);
}

async function fetchUrlWithTimeout(url: string, timeoutMs = 4500): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = url;
    for (let hop = 0; hop < 3; hop++) {
      const valid = validatePublicHttpUrl(currentUrl);
      if (!valid) return '';
      const res = await fetch(valid.toString(), {
        method: 'GET',
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,application/json',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) return '';
        try {
          currentUrl = new URL(location, valid.origin).toString();
          continue;
        } catch {
          return '';
        }
      }
      if (!res.ok) return '';
      return (await res.text()).slice(0, 400000);
    }
    return '';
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

type SocialPlatformKey =
  | 'reddit'
  | 'hackernews'
  | 'mastodon'
  | 'devto'
  | 'lemmy'
  | 'web_social';

interface RawRedditCandidate {
  id: string;
  platform?: SocialPlatformKey;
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
}

interface AnalyzedRedditPost extends RawRedditCandidate {
  platform: SocialPlatformKey;
  platformLabel: string;
  isHiringPost: boolean;
  isForHirePost: boolean;
  isInformationalOrNews?: boolean;
  intentScore: number;
  intentTier: 'hot' | 'warm' | 'low';
  emails: string[];
  websites: string[];
  budgetSnippet: string | null;
  matchedServices: string[];
}

const DEFAULT_REDDIT_SUBREDDITS = [
  'forhire',
  'smallbusiness',
  'entrepreneur',
  'freelance_forhire',
  'DesignJobs',
  'SEO',
  'marketing',
  'IndiaStartups',
];

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2f;/gi, '/')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    })
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    });
}

function stripHtmlTagsClean(html: string): string {
  return decodeXmlEntities(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractRedditExternalUrls(text: string): string[] {
  const urlRegex = /https?:\/\/[^\s"'<>\\)]+/gi;
  const matches = text.match(urlRegex) ?? [];
  const urls: string[] = [];
  const seen = new Set<string>();
  const ignoredHosts = [
    'reddit.com',
    'www.reddit.com',
    'old.reddit.com',
    'redd.it',
    'i.redd.it',
    'v.redd.it',
    'preview.redd.it',
    'imgur.com',
    'i.imgur.com',
    'giphy.com',
    'tenor.com',
  ];

  for (const raw of matches) {
    const cleaned = raw.replace(/[),.;]+$/, '');
    const parsed = validatePublicHttpUrl(cleaned);
    if (!parsed) continue;
    const host = parsed.hostname.toLowerCase();
    if (ignoredHosts.some((ig) => host === ig || host.endsWith(`.${ig}`))) {
      continue;
    }
    const normalized = parsed.toString();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
    }
    if (urls.length >= 4) break;
  }
  return urls;
}

function analyzeRedditPost(candidate: RawRedditCandidate): AnalyzedRedditPost {
  const title = candidate.title.trim();
  const combined = `${title}\n${candidate.selftext}`;
  const lower = combined.toLowerCase();

  const titleExplicitlyForHire =
    /^\s*[\[(]?\s*(?:for\s*hire|offering|offer|seeking\s+work)\s*[\])]?/i.test(title) ||
    /\[\s*(?:for\s*hire|offering|offer)\s*\]/i.test(title) ||
    /^\s*seeking\s+work\b/i.test(lower);

  const isJobRoundupTitle =
    /^(?:top\s+\d+|best\s+\d+|\d+\s+(?:best|top|highest\s+paying))\b.*\bjobs\b|\bhiring\s+trends\b/i.test(
      title
    );

  const titleExplicitlyHiring =
    !titleExplicitlyForHire &&
    !isJobRoundupTitle &&
    (/\[\s*(?:hiring|task|job|gig)\s*\]/i.test(title) ||
      /^\s*seeking\s+freelancer\b/i.test(title));

  const isForHirePost =
    titleExplicitlyForHire ||
    (!titleExplicitlyHiring &&
      /\b(i am available for hire|available for freelance|looking for work|looking for (?:a |an )?(?:job|role|position|internship|clients|projects)|hire me|my portfolio|dm me for rates|offering my services|accepting new clients|open to work|open for commissions|critique my portfolio|rate my portfolio|we are a digital (?:marketing|web|seo) agency)\b/i.test(
        lower
      ));

  const isCorporateJobBoard =
    !/\b(freelance|freelancer|contractor|agency|consultant|project[- ]based|website\s+redesign|shopify|wordpress|webflow|seo|google\s+ads|meta\s+ads|seeking\s+freelancer)\b/i.test(
      lower
    ) &&
    (/^.+\bis\s+hiring\s+(?:a|an)\s+/i.test(title) ||
      /^openings\s+at\b/i.test(title) ||
      /\b(?:developer\s+advocate|partner\s+engineer|developer\s+success\s+engineer|software\s+development\s+apprentice|wo\/hbo-stage|senior\s+(?:php|java|backend|systems|staff)\s+(?:engineer|developer))\b/i.test(
        lower
      ));

  const isInformationalOrNews =
    isJobRoundupTitle ||
    isCorporateJobBoard ||
    (!titleExplicitlyHiring &&
      (/^(?:top\s+\d+|best\s+\d+|\d+\s+(?:best|ways|tips|tools|reasons|steps|things|mistakes)|how\s+to\b|how\s+i\b|how\s+we\b|why\s+(?:you|we|most|your)\b|a\s+guide\s+to\b|ultimate\s+guide\b|complete\s+guide\b|tutorial\b|show\s+hn\b|launch\s+hn\b|ask\s+hn:\s*(?:how\s+do|what\s+do|why\s+do)|i\s+built\b|we\s+built\b|i\s+made\b|i\s+launched\b|i\s+created\b|case\s+study\b|weekly\s+roundup\b|newsletter\b|podcast\b|review:\s*|question\s+about\b)/i.test(
        title
      ) ||
        /\b(interview questions|career advice|salary guide|job market|hiring trends|sre jobs|layoffs|algorithm update|google core update|critique my|roast my|rate my website|how much (?:do|should) (?:i|you) charge|how to get clients|how do i get clients|cold email script|freelance advice|check out our (?:app|tool|saas)|try my tool|give feedback on my|is rehosting)\b/i.test(
          lower
        )));

  const hasBusinessNeedSignal =
    titleExplicitlyHiring ||
    /\b(?:looking to hire|need to hire|want to hire|trying to hire|planning to hire|seeking\s+freelancer\b|seeking\s+(?:a|an)\s+(?:freelance|freelancer|agency|firm|company|consultant|expert|specialist|contractor|developer|dev|designer|marketer|seo|copywriter|web\s+designer|web\s+developer|partner)|looking for\s+(?:a|an|some)\s+(?:freelance|freelancer|agency|firm|company|consultant|expert|specialist|contractor|developer|dev|designer|marketer|seo|copywriter|web\s+designer|web\s+developer|shopify|wordpress|webflow|ppc|ads|video\s+editor|partner|quotes|recommendations)|(?:looking for|need)\s+someone\s+to\s+(?:build|create|design|redesign|develop|fix|set\s*up|manage|run|optimize|audit|market|promote|scale)|anyone recommend\s+(?:a|an)\s+(?:web|seo|marketing|ads|shopify|agency|freelancer|designer|developer)|can anyone recommend\s+(?:a|an)\s+(?:web|seo|marketing|ads|shopify|agency|freelancer|designer|developer)|recommendations for\s+(?:a|an)\s+(?:web|seo|marketing|ads|shopify|agency|developer|designer)|(?:i|we) need\s+(?:a|an)\s+(?:new\s+)?(?:website|web\s+designer|web\s+developer|landing page|redesign|revamp|shopify\s+store|e-?commerce\s+store|wordpress\s+site|seo\s+(?:agency|expert|consultant|person|help|audit)|google\s+ads\s+(?:agency|expert|manager)|meta\s+ads\s+(?:agency|expert|manager)|marketing\s+agency|branding\s+agency|freelancer|contractor|agency)|(?:i|we) need help\s+(?:setting up|fixing|improving|ranking|growing|redesigning|managing|building|launching)\s+(?:my|our)\s+(?:business|company|agency|website|site|seo|gmb|google business|google maps|ads|google ads|meta ads|shopify|store|funnel|marketing|leads)|redesign\s+(?:my|our)\s+website|rebuild\s+(?:my|our)\s+website|build\s+(?:my|our|us)\s+(?:a\s+)?(?:website|site|store|landing page)|fix\s+(?:my|our)\s+(?:website|site|seo|gmb|google ads|meta ads|shopify)|manage\s+(?:my|our)\s+(?:google ads|meta ads|facebook ads|seo|marketing|social media)|request for proposal|\brfp\b)\b/i.test(
      lower
    );

  const isHiringPost =
    !isForHirePost &&
    !isInformationalOrNews &&
    hasBusinessNeedSignal;

  const matchedServices: string[] = [];
  if (/\b(website|web design|web dev|landing page|redesign|wordpress|webflow|framer|wix|squarespace|react|next\.?js|site)\b/i.test(lower)) {
    matchedServices.push('Website & Redesign');
  }
  if (/\b(seo|gmb|google business|google maps|local search|ranking|backlinks|search engine)\b/i.test(lower)) {
    matchedServices.push('SEO & Google Maps');
  }
  if (/\b(google ads|meta ads|facebook ads|instagram ads|ppc|paid ads|adwords|roas|media buyer)\b/i.test(lower)) {
    matchedServices.push('Paid Ads');
  }
  if (/\b(shopify|ecommerce|e-commerce|woocommerce|storefront|checkout|conversion)\b/i.test(lower)) {
    matchedServices.push('Shopify & E-com');
  }
  if (/\b(marketing|lead gen|leads|social media|content|branding|agency|copywriting)\b/i.test(lower)) {
    matchedServices.push('Marketing & Leads');
  }

  const budgetMatch = combined.match(
    /(?:(?:\$|usd\s*|₹|rs\.?\s*|inr\s*|€|£)\s?\d[\d,]*(?:\.\d+)?(?:\s?[kKmM])?(?:\s*[-–to]+\s*(?:\$|₹|usd|inr)?\s?\d[\d,]*(?:\.\d+)?[kKmM]?)?(?:\s*(?:\/|\bper\b)\s*(?:mo|month|hr|hour|project|week))?|\bbudget(?:\s*(?:is|of|around))?\s*[:-]?\s*(?:\$|₹|usd|inr)?\s?\d[\d,]*[kKmM]?)/i
  );
  const budgetSnippet = budgetMatch?.[0]?.replace(/\s+/g, ' ').trim().slice(0, 48) ?? null;

  const extracted = extractSocialsAndEmail(combined);
  const websites = extractRedditExternalUrls(combined);

  let intentScore = isHiringPost ? 56 : 12;
  if (titleExplicitlyHiring) intentScore += 16;
  if (isHiringPost && matchedServices.length > 0) {
    intentScore += Math.min(18, 10 + matchedServices.length * 4);
  }
  if (isHiringPost && budgetSnippet) intentScore += 14;
  if (isHiringPost && (extracted.emails.length > 0 || websites.length > 0)) intentScore += 10;
  if (isForHirePost || isInformationalOrNews) intentScore = Math.min(intentScore, 15);

  intentScore = Math.max(5, Math.min(100, intentScore));
  const intentTier: 'hot' | 'warm' | 'low' =
    intentScore >= 70 ? 'hot' : intentScore >= 45 ? 'warm' : 'low';

  return {
    ...candidate,
    platform: candidate.platform ?? 'reddit',
    platformLabel: candidate.platformLabel ?? 'Reddit',
    isHiringPost,
    isForHirePost,
    isInformationalOrNews,
    intentScore,
    intentTier,
    emails: extracted.emails,
    websites,
    budgetSnippet,
    matchedServices: matchedServices.slice(0, 4),
  };
}

const redditRssCache = new Map<string, { fetchedAt: number; posts: RawRedditCandidate[] }>();
const pullPushCache = new Map<string, { fetchedAt: number; posts: RawRedditCandidate[] }>();
const REDDIT_RSS_CACHE_MS = 3 * 60 * 1000;
const PULLPUSH_CACHE_MS = 2 * 60 * 1000;

async function fetchCombinedSubredditRssPosts(subreddits: string[]): Promise<RawRedditCandidate[]> {
  const joined = subreddits.slice(0, 8).join('+');
  if (!joined) return [];
  const cacheKey = joined.toLowerCase();
  const cached = redditRssCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < REDDIT_RSS_CACHE_MS) {
    return cached.posts;
  }

  const rssUrl = `https://www.reddit.com/r/${joined}/new.rss?limit=35`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(rssUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
        Accept: 'application/atom+xml,application/xml,text/xml',
      },
    });
    if (!res.ok) return [];
    const xml = (await res.text()).slice(0, 600000);
    if (!xml.includes('<entry>')) return [];

    const entries = xml.split('<entry>').slice(1);
    const parsed: RawRedditCandidate[] = [];

    for (const rawEntry of entries) {
      const entry = rawEntry.split('</entry>')[0] ?? rawEntry;
      const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const idMatch = entry.match(/<id[^>]*>([\s\S]*?)<\/id>/i);
      const linkMatch = entry.match(/<link[^>]+href=["']([^"']+)["']/i);
      const authorMatch = entry.match(/<author>\s*<name>([^<]+)<\/name>/i);
      const updatedMatch = entry.match(/<(?:updated|published)>([^<]+)<\/(?:updated|published)>/i);
      const contentMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/i);
      const categoryMatch = entry.match(/<category[^>]+term=["']([^"']+)["']/i);

      const rawTitle = decodeXmlEntities((titleMatch?.[1] ?? '').trim());
      if (!rawTitle) continue;

      const rawLink = (linkMatch?.[1] ?? '').trim();
      const permalink = rawLink.startsWith('http')
        ? rawLink
        : `https://www.reddit.com/r/${subreddits[0]}/`;
      const linkSubMatch = permalink.match(/reddit\.com\/r\/([a-zA-Z0-9_]+)/i);
      const subName = (categoryMatch?.[1] || linkSubMatch?.[1] || subreddits[0]).trim();

      const rawAuthor = decodeXmlEntities((authorMatch?.[1] ?? '').trim())
        .replace(/^\/?u\//i, '')
        .trim();

      const bodyHtml = contentMatch?.[1] ?? '';
      const cleanBody = stripHtmlTagsClean(bodyHtml)
        .replace(/\s*submitted by\s+\/u\/\S+\s*(?:\[link\]\s*\[comments\])?\s*$/i, '')
        .trim()
        .slice(0, 2400);

      const idRaw = (idMatch?.[1] ?? permalink).trim();
      const id =
        idRaw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(-32) ||
        `rss_${subName}_${parsed.length}`;

      parsed.push({
        id,
        title: rawTitle,
        selftext: cleanBody,
        author: rawAuthor || 'reddit_user',
        subreddit: subName,
        permalink,
        createdAt: updatedMatch?.[1]?.trim() || new Date().toISOString(),
        score: 1,
        numComments: 0,
        source: 'Reddit RSS',
      });
    }

    if (parsed.length > 0) {
      redditRssCache.set(cacheKey, { fetchedAt: Date.now(), posts: parsed });
    }
    return parsed;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPullPushPosts(
  query: string,
  subreddit?: string
): Promise<RawRedditCandidate[]> {
  const cacheKey = `${(subreddit || '').toLowerCase()}|${query.trim().toLowerCase()}`;
  const cached = pullPushCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < PULLPUSH_CACHE_MS) {
    return cached.posts;
  }

  const params = new URLSearchParams({
    size: '25',
    sort: 'desc',
    sort_type: 'created_utc',
  });
  if (query.trim()) {
    params.set('q', query.trim());
  }
  if (subreddit) {
    params.set('subreddit', subreddit);
  }
  const url = `https://api.pullpush.io/reddit/search/submission/?${params.toString()}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const payload = (await res.json()) as {
      data?: {
        id?: string;
        title?: string;
        selftext?: string;
        author?: string;
        subreddit?: string;
        permalink?: string;
        url?: string;
        created_utc?: number;
        score?: number;
        num_comments?: number;
      }[];
    };
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    const results: RawRedditCandidate[] = [];
    for (const row of rows) {
      const title = (row.title || '').trim();
      if (!title) continue;
      const bodyRaw = (row.selftext || '').trim();
      if (bodyRaw === '[deleted]' || bodyRaw === '[removed]') continue;

      const sub = (row.subreddit || subreddit || 'reddit').trim();
      const permalink = row.permalink
        ? row.permalink.startsWith('http')
          ? row.permalink
          : `https://www.reddit.com${row.permalink}`
        : `https://www.reddit.com/r/${sub}/`;
      const extraUrl =
        row.url &&
        !row.url.includes('reddit.com') &&
        !row.url.includes('redd.it')
          ? `\n${row.url}`
          : '';
      const createdAt =
        typeof row.created_utc === 'number' && Number.isFinite(row.created_utc)
          ? new Date(row.created_utc * 1000).toISOString()
          : new Date().toISOString();

      results.push({
        id: row.id ? `pp_${row.id}` : `pp_${results.length}`,
        title,
        selftext: `${bodyRaw}${extraUrl}`.trim().slice(0, 2400),
        author: (row.author || 'reddit_user').replace(/^u\//i, '').trim(),
        subreddit: sub,
        permalink,
        createdAt,
        score: typeof row.score === 'number' ? row.score : 1,
        numComments: typeof row.num_comments === 'number' ? row.num_comments : 0,
        source: 'PullPush',
      });
    }
    if (results.length > 0) {
      pullPushCache.set(cacheKey, { fetchedAt: Date.now(), posts: results });
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchHackerNewsPosts(query: string): Promise<RawRedditCandidate[]> {
  const trimmed = query.trim();
  const storyQuery = trimmed
    ? `${trimmed} ("looking to hire" OR "looking for a" OR "need someone" OR "freelancer" OR "agency")`
    : '"looking to hire" OR "need a website" OR "looking for a freelancer" OR "looking for an agency"';
  const commentQuery = trimmed ? `"SEEKING FREELANCER" ${trimmed}` : '"SEEKING FREELANCER"';

  const storyUrl = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(
    storyQuery
  )}&tags=(ask_hn,story)&hitsPerPage=16`;
  const commentUrl = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(
    commentQuery
  )}&tags=comment&hitsPerPage=18`;

  const fetchJson = async (targetUrl: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(targetUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
          Accept: 'application/json',
        },
      });
      if (!res.ok) return [];
      const payload = (await res.json()) as {
        hits?: {
          objectID?: string;
          title?: string;
          story_text?: string;
          comment_text?: string;
          author?: string;
          url?: string;
          created_at?: string;
          points?: number;
          num_comments?: number;
        }[];
      };
      return Array.isArray(payload?.hits) ? payload.hits : [];
    } catch {
      return [];
    } finally {
      clearTimeout(timer);
    }
  };

  const [storyHits, commentHits] = await Promise.all([
    fetchJson(storyUrl),
    fetchJson(commentUrl),
  ]);

  const out: RawRedditCandidate[] = [];
  for (const hit of storyHits) {
    const title = (hit.title || '').trim();
    if (!title) continue;
    const rawBody = hit.story_text || hit.comment_text || '';
    const cleanBody = stripHtmlTagsClean(rawBody).slice(0, 2200);
    const hnLink = hit.objectID
      ? `https://news.ycombinator.com/item?id=${hit.objectID}`
      : 'https://news.ycombinator.com/';
    const extUrl = hit.url && !hit.url.includes('ycombinator.com') ? `\n${hit.url}` : '';
    out.push({
      id: `hn_s_${hit.objectID || out.length}`,
      platform: 'hackernews',
      platformLabel: 'Hacker News',
      title,
      selftext: `${cleanBody}${extUrl}`.trim(),
      author: hit.author || 'hn_user',
      subreddit: 'HackerNews',
      permalink: hnLink,
      createdAt: hit.created_at || new Date().toISOString(),
      score: typeof hit.points === 'number' ? hit.points : 1,
      numComments: typeof hit.num_comments === 'number' ? hit.num_comments : 0,
      source: 'HN Algolia API',
    });
  }

  for (const hit of commentHits) {
    const cleanBody = stripHtmlTagsClean(hit.comment_text || '').slice(0, 2200);
    if (!cleanBody) continue;
    // Only keep actual "SEEKING FREELANCER" client listings that start with SEEKING FREELANCER
    if (!/^\s*seeking\s+freelancer\b/i.test(cleanBody)) continue;

    const firstLine = cleanBody.split('\n')[0]?.trim() || cleanBody.slice(0, 115);
    const title = firstLine.length > 115 ? `${firstLine.slice(0, 112)}...` : firstLine;
    const hnLink = hit.objectID
      ? `https://news.ycombinator.com/item?id=${hit.objectID}`
      : 'https://news.ycombinator.com/';
    out.push({
      id: `hn_c_${hit.objectID || out.length}`,
      platform: 'hackernews',
      platformLabel: 'Hacker News',
      title,
      selftext: cleanBody,
      author: hit.author || 'hn_founder',
      subreddit: 'Seeking Freelancer',
      permalink: hnLink,
      createdAt: hit.created_at || new Date().toISOString(),
      score: 1,
      numComments: 0,
      source: 'HN Seeking Freelancer',
    });
  }

  return out;
}

async function fetchMastodonTagPosts(query: string): Promise<RawRedditCandidate[]> {
  const lower = query.toLowerCase();
  const tag = lower.includes('freelance') ? 'freelance' : 'hiring';
  const url = `https://mastodon.social/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=24`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as {
      id?: string;
      created_at?: string;
      content?: string;
      url?: string;
      language?: string;
      favourites_count?: number;
      replies_count?: number;
      account?: { username?: string; acct?: string; display_name?: string };
    }[];
    if (!Array.isArray(rows)) return [];
    const out: RawRedditCandidate[] = [];
    for (const row of rows) {
      if (row.language && row.language !== 'en') continue;
      const body = stripHtmlTagsClean(row.content || '');
      if (!body || body.length < 24) continue;
      const firstLine = body.split('\n')[0]?.trim() || body.slice(0, 110);
      const title = firstLine.length > 110 ? `${firstLine.slice(0, 107)}...` : firstLine;
      out.push({
        id: `masto_${row.id || out.length}`,
        platform: 'mastodon',
        platformLabel: 'Mastodon',
        title,
        selftext: body.slice(0, 2000),
        author: row.account?.acct || row.account?.username || 'mastodon_user',
        subreddit: `#${tag}`,
        permalink: row.url || `https://mastodon.social/tags/${tag}`,
        createdAt: row.created_at || new Date().toISOString(),
        score: typeof row.favourites_count === 'number' ? row.favourites_count : 1,
        numComments: typeof row.replies_count === 'number' ? row.replies_count : 0,
        source: 'Mastodon Public Feed',
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDevToPosts(_query: string): Promise<RawRedditCandidate[]> {
  const tag = 'hiring';
  const url = `https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&per_page=15`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as {
      id?: number;
      title?: string;
      description?: string;
      url?: string;
      published_at?: string;
      positive_reactions_count?: number;
      comments_count?: number;
      user?: { username?: string };
    }[];
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => Boolean(r.title && r.url))
      .map((r, idx) => ({
        id: `devto_${r.id ?? idx}`,
        platform: 'devto' as const,
        platformLabel: 'Dev.to',
        title: (r.title || '').trim(),
        selftext: (r.description || '').trim(),
        author: r.user?.username || 'dev_member',
        subreddit: `#${tag}`,
        permalink: r.url || 'https://dev.to/',
        createdAt: r.published_at || new Date().toISOString(),
        score: typeof r.positive_reactions_count === 'number' ? r.positive_reactions_count : 1,
        numComments: typeof r.comments_count === 'number' ? r.comments_count : 0,
        source: 'Dev.to Public API',
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLemmyPosts(query: string): Promise<RawRedditCandidate[]> {
  const effectiveQuery = query.trim() ? `${query.trim()} hiring` : 'looking to hire website';
  const url = `https://lemmy.world/api/v3/search?q=${encodeURIComponent(
    effectiveQuery
  )}&type_=Posts&sort=New&limit=16`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return [];
    const payload = (await res.json()) as {
      posts?: {
        post?: {
          id?: number;
          name?: string;
          body?: string;
          ap_id?: string;
          url?: string;
          published?: string;
        };
        creator?: { name?: string };
        community?: { name?: string };
        counts?: { score?: number; comments?: number };
      }[];
    };
    const rows = Array.isArray(payload?.posts) ? payload.posts : [];
    const out: RawRedditCandidate[] = [];
    for (const item of rows) {
      const title = (item.post?.name || '').trim();
      if (!title) continue;
      const bodyRaw = (item.post?.body || '').trim();
      const extraUrl = item.post?.url ? `\n${item.post.url}` : '';
      out.push({
        id: `lemmy_${item.post?.id ?? out.length}`,
        platform: 'lemmy',
        platformLabel: 'Lemmy',
        title,
        selftext: `${bodyRaw}${extraUrl}`.trim().slice(0, 2000),
        author: item.creator?.name || 'lemmy_user',
        subreddit: item.community?.name || 'lemmy.world',
        permalink: item.post?.ap_id || 'https://lemmy.world/',
        createdAt: item.post?.published || new Date().toISOString(),
        score: typeof item.counts?.score === 'number' ? item.counts.score : 1,
        numComments: typeof item.counts?.comments === 'number' ? item.counts.comments : 0,
        source: 'Lemmy Public API',
      });
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWebSocialPosts(query: string): Promise<RawRedditCandidate[]> {
  const effectiveQuery = query.trim() || 'website OR seo OR agency';
  const searchQ = `(site:x.com OR site:twitter.com OR site:linkedin.com/posts OR site:indiehackers.com) ${effectiveQuery} ("looking to hire" OR "looking for a" OR "need a website" OR "need an agency")`;
  const ddg = await searchDuckDuckGoHtml(searchQ);
  const out: RawRedditCandidate[] = [];
  for (const r of ddg.results) {
    const lowerUrl = r.url.toLowerCase();
    let label = 'Web Social';
    if (lowerUrl.includes('x.com/') || lowerUrl.includes('twitter.com/')) {
      label = 'X / Twitter (Web)';
    } else if (lowerUrl.includes('linkedin.com/')) {
      label = 'LinkedIn (Web)';
    } else if (lowerUrl.includes('indiehackers.com/')) {
      label = 'IndieHackers';
    } else {
      continue;
    }
    out.push({
      id: `websoc_${crypto.createHash('md5').update(r.url).digest('hex').slice(0, 12)}`,
      platform: 'web_social',
      platformLabel: label,
      title: r.title.trim(),
      selftext: r.snippet,
      author: 'public_post',
      subreddit: label,
      permalink: r.url,
      createdAt: new Date().toISOString(),
      score: 1,
      numComments: 0,
      source: 'Public Web Index',
    });
  }
  return out;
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

const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'leadfind-data')
  : path.resolve(__dirname, '.data');
const SUBSCRIPTIONS_FILE = path.join(DATA_DIR, 'subscriptions.json');
const PAYMENT_REQUESTS_FILE = path.join(DATA_DIR, 'payment_requests.json');
const SEARCH_RATE_LIMIT_FILE = path.join(DATA_DIR, 'search_rate_limits.json');
const FREE_DAILY_SEARCH_LIMIT = 3;
const FREE_DAILY_IP_SEARCH_LIMIT = 9;
const SEARCH_HOURLY_LIMIT = 10;
const PAID_SEARCH_COOLDOWN_MS = 4 * 1000;
const PAID_SEARCH_PER_MINUTE_LIMIT = 6;
const PAID_SEARCH_IP_PER_MINUTE_LIMIT = 10;
const PAID_SEARCH_HOURLY_LIMIT = 30;
const PAID_SEARCH_IP_HOURLY_LIMIT = 50;
const PAID_SEARCH_DAILY_LIMIT = 100;
const PAID_ENRICH_PER_MINUTE_LIMIT = 45;
const PAID_ENRICH_HOURLY_LIMIT = 250;
const PAID_ENRICH_IP_HOURLY_LIMIT = 350;
const PAID_ENRICH_DAILY_LIMIT = 800;
const PAID_AI_SUMMARY_PER_MINUTE_LIMIT = 8;
const PAID_AI_SUMMARY_HOURLY_LIMIT = 50;
const PAID_AI_SUMMARY_IP_HOURLY_LIMIT = 80;
const PAID_AI_SUMMARY_DAILY_LIMIT = 150;
const PAID_OUTREACH_PER_MINUTE_LIMIT = 12;
const PAID_OUTREACH_HOURLY_LIMIT = 100;
const PAID_OUTREACH_IP_HOURLY_LIMIT = 150;
const PAID_OUTREACH_DAILY_LIMIT = 300;
const MINUTE_MS = 60 * 1000;
const SEARCH_WINDOW_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_DAILY_RESET_INTERVAL_MS = 12 * 60 * 60 * 1000;
const memoryJsonStores = new Map<string, Record<string, unknown>>();
const consumedSearchNonces = new Set<string>();
const burstLimiterMap = new Map<string, { windowStart: number; count: number }>();

function checkBurstLimitWithRetry(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number; remaining: number } {
  const now = Date.now();
  const current = burstLimiterMap.get(key);
  if (!current || now - current.windowStart >= windowMs) {
    if (burstLimiterMap.size > 6000) {
      burstLimiterMap.clear();
    }
    burstLimiterMap.set(key, { windowStart: now, count: 1 });
    return { allowed: true, retryAfterSeconds: 0, remaining: Math.max(0, maxRequests - 1) };
  }
  if (current.count >= maxRequests) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((current.windowStart + windowMs - now) / 1000)
    );
    return { allowed: false, retryAfterSeconds, remaining: 0 };
  }
  current.count += 1;
  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: Math.max(0, maxRequests - current.count),
  };
}

function checkBurstLimit(key: string, maxRequests: number, windowMs: number): boolean {
  return checkBurstLimitWithRetry(key, maxRequests, windowMs).allowed;
}

function enforceMultiWindowLimit(
  checks: { key: string; max: number; windowMs: number; label: string }[]
): { allowed: boolean; retryAfterSeconds: number; label?: string } {
  const now = Date.now();
  // Peek first so a rejection on a longer window does not unfairly increment shorter windows
  for (const c of checks) {
    const current = burstLimiterMap.get(c.key);
    if (current && now - current.windowStart < c.windowMs && current.count >= c.max) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((current.windowStart + c.windowMs - now) / 1000)
      );
      return { allowed: false, retryAfterSeconds, label: c.label };
    }
  }
  for (const c of checks) {
    checkBurstLimitWithRetry(c.key, c.max, c.windowMs);
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

function formatRetryWait(seconds: number): string {
  if (seconds <= 60) return `${Math.max(1, seconds)}s`;
  const mins = Math.ceil(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hrs = Math.ceil(mins / 60);
  return `${hrs} hr`;
}

let FIREBASE_WEB_API_KEY =
  process.env.FIREBASE_WEB_API_KEY ||
  process.env.FIREBASE_API_KEY ||
  process.env.VITE_FIREBASE_API_KEY ||
  firebaseAppletConfig?.apiKey ||
  '';
let FIREBASE_PROJECT_ID =
  process.env.FIREBASE_PROJECT_ID ||
  process.env.GCLOUD_PROJECT ||
  process.env.GOOGLE_CLOUD_PROJECT ||
  firebaseAppletConfig?.projectId ||
  '';
let FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  firebaseAppletConfig?.firestoreDatabaseId ||
  '(default)';

try {
  for (const baseDir of [process.cwd(), __dirname, path.resolve(__dirname, '..')]) {
    const fbCfgPath = path.resolve(baseDir, 'firebase-applet-config.json');
    if (fs.existsSync(fbCfgPath)) {
      const fbCfg = JSON.parse(fs.readFileSync(fbCfgPath, 'utf8')) as {
        apiKey?: string;
        projectId?: string;
        firestoreDatabaseId?: string;
      };
      if (fbCfg?.apiKey) FIREBASE_WEB_API_KEY = fbCfg.apiKey;
      if (fbCfg?.projectId) FIREBASE_PROJECT_ID = fbCfg.projectId;
      if (fbCfg?.firestoreDatabaseId) FIRESTORE_DATABASE_ID = fbCfg.firestoreDatabaseId;
      if (fbCfg?.apiKey) break;
    }
  }
} catch {
  // Ignore missing config — static firebaseAppletConfig fallback is already loaded
}

const FIRESTORE_DOC_ROOT =
  FIREBASE_PROJECT_ID && FIRESTORE_DATABASE_ID
    ? `projects/${FIREBASE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`
    : '';
const FIRESTORE_REST_BASE = FIRESTORE_DOC_ROOT
  ? `https://firestore.googleapis.com/v1/${FIRESTORE_DOC_ROOT}`
  : '';

const SEARCH_TOKEN_SECRET = crypto
  .createHash('sha256')
  .update(
    `${
      process.env.SEARCH_TOKEN_SECRET?.trim() ||
      process.env.RAZORPAY_KEY_SECRET?.trim() ||
      process.env.GEMINI_API_KEY?.trim() ||
      FIREBASE_WEB_API_KEY ||
      'leadfind-internal-fallback'
    }:leadfind-hmac-v2`
  )
  .digest('hex');

const ADMIN_EMAIL = 'vinebdigital01@gmail.com';

function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === ADMIN_EMAIL;
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  rawEmail: string;
  displayName?: string;
  emailVerified: boolean;
  idToken: string;
}

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedFirebaseCerts: Record<string, string> | null = null;
let cachedFirebaseCertsExpiresAt = 0;

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function fetchGoogleFirebaseCerts(
  forceRefresh = false
): Promise<Record<string, string> | null> {
  const now = Date.now();
  if (!forceRefresh && cachedFirebaseCerts && now < cachedFirebaseCertsExpiresAt) {
    return cachedFirebaseCerts;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(FIREBASE_CERTS_URL, { signal: controller.signal });
    if (!res.ok) return cachedFirebaseCerts;
    const certs = (await res.json()) as Record<string, string>;
    if (!certs || typeof certs !== 'object' || Object.keys(certs).length === 0) {
      return cachedFirebaseCerts;
    }
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch
      ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1])))
      : 3600;
    cachedFirebaseCerts = certs;
    cachedFirebaseCertsExpiresAt = now + maxAgeSec * 1000;
    return certs;
  } catch {
    return cachedFirebaseCerts;
  } finally {
    clearTimeout(timeout);
  }
}

async function verifyFirebaseIdTokenWithCerts(
  token: string
): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    user_id?: string;
    email?: string;
    name?: string;
    email_verified?: boolean;
    exp?: number;
    iat?: number;
    firebase?: { sign_in_provider?: string };
  };
  try {
    header = JSON.parse(decodeBase64UrlToBuffer(parts[0]).toString('utf8'));
    payload = JSON.parse(decodeBase64UrlToBuffer(parts[1]).toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  let certs = await fetchGoogleFirebaseCerts(false);
  let certPem = certs?.[header.kid];
  if (!certPem) {
    certs = await fetchGoogleFirebaseCerts(true);
    certPem = certs?.[header.kid];
  }
  if (!certPem) return null;

  const signingInput = `${parts[0]}.${parts[1]}`;
  const signature = decodeBase64UrlToBuffer(parts[2]);
  let validSig = false;
  try {
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(signingInput);
    verifier.end();
    validSig = verifier.verify(certPem, signature);
  } catch {
    return null;
  }
  if (!validSig) return null;

  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const skewSec = 120;

  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp + skewSec < nowSec) {
    return null;
  }
  if (typeof payload.iat !== 'number' || payload.iat - skewSec > nowSec) {
    return null;
  }

  const isGoogleProvider = payload.firebase?.sign_in_provider === 'google.com';
  const emailVerified = Boolean(payload.email_verified || isGoogleProvider);
  if (!emailVerified) return null;

  const rawEmail = typeof payload.email === 'string' ? payload.email.trim() : '';
  return {
    uid: payload.sub,
    email: rawEmail.toLowerCase(),
    rawEmail,
    displayName: typeof payload.name === 'string' ? payload.name.trim() : undefined,
    emailVerified,
    idToken: token,
  };
}

function extractFirebaseTokenFromRequest(req: Request): string {
  const customHeaderRaw = req.headers['x-firebase-auth'];
  const customHeader = Array.isArray(customHeaderRaw)
    ? customHeaderRaw[0]
    : customHeaderRaw;
  if (typeof customHeader === 'string') {
    const trimmed = customHeader.replace(/^Bearer\s+/i, '').trim();
    if (trimmed.split('.').length === 3) return trimmed;
  }

  const authHeaderRaw = req.headers.authorization;
  const authHeader = Array.isArray(authHeaderRaw)
    ? authHeaderRaw[0]
    : authHeaderRaw;
  if (typeof authHeader === 'string' && /^Bearer\s+/i.test(authHeader)) {
    const trimmed = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (trimmed) return trimmed;
  }
  return '';
}

async function verifyFirebaseBearerToken(req: Request): Promise<VerifiedFirebaseUser | null> {
  const token = extractFirebaseTokenFromRequest(req);
  if (!token) return null;

  // 1. Primary: Cryptographic RS256 verification via Google's official X.509 certificates
  //    (zero dependency on API key referrer rules, fast cached lookup)
  const verifiedViaCerts = await verifyFirebaseIdTokenWithCerts(token);
  if (verifiedViaCerts) return verifiedViaCerts;

  // 2. Fallback: Identity Toolkit accounts:lookup
  if (!FIREBASE_WEB_API_KEY) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_WEB_API_KEY)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
        signal: controller.signal,
      }
    );
    if (!r.ok) {
      console.warn('[auth] Identity Toolkit lookup failed with status:', r.status);
      return null;
    }
    const data = (await r.json()) as {
      users?: {
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        disabled?: boolean;
        providerUserInfo?: { providerId?: string }[];
      }[];
    };
    const u = data.users?.[0];
    const hasGoogleProvider = Boolean(
      u?.providerUserInfo?.some((p) => p.providerId === 'google.com')
    );
    const verifiedEmail = Boolean(u?.emailVerified || hasGoogleProvider);
    if (!u?.localId || u.disabled || !verifiedEmail) return null;
    const rawEmail = (u.email || '').trim();
    return {
      uid: u.localId,
      email: rawEmail.toLowerCase(),
      rawEmail,
      displayName: typeof u.displayName === 'string' ? u.displayName.trim() : undefined,
      emailVerified: verifiedEmail,
      idToken: token,
    };
  } catch (err) {
    console.warn(
      '[auth] Firebase token verification failed:',
      err instanceof Error ? err.message : 'unknown'
    );
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

interface ServerSubscriptionRecord {
  uid: string;
  email: string;
  plan: 'weekly_99' | 'monthly_199';
  amountInr: 99 | 199;
  paymentRef: string;
  paymentToken?: string;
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
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        memoryJsonStores.set(filePath, parsed as Record<string, unknown>);
        return parsed as Record<string, T>;
      }
    }
  } catch {
    // Fall back to in-memory store
  }
  const mem = memoryJsonStores.get(filePath);
  if (mem && typeof mem === 'object') {
    return { ...(mem as Record<string, T>) };
  }
  return {};
}

function writeJsonStore<T>(filePath: string, store: Record<string, T>): void {
  memoryJsonStores.set(filePath, { ...(store as Record<string, unknown>) });
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${filePath}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpFile, filePath);
  } catch {
    // Keep operating cleanly via in-memory store if filesystem is read-only
  }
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

// Authenticated Firestore REST helpers (forward caller's verified Firebase idToken; no Admin SDK keys needed)
type FsValue =
  | { stringValue: string }
  | { integerValue: string }
  | { doubleValue: number }
  | { booleanValue: boolean }
  | { timestampValue: string }
  | { nullValue: null };

interface FsDocument {
  name?: string;
  fields?: Record<string, FsValue>;
}

function decodeFsField(val?: FsValue): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return val.booleanValue;
  if ('nullValue' in val) return null;
  return undefined;
}

function decodeFsDocToMap(doc: FsDocument): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!doc.fields) return out;
  for (const [k, v] of Object.entries(doc.fields)) {
    out[k] = decodeFsField(v);
  }
  return out;
}

function formatFsErrorText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 400);
}

async function fsFetch(
  url: string,
  idToken: string,
  init: RequestInit = {}
): Promise<globalThis.Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${idToken}`,
  };
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  return fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...((init.headers as Record<string, string>) || {}),
    },
  });
}

function parseSubscriptionFromFsDoc(doc: FsDocument): ServerSubscriptionRecord | null {
  const m = decodeFsDocToMap(doc);
  const uid = typeof m.uid === 'string' ? m.uid.trim() : '';
  const plan = m.plan;
  const verifiedBy = m.verifiedBy;
  const expiresAt = typeof m.expiresAt === 'string' ? m.expiresAt : '';
  if (
    !uid ||
    (plan !== 'weekly_99' && plan !== 'monthly_199') ||
    (verifiedBy !== 'razorpay_api' && verifiedBy !== 'admin_utr_approved') ||
    !expiresAt
  ) {
    return null;
  }
  const amountInr: 99 | 199 =
    typeof m.amountInr === 'number' && (m.amountInr === 99 || m.amountInr === 199)
      ? m.amountInr
      : plan === 'weekly_99'
        ? 99
        : 199;
  return {
    uid,
    email: typeof m.email === 'string' ? m.email : '',
    plan,
    amountInr,
    paymentRef: typeof m.paymentRef === 'string' ? m.paymentRef : '',
    verifiedBy,
    activatedAt:
      typeof m.activatedAt === 'string' ? m.activatedAt : new Date().toISOString(),
    expiresAt,
    updatedAt:
      typeof m.updatedAt === 'string' ? m.updatedAt : new Date().toISOString(),
  };
}

function parsePaymentRequestFromFsDoc(doc: FsDocument): PaymentUtrRequest | null {
  const m = decodeFsDocToMap(doc);
  const utr = typeof m.utr === 'string' ? m.utr.trim() : '';
  const uid = typeof m.uid === 'string' ? m.uid.trim() : '';
  const plan = m.plan;
  const status = m.status;
  if (
    !utr ||
    !uid ||
    (plan !== 'weekly_99' && plan !== 'monthly_199') ||
    (status !== 'pending' && status !== 'approved' && status !== 'rejected')
  ) {
    return null;
  }
  const amountInr: 99 | 199 =
    typeof m.amountInr === 'number' && (m.amountInr === 99 || m.amountInr === 199)
      ? m.amountInr
      : plan === 'weekly_99'
        ? 99
        : 199;
  return {
    utr,
    uid,
    email: typeof m.email === 'string' ? m.email : '',
    plan,
    amountInr,
    status,
    note: typeof m.note === 'string' ? m.note : undefined,
    submittedAt:
      typeof m.submittedAt === 'string' ? m.submittedAt : new Date().toISOString(),
    reviewedAt: typeof m.reviewedAt === 'string' ? m.reviewedAt : undefined,
    reviewedBy: typeof m.reviewedBy === 'string' ? m.reviewedBy : undefined,
  };
}

function isValidUnexpiredSubscription(record?: ServerSubscriptionRecord | null): record is ServerSubscriptionRecord {
  if (!record) return false;
  if (
    (record.plan !== 'weekly_99' && record.plan !== 'monthly_199') ||
    !record.expiresAt ||
    (record.verifiedBy !== 'razorpay_api' && record.verifiedBy !== 'admin_utr_approved')
  ) {
    return false;
  }
  const expiresMs = new Date(record.expiresAt).getTime();
  return Number.isFinite(expiresMs) && expiresMs > Date.now();
}

function getActiveSubscription(uid?: string | null): ServerSubscriptionRecord | null {
  if (!uid || typeof uid !== 'string') return null;
  const cleanUid = uid.trim();
  if (!cleanUid) return null;
  const store = readSubscriptions();
  const record = store[cleanUid];
  if (!record) return null;
  if (!isValidUnexpiredSubscription(record)) {
    delete store[cleanUid];
    try {
      writeSubscriptions(store);
    } catch {
      // Ignore cleanup errors
    }
    return null;
  }
  return record;
}

async function getActiveSubscriptionAsync(
  uid?: string | null,
  idToken?: string | null
): Promise<ServerSubscriptionRecord | null> {
  if (!uid || typeof uid !== 'string') return null;
  const cleanUid = uid.trim();
  if (!cleanUid) return null;

  if (FIRESTORE_REST_BASE && idToken) {
    try {
      const r = await fsFetch(
        `${FIRESTORE_REST_BASE}/subscriptions/${encodeURIComponent(cleanUid)}`,
        idToken
      );
      if (r.ok) {
        const doc = (await r.json()) as FsDocument;
        const parsed = parseSubscriptionFromFsDoc(doc);
        if (isValidUnexpiredSubscription(parsed)) {
          const store = readSubscriptions();
          store[cleanUid] = parsed;
          writeSubscriptions(store);
          return parsed;
        }
        return null;
      }
      if (r.status === 404) {
        // Authoritatively removed from Firestore: purge stale admin_utr_approved cache, preserve local razorpay_api if valid
        const store = readSubscriptions();
        const localRec = store[cleanUid];
        if (localRec && localRec.verifiedBy === 'razorpay_api' && isValidUnexpiredSubscription(localRec)) {
          return localRec;
        }
        if (localRec) {
          delete store[cleanUid];
          writeSubscriptions(store);
        }
        return null;
      }
    } catch {
      // Fall through to local fallback on transient network error
    }
  }

  return getActiveSubscription(cleanUid);
}

async function saveSubscriptionToFirestore(
  record: ServerSubscriptionRecord,
  idToken: string
): Promise<{ ok: boolean; error?: string }> {
  if (!FIRESTORE_REST_BASE || !idToken) {
    return { ok: false, error: 'Firestore database configuration is missing on server.' };
  }
  try {
    const r = await fsFetch(`${FIRESTORE_REST_BASE}:commit`, idToken, {
      method: 'POST',
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: `${FIRESTORE_DOC_ROOT}/subscriptions/${record.uid}`,
              fields: {
                uid: { stringValue: record.uid },
                email: { stringValue: record.email },
                plan: { stringValue: record.plan },
                amountInr: { integerValue: String(record.amountInr) },
                paymentRef: { stringValue: record.paymentRef },
                verifiedBy: { stringValue: record.verifiedBy },
                activatedAt: { stringValue: record.activatedAt },
                expiresAt: { stringValue: record.expiresAt },
              },
            },
            updateTransforms: [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
      }),
    });
    if (!r.ok) {
      const errText = await r.text().catch(() => '');
      console.error(
        `[Firestore] saveSubscriptionToFirestore failed (${r.status}): ${formatFsErrorText(errText)}`
      );
      return { ok: false, error: `Firestore rejected subscription write (${r.status}).` };
    }
    const store = readSubscriptions();
    store[record.uid] = record;
    writeSubscriptions(store);
    return { ok: true };
  } catch (err) {
    console.error('[Firestore] saveSubscriptionToFirestore error:', err);
    return { ok: false, error: err instanceof Error ? err.message : 'Network error saving subscription.' };
  }
}

async function deleteSubscriptionFromFirestore(
  uid: string,
  idToken: string
): Promise<void> {
  const store = readSubscriptions();
  if (store[uid]) {
    delete store[uid];
    writeSubscriptions(store);
  }
  if (!FIRESTORE_REST_BASE || !idToken) return;
  try {
    await fsFetch(
      `${FIRESTORE_REST_BASE}/subscriptions/${encodeURIComponent(uid)}`,
      idToken,
      { method: 'DELETE' }
    );
  } catch {
    // Ignore network errors
  }
}

async function listActiveSubscriptionsAsync(
  idToken: string
): Promise<ServerSubscriptionRecord[]> {
  const merged = new Map<string, ServerSubscriptionRecord>();
  if (FIRESTORE_REST_BASE && idToken) {
    try {
      const r = await fsFetch(`${FIRESTORE_REST_BASE}:runQuery`, idToken, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'subscriptions' }],
            limit: 200,
          },
        }),
      });
      if (r.ok) {
        const rows = (await r.json()) as { document?: FsDocument }[];
        for (const row of rows) {
          if (!row.document) continue;
          const parsed = parseSubscriptionFromFsDoc(row.document);
          if (isValidUnexpiredSubscription(parsed)) {
            merged.set(parsed.uid, parsed);
          }
        }
        return Array.from(merged.values());
      }
      const errText = await r.text().catch(() => '');
      console.error(
        `[Firestore] listActiveSubscriptionsAsync failed (${r.status}): ${formatFsErrorText(errText)}`
      );
    } catch (err) {
      console.error('[Firestore] listActiveSubscriptionsAsync error:', err);
    }
  }
  for (const sub of Object.values(readSubscriptions())) {
    if (isValidUnexpiredSubscription(sub)) {
      merged.set(sub.uid, sub);
    }
  }
  return Array.from(merged.values());
}

async function getPaymentRequestAsync(
  utr: string,
  idToken: string
): Promise<PaymentUtrRequest | null> {
  if (FIRESTORE_REST_BASE && idToken) {
    try {
      const r = await fsFetch(
        `${FIRESTORE_REST_BASE}/payment_requests/${encodeURIComponent(utr)}`,
        idToken
      );
      if (r.ok) {
        const doc = (await r.json()) as FsDocument;
        return parsePaymentRequestFromFsDoc(doc);
      }
      if (r.status === 404) {
        return null;
      }
    } catch {
      // Fallback to local store
    }
  }
  return readPaymentRequests()[utr] ?? null;
}

async function listPaymentRequestsAsync(
  idToken: string
): Promise<PaymentUtrRequest[]> {
  if (FIRESTORE_REST_BASE && idToken) {
    try {
      const r = await fsFetch(`${FIRESTORE_REST_BASE}:runQuery`, idToken, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'payment_requests' }],
            limit: 200,
          },
        }),
      });
      if (r.ok) {
        const rows = (await r.json()) as { document?: FsDocument }[];
        const parsed = rows
          .map((row) => (row.document ? parsePaymentRequestFromFsDoc(row.document) : null))
          .filter((row): row is PaymentUtrRequest => row !== null);
        parsed.sort(
          (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
        );
        return parsed;
      }
      const errText = await r.text().catch(() => '');
      console.error(
        `[Firestore] listPaymentRequestsAsync failed (${r.status}): ${formatFsErrorText(errText)}`
      );
    } catch (err) {
      console.error('[Firestore] listPaymentRequestsAsync error:', err);
    }
  }
  return Object.values(readPaymentRequests()).sort(
    (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
  );
}

async function listUserPaymentRequestsAsync(
  uid: string,
  idToken: string
): Promise<PaymentUtrRequest[]> {
  if (FIRESTORE_REST_BASE && idToken) {
    try {
      const r = await fsFetch(`${FIRESTORE_REST_BASE}:runQuery`, idToken, {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'payment_requests' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'uid' },
                op: 'EQUAL',
                value: { stringValue: uid },
              },
            },
            limit: 50,
          },
        }),
      });
      if (r.ok) {
        const rows = (await r.json()) as { document?: FsDocument }[];
        const parsed = rows
          .map((row) => (row.document ? parsePaymentRequestFromFsDoc(row.document) : null))
          .filter((item): item is PaymentUtrRequest => item !== null);
        parsed.sort(
          (a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime()
        );
        return parsed;
      }
    } catch {
      // Fallback to local store
    }
  }
  const local = Object.values(readPaymentRequests()).filter((r) => r.uid === uid);
  local.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
  return local;
}

async function createPaymentRequestInFirestore(
  entry: PaymentUtrRequest,
  idToken: string
): Promise<{ ok: boolean; alreadyExists?: boolean }> {
  if (FIRESTORE_REST_BASE && idToken) {
    try {
      const r = await fsFetch(`${FIRESTORE_REST_BASE}:commit`, idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/payment_requests/${entry.utr}`,
                fields: {
                  utr: { stringValue: entry.utr },
                  uid: { stringValue: entry.uid },
                  email: { stringValue: entry.email },
                  plan: { stringValue: entry.plan },
                  amountInr: { integerValue: String(entry.amountInr) },
                  status: { stringValue: 'pending' },
                },
              },
              updateTransforms: [
                { fieldPath: 'submittedAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      if (r.status === 409) {
        return { ok: false, alreadyExists: true };
      }
      if (!r.ok) {
        const errText = await r.text().catch(() => '');
        if (errText.includes('ALREADY_EXISTS') || errText.includes('FAILED_PRECONDITION')) {
          return { ok: false, alreadyExists: true };
        }
        return { ok: false };
      }
    } catch {
      return { ok: false };
    }
  }
  const requests = readPaymentRequests();
  if (requests[entry.utr]) {
    return { ok: false, alreadyExists: true };
  }
  requests[entry.utr] = entry;
  writePaymentRequests(requests);
  return { ok: true };
}

async function updatePaymentRequestStatusInFirestore(
  utr: string,
  patch: {
    status: 'approved' | 'rejected';
    reviewedAt: string;
    reviewedBy: string;
    note?: string;
  },
  idToken: string,
  fallbackEntry?: PaymentUtrRequest
): Promise<boolean> {
  const requests = readPaymentRequests();
  if (requests[utr]) {
    requests[utr] = {
      ...requests[utr],
      status: patch.status,
      reviewedAt: patch.reviewedAt,
      reviewedBy: patch.reviewedBy,
      ...(patch.note !== undefined ? { note: patch.note } : {}),
    };
    writePaymentRequests(requests);
  }
  if (!FIRESTORE_REST_BASE || !idToken) return false;
  const fieldPaths = ['status', 'reviewedAt', 'reviewedBy'];
  const fields: Record<string, FsValue> = {
    status: { stringValue: patch.status },
    reviewedAt: { stringValue: patch.reviewedAt },
    reviewedBy: { stringValue: patch.reviewedBy },
  };
  if (patch.note !== undefined) {
    fieldPaths.push('note');
    fields.note = { stringValue: patch.note };
  }
  try {
    const r = await fsFetch(`${FIRESTORE_REST_BASE}:commit`, idToken, {
      method: 'POST',
      body: JSON.stringify({
        writes: [
          {
            currentDocument: { exists: true },
            updateMask: { fieldPaths },
            update: {
              name: `${FIRESTORE_DOC_ROOT}/payment_requests/${utr}`,
              fields,
            },
            updateTransforms: [
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ],
      }),
    });
    if (r.ok) return true;

    const errText = await r.text().catch(() => '');
    // If migrating a legacy /tmp-only UTR that wasn't in Firestore yet, create it as admin
    if ((r.status === 404 || r.status === 400) && fallbackEntry) {
      const submittedIso = Number.isFinite(new Date(fallbackEntry.submittedAt).getTime())
        ? new Date(fallbackEntry.submittedAt).toISOString()
        : new Date().toISOString();
      const createRes = await fsFetch(`${FIRESTORE_REST_BASE}:commit`, idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/payment_requests/${utr}`,
                fields: {
                  utr: { stringValue: fallbackEntry.utr },
                  uid: { stringValue: fallbackEntry.uid },
                  email: { stringValue: fallbackEntry.email },
                  plan: { stringValue: fallbackEntry.plan },
                  amountInr: { integerValue: String(fallbackEntry.amountInr) },
                  status: { stringValue: patch.status },
                  submittedAt: { timestampValue: submittedIso },
                  reviewedAt: { stringValue: patch.reviewedAt },
                  reviewedBy: { stringValue: patch.reviewedBy },
                  ...(patch.note !== undefined ? { note: { stringValue: patch.note } } : {}),
                },
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      if (createRes.ok) return true;
      const createErr = await createRes.text().catch(() => '');
      console.error(
        `[Firestore] updatePaymentRequestStatusInFirestore fallback create failed (${createRes.status}): ${formatFsErrorText(createErr)}`
      );
      return false;
    }

    console.error(
      `[Firestore] updatePaymentRequestStatusInFirestore failed (${r.status}): ${formatFsErrorText(errText)}`
    );
    return false;
  } catch (err) {
    console.error('[Firestore] updatePaymentRequestStatusInFirestore error:', err);
    return false;
  }
}

interface UserQuotaFsState {
  exists: boolean;
  freeSearchesUsed: number;
  freeQuotaResetAtMs: number | null;
  paidSearchesUsed: number;
  paidQuotaResetAtMs: number | null;
}

async function getUserQuotaFromFirestore(
  uid: string,
  idToken: string
): Promise<UserQuotaFsState | null> {
  if (!FIRESTORE_REST_BASE || !idToken || !uid) return null;
  try {
    const r = await fsFetch(
      `${FIRESTORE_REST_BASE}/users/${encodeURIComponent(uid)}`,
      idToken
    );
    if (r.status === 404) {
      return {
        exists: false,
        freeSearchesUsed: 0,
        freeQuotaResetAtMs: null,
        paidSearchesUsed: 0,
        paidQuotaResetAtMs: null,
      };
    }
    if (!r.ok) return null;
    const doc = (await r.json()) as FsDocument;
    const m = decodeFsDocToMap(doc);
    const usedRaw = typeof m.freeSearchesUsed === 'number' ? Math.floor(m.freeSearchesUsed) : 0;
    const resetStr = typeof m.freeQuotaResetAt === 'string' ? m.freeQuotaResetAt : '';
    const resetMs = resetStr ? Date.parse(resetStr) : Number.NaN;
    const paidUsedRaw =
      typeof m.paidSearchesUsed === 'number' ? Math.floor(m.paidSearchesUsed) : 0;
    const paidResetStr = typeof m.paidQuotaResetAt === 'string' ? m.paidQuotaResetAt : '';
    const paidResetMs = paidResetStr ? Date.parse(paidResetStr) : Number.NaN;
    return {
      exists: true,
      freeSearchesUsed: Math.max(0, Math.min(FREE_DAILY_SEARCH_LIMIT, usedRaw)),
      freeQuotaResetAtMs: Number.isFinite(resetMs) ? resetMs : null,
      paidSearchesUsed: Math.max(0, Math.min(PAID_SEARCH_DAILY_LIMIT, paidUsedRaw)),
      paidQuotaResetAtMs: Number.isFinite(paidResetMs) ? paidResetMs : null,
    };
  } catch {
    return null;
  }
}

async function syncUserQuotaToFirestore(params: {
  uid: string;
  email: string;
  displayName?: string;
  freeSearchesUsed: number;
  nextResetAtMs: number;
  idToken: string;
  fsState: UserQuotaFsState | null;
}): Promise<void> {
  if (!FIRESTORE_REST_BASE || !params.idToken || !params.uid) return;
  const clampedUsed = Math.max(0, Math.min(FREE_DAILY_SEARCH_LIMIT, Math.floor(params.freeSearchesUsed)));
  const resetIso = new Date(
    Math.max(Date.now() + 60 * 1000, params.nextResetAtMs)
  ).toISOString();

  try {
    if (!params.fsState || !params.fsState.exists) {
      await fsFetch(`${FIRESTORE_REST_BASE}:commit`, params.idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/users/${params.uid}`,
                fields: {
                  uid: { stringValue: params.uid },
                  email: { stringValue: params.email },
                  displayName: { stringValue: (params.displayName || 'Agency User').slice(0, 120) },
                  freeSearchesUsed: { integerValue: String(Math.min(1, clampedUsed)) },
                  freeQuotaResetAt: { timestampValue: resetIso },
                  plan: { stringValue: 'free' },
                  planExpiresAt: { nullValue: null },
                  lastPaymentRef: { nullValue: null },
                },
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      return;
    }

    const now = Date.now();
    const isExpiredReset =
      params.fsState.freeQuotaResetAtMs !== null && params.fsState.freeQuotaResetAtMs <= now;

    if (isExpiredReset) {
      await fsFetch(`${FIRESTORE_REST_BASE}:commit`, params.idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: true },
              updateMask: { fieldPaths: ['freeSearchesUsed', 'freeQuotaResetAt'] },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/users/${params.uid}`,
                fields: {
                  freeSearchesUsed: { integerValue: String(Math.min(1, clampedUsed)) },
                  freeQuotaResetAt: { timestampValue: resetIso },
                },
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      return;
    }

    if (clampedUsed > params.fsState.freeSearchesUsed && params.fsState.freeSearchesUsed < FREE_DAILY_SEARCH_LIMIT) {
      const nextValue = params.fsState.freeSearchesUsed + 1;
      const keepExistingFutureReset =
        params.fsState.freeQuotaResetAtMs !== null && params.fsState.freeQuotaResetAtMs > now + 5000;
      const effectiveResetIso = keepExistingFutureReset
        ? new Date(params.fsState.freeQuotaResetAtMs!).toISOString()
        : resetIso;

      await fsFetch(`${FIRESTORE_REST_BASE}:commit`, params.idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: true },
              updateMask: { fieldPaths: ['freeSearchesUsed', 'freeQuotaResetAt'] },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/users/${params.uid}`,
                fields: {
                  freeSearchesUsed: { integerValue: String(nextValue) },
                  freeQuotaResetAt: { timestampValue: effectiveResetIso },
                },
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
    }
  } catch (err) {
    console.warn('[Firestore] syncUserQuotaToFirestore warning:', err);
  }
}

async function syncUserPaidQuotaToFirestore(params: {
  uid: string;
  email: string;
  displayName?: string;
  paidSearchesUsed: number;
  nextResetAtMs: number;
  idToken: string;
  fsState: UserQuotaFsState | null;
}): Promise<void> {
  if (!FIRESTORE_REST_BASE || !params.idToken || !params.uid) return;
  const clampedUsed = Math.max(
    0,
    Math.min(PAID_SEARCH_DAILY_LIMIT, Math.floor(params.paidSearchesUsed))
  );
  const resetIso = new Date(
    Math.max(Date.now() + 60 * 1000, params.nextResetAtMs)
  ).toISOString();

  try {
    if (!params.fsState || !params.fsState.exists) {
      await fsFetch(`${FIRESTORE_REST_BASE}:commit`, params.idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/users/${params.uid}`,
                fields: {
                  uid: { stringValue: params.uid },
                  email: { stringValue: params.email },
                  displayName: { stringValue: (params.displayName || 'Agency User').slice(0, 120) },
                  freeSearchesUsed: { integerValue: '0' },
                  paidSearchesUsed: { integerValue: String(Math.min(1, clampedUsed)) },
                  paidQuotaResetAt: { timestampValue: resetIso },
                  plan: { stringValue: 'free' },
                  planExpiresAt: { nullValue: null },
                  lastPaymentRef: { nullValue: null },
                },
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      return;
    }

    const now = Date.now();
    const isExpiredReset =
      params.fsState.paidQuotaResetAtMs !== null && params.fsState.paidQuotaResetAtMs <= now;

    if (isExpiredReset) {
      await fsFetch(`${FIRESTORE_REST_BASE}:commit`, params.idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: true },
              updateMask: { fieldPaths: ['paidSearchesUsed', 'paidQuotaResetAt'] },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/users/${params.uid}`,
                fields: {
                  paidSearchesUsed: { integerValue: String(Math.min(1, clampedUsed)) },
                  paidQuotaResetAt: { timestampValue: resetIso },
                },
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
      return;
    }

    if (
      clampedUsed > params.fsState.paidSearchesUsed &&
      params.fsState.paidSearchesUsed < PAID_SEARCH_DAILY_LIMIT
    ) {
      const nextValue = params.fsState.paidSearchesUsed + 1;
      const keepExistingFutureReset =
        params.fsState.paidQuotaResetAtMs !== null && params.fsState.paidQuotaResetAtMs > now + 5000;
      const effectiveResetIso = keepExistingFutureReset
        ? new Date(params.fsState.paidQuotaResetAtMs!).toISOString()
        : resetIso;

      await fsFetch(`${FIRESTORE_REST_BASE}:commit`, params.idToken, {
        method: 'POST',
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: true },
              updateMask: { fieldPaths: ['paidSearchesUsed', 'paidQuotaResetAt'] },
              update: {
                name: `${FIRESTORE_DOC_ROOT}/users/${params.uid}`,
                fields: {
                  paidSearchesUsed: { integerValue: String(nextValue) },
                  paidQuotaResetAt: { timestampValue: effectiveResetIso },
                },
              },
              updateTransforms: [
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
            },
          ],
        }),
      });
    }
  } catch (err) {
    console.warn('[Firestore] syncUserPaidQuotaToFirestore warning:', err);
  }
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

const CURRENT_FREE_RESET_VERSION = 2;

interface SearchRateLimitRecord {
  dailyCount: number;
  paidDailyCount?: number;
  lastResetAtMs: number;
  nextResetAtMs: number;
  paidNextResetAtMs?: number;
  hourlyTimestamps: number[];
  resetVersion?: number;
  lastSearchAtMs?: number;
  lockedTzOffsetMinutes?: number;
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
      lockedTzOffsetMinutes: tzOffsetMinutes,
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
    const lockedTz =
      typeof raw.lockedTzOffsetMinutes === 'number'
        ? raw.lockedTzOffsetMinutes
        : tzOffsetMinutes;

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
            : computeNextMidnightMs(now, lockedTz),
        hourlyTimestamps: [],
        resetVersion: CURRENT_FREE_RESET_VERSION,
        lockedTzOffsetMinutes: lockedTz,
      };
      changed = true;
    } else {
      record = {
        dailyCount: rawDaily,
        paidDailyCount:
          typeof raw.paidDailyCount === 'number' && raw.paidDailyCount >= 0
            ? Math.floor(raw.paidDailyCount)
            : 0,
        lastResetAtMs:
          typeof raw.lastResetAtMs === 'number' && Number.isFinite(raw.lastResetAtMs)
            ? raw.lastResetAtMs
            : now,
        nextResetAtMs: raw.nextResetAtMs,
        paidNextResetAtMs:
          typeof raw.paidNextResetAtMs === 'number' && Number.isFinite(raw.paidNextResetAtMs)
            ? raw.paidNextResetAtMs
            : raw.nextResetAtMs,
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
        lockedTzOffsetMinutes: lockedTz,
      };
      if (rawVersion < CURRENT_FREE_RESET_VERSION) {
        changed = true;
      }
    }
  } else {
    const initialNextMidnight = computeNextMidnightMs(now, tzOffsetMinutes);
    record = {
      dailyCount: 0,
      paidDailyCount: 0,
      lastResetAtMs: now,
      nextResetAtMs: initialNextMidnight,
      paidNextResetAtMs: initialNextMidnight,
      hourlyTimestamps: [],
      resetVersion: CURRENT_FREE_RESET_VERSION,
      lockedTzOffsetMinutes: tzOffsetMinutes,
    };
    changed = true;
  }

  // Daily 12:00 AM reset applies to ALL users (both free and paid),
  // using lockedTzOffsetMinutes to prevent timezone spoofing resets.
  if (now >= record.nextResetAtMs) {
    const effectiveTz =
      record.dailyCount === 0
        ? tzOffsetMinutes
        : record.lockedTzOffsetMinutes ?? tzOffsetMinutes;
    const rolledResetAtMs = Math.max(
      now + MIN_DAILY_RESET_INTERVAL_MS,
      computeNextMidnightMs(now, effectiveTz)
    );
    record = {
      ...record,
      dailyCount: 0,
      paidDailyCount:
        typeof record.paidNextResetAtMs === 'number' && now < record.paidNextResetAtMs
          ? record.paidDailyCount ?? 0
          : 0,
      lastResetAtMs: now,
      nextResetAtMs: rolledResetAtMs,
      paidNextResetAtMs:
        typeof record.paidNextResetAtMs === 'number' && now < record.paidNextResetAtMs
          ? record.paidNextResetAtMs
          : rolledResetAtMs,
      hourlyTimestamps: record.hourlyTimestamps.filter(
        (ts) => ts > now - SEARCH_WINDOW_MS && ts <= now + 1000
      ),
      resetVersion: CURRENT_FREE_RESET_VERSION,
      lockedTzOffsetMinutes: effectiveTz,
    };
    changed = true;
  }

  if (typeof record.paidNextResetAtMs === 'number' && now >= record.paidNextResetAtMs) {
    const effectiveTz = record.lockedTzOffsetMinutes ?? tzOffsetMinutes;
    record.paidDailyCount = 0;
    record.paidNextResetAtMs = Math.max(
      now + MIN_DAILY_RESET_INTERVAL_MS,
      computeNextMidnightMs(now, effectiveTz)
    );
    changed = true;
  }

  store[rateKey] = record;
  return { record, changed };
}

// HMAC-signed HttpOnly quota cookie so multi-instance / serverless cold starts enforce both free & paid fair-use limits
interface SignedQuotaCookiePayload {
  uid: string;
  dailyCount: number;
  lastResetAtMs: number;
  nextResetAtMs: number;
  lastSearchAtMs?: number;
  paidDailyCount?: number;
  paidNextResetAtMs?: number;
  paidHourlyTsSec?: number[];
}

function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

function readSignedQuotaCookie(req: Request, uid: string): SignedQuotaCookiePayload | null {
  try {
    const raw = parseCookies(req).lf_q;
    if (!raw) return null;
    const dot = raw.lastIndexOf('.');
    if (dot <= 0) return null;
    const b64 = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    const expectedSig = crypto
      .createHmac('sha256', SEARCH_TOKEN_SECRET)
      .update(b64)
      .digest('hex')
      .slice(0, 24);
    if (
      sig.length !== expectedSig.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
    ) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as SignedQuotaCookiePayload;
    const now = Date.now();
    const freeValid = typeof parsed?.nextResetAtMs === 'number' && now < parsed.nextResetAtMs;
    const paidValid =
      typeof parsed?.paidNextResetAtMs === 'number' && now < parsed.paidNextResetAtMs;
    if (
      !parsed ||
      parsed.uid !== uid ||
      typeof parsed.dailyCount !== 'number' ||
      (!freeValid && !paidValid)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function setSignedQuotaCookie(
  res: Response,
  req: Request,
  payload: SignedQuotaCookiePayload
): void {
  try {
    const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', SEARCH_TOKEN_SECRET)
      .update(b64)
      .digest('hex')
      .slice(0, 24);
    const maxAgeSec = Math.max(60, Math.ceil((payload.nextResetAtMs - Date.now()) / 1000));
    const isHttps =
      req.secure || req.headers['x-forwarded-proto'] === 'https' || IS_SERVERLESS;
    const cookieParts = [
      `lf_q=${b64}.${sig}`,
      'Path=/',
      `Max-Age=${maxAgeSec}`,
      'HttpOnly',
      'SameSite=Lax',
    ];
    if (isHttps) cookieParts.push('Secure');
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  } catch {
    // Ignore cookie serialization issues
  }
}

function getSearchQuotaState(
  rateKey: string,
  isPaid: boolean,
  tzOffsetMinutes: number,
  cookieQuota?: SignedQuotaCookiePayload | null
): {
  freeDailyLimit: number;
  freeSearchesUsed: number;
  freeSearchesRemaining: number;
  nextResetAt: string;
  nextResetAtMs: number;
  lastResetAtMs: number;
  lastSearchAtMs?: number;
} {
  const now = Date.now();
  const store = readSearchRateLimits();
  const { record, changed } = syncUserLimitRecord(store, rateKey, tzOffsetMinutes, now);
  let mergedChanged = changed;
  if (cookieQuota && cookieQuota.dailyCount >= record.dailyCount && now < cookieQuota.nextResetAtMs) {
    const nextDaily = Math.min(FREE_DAILY_SEARCH_LIMIT, Math.floor(cookieQuota.dailyCount));
    if (nextDaily > record.dailyCount) {
      record.dailyCount = nextDaily;
      mergedChanged = true;
    }
    if (cookieQuota.nextResetAtMs > record.nextResetAtMs) {
      record.nextResetAtMs = cookieQuota.nextResetAtMs;
      mergedChanged = true;
    }
    if (
      typeof cookieQuota.lastSearchAtMs === 'number' &&
      (!record.lastSearchAtMs || cookieQuota.lastSearchAtMs > record.lastSearchAtMs)
    ) {
      record.lastSearchAtMs = cookieQuota.lastSearchAtMs;
      mergedChanged = true;
    }
    if (mergedChanged) {
      store[rateKey] = record;
    }
  }
  if (mergedChanged) {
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
    nextResetAtMs: record.nextResetAtMs,
    lastResetAtMs: record.lastResetAtMs,
    lastSearchAtMs: record.lastSearchAtMs,
  };
}

function getClientIp(req: Request): string {
  const realIp = req.headers['x-real-ip'];
  if (IS_SERVERLESS && typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  if (!IS_SERVERLESS && req.socket?.remoteAddress) {
    return req.socket.remoteAddress.trim();
  }
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
}

function hashUidTag(uid: string): string {
  return crypto.createHash('sha256').update(uid).digest('hex').slice(0, 12);
}

function createSignedSearchToken(uid: string): string {
  const exp = Date.now() + 60 * 1000;
  const nonce = crypto.randomBytes(8).toString('hex');
  const uidTag = hashUidTag(uid);
  const payload = `${exp}.${nonce}.${uidTag}`;
  const sig = crypto
    .createHmac('sha256', SEARCH_TOKEN_SECRET)
    .update(payload)
    .digest('hex')
    .slice(0, 24);
  return `${payload}.${sig}`;
}

function verifySearchTokenForUid(
  token: unknown,
  uid: string,
  options: { consume: boolean; scope?: string }
): boolean {
  if (!token || typeof token !== 'string' || !uid) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [expStr, nonce, uidTag, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp <= Date.now() || !nonce || !uidTag || !sig) {
    return false;
  }
  if (uidTag !== hashUidTag(uid)) {
    return false;
  }
  const expectedSig = crypto
    .createHmac('sha256', SEARCH_TOKEN_SECRET)
    .update(`${expStr}.${nonce}.${uidTag}`)
    .digest('hex')
    .slice(0, 24);
  if (
    sig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
  ) {
    return false;
  }
  const scopedNonce = `${options.scope || 'default'}:${nonce}`;
  if (consumedSearchNonces.has(scopedNonce)) {
    return false;
  }
  if (options.consume) {
    consumedSearchNonces.add(scopedNonce);
    if (consumedSearchNonces.size > 1000) {
      const first = consumedSearchNonces.values().next().value;
      if (first) consumedSearchNonces.delete(first);
    }
  }
  return true;
}

function consumeSearchRateLimit(
  rateKey: string,
  isPaid: boolean,
  tzOffsetMinutes: number,
  uidForToken: string,
  clientIp?: string,
  cookieQuota?: SignedQuotaCookiePayload | null
): {
  allowed: boolean;
  dailyLimitReached?: boolean;
  paidFairUseLimitReached?: boolean;
  retryAfterSeconds: number;
  freeSearchesUsed: number;
  freeSearchesRemaining: number;
  paidSearchesUsed?: number;
  paidSearchesRemaining?: number;
  paidNextResetAtMs?: number;
  paidHourlyTsSec?: number[];
  nextResetAt: string;
  nextResetAtMs: number;
  lastResetAtMs: number;
  lastSearchAtMs?: number;
  searchToken?: string;
  error?: string;
} {
  const now = Date.now();
  const store = readSearchRateLimits();
  const { record } = syncUserLimitRecord(store, rateKey, tzOffsetMinutes, now);

  // Merge signed browser cookie / Firestore state if container restarted or hit another serverless instance
  if (cookieQuota && cookieQuota.dailyCount > record.dailyCount && now < cookieQuota.nextResetAtMs) {
    record.dailyCount = Math.min(FREE_DAILY_SEARCH_LIMIT, Math.floor(cookieQuota.dailyCount));
    record.nextResetAtMs = Math.max(record.nextResetAtMs, cookieQuota.nextResetAtMs);
  }
  const nextResetIso = new Date(record.nextResetAtMs).toISOString();

  if (!isPaid) {
    // Secondary IP guard to deter multi-account throwaway Gmail farming
    const ipKey = clientIp && clientIp !== 'unknown' ? `ip:${clientIp}` : '';
    if (ipKey) {
      const { record: ipRec } = syncUserLimitRecord(store, ipKey, tzOffsetMinutes, now);
      if (ipRec.dailyCount >= FREE_DAILY_IP_SEARCH_LIMIT) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((ipRec.nextResetAtMs - now) / 1000)),
          freeSearchesUsed: record.dailyCount,
          freeSearchesRemaining: Math.max(0, FREE_DAILY_SEARCH_LIMIT - record.dailyCount),
          nextResetAt: nextResetIso,
          nextResetAtMs: record.nextResetAtMs,
          lastResetAtMs: record.lastResetAtMs,
        };
      }
    }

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
        nextResetAtMs: record.nextResetAtMs,
        lastResetAtMs: record.lastResetAtMs,
      };
    }

    record.dailyCount += 1;
    record.lastSearchAtMs = now;
    store[rateKey] = record;
    if (ipKey && store[ipKey] && !Array.isArray(store[ipKey])) {
      (store[ipKey] as SearchRateLimitRecord).dailyCount += 1;
      (store[ipKey] as SearchRateLimitRecord).lastSearchAtMs = now;
    }
    try {
      writeSearchRateLimits(store);
    } catch {
      // Ignore write error
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      freeSearchesUsed: record.dailyCount,
      freeSearchesRemaining: Math.max(0, FREE_DAILY_SEARCH_LIMIT - record.dailyCount),
      nextResetAt: nextResetIso,
      nextResetAtMs: record.nextResetAtMs,
      lastResetAtMs: record.lastResetAtMs,
      lastSearchAtMs: record.lastSearchAtMs,
      searchToken: createSignedSearchToken(uidForToken),
    };
  }

  // Paid plan fair-use anti-abuse protection (cooldown + per-minute burst + hourly + daily cap)
  let paidDailyCount = Math.max(0, Math.floor(record.paidDailyCount ?? 0));
  let paidNextResetAtMs =
    typeof record.paidNextResetAtMs === 'number' && record.paidNextResetAtMs > now
      ? record.paidNextResetAtMs
      : record.nextResetAtMs;

  if (
    cookieQuota &&
    typeof cookieQuota.paidDailyCount === 'number' &&
    typeof cookieQuota.paidNextResetAtMs === 'number' &&
    now < cookieQuota.paidNextResetAtMs
  ) {
    paidDailyCount = Math.max(
      paidDailyCount,
      Math.min(PAID_SEARCH_DAILY_LIMIT, Math.floor(cookieQuota.paidDailyCount))
    );
    paidNextResetAtMs = Math.max(paidNextResetAtMs, cookieQuota.paidNextResetAtMs);
  }

  const mergedLastSearchMs = Math.max(
    record.lastSearchAtMs ?? 0,
    typeof cookieQuota?.lastSearchAtMs === 'number' ? cookieQuota.lastSearchAtMs : 0
  );

  // Merge sliding 1-hour search timestamps from store + signed cookie
  const mergedTsSet = new Set<number>();
  for (const ts of record.hourlyTimestamps) {
    if (ts > now - SEARCH_WINDOW_MS && ts <= now + 1000) {
      mergedTsSet.add(Math.floor(ts / 1000) * 1000);
    }
  }
  if (Array.isArray(cookieQuota?.paidHourlyTsSec)) {
    for (const sec of cookieQuota.paidHourlyTsSec) {
      if (typeof sec === 'number' && Number.isFinite(sec)) {
        const ms = Math.floor(sec) * 1000;
        if (ms > now - SEARCH_WINDOW_MS && ms <= now + 1000) {
          mergedTsSet.add(ms);
        }
      }
    }
  }
  const hourlyTimestamps = Array.from(mergedTsSet).sort((a, b) => a - b);
  const lastMinuteTimestamps = hourlyTimestamps.filter((ts) => ts > now - MINUTE_MS);
  const currentHourlyTsSec = hourlyTimestamps
    .slice(-PAID_SEARCH_HOURLY_LIMIT)
    .map((ts) => Math.floor(ts / 1000));
  const paidNextResetIso = new Date(paidNextResetAtMs).toISOString();

  const buildPaidDenied = (retryAfterSeconds: number, error: string) => ({
    allowed: false,
    dailyLimitReached: false,
    paidFairUseLimitReached: true,
    retryAfterSeconds: Math.max(1, retryAfterSeconds),
    freeSearchesUsed: 0,
    freeSearchesRemaining: FREE_DAILY_SEARCH_LIMIT,
    paidSearchesUsed: paidDailyCount,
    paidSearchesRemaining: Math.max(0, PAID_SEARCH_DAILY_LIMIT - paidDailyCount),
    paidNextResetAtMs,
    paidHourlyTsSec: currentHourlyTsSec,
    nextResetAt: paidNextResetIso,
    nextResetAtMs: paidNextResetAtMs,
    lastResetAtMs: record.lastResetAtMs,
    lastSearchAtMs: mergedLastSearchMs || undefined,
    error,
  });

  // 1. Short cooldown to stop automated scraping loops
  if (mergedLastSearchMs > 0 && now - mergedLastSearchMs < PAID_SEARCH_COOLDOWN_MS) {
    const waitSec = Math.max(1, Math.ceil((PAID_SEARCH_COOLDOWN_MS - (now - mergedLastSearchMs)) / 1000));
    return buildPaidDenied(
      waitSec,
      `Please wait ${waitSec}s before starting another scan (anti-abuse cooldown).`
    );
  }

  // 2. Per-minute burst guard (per account + per IP)
  if (lastMinuteTimestamps.length >= PAID_SEARCH_PER_MINUTE_LIMIT) {
    const oldestMinTs = lastMinuteTimestamps[0] ?? now;
    const waitSec = Math.max(1, Math.ceil((oldestMinTs + MINUTE_MS - now) / 1000));
    return buildPaidDenied(
      waitSec,
      `Scan pace limit reached (${PAID_SEARCH_PER_MINUTE_LIMIT} scans/minute). Please wait ${formatRetryWait(waitSec)} and try again.`
    );
  }
  const ipTag = clientIp && clientIp !== 'unknown' ? clientIp : '';
  if (ipTag) {
    const ipBurst = enforceMultiWindowLimit([
      {
        key: `paid_search_ip_min:${ipTag}`,
        max: PAID_SEARCH_IP_PER_MINUTE_LIMIT,
        windowMs: MINUTE_MS,
        label: 'minute',
      },
      {
        key: `paid_search_ip_hr:${ipTag}`,
        max: PAID_SEARCH_IP_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      },
    ]);
    if (!ipBurst.allowed) {
      return buildPaidDenied(
        ipBurst.retryAfterSeconds,
        `High scan activity detected from this network. Please wait ${formatRetryWait(ipBurst.retryAfterSeconds)} and try again.`
      );
    }
  }

  // 3. Hourly fair-use cap per paid account
  if (hourlyTimestamps.length >= PAID_SEARCH_HOURLY_LIMIT) {
    const oldestHrTs = hourlyTimestamps[0] ?? now;
    const waitSec = Math.max(1, Math.ceil((oldestHrTs + SEARCH_WINDOW_MS - now) / 1000));
    return buildPaidDenied(
      waitSec,
      `Hourly fair-use limit reached (${PAID_SEARCH_HOURLY_LIMIT} scans/hour). Please try again in ${formatRetryWait(waitSec)}.`
    );
  }

  // 4. Daily fair-use cap per paid account (resets at 12:00 AM, persisted in Firestore)
  if (paidDailyCount >= PAID_SEARCH_DAILY_LIMIT) {
    const waitSec = Math.max(1, Math.ceil((paidNextResetAtMs - now) / 1000));
    return buildPaidDenied(
      waitSec,
      `Daily fair-use limit reached (${PAID_SEARCH_DAILY_LIMIT} scans/day). Your limit resets automatically at 12:00 AM.`
    );
  }

  paidDailyCount += 1;
  hourlyTimestamps.push(now);
  const prunedHourly = hourlyTimestamps.slice(-PAID_SEARCH_HOURLY_LIMIT);
  const updatedHourlyTsSec = prunedHourly.map((ts) => Math.floor(ts / 1000));

  record.paidDailyCount = paidDailyCount;
  record.paidNextResetAtMs = paidNextResetAtMs;
  record.hourlyTimestamps = prunedHourly;
  record.lastSearchAtMs = now;
  store[rateKey] = record;
  try {
    writeSearchRateLimits(store);
  } catch {
    // Ignore write error
  }

  return {
    allowed: true,
    retryAfterSeconds: 0,
    freeSearchesUsed: 0,
    freeSearchesRemaining: FREE_DAILY_SEARCH_LIMIT,
    paidSearchesUsed: paidDailyCount,
    paidSearchesRemaining: Math.max(0, PAID_SEARCH_DAILY_LIMIT - paidDailyCount),
    paidNextResetAtMs,
    paidHourlyTsSec: updatedHourlyTsSec,
    nextResetAt: paidNextResetIso,
    nextResetAtMs: paidNextResetAtMs,
    lastResetAtMs: record.lastResetAtMs,
    lastSearchAtMs: now,
    searchToken: createSignedSearchToken(uidForToken),
  };
}

function hasActiveFreeEnrichmentAccess(
  uid: string | undefined,
  tzOffsetMinutes: number,
  cookieQuota?: SignedQuotaCookiePayload | null
): boolean {
  if (!uid) return false;
  const now = Date.now();
  const store = readSearchRateLimits();
  const { record, changed } = syncUserLimitRecord(store, `uid:${uid}`, tzOffsetMinutes, now);
  if (cookieQuota && cookieQuota.dailyCount >= record.dailyCount && now < cookieQuota.nextResetAtMs) {
    if (cookieQuota.dailyCount > record.dailyCount) {
      record.dailyCount = Math.min(FREE_DAILY_SEARCH_LIMIT, Math.floor(cookieQuota.dailyCount));
    }
    if (cookieQuota.nextResetAtMs > record.nextResetAtMs) {
      record.nextResetAtMs = cookieQuota.nextResetAtMs;
    }
    if (
      typeof cookieQuota.lastSearchAtMs === 'number' &&
      (!record.lastSearchAtMs || cookieQuota.lastSearchAtMs > record.lastSearchAtMs)
    ) {
      record.lastSearchAtMs = cookieQuota.lastSearchAtMs;
    }
    store[`uid:${uid}`] = record;
  }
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

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, _res, next) => {
    const anyReq = req as unknown as {
      _body?: boolean;
      readableEnded?: boolean;
      body?: unknown;
    };
    if (anyReq.readableEnded && anyReq.body !== undefined) {
      anyReq._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'leadfind-api' });
  });

  // Backend search authorization & daily 12:00 AM reset enforcement (free + paid fair-use)
  app.post('/api/search/authorize', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required to run a search.' });
      return;
    }

    const { tzOffsetMinutes: rawTz } = (req.body || {}) as {
      tzOffsetMinutes?: unknown;
    };
    const uid = verifiedUser.uid;
    const tzOffsetMinutes = normalizeTzOffsetMinutes(rawTz);
    const isPaid = Boolean(await getActiveSubscriptionAsync(uid, verifiedUser.idToken));
    const cookieQuota = readSignedQuotaCookie(req, uid);
    const fsQuota = await getUserQuotaFromFirestore(uid, verifiedUser.idToken);
    const now = Date.now();
    const fsFreeActiveWindow =
      !isPaid &&
      fsQuota &&
      fsQuota.exists &&
      fsQuota.freeSearchesUsed > 0 &&
      (fsQuota.freeQuotaResetAtMs === null || fsQuota.freeQuotaResetAtMs > now);
    const fsPaidActiveWindow =
      isPaid &&
      fsQuota &&
      fsQuota.exists &&
      fsQuota.paidSearchesUsed > 0 &&
      (fsQuota.paidQuotaResetAtMs === null || fsQuota.paidQuotaResetAtMs > now);

    const mergedExternalQuota: SignedQuotaCookiePayload | null = (() => {
      if (!fsFreeActiveWindow && !fsPaidActiveWindow) return cookieQuota;
      const fsFreeNextReset =
        fsQuota?.freeQuotaResetAtMs ?? computeNextMidnightMs(now, tzOffsetMinutes);
      const fsPaidNextReset =
        fsQuota?.paidQuotaResetAtMs ?? computeNextMidnightMs(now, tzOffsetMinutes);
      const base: SignedQuotaCookiePayload = cookieQuota
        ? { ...cookieQuota }
        : {
            uid,
            dailyCount: 0,
            lastResetAtMs: now,
            nextResetAtMs: fsFreeNextReset,
          };
      if (fsFreeActiveWindow && fsQuota) {
        base.dailyCount = Math.max(base.dailyCount, fsQuota.freeSearchesUsed);
        base.nextResetAtMs = Math.max(base.nextResetAtMs, fsFreeNextReset);
      }
      if (fsPaidActiveWindow && fsQuota) {
        base.paidDailyCount = Math.max(base.paidDailyCount ?? 0, fsQuota.paidSearchesUsed);
        base.paidNextResetAtMs = Math.max(base.paidNextResetAtMs ?? 0, fsPaidNextReset);
      }
      return base;
    })();

    const result = consumeSearchRateLimit(
      `uid:${uid}`,
      isPaid,
      tzOffsetMinutes,
      uid,
      getClientIp(req),
      mergedExternalQuota
    );

    if (!isPaid) {
      setSignedQuotaCookie(res, req, {
        uid,
        dailyCount: result.freeSearchesUsed,
        lastResetAtMs: result.lastResetAtMs,
        nextResetAtMs: result.nextResetAtMs,
        lastSearchAtMs: result.lastSearchAtMs,
      });
      await syncUserQuotaToFirestore({
        uid,
        email: verifiedUser.rawEmail || verifiedUser.email,
        displayName: verifiedUser.displayName,
        freeSearchesUsed: result.freeSearchesUsed,
        nextResetAtMs: result.nextResetAtMs,
        idToken: verifiedUser.idToken,
        fsState: fsQuota,
      });
    } else {
      setSignedQuotaCookie(res, req, {
        uid,
        dailyCount: cookieQuota?.dailyCount ?? 0,
        lastResetAtMs: result.lastResetAtMs,
        nextResetAtMs: result.paidNextResetAtMs ?? result.nextResetAtMs,
        lastSearchAtMs: result.lastSearchAtMs,
        paidDailyCount: result.paidSearchesUsed ?? 0,
        paidNextResetAtMs: result.paidNextResetAtMs ?? result.nextResetAtMs,
        paidHourlyTsSec: result.paidHourlyTsSec ?? [],
      });
      if (result.allowed && typeof result.paidSearchesUsed === 'number') {
        await syncUserPaidQuotaToFirestore({
          uid,
          email: verifiedUser.rawEmail || verifiedUser.email,
          displayName: verifiedUser.displayName,
          paidSearchesUsed: result.paidSearchesUsed,
          nextResetAtMs: result.paidNextResetAtMs ?? result.nextResetAtMs,
          idToken: verifiedUser.idToken,
          fsState: fsQuota,
        });
      }
    }

    if (!result.allowed) {
      res.setHeader('Retry-After', String(Math.max(1, result.retryAfterSeconds)));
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
        dailyLimitReached: false,
        paidFairUseLimitReached: Boolean(result.paidFairUseLimitReached),
        rateLimited: true,
        retryAfterSeconds: result.retryAfterSeconds,
        nextResetAt: result.nextResetAt,
        paidSearchesUsed: result.paidSearchesUsed,
        paidSearchesRemaining: result.paidSearchesRemaining,
        error:
          result.error ||
          'Search temporarily paused due to high scan activity. Please try again in a few minutes.',
      });
      return;
    }

    res.json({
      ok: true,
      searchToken: result.searchToken,
      freeSearchesUsed: result.freeSearchesUsed,
      freeSearchesRemaining: result.freeSearchesRemaining,
      paidSearchesUsed: result.paidSearchesUsed,
      paidSearchesRemaining: result.paidSearchesRemaining,
      nextResetAt: result.nextResetAt,
    });
  });

  // Server-authoritative payment status & daily search quota check
  app.get('/api/payments/status', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Valid Firebase session token is required.' });
      return;
    }

    const uid = verifiedUser.uid;
    const tzOffsetMinutes = normalizeTzOffsetMinutes(req.query.tzOffsetMinutes);
    const active = await getActiveSubscriptionAsync(uid, verifiedUser.idToken);
    const cookieQuota = readSignedQuotaCookie(req, uid);
    const fsQuota = await getUserQuotaFromFirestore(uid, verifiedUser.idToken);
    const now = Date.now();

    if (
      !active &&
      fsQuota &&
      fsQuota.exists &&
      fsQuota.freeQuotaResetAtMs !== null &&
      fsQuota.freeQuotaResetAtMs <= now
    ) {
      await syncUserQuotaToFirestore({
        uid,
        email: verifiedUser.rawEmail || verifiedUser.email,
        displayName: verifiedUser.displayName,
        freeSearchesUsed: 0,
        nextResetAtMs: computeNextMidnightMs(now, tzOffsetMinutes),
        idToken: verifiedUser.idToken,
        fsState: fsQuota,
      });
    } else if (
      active &&
      fsQuota &&
      fsQuota.exists &&
      fsQuota.paidQuotaResetAtMs !== null &&
      fsQuota.paidQuotaResetAtMs <= now
    ) {
      await syncUserPaidQuotaToFirestore({
        uid,
        email: verifiedUser.rawEmail || verifiedUser.email,
        displayName: verifiedUser.displayName,
        paidSearchesUsed: 0,
        nextResetAtMs: computeNextMidnightMs(now, tzOffsetMinutes),
        idToken: verifiedUser.idToken,
        fsState: fsQuota,
      });
    }

    const fsIsActiveWindow =
      !active &&
      fsQuota &&
      fsQuota.exists &&
      fsQuota.freeSearchesUsed > 0 &&
      (fsQuota.freeQuotaResetAtMs === null || fsQuota.freeQuotaResetAtMs > now);

    const mergedQuotaHint: SignedQuotaCookiePayload | null = (() => {
      if (!fsIsActiveWindow) return cookieQuota;
      const fsNextReset = fsQuota.freeQuotaResetAtMs ?? computeNextMidnightMs(now, tzOffsetMinutes);
      if (!cookieQuota) {
        return {
          uid,
          dailyCount: fsQuota.freeSearchesUsed,
          lastResetAtMs: now,
          nextResetAtMs: fsNextReset,
        };
      }
      return {
        uid,
        dailyCount: Math.max(cookieQuota.dailyCount, fsQuota.freeSearchesUsed),
        lastResetAtMs: cookieQuota.lastResetAtMs,
        nextResetAtMs: Math.max(cookieQuota.nextResetAtMs, fsNextReset),
        lastSearchAtMs: cookieQuota.lastSearchAtMs,
      };
    })();

    const quota = getSearchQuotaState(`uid:${uid}`, Boolean(active), tzOffsetMinutes, mergedQuotaHint);
    if (!active) {
      setSignedQuotaCookie(res, req, {
        uid,
        dailyCount: quota.freeSearchesUsed,
        lastResetAtMs: quota.lastResetAtMs,
        nextResetAtMs: quota.nextResetAtMs,
        lastSearchAtMs: quota.lastSearchAtMs,
      });
    }
    const userRequests = await listUserPaymentRequestsAsync(uid, verifiedUser.idToken);
    const latestRequest = userRequests[0] ?? null;
    const razorpayKeyId = process.env.RAZORPAY_KEY_ID?.trim() || '';
    const razorpayEnabled = Boolean(
      razorpayKeyId && process.env.RAZORPAY_KEY_SECRET?.trim()
    );
    const adminUser = Boolean(verifiedUser.emailVerified && isAdminEmail(verifiedUser.email));
    const allActiveSubs = adminUser
      ? await listActiveSubscriptionsAsync(verifiedUser.idToken)
      : [];
    const allRequests = adminUser
      ? await listPaymentRequestsAsync(verifiedUser.idToken)
      : [];
    const pendingUtrCount = adminUser
      ? allRequests.filter((r) => r.status === 'pending').length
      : 0;
    const activePaidCount = allActiveSubs.length;
    const totalRevenueInr = allActiveSubs.reduce((acc, s) => acc + (s.amountInr || 0), 0);

    const paidDailyUsed =
      active &&
      fsQuota &&
      fsQuota.exists &&
      (fsQuota.paidQuotaResetAtMs === null || fsQuota.paidQuotaResetAtMs > now)
        ? fsQuota.paidSearchesUsed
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
      paidDailyLimit: PAID_SEARCH_DAILY_LIMIT,
      paidHourlyLimit: PAID_SEARCH_HOURLY_LIMIT,
      paidSearchesUsed: paidDailyUsed,
      paidSearchesRemaining: Math.max(0, PAID_SEARCH_DAILY_LIMIT - paidDailyUsed),
      nextResetAt: quota.nextResetAt,
      isAdmin: adminUser,
      pendingUtrCount,
      activePaidUsersCount: activePaidCount,
      totalRevenueInr,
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

    const userRequests = await listUserPaymentRequestsAsync(verifiedUser.uid, verifiedUser.idToken);
    const userPendingCount = userRequests.filter((r) => r.status === 'pending').length;
    if (userPendingCount >= 3) {
      res.status(429).json({
        ok: false,
        error: 'You already have 3 UTR verification requests awaiting review. Please wait for review before submitting another.',
      });
      return;
    }
    if (!checkBurstLimit(`utr_submit:${verifiedUser.uid}`, 5, 60 * 60 * 1000)) {
      res.status(429).json({
        ok: false,
        error: 'Too many UTR submissions in the last hour. Please try again later.',
      });
      return;
    }

    const existingMine = userRequests.find((r) => r.utr === utrCheck.normalized);
    if (existingMine) {
      if (existingMine.status === 'pending') {
        res.status(409).json({
          ok: false,
          error: `UTR ${utrCheck.normalized} is already queued and awaiting bank/UPI verification.`,
        });
        return;
      }
      if (existingMine.status === 'rejected') {
        res.status(400).json({
          ok: false,
          error: existingMine.note || `UTR ${utrCheck.normalized} was rejected as not received. Enter a valid UTR.`,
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
      email: verifiedUser.rawEmail || verifiedUser.email,
      plan,
      amountInr,
      status: 'pending',
      submittedAt: nowIso,
    };

    const created = await createPaymentRequestInFirestore(entry, verifiedUser.idToken);
    if (!created.ok) {
      if (created.alreadyExists) {
        res.status(409).json({
          ok: false,
          error: 'This 12-digit UTR has already been submitted on another account.',
        });
        return;
      }
      res.status(503).json({
        ok: false,
        error: 'Unable to save UTR verification request right now. Please try again.',
      });
      return;
    }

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
    if (!verifiedUser || !verifiedUser.emailVerified || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const requests = await listPaymentRequestsAsync(verifiedUser.idToken);
    const subscriptions = await listActiveSubscriptionsAsync(verifiedUser.idToken);
    const limitsStore = readSearchRateLimits();
    const now = Date.now();
    const exhaustedFreeCount = Object.values(limitsStore).filter((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
      if (raw.nextResetAtMs <= now) return false;
      return typeof raw.dailyCount === 'number' && raw.dailyCount >= FREE_DAILY_SEARCH_LIMIT;
    }).length;
    const totalRevenueInr = subscriptions.reduce((acc, s) => acc + (s.amountInr || 0), 0);
    res.json({
      ok: true,
      requests,
      subscriptions,
      exhaustedFreeCount,
      activePaidUsersCount: subscriptions.length,
      totalRevenueInr,
    });
  });

  // Admin: Reset free search limits immediately for exhausted users (or all users)
  app.post('/api/admin/limits/reset', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !verifiedUser.emailVerified || !isAdminEmail(verifiedUser.email)) {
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
    if (!verifiedUser || !verifiedUser.emailVerified || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { utr } = req.body as { utr?: string };
    const cleanUtr = (utr || '').trim();
    const entry = cleanUtr ? await getPaymentRequestAsync(cleanUtr, verifiedUser.idToken) : null;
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

    const subscription: ServerSubscriptionRecord = {
      uid: entry.uid,
      email: entry.email,
      plan: entry.plan,
      amountInr: entry.amountInr,
      paymentRef: entry.utr,
      verifiedBy: 'admin_utr_approved',
      activatedAt: nowIso,
      expiresAt,
      updatedAt: nowIso,
    };
    const subSaved = await saveSubscriptionToFirestore(subscription, verifiedUser.idToken);
    if (!subSaved.ok) {
      res.status(502).json({
        ok: false,
        error:
          subSaved.error ||
          'Failed to save paid subscription to Firestore. Ensure Firebase rules are deployed and try again.',
      });
      return;
    }

    const reqUpdated = await updatePaymentRequestStatusInFirestore(
      cleanUtr,
      {
        status: 'approved',
        reviewedAt: nowIso,
        reviewedBy: verifiedUser.email,
      },
      verifiedUser.idToken,
      entry
    );
    if (!reqUpdated) {
      console.warn('[Firestore] Subscription saved, but payment_requests status update failed for UTR:', cleanUtr);
    }

    res.json({ ok: true, approved: entry, subscription });
  });

  // Admin: Reject a fake / unreceived UTR
  app.post('/api/admin/payments/reject', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !verifiedUser.emailVerified || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { utr, note } = req.body as { utr?: string; note?: string };
    const cleanUtr = (utr || '').trim();
    const entry = cleanUtr ? await getPaymentRequestAsync(cleanUtr, verifiedUser.idToken) : null;
    if (!entry) {
      res.status(404).json({ ok: false, error: 'UTR request not found.' });
      return;
    }

    const cleanNote = (note || 'UTR not matched in bank/UPI statement.').slice(0, 200);
    const reviewedAt = new Date().toISOString();
    entry.status = 'rejected';
    entry.note = cleanNote;
    entry.reviewedAt = reviewedAt;
    entry.reviewedBy = verifiedUser.email;
    await updatePaymentRequestStatusInFirestore(
      cleanUtr,
      {
        status: 'rejected',
        reviewedAt,
        reviewedBy: verifiedUser.email,
        note: cleanNote,
      },
      verifiedUser.idToken,
      entry
    );

    const activeSub = await getActiveSubscriptionAsync(entry.uid, verifiedUser.idToken);
    if (activeSub?.paymentRef === cleanUtr) {
      await deleteSubscriptionFromFirestore(entry.uid, verifiedUser.idToken);
    }

    res.json({ ok: true, rejected: entry });
  });

  // Admin: Revoke one user or remove ALL users from paid plans
  app.post('/api/admin/payments/revoke', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser || !verifiedUser.emailVerified || !isAdminEmail(verifiedUser.email)) {
      res.status(403).json({ ok: false, error: 'Admin access required.' });
      return;
    }
    const { uid, all } = req.body as { uid?: string; all?: boolean };
    if (all) {
      const subs = await listActiveSubscriptionsAsync(verifiedUser.idToken);
      await Promise.all(
        subs.map((s) => deleteSubscriptionFromFirestore(s.uid, verifiedUser.idToken))
      );
      writeSubscriptions({});
      res.json({ ok: true, clearedAll: true });
      return;
    }
    const cleanUid = (uid || '').trim();
    if (cleanUid) {
      await deleteSubscriptionFromFirestore(cleanUid, verifiedUser.idToken);
    }
    res.json({ ok: true, revokedUid: cleanUid });
  });

  // AI-powered lead audit & note summarizer + tailored ice-breaker generator
  app.post('/api/ai/lead-summary', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required.' });
      return;
    }
    if (!ai) {
      res.status(503).json({
        ok: false,
        error: 'Gemini AI service is not configured on the server (missing GEMINI_API_KEY).',
      });
      return;
    }

    const { lead, notes, agencyName, senderName, offerSummary } = req.body as {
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
        photosVerified?: boolean;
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

    if (!(await getActiveSubscriptionAsync(verifiedUser.uid, verifiedUser.idToken))) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error: 'Active paid plan (₹99/week or ₹199/month) verified on server is required for AI Lead Audit & Ice-Breakers.',
      });
      return;
    }

    const aiClientIp = getClientIp(req);
    const aiRateChecks = [
      {
        key: `ai_summary_min:${verifiedUser.uid}`,
        max: PAID_AI_SUMMARY_PER_MINUTE_LIMIT,
        windowMs: MINUTE_MS,
        label: 'minute',
      },
      {
        key: `ai_summary_hr:${verifiedUser.uid}`,
        max: PAID_AI_SUMMARY_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      },
      {
        key: `ai_summary_day:${verifiedUser.uid}`,
        max: PAID_AI_SUMMARY_DAILY_LIMIT,
        windowMs: DAY_MS,
        label: 'day',
      },
    ];
    if (aiClientIp && aiClientIp !== 'unknown') {
      aiRateChecks.push({
        key: `ai_summary_ip_hr:${aiClientIp}`,
        max: PAID_AI_SUMMARY_IP_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      });
    }
    const aiLimit = enforceMultiWindowLimit(aiRateChecks);
    if (!aiLimit.allowed) {
      res.setHeader('Retry-After', String(aiLimit.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        rateLimited: true,
        retryAfterSeconds: aiLimit.retryAfterSeconds,
        error: `AI Lead Audit fair-use limit reached (${PAID_AI_SUMMARY_PER_MINUTE_LIMIT}/min, ${PAID_AI_SUMMARY_HOURLY_LIMIT}/hour). Please try again in ${formatRetryWait(aiLimit.retryAfterSeconds)}.`,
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
    const photoCountVal = lead.photosCount ?? 0;
    if (
      (photoCountVal > 0 && photoCountVal < 3) ||
      (photoCountVal === 0 && lead.photosVerified === true)
    ) {
      missingAssets.push(`Only ${photoCountVal} listing photos`);
    }
    if (lead.gmbMissingChecks && lead.gmbMissingChecks.length > 0) {
      missingAssets.push(...lead.gmbMissingChecks);
    }
    if (lead.socialMissing && lead.socialMissing.length > 0) {
      missingAssets.push(`Missing/unlinked socials: ${lead.socialMissing.join(', ')}`);
    }

    const prompt = [
      `Business Name: ${String(lead.name).slice(0, 140)}`,
      `Category: ${String(lead.category || 'Local Business').slice(0, 80)}`,
      `Location: ${String(lead.shortAddress || 'Local area').slice(0, 160)}`,
      `Priority Score: ${lead.priorityScore ?? 'N/A'}/100`,
      `Rating: ${typeof lead.rating === 'number' ? `${lead.rating.toFixed(1)} stars (${lead.userRatingCount ?? 0} reviews)` : `Unrated (${lead.userRatingCount ?? 0} reviews)`}`,
      `GMB Status: ${String(lead.gmbStatusLabel || 'Audited').slice(0, 60)}`,
      `Website URL: ${String(lead.websiteUri || 'NONE (Missing Website)').slice(0, 200)}`,
      `Missing Digital Assets / Gaps: ${missingAssets.length > 0 ? missingAssets.slice(0, 8).join('; ').slice(0, 500) : 'Minimal profile gaps (website & core GBP info present)'}`,
      `Agency User Notes: ${notes?.trim() ? notes.trim().slice(0, 1500) : 'No manual call/CRM notes added yet.'}`,
      `Pitching Agency: ${String(agencyName || 'Digital Agency').slice(0, 100)} (${String(senderName || 'Team').slice(0, 80)}) offering ${String(offerSummary || 'websites, GMB SEO, and social growth').slice(0, 250)}.`,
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
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required for lead enrichment.' });
      return;
    }
    const { websiteUri, businessName, category, address, tzOffsetMinutes } = req.body as {
      websiteUri?: string | null;
      businessName?: string;
      category?: string;
      address?: string;
      tzOffsetMinutes?: number;
    };
    const resolvedUid = verifiedUser.uid;
    const hasPaid = Boolean(await getActiveSubscriptionAsync(resolvedUid, verifiedUser.idToken));
    const cookieQuota = readSignedQuotaCookie(req, resolvedUid);
    const hasFreeAccess = hasActiveFreeEnrichmentAccess(
      resolvedUid,
      normalizeTzOffsetMinutes(tzOffsetMinutes),
      cookieQuota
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

    const enrichClientIp = getClientIp(req);
    if (!hasPaid) {
      const freeEnrichLimit = checkBurstLimitWithRetry(`enrich:${resolvedUid}`, 30, SEARCH_WINDOW_MS);
      if (!freeEnrichLimit.allowed) {
        res.setHeader('Retry-After', String(freeEnrichLimit.retryAfterSeconds));
        res.status(429).json({
          ok: false,
          rateLimited: true,
          retryAfterSeconds: freeEnrichLimit.retryAfterSeconds,
          error: 'Enrichment rate limit reached. Please wait a few minutes before enriching more leads.',
        });
        return;
      }
    } else {
      const paidEnrichChecks = [
        {
          key: `paid_enrich_min:${resolvedUid}`,
          max: PAID_ENRICH_PER_MINUTE_LIMIT,
          windowMs: MINUTE_MS,
          label: 'minute',
        },
        {
          key: `paid_enrich_hr:${resolvedUid}`,
          max: PAID_ENRICH_HOURLY_LIMIT,
          windowMs: SEARCH_WINDOW_MS,
          label: 'hour',
        },
        {
          key: `paid_enrich_day:${resolvedUid}`,
          max: PAID_ENRICH_DAILY_LIMIT,
          windowMs: DAY_MS,
          label: 'day',
        },
      ];
      if (enrichClientIp && enrichClientIp !== 'unknown') {
        paidEnrichChecks.push({
          key: `paid_enrich_ip_hr:${enrichClientIp}`,
          max: PAID_ENRICH_IP_HOURLY_LIMIT,
          windowMs: SEARCH_WINDOW_MS,
          label: 'hour',
        });
      }
      const paidEnrichLimit = enforceMultiWindowLimit(paidEnrichChecks);
      if (!paidEnrichLimit.allowed) {
        res.setHeader('Retry-After', String(paidEnrichLimit.retryAfterSeconds));
        res.status(429).json({
          ok: false,
          rateLimited: true,
          retryAfterSeconds: paidEnrichLimit.retryAfterSeconds,
          error: `Enrichment fair-use limit reached (${PAID_ENRICH_HOURLY_LIMIT} leads/hour). Please try again in ${formatRetryWait(paidEnrichLimit.retryAfterSeconds)}.`,
        });
        return;
      }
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

  // Places API (New) Proxy Endpoints (powered by GOOGLE_PLACES_API_KEY)
  const PLACES_API_KEY =
    process.env.GOOGLE_PLACES_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    '';

  app.get('/api/places/autocomplete', async (req: Request, res: Response) => {
    try {
      const clientIp = getClientIp(req);
      if (!checkBurstLimit(`places_ac:${clientIp}`, 60, 60 * 1000)) {
        res.status(429).json({ suggestions: [], error: 'Autocomplete rate limit reached.' });
        return;
      }
      const input = String(req.query.input || '').trim().slice(0, 120);
      if (!input || input.length < 2) {
        res.json({ suggestions: [] });
        return;
      }

      if (PLACES_API_KEY) {
        try {
          const response = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': PLACES_API_KEY,
            },
            body: JSON.stringify({ input }),
          });
          const data = (await response.json()) as { suggestions?: unknown[] };
          if (response.ok && Array.isArray(data?.suggestions) && data.suggestions.length > 0) {
            res.json(data);
            return;
          }
        } catch {
          // Fall through to Photon / Nominatim fallback
        }
      }

      // Fallback 1: Photon geocoding API (no API key required)
      try {
        const photonResp = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(input)}&limit=6`,
          { headers: { 'User-Agent': 'LeadFind-AgencyScanner/1.0' } }
        );
        if (photonResp.ok) {
          const photonData = (await photonResp.json()) as {
            features?: {
              geometry?: { coordinates?: [number, number] };
              properties?: {
                name?: string;
                city?: string;
                state?: string;
                country?: string;
              };
            }[];
          };
          const suggestions = (photonData.features ?? [])
            .map((f) => {
              const coords = f.geometry?.coordinates;
              const props = f.properties;
              if (!coords || coords.length < 2 || !props?.name) return null;
              const parts = Array.from(
                new Set(
                  [props.name, props.city, props.state, props.country].filter(
                    (p): p is string => Boolean(p && p.trim())
                  )
                )
              );
              const label = parts.join(', ');
              const [lng, lat] = coords;
              return {
                placePrediction: {
                  placeId: `osm:${lat.toFixed(6)},${lng.toFixed(6)}:${label}`,
                  text: { text: label },
                },
              };
            })
            .filter(Boolean);
          if (suggestions.length > 0) {
            res.json({ suggestions });
            return;
          }
        }
      } catch {
        // Fall through to Nominatim
      }

      // Fallback 2: Nominatim geocoding API
      try {
        const nomResp = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(input)}&limit=6`,
          {
            headers: {
              'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
              Accept: 'application/json',
            },
          }
        );
        if (nomResp.ok) {
          const rows = (await nomResp.json()) as {
            display_name?: string;
            lat?: string;
            lon?: string;
          }[];
          const suggestions = (Array.isArray(rows) ? rows : [])
            .map((r) => {
              const lat = Number(r.lat);
              const lng = Number(r.lon);
              const label = (r.display_name || '').split(',').slice(0, 3).join(',').trim();
              if (!Number.isFinite(lat) || !Number.isFinite(lng) || !label) return null;
              return {
                placePrediction: {
                  placeId: `osm:${lat.toFixed(6)},${lng.toFixed(6)}:${label}`,
                  text: { text: label },
                },
              };
            })
            .filter(Boolean);
          res.json({ suggestions });
          return;
        }
      } catch {
        // Return empty suggestions gracefully
      }

      res.json({ suggestions: [] });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  app.get('/api/places/photo', async (req: Request, res: Response) => {
    try {
      const clientIp = getClientIp(req);
      if (!checkBurstLimit(`places_photo:${clientIp}`, 120, 60 * 1000)) {
        res.status(429).send('Rate limit exceeded');
        return;
      }
      const name = String(req.query.name || '').trim();
      if (!/^places\/[A-Za-z0-9_-]{4,256}\/photos\/[A-Za-z0-9_-]{4,1024}$/.test(name)) {
        res.status(400).send('Invalid photo resource name');
        return;
      }
      const rawPx = Number(req.query.maxWidthPx) || 640;
      const maxWidthPx = Math.max(64, Math.min(1200, Math.round(rawPx)));
      const url = `https://places.googleapis.com/v1/${name}/media?maxWidthPx=${maxWidthPx}&key=${PLACES_API_KEY}`;
      const photoResp = await fetch(url);
      if (!photoResp.ok) {
        res.status(photoResp.status).send('Photo fetch failed');
        return;
      }
      const contentType = photoResp.headers.get('content-type') || 'image/jpeg';
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buffer = Buffer.from(await photoResp.arrayBuffer());
      res.send(buffer);
    } catch (err) {
      res.status(500).send(String(err));
    }
  });

  app.get('/api/places/details', async (req: Request, res: Response) => {
    try {
      const clientIp = getClientIp(req);
      if (!checkBurstLimit(`places_details:${clientIp}`, 45, 60 * 1000)) {
        res.status(429).json({ error: 'Details rate limit reached.' });
        return;
      }
      const placeId = String(req.query.placeId || '').trim();
      if (!placeId) {
        res.status(400).json({ error: 'placeId is required' });
        return;
      }
      if (placeId.startsWith('osm:')) {
        const rest = placeId.slice(4);
        const firstColon = rest.indexOf(':');
        const coordsPart = firstColon >= 0 ? rest.slice(0, firstColon) : rest;
        const label = firstColon >= 0 ? rest.slice(firstColon + 1, firstColon + 200) : '';
        const [latStr, lngStr] = coordsPart.split(',');
        const lat = Number(latStr);
        const lng = Number(lngStr);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          const delta = 0.09;
          res.json({
            id: placeId,
            formattedAddress: label || undefined,
            displayName: label ? { text: label } : undefined,
            location: { latitude: lat, longitude: lng },
            viewport: {
              low: { latitude: lat - delta, longitude: lng - delta },
              high: { latitude: lat + delta, longitude: lng + delta },
            },
          });
          return;
        }
      }
      if (!/^[A-Za-z0-9_-]{4,256}$/.test(placeId)) {
        res.status(400).json({ error: 'Invalid placeId format.' });
        return;
      }
      const includePhotos = String(req.query.includePhotos || '') === '1';
      const fieldMask = includePhotos
        ? 'id,displayName,formattedAddress,location,viewport,photos'
        : 'id,displayName,formattedAddress,location,viewport';
      const response = await fetch(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`,
        {
          headers: {
            'X-Goog-Api-Key': PLACES_API_KEY,
            'X-Goog-FieldMask': fieldMask,
          },
        }
      );
      const data = await response.json();
      res.json(data);
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  const SOCIAL_ONLY_HOSTS = [
    'instagram.com',
    'instagr.am',
    'facebook.com',
    'fb.com',
    'fb.me',
    'linktr.ee',
    'bio.link',
    'beacons.ai',
    'linkin.bio',
    'taplink.cc',
    'campsite.bio',
    'wa.me',
    'api.whatsapp.com',
    'chat.whatsapp.com',
    'whatsapp.com',
    'youtube.com',
    'youtu.be',
    'linkedin.com',
    'x.com',
    'twitter.com',
    'tiktok.com',
    'threads.net',
    'threads.com',
    'pinterest.com',
    'pin.it',
    'snapchat.com',
    't.me',
    'telegram.me',
    'telegram.org',
    'justdial.com',
    'indiamart.com',
    'sulekha.com',
    'yelp.com',
  ];

  type PreScanTargetServer =
    | 'has_email'
    | 'no_website'
    | 'social_only_website'
    | 'no_gmb'
    | 'no_bing_places'
    | 'no_phone'
    | 'no_email';

  const isSocialOnlyWebsiteUrl = (url?: string | null): boolean => {
    if (!url || !url.trim()) return false;
    try {
      const normalized = url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}`;
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      return SOCIAL_ONLY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
    } catch {
      return false;
    }
  };

  const isOfficialWebsiteUrl = (url?: string | null): boolean => {
    if (!url || !url.trim()) return false;
    try {
      const normalized = url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}`;
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      if (SOCIAL_ONLY_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  };

  const sanitizePreScanTargets = (raw: unknown): PreScanTargetServer[] => {
    if (!Array.isArray(raw)) return [];
    const allowed = new Set<PreScanTargetServer>([
      'has_email',
      'no_website',
      'social_only_website',
      'no_gmb',
      'no_bing_places',
      'no_phone',
      'no_email',
    ]);
    const out: PreScanTargetServer[] = [];
    for (const item of raw) {
      if (typeof item === 'string' && allowed.has(item as PreScanTargetServer)) {
        const typed = item as PreScanTargetServer;
        if (!out.includes(typed)) out.push(typed);
      }
    }
    return out;
  };

  app.post('/api/places/search-text', async (req: Request, res: Response) => {
    try {
      const verifiedUser = await verifyFirebaseBearerToken(req);
      if (!verifiedUser) {
        res.status(401).json({ error: 'Sign in with Google required for business scan.' });
        return;
      }
      const {
        searchToken,
        textQuery,
        locationBias,
        locationRestriction,
        includedType,
        minRating,
        openNow,
        maxResultCount,
        targetCriteria,
        targetMatchMode,
      } = (req.body || {}) as {
        searchToken?: string;
        textQuery?: string;
        locationBias?: unknown;
        locationRestriction?: unknown;
        includedType?: string;
        minRating?: number;
        openNow?: boolean;
        maxResultCount?: number;
        targetCriteria?: unknown;
        targetMatchMode?: string;
      };
      const uid = verifiedUser.uid;
      const isPaidUser = Boolean(await getActiveSubscriptionAsync(uid, verifiedUser.idToken));
      const tokenOk = verifySearchTokenForUid(searchToken, uid, { consume: true, scope: 'places_text' });
      if (!tokenOk) {
        res.status(403).json({ error: 'Valid single-use search authorization token is required.' });
        return;
      }
      const placesRateLimit = isPaidUser
        ? enforceMultiWindowLimit([
            {
              key: `places_text_paid_min:${uid}`,
              max: PAID_SEARCH_PER_MINUTE_LIMIT + 2,
              windowMs: MINUTE_MS,
              label: 'minute',
            },
            {
              key: `places_text_paid_hr:${uid}`,
              max: PAID_SEARCH_HOURLY_LIMIT + 5,
              windowMs: SEARCH_WINDOW_MS,
              label: 'hour',
            },
          ])
        : checkBurstLimitWithRetry(`places_text:${uid}`, 12, SEARCH_WINDOW_MS);
      if (!placesRateLimit.allowed) {
        res.setHeader('Retry-After', String(placesRateLimit.retryAfterSeconds));
        res.status(429).json({
          rateLimited: true,
          retryAfterSeconds: placesRateLimit.retryAfterSeconds,
          error: isPaidUser
            ? `Search fair-use pace limit reached. Please try again in ${formatRetryWait(placesRateLimit.retryAfterSeconds)}.`
            : 'Search temporarily paused due to high scan activity.',
        });
        return;
      }

      const activeTargets = isPaidUser ? sanitizePreScanTargets(targetCriteria) : [];
      const matchMode: 'any' | 'all' = targetMatchMode === 'all' ? 'all' : 'any';

      const requestedMax = Math.max(1, Number(maxResultCount) || 10);
      const maxCap = isPaidUser ? 60 : 10;
      const targetTotal = Math.min(requestedMax, maxCap);
      // When paid pre-scan targeting is active, fetch all 3 Google Places pages (60 candidates)
      // so filtering out businesses that already have websites/phones still leaves a full batch.
      const fetchPoolSize = isPaidUser && activeTargets.length > 0 ? 60 : targetTotal;
      const pageSize = Math.min(fetchPoolSize, 20);
      const maxPages = isPaidUser ? Math.ceil(fetchPoolSize / 20) : 1;

      const baseBody: Record<string, unknown> = {
        textQuery: String(textQuery || 'local business').trim().slice(0, 140),
        pageSize,
        languageCode: 'en',
      };
      if (includedType && typeof includedType === 'string') baseBody.includedType = includedType.slice(0, 60);
      if (minRating) baseBody.minRating = Math.max(1, Math.min(5, Number(minRating)));
      if (openNow) baseBody.openNow = Boolean(openNow);
      if (locationBias) baseBody.locationBias = locationBias;
      if (locationRestriction) baseBody.locationRestriction = locationRestriction;

      const fieldMask =
        'places.id,places.displayName,places.formattedAddress,places.shortFormattedAddress,places.location,places.viewport,places.rating,places.userRatingCount,places.websiteUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.regularOpeningHours,places.photos,places.primaryType,places.types,places.googleMapsUri,places.businessStatus,nextPageToken';

      const allPlaces: Record<string, unknown>[] = [];
      const seenPlaceIds = new Set<string>();
      let nextPageToken: string | undefined;

      for (let page = 0; page < maxPages && allPlaces.length < fetchPoolSize; page++) {
        const reqBody = nextPageToken ? { ...baseBody, pageToken: nextPageToken } : baseBody;
        const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': PLACES_API_KEY,
            'X-Goog-FieldMask': fieldMask,
          },
          body: JSON.stringify(reqBody),
        });
        const data = (await response.json()) as {
          places?: Record<string, unknown>[];
          nextPageToken?: string;
        };
        if (!response.ok) {
          if (allPlaces.length === 0) {
            res.status(response.status).json(data);
            return;
          }
          break;
        }
        const batch = Array.isArray(data?.places) ? data.places : [];
        for (const p of batch) {
          const pid = typeof p.id === 'string' ? p.id : '';
          if (pid && seenPlaceIds.has(pid)) continue;
          if (pid) seenPlaceIds.add(pid);
          allPlaces.push(p);
        }
        nextPageToken = typeof data?.nextPageToken === 'string' ? data.nextPageToken : undefined;
        if (!nextPageToken || batch.length === 0) break;
      }

      // Extract known GMB names so the frontend can accurately verify which multi-engine leads have NO GMB profile
      const knownGmbNames = allPlaces
        .map((p) => {
          const dn = p.displayName as { text?: string } | string | undefined;
          return typeof dn === 'string' ? dn : dn?.text || '';
        })
        .filter((n) => n.trim().length > 1);

      const excludeGooglePlacesBecauseNoGmb =
        (matchMode === 'all' && activeTargets.includes('no_gmb')) ||
        (activeTargets.length === 1 && activeTargets[0] === 'no_gmb');

      // Pre-scan Email Scraper: when user targets "Has Email (Scraped)", scrape websites concurrently BEFORE returning leads
      const wantsScrapedEmails =
        !excludeGooglePlacesBecauseNoGmb && activeTargets.includes('has_email');
      if (wantsScrapedEmails) {
        const scrapeCandidates = allPlaces
          .filter((place) => {
            const site = typeof place.websiteUri === 'string' ? place.websiteUri.trim() : '';
            if (!site) return false;
            if (matchMode === 'all') {
              const natPhone =
                typeof place.nationalPhoneNumber === 'string'
                  ? place.nationalPhoneNumber.trim()
                  : '';
              const intlPhone =
                typeof place.internationalPhoneNumber === 'string'
                  ? place.internationalPhoneNumber.trim()
                  : '';
              if (activeTargets.includes('no_phone') && Boolean(natPhone || intlPhone)) {
                return false;
              }
              if (activeTargets.includes('no_website') && isOfficialWebsiteUrl(site)) {
                return false;
              }
              if (
                activeTargets.includes('social_only_website') &&
                !isSocialOnlyWebsiteUrl(site)
              ) {
                return false;
              }
            }
            return true;
          })
          .slice(0, 30);

        await runWithConcurrency(scrapeCandidates, 6, async (place) => {
          const site = typeof place.websiteUri === 'string' ? place.websiteUri.trim() : '';
          if (!site) return;
          const scraped = await scrapeEmailsForWebsiteUrl(site, {
            timeoutMs: 3000,
            maxSubpages: 2,
          });
          if (scraped.emails.length > 0) {
            place.scrapedEmails = scraped.emails;
            place.scrapedSocials = scraped.socials;
            place.scrapedWebsiteReachable = scraped.reachable;
            if (scraped.ownerName) place.scrapedOwnerName = scraped.ownerName;
            if (scraped.ownerRole) place.scrapedOwnerRole = scraped.ownerRole;
          }
        });
      }

      const filteredPlaces = excludeGooglePlacesBecauseNoGmb
        ? []
        : activeTargets.length === 0
          ? allPlaces
          : allPlaces.filter((place) => {
              const websiteUri =
                typeof place.websiteUri === 'string' ? place.websiteUri : null;
              const natPhone =
                typeof place.nationalPhoneNumber === 'string'
                  ? place.nationalPhoneNumber.trim()
                  : '';
              const intlPhone =
                typeof place.internationalPhoneNumber === 'string'
                  ? place.internationalPhoneNumber.trim()
                  : '';
              const hasPhone = Boolean(natPhone || intlPhone);
              const hasOfficialSite = isOfficialWebsiteUrl(websiteUri);
              const hasSocialOnlySite = isSocialOnlyWebsiteUrl(websiteUri);
              const scrapedEmails = Array.isArray(place.scrapedEmails)
                ? (place.scrapedEmails as string[])
                : [];
              const hasScrapedEmail = scrapedEmails.length > 0;

              if (matchMode === 'all') {
                if (activeTargets.includes('has_email') && !hasScrapedEmail) {
                  return false;
                }
                if (activeTargets.includes('no_website') && hasOfficialSite) {
                  return false;
                }
                if (
                  activeTargets.includes('social_only_website') &&
                  !hasSocialOnlySite
                ) {
                  return false;
                }
                if (activeTargets.includes('no_phone') && hasPhone) {
                  return false;
                }
                return true;
              }

              // For OR matching including no_email or no_bing_places, keep candidates until cross-check/enrichment finishes
              if (
                activeTargets.includes('no_email') ||
                activeTargets.includes('no_bing_places')
              ) {
                return true;
              }

              return activeTargets.some((target) => {
                if (target === 'has_email') return hasScrapedEmail;
                if (target === 'no_website') return !hasOfficialSite;
                if (target === 'social_only_website') return hasSocialOnlySite;
                if (target === 'no_gmb') return false;
                if (target === 'no_phone') return !hasPhone;
                return true;
              });
            });

      const finalPlaces = filteredPlaces.slice(0, targetTotal);

      // Google Places searchText often omits `photos` even when a GBP has photos on Google Maps.
      // Verify real photos via Place Details for places returned with empty/missing `photos` so we never falsely report "No Photos".
      const missingPhotoCandidates = finalPlaces
        .filter((p) => {
          const pid = typeof p.id === 'string' ? p.id.trim() : '';
          const ph = Array.isArray(p.photos) ? p.photos : [];
          return Boolean(pid && /^[A-Za-z0-9_-]{4,256}$/.test(pid) && ph.length === 0);
        })
        .slice(0, 20);

      if (missingPhotoCandidates.length > 0 && PLACES_API_KEY) {
        await runWithConcurrency(missingPhotoCandidates, 8, async (place) => {
          const pid = String(place.id).trim();
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 2500);
          try {
            const detailResp = await fetch(
              `https://places.googleapis.com/v1/places/${encodeURIComponent(pid)}`,
              {
                headers: {
                  'X-Goog-Api-Key': PLACES_API_KEY,
                  'X-Goog-FieldMask': 'photos',
                },
                signal: controller.signal,
              }
            );
            if (detailResp.ok) {
              const detailData = (await detailResp.json()) as {
                photos?: unknown[];
              };
              place.photos = Array.isArray(detailData?.photos)
                ? detailData.photos
                : [];
              place.photosVerified = true;
            }
          } catch {
            // Keep photosVerified false so frontend never falsely flags "No Photos"
          } finally {
            clearTimeout(timeout);
          }
        });
      }

      res.json({ places: finalPlaces, knownGmbNames });
    } catch (err) {
      res.status(500).json({ error: String(err) });
    }
  });

  // Multi-Engine Business Discovery (Bing Maps, Google Web Search, DuckDuckGo & OSM Directories)
  app.post('/api/search/multi-engine', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required to run a search.' });
      return;
    }
    const {
      searchToken,
      query,
      locationLabel,
      lat,
      lng,
      radiusMeters,
      tzOffsetMinutes,
      maxResultCount,
      targetCriteria,
      targetMatchMode,
      socialProfileSources,
      onlySocialProfiles,
    } = req.body as {
      searchToken?: string;
      query?: string;
      locationLabel?: string;
      lat?: number | null;
      lng?: number | null;
      radiusMeters?: number;
      tzOffsetMinutes?: number;
      maxResultCount?: number;
      targetCriteria?: unknown;
      targetMatchMode?: string;
      socialProfileSources?: unknown;
      onlySocialProfiles?: boolean;
    };
    type SocialProfilePlatformServer = 'instagram' | 'facebook' | 'linkedin';
    const ALLOWED_SOCIAL_PLATFORMS = new Set<SocialProfilePlatformServer>([
      'instagram',
      'facebook',
      'linkedin',
    ]);
    const selectedSocialProfiles: SocialProfilePlatformServer[] = Array.isArray(
      socialProfileSources
    )
      ? Array.from(
          new Set(
            socialProfileSources.filter(
              (p): p is SocialProfilePlatformServer =>
                typeof p === 'string' &&
                ALLOWED_SOCIAL_PLATFORMS.has(p as SocialProfilePlatformServer)
            )
          )
        )
      : [];
    const onlySocialMode =
      Boolean(onlySocialProfiles) && selectedSocialProfiles.length > 0;
    const resolvedUid = verifiedUser.uid;
    const isPaidUser = Boolean(await getActiveSubscriptionAsync(resolvedUid, verifiedUser.idToken));
    const activeTargets = isPaidUser ? sanitizePreScanTargets(targetCriteria) : [];
    const matchMode: 'any' | 'all' = targetMatchMode === 'all' ? 'all' : 'any';
    const targetMaxLeads = isPaidUser
      ? Math.min(Math.max(10, Number(maxResultCount) || 85), 100)
      : 10;
    if (!verifySearchTokenForUid(searchToken, resolvedUid, { consume: true, scope: 'search' })) {
      const tzNorm = normalizeTzOffsetMinutes(tzOffsetMinutes);
      const cookieQuota = readSignedQuotaCookie(req, resolvedUid);
      const fsQuota = await getUserQuotaFromFirestore(resolvedUid, verifiedUser.idToken);
      const now = Date.now();
      const mergedHint: SignedQuotaCookiePayload | null = (() => {
        if (!fsQuota || !fsQuota.exists) return cookieQuota;
        const base: SignedQuotaCookiePayload = cookieQuota
          ? { ...cookieQuota }
          : {
              uid: resolvedUid,
              dailyCount: 0,
              lastResetAtMs: now,
              nextResetAtMs: fsQuota.freeQuotaResetAtMs ?? computeNextMidnightMs(now, tzNorm),
            };
        if (
          !isPaidUser &&
          fsQuota.freeSearchesUsed > 0 &&
          (fsQuota.freeQuotaResetAtMs === null || fsQuota.freeQuotaResetAtMs > now)
        ) {
          base.dailyCount = Math.max(base.dailyCount, fsQuota.freeSearchesUsed);
          base.nextResetAtMs = Math.max(
            base.nextResetAtMs,
            fsQuota.freeQuotaResetAtMs ?? computeNextMidnightMs(now, tzNorm)
          );
        }
        if (
          isPaidUser &&
          fsQuota.paidSearchesUsed > 0 &&
          (fsQuota.paidQuotaResetAtMs === null || fsQuota.paidQuotaResetAtMs > now)
        ) {
          base.paidDailyCount = Math.max(base.paidDailyCount ?? 0, fsQuota.paidSearchesUsed);
          base.paidNextResetAtMs = Math.max(
            base.paidNextResetAtMs ?? 0,
            fsQuota.paidQuotaResetAtMs ?? computeNextMidnightMs(now, tzNorm)
          );
        }
        return base;
      })();
      const limitCheck = consumeSearchRateLimit(
        `uid:${resolvedUid}`,
        isPaidUser,
        tzNorm,
        resolvedUid,
        getClientIp(req),
        mergedHint
      );
      if (isPaidUser && limitCheck.allowed && typeof limitCheck.paidSearchesUsed === 'number') {
        setSignedQuotaCookie(res, req, {
          uid: resolvedUid,
          dailyCount: cookieQuota?.dailyCount ?? 0,
          lastResetAtMs: limitCheck.lastResetAtMs,
          nextResetAtMs: limitCheck.paidNextResetAtMs ?? limitCheck.nextResetAtMs,
          lastSearchAtMs: limitCheck.lastSearchAtMs,
          paidDailyCount: limitCheck.paidSearchesUsed,
          paidNextResetAtMs: limitCheck.paidNextResetAtMs ?? limitCheck.nextResetAtMs,
          paidHourlyTsSec: limitCheck.paidHourlyTsSec ?? [],
        });
        await syncUserPaidQuotaToFirestore({
          uid: resolvedUid,
          email: verifiedUser.rawEmail || verifiedUser.email,
          displayName: verifiedUser.displayName,
          paidSearchesUsed: limitCheck.paidSearchesUsed,
          nextResetAtMs: limitCheck.paidNextResetAtMs ?? limitCheck.nextResetAtMs,
          idToken: verifiedUser.idToken,
          fsState: fsQuota,
        });
      }
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(Math.max(1, limitCheck.retryAfterSeconds)));
        res.status(429).json({
          ok: false,
          dailyLimitReached: Boolean(limitCheck.dailyLimitReached),
          paidFairUseLimitReached: Boolean(limitCheck.paidFairUseLimitReached),
          rateLimited: !limitCheck.dailyLimitReached,
          retryAfterSeconds: limitCheck.retryAfterSeconds,
          nextResetAt: limitCheck.nextResetAt,
          freeSearchesUsed: limitCheck.freeSearchesUsed,
          freeSearchesRemaining: limitCheck.freeSearchesRemaining,
          error:
            limitCheck.error ||
            (limitCheck.dailyLimitReached
              ? "Today's 3 free searches are used. Your free limit resets at 12:00 AM, or upgrade to a paid plan to continue right now."
              : 'Search temporarily paused due to high scan activity. Please try again in a few minutes.'),
        });
        return;
      }
    } else if (isPaidUser) {
      const multiBurst = enforceMultiWindowLimit([
        {
          key: `multi_engine_paid_min:${resolvedUid}`,
          max: PAID_SEARCH_PER_MINUTE_LIMIT + 2,
          windowMs: MINUTE_MS,
          label: 'minute',
        },
        {
          key: `multi_engine_paid_hr:${resolvedUid}`,
          max: PAID_SEARCH_HOURLY_LIMIT + 5,
          windowMs: SEARCH_WINDOW_MS,
          label: 'hour',
        },
      ]);
      if (!multiBurst.allowed) {
        res.setHeader('Retry-After', String(multiBurst.retryAfterSeconds));
        res.status(429).json({
          ok: false,
          rateLimited: true,
          retryAfterSeconds: multiBurst.retryAfterSeconds,
          error: `Search fair-use pace limit reached. Please try again in ${formatRetryWait(multiBurst.retryAfterSeconds)}.`,
        });
        return;
      }
    }

    const trimmedQuery = (query || '').trim().slice(0, 120);
    const trimmedLoc = (locationLabel || '').trim().slice(0, 120);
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
      ownerRole?: string | null;
      ownerEmail?: string | null;
      email?: string | null;
      rating?: number | null;
      reviewCount?: number;
      sourceEngine?: string;
      sourceUrl?: string | null;
      hasBingPlaces?: boolean;
      socialProfilePlatform?: SocialProfilePlatformServer | null;
      socialProfileUrl?: string | null;
      socialHandle?: string | null;
    }

    const decodeHtmlText = (raw: string): string =>
      raw
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&#39;|&#x27;/gi, "'")
        .replace(/&quot;/gi, '"')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&middot;|&#8226;|&bull;/gi, '·')
        .replace(/&ndash;|&mdash;/gi, '-')
        .replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const decodeBingClickUrl = (rawUrl: string): string => {
      try {
        const parsed = new URL(rawUrl);
        if (
          parsed.hostname.toLowerCase().endsWith('bing.com') &&
          parsed.pathname.startsWith('/ck/')
        ) {
          const uParam = parsed.searchParams.get('u');
          if (uParam && uParam.startsWith('a1') && uParam.length > 4) {
            const b64 = uParam.slice(2).replace(/-/g, '+').replace(/_/g, '/');
            const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
            if (validatePublicHttpUrl(decoded)) {
              return decoded;
            }
          }
        }
      } catch {
        // Fallback to raw URL
      }
      return rawUrl;
    };

    const parseSocialProfileUrl = (
      rawUrl: string | null | undefined
    ): {
      platform: SocialProfilePlatformServer;
      canonicalUrl: string;
      handle: string;
      isPerson: boolean;
    } | null => {
      if (!rawUrl || typeof rawUrl !== 'string') return null;
      const decodedUrl = decodeBingClickUrl(rawUrl.trim());
      const valid = validatePublicHttpUrl(decodedUrl);
      if (!valid) return null;
      const host = valid.hostname.toLowerCase().replace(/^www\./, '');
      const segments = valid.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);

      if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') {
        const seg0 = (segments[0] || '').toLowerCase();
        const blockedIg = new Set([
          'p',
          'reel',
          'reels',
          'stories',
          'explore',
          'tags',
          'accounts',
          'directory',
          'about',
          'legal',
          'tv',
          'channel',
          'api',
          'direct',
          'developer',
          'blog',
          'press',
          'privacy',
          'terms',
          'lite',
          'download',
          'popular',
        ]);
        if (!seg0 || blockedIg.has(seg0) || !/^[a-z0-9._]{2,35}$/i.test(seg0)) {
          return null;
        }
        const canonical = `https://www.instagram.com/${seg0}/`;
        if (!validatePublicHttpUrl(canonical)) return null;
        return {
          platform: 'instagram',
          canonicalUrl: canonical,
          handle: `@${seg0}`,
          isPerson: false,
        };
      }

      if (
        host === 'facebook.com' ||
        host.endsWith('.facebook.com') ||
        host === 'fb.com' ||
        host === 'fb.me'
      ) {
        let slug = segments[0] || '';
        if ((slug.toLowerCase() === 'pg' || slug.toLowerCase() === 'pages') && segments[1]) {
          slug = segments[1];
        }
        const lowerSlug = slug.toLowerCase();
        const blockedFb = new Set([
          'posts',
          'videos',
          'photos',
          'groups',
          'events',
          'watch',
          'reel',
          'reels',
          'share',
          'sharer',
          'sharer.php',
          'hashtag',
          'login',
          'help',
          'policies',
          'privacy',
          'marketplace',
          'gaming',
          'public',
          'people',
          'search',
          'story.php',
          'permalink.php',
          'profile.php',
          'dialog',
          'plugins',
          'business',
          'ads',
          'developers',
          'about',
          'terms',
          'legal',
          'directory',
          'media',
        ]);
        if (
          !slug ||
          blockedFb.has(lowerSlug) ||
          lowerSlug.endsWith('.php') ||
          slug.length < 2 ||
          slug.length > 65
        ) {
          return null;
        }
        const canonical = `https://www.facebook.com/${slug}/`;
        if (!validatePublicHttpUrl(canonical)) return null;
        return {
          platform: 'facebook',
          canonicalUrl: canonical,
          handle: `@${slug}`,
          isPerson: false,
        };
      }

      if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
        const seg0 = (segments[0] || '').toLowerCase();
        const seg1 = segments[1] || '';
        if (
          (seg0 === 'in' || seg0 === 'company') &&
          seg1 &&
          seg1.toLowerCase() !== 'dir' &&
          seg1.length >= 2 &&
          seg1.length <= 80
        ) {
          const canonical = `https://www.linkedin.com/${seg0}/${seg1}/`;
          if (!validatePublicHttpUrl(canonical)) return null;
          return {
            platform: 'linkedin',
            canonicalUrl: canonical,
            handle: `${seg0}/${seg1}`,
            isPerson: seg0 === 'in',
          };
        }
        return null;
      }

      return null;
    };

    const collected: RawMultiLead[] = [];
    const byNormName = new Map<string, number>();
    const bingMatchedNameSet = new Set<string>();
    const addCandidate = (item: RawMultiLead) => {
      const cleanName = (item.name || '').replace(/\s+/g, ' ').trim();
      if (!cleanName || cleanName.length < 2 || cleanName.length > 95) return;
      const norm = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!norm || norm.length < 2) return;
      if (item.hasBingPlaces) {
        bingMatchedNameSet.add(cleanName);
      }
      const existingIdx = byNormName.get(norm);
      if (existingIdx !== undefined) {
        const cur = collected[existingIdx];
        collected[existingIdx] = {
          ...cur,
          phone: cur.phone || item.phone || null,
          website: cur.website || item.website || null,
          email: cur.email || item.email || null,
          ownerEmail: cur.ownerEmail || item.ownerEmail || null,
          ownerName: cur.ownerName || item.ownerName || null,
          ownerRole: cur.ownerRole || item.ownerRole || null,
          lat: cur.lat ?? item.lat ?? null,
          lng: cur.lng ?? item.lng ?? null,
          hasBingPlaces: Boolean(cur.hasBingPlaces || item.hasBingPlaces),
          socialProfilePlatform:
            cur.socialProfilePlatform || item.socialProfilePlatform || null,
          socialProfileUrl: cur.socialProfileUrl || item.socialProfileUrl || null,
          socialHandle: cur.socialHandle || item.socialHandle || null,
        };
        return;
      }
      byNormName.set(norm, collected.length);
      collected.push({ ...item, name: cleanName });
    };

    const clampedRadius = Math.max(
      1500,
      Math.min(20000, Number(radiusMeters) || 8000)
    );

    // 1. Gemini Live Google Search Grounding across Bing Maps, directories, social profiles & web results
    let searchGroundingLimited = Date.now() < googleSearchCooldownUntil;
    const geminiDiscoveryTask = async () => {
      if (!ai || Date.now() < googleSearchCooldownUntil) return;
      try {
        const geminiCount = isPaidUser ? 30 : 8;
        const targetDescriptions: Record<PreScanTargetServer, string> = {
          has_email: 'businesses that have a real, publicly verifiable contact email address',
          no_website: 'businesses that have NO official website (missing website or only Instagram/Facebook/Justdial)',
          social_only_website:
            'businesses whose website field links ONLY to a social media page (Instagram, Facebook, WhatsApp, Linktree, YouTube, LinkedIn, TikTok, or X/Twitter) instead of an official domain website',
          no_gmb:
            'local businesses listed on Justdial, Sulekha, IndiaMART, YellowPages, Facebook, Instagram, or OpenStreetMap that do NOT have a Google Business Profile / Google Maps listing yet',
          no_bing_places:
            'local businesses that are NOT listed on Bing Places / Bing Maps yet',
          no_phone: 'businesses that have NO public phone number listed',
          no_email: 'businesses that have NO public contact email listed',
        };
        const targetGuidance =
          activeTargets.length > 0
            ? `TARGETING PRIORITY (${matchMode === 'all' ? 'MUST satisfy ALL' : 'match ANY of these'}): Focus specifically on ${activeTargets.map((t) => targetDescriptions[t]).join(matchMode === 'all' ? ' AND ' : ' OR ')}.\n`
            : '';
        const socialNamesMap: Record<SocialProfilePlatformServer, string> = {
          instagram: 'Instagram business profiles (instagram.com/<handle>)',
          facebook: 'Facebook business pages (facebook.com/<page>)',
          linkedin: 'LinkedIn company pages & founder profiles (linkedin.com/company/<slug> or linkedin.com/in/<slug>)',
        };
        const socialOnlyPrompt =
          `Search publicly indexed ${selectedSocialProfiles.map((p) => socialNamesMap[p]).join(', ')} for up to ${geminiCount} real "${trimmedQuery}" businesses or founders in "${trimmedLoc || 'nearby area'}".\n` +
          targetGuidance +
          `Return ONLY real, publicly indexed profiles with their exact canonical profile URL in "sourceUrl" (and in "website" if they have no separate official website), plus any publicly visible bio email, phone number, owner/founder name, and handle.\n` +
          `Return ONLY a JSON array of objects:\n` +
          `[\n` +
          `  {\n` +
          `    "name": string,\n` +
          `    "category": string,\n` +
          `    "address": string,\n` +
          `    "phone": string | null,\n` +
          `    "website": string | null,\n` +
          `    "ownerName": string | null,\n` +
          `    "ownerRole": string | null,\n` +
          `    "ownerEmail": string | null,\n` +
          `    "email": string | null,\n` +
          `    "sourceEngine": "Instagram Profile" | "Facebook Page" | "LinkedIn Profile" | "LinkedIn Company",\n` +
          `    "sourceUrl": string\n` +
          `  }\n` +
          `]\n` +
          `Never invent handles, URLs, phone numbers, or emails. Set fields to null if not publicly visible.`;

        const generalPrompt =
          `Search across Justdial, Sulekha, IndiaMART, YellowPages, Yelp, Facebook Pages, Instagram, LinkedIn, Bing Maps, and local directories for up to ${geminiCount} real "${trimmedQuery}" businesses in "${trimmedLoc || 'nearby area'}".\n` +
          targetGuidance +
          `Focus especially on finding real local businesses (including smaller neighborhood businesses missing from Google Maps or Bing Places), their owners/founders if listed, public contact emails, phone numbers, addresses, and websites or social links.\n` +
          `Return ONLY a JSON array of objects:\n` +
          `[\n` +
          `  {\n` +
          `    "name": string,\n` +
          `    "category": string,\n` +
          `    "address": string,\n` +
          `    "phone": string | null,\n` +
          `    "website": string | null,\n` +
          `    "ownerName": string | null,\n` +
          `    "ownerRole": string | null,\n` +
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
          contents: onlySocialMode ? socialOnlyPrompt : generalPrompt,
          config: {
            tools: [{ googleSearch: {} }],
          },
        });

        const parsed = extractJsonArrayFromText<RawMultiLead>(gRes.text ?? '');
        parsed.forEach((entry) => {
          if (entry && typeof entry.name === 'string') {
            const parsedSocial =
              parseSocialProfileUrl(entry.socialProfileUrl) ||
              parseSocialProfileUrl(entry.sourceUrl) ||
              parseSocialProfileUrl(entry.website);
            if (
              onlySocialMode &&
              (!parsedSocial || !selectedSocialProfiles.includes(parsedSocial.platform))
            ) {
              return;
            }
            addCandidate({
              ...entry,
              website: entry.website || parsedSocial?.canonicalUrl || null,
              sourceUrl: parsedSocial?.canonicalUrl || entry.sourceUrl || null,
              socialProfilePlatform: parsedSocial?.platform ?? null,
              socialProfileUrl: parsedSocial?.canonicalUrl ?? null,
              socialHandle: parsedSocial?.handle ?? null,
              sourceEngine: parsedSocial
                ? parsedSocial.platform === 'instagram'
                  ? 'Instagram Profile'
                  : parsedSocial.platform === 'facebook'
                    ? 'Facebook Page'
                    : parsedSocial.isPerson
                      ? 'LinkedIn Profile'
                      : 'LinkedIn Company'
                : entry.sourceEngine,
              hasBingPlaces:
                typeof entry.sourceEngine === 'string' &&
                entry.sourceEngine.toLowerCase().includes('bing'),
            });
          }
        });
      } catch (err) {
        if (isGeminiQuotaError(err)) {
          googleSearchCooldownUntil = Date.now() + 5 * 60 * 1000;
          searchGroundingLimited = true;
        }
      }
    };

    // 2. OpenStreetMap Overpass API Radius Scraper (huge pool of local POIs, many without GMB/Bing!)
    const overpassTask = async () => {
      if (
        typeof lat !== 'number' ||
        typeof lng !== 'number' ||
        !Number.isFinite(lat) ||
        !Number.isFinite(lng)
      ) {
        return;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const qLower = trimmedQuery.toLowerCase();
        const tagClauses: string[] = [];
        const addTag = (k: string, v: string) => {
          tagClauses.push(
            `node["${k}"="${v}"]["name"](around:${clampedRadius},${lat.toFixed(5)},${lng.toFixed(5)});`,
            `way["${k}"="${v}"]["name"](around:${clampedRadius},${lat.toFixed(5)},${lng.toFixed(5)});`
          );
        };

        if (/\b(dentist|dental)\b/.test(qLower)) {
          addTag('amenity', 'dentist');
          addTag('healthcare', 'dentist');
        } else if (/\b(doctor|clinic|medical|hospital|physician)\b/.test(qLower)) {
          addTag('amenity', 'clinic');
          addTag('amenity', 'doctors');
          addTag('healthcare', 'clinic');
        } else if (/\b(restaurant|food|dining|bistro|dhaba|biryani|pizza)\b/.test(qLower)) {
          addTag('amenity', 'restaurant');
          addTag('amenity', 'fast_food');
        } else if (/\b(bakery|cafe|coffee|cake|sweet)\b/.test(qLower)) {
          addTag('shop', 'bakery');
          addTag('amenity', 'cafe');
          addTag('shop', 'confectionery');
        } else if (/\b(salon|spa|beauty|parlour|parlor|barber|hair)\b/.test(qLower)) {
          addTag('shop', 'beauty');
          addTag('shop', 'hairdresser');
        } else if (/\b(gym|fitness|yoga|crossfit)\b/.test(qLower)) {
          addTag('leisure', 'fitness_centre');
          addTag('leisure', 'sports_centre');
        } else if (/\b(hotel|resort|lodge|stay|guest house|hostel)\b/.test(qLower)) {
          addTag('tourism', 'hotel');
          addTag('tourism', 'guest_house');
        } else if (/\b(pharmacy|chemist|drugstore|medical store)\b/.test(qLower)) {
          addTag('amenity', 'pharmacy');
        } else if (/\b(lawyer|attorney|advocate|law firm|legal)\b/.test(qLower)) {
          addTag('office', 'lawyer');
        } else if (/\b(accountant|accounting|ca|tax|audit)\b/.test(qLower)) {
          addTag('office', 'accountant');
          addTag('office', 'tax_advisor');
        } else if (/\b(real estate|property|broker|realtor)\b/.test(qLower)) {
          addTag('office', 'estate_agent');
        } else if (/\b(auto|car|garage|mechanic|motor|tyre|tire)\b/.test(qLower)) {
          addTag('shop', 'car_repair');
          addTag('shop', 'car');
        } else if (/\b(plumber|plumbing)\b/.test(qLower)) {
          addTag('craft', 'plumber');
        } else if (/\b(electrician|electrical)\b/.test(qLower)) {
          addTag('craft', 'electrician');
          addTag('shop', 'electronics');
        } else if (/\b(roof|roofing|contractor|builder|interior)\b/.test(qLower)) {
          addTag('craft', 'roofer');
          addTag('office', 'architect');
          addTag('office', 'company');
        } else if (/\b(vet|veterinary|pet)\b/.test(qLower)) {
          addTag('amenity', 'veterinary');
          addTag('shop', 'pet');
        } else if (/\b(clothing|boutique|apparel|fashion|garment|tailor)\b/.test(qLower)) {
          addTag('shop', 'clothes');
          addTag('shop', 'boutique');
        } else if (/\b(florist|flower|event)\b/.test(qLower)) {
          addTag('shop', 'florist');
        } else if (/\b(jewel|gold|diamond)\b/.test(qLower)) {
          addTag('shop', 'jewelry');
        } else if (/\b(school|coaching|tuition|institute|academy)\b/.test(qLower)) {
          addTag('amenity', 'school');
          addTag('amenity', 'college');
        } else if (/\b(hardware|paint|furniture|decor)\b/.test(qLower)) {
          addTag('shop', 'hardware');
          addTag('shop', 'furniture');
        }

        // Safe alphanumeric keyword fallback matching OSM business names directly
        const safeRegexToken = trimmedQuery
          .replace(/[^a-zA-Z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .split(' ')
          .filter((w) => w.length >= 3)
          .slice(0, 2)
          .join('.*');
        if (safeRegexToken && safeRegexToken.length >= 3) {
          tagClauses.push(
            `node["name"~"${safeRegexToken}",i](around:${clampedRadius},${lat.toFixed(5)},${lng.toFixed(5)});`,
            `way["name"~"${safeRegexToken}",i](around:${clampedRadius},${lat.toFixed(5)},${lng.toFixed(5)});`
          );
        }

        if (tagClauses.length === 0) return;

        const maxOverpass = isPaidUser ? 70 : 12;
        const overpassQuery = `[out:json][timeout:6];(${tagClauses.slice(0, 8).join('')});out center ${maxOverpass};`;
        const resp = await fetch('https://overpass-api.de/api/interpreter', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
            'User-Agent': 'LeadFind-AgencyScanner/1.0 (+https://vinebdigital.com)',
          },
          body: `data=${encodeURIComponent(overpassQuery)}`,
        });
        if (!resp.ok) return;
        const json = (await resp.json()) as {
          elements?: {
            lat?: number;
            lon?: number;
            center?: { lat?: number; lon?: number };
            tags?: Record<string, string>;
          }[];
        };
        const elements = Array.isArray(json?.elements) ? json.elements : [];
        for (const el of elements) {
          const tags = el.tags ?? {};
          const name = (tags.name || '').trim();
          if (!name) continue;
          const elLat = typeof el.lat === 'number' ? el.lat : el.center?.lat ?? null;
          const elLng = typeof el.lon === 'number' ? el.lon : el.center?.lon ?? null;
          const addrParts = [
            tags['addr:housenumber'],
            tags['addr:street'],
            tags['addr:suburb'] || tags['addr:neighbourhood'],
            tags['addr:city'],
            tags['addr:postcode'],
          ].filter(Boolean);
          const rawWebsite =
            tags.website ||
            tags['contact:website'] ||
            tags['contact:instagram'] ||
            tags['contact:facebook'] ||
            tags.facebook ||
            tags.instagram ||
            null;
          addCandidate({
            name,
            category:
              tags.healthcare ||
              tags.shop ||
              tags.amenity ||
              tags.office ||
              tags.craft ||
              tags.leisure ||
              tags.tourism ||
              trimmedQuery,
            address: addrParts.length > 0 ? addrParts.join(', ') : trimmedLoc || 'Local Area',
            lat: typeof elLat === 'number' && Number.isFinite(elLat) ? elLat : null,
            lng: typeof elLng === 'number' && Number.isFinite(elLng) ? elLng : null,
            phone:
              tags.phone ||
              tags['contact:phone'] ||
              tags['contact:mobile'] ||
              tags.mobile ||
              null,
            website: rawWebsite,
            email: tags.email || tags['contact:email'] || null,
            ownerName: tags.operator || tags.owner || null,
            sourceEngine: 'OpenStreetMap (Overpass)',
            sourceUrl:
              elLat !== null && elLng !== null
                ? `https://www.openstreetmap.org/?mlat=${elLat}&mlon=${elLng}#map=17/${elLat}/${elLng}`
                : null,
            hasBingPlaces: false,
          });
        }
      } catch {
        // Overpass timeout or rate limit is non-fatal
      } finally {
        clearTimeout(timer);
      }
    };

    // 3. OpenStreetMap / Nominatim local map POIs
    const osmTask = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const osmLimit = isPaidUser ? 30 : 8;
        const osmUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          `${trimmedQuery} ${trimmedLoc}`
        )}&format=jsonv2&addressdetails=1&extratags=1&limit=${osmLimit}`;
        const r = await fetch(osmUrl, {
          signal: controller.signal,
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
            website:
              tags.website ||
              tags['contact:website'] ||
              tags['contact:instagram'] ||
              tags['contact:facebook'] ||
              null,
            email: tags.email || tags['contact:email'] || null,
            ownerName: tags.operator || null,
            sourceEngine: 'OpenStreetMap',
            sourceUrl: `https://www.bing.com/maps?q=${encodeURIComponent(`${rawName} ${trimmedLoc}`)}`,
            hasBingPlaces: false,
          });
        }
      } catch {
        // Ignore OSM transient failures
      } finally {
        clearTimeout(timer);
      }
    };

    // 4. Multi-Query DuckDuckGo & Business Directory Scraper (Justdial, Sulekha, IndiaMART, YellowPages, Social Pages)
    const ddgDirectorySweepTask = async () => {
      const ddgQueries = isPaidUser
        ? [
            { q: `${trimmedQuery} ${trimmedLoc}`.trim(), tag: 'DuckDuckGo Web' },
            {
              q: `${trimmedQuery} ${trimmedLoc} (justdial OR sulekha OR indiamart OR yellowpages OR yelp)`.trim(),
              tag: 'Business Directory',
            },
            {
              q: `${trimmedQuery} ${trimmedLoc} (instagram.com OR facebook.com OR linktr.ee)`.trim(),
              tag: 'Social Profile',
            },
            {
              q: `${trimmedQuery} ${trimmedLoc} email contact phone`.trim(),
              tag: 'Web Contact Sweep',
            },
          ]
        : [
            { q: `${trimmedQuery} ${trimmedLoc}`.trim(), tag: 'DuckDuckGo Web' },
            {
              q: `${trimmedQuery} ${trimmedLoc} (justdial OR sulekha OR yellowpages OR yelp)`.trim(),
              tag: 'Business Directory',
            },
          ];

      const sweeps = await Promise.all(
        ddgQueries.map(async (entry) => ({
          tag: entry.tag,
          res: await searchDuckDuckGoHtml(entry.q),
        }))
      );

      for (const sweep of sweeps) {
        const cap = isPaidUser ? 18 : 6;
        for (const r of sweep.res.results.slice(0, cap)) {
          const cleanTitle = r.title
            .split('|')[0]
            ?.split(' - ')[0]
            ?.split(' — ')[0]
            ?.replace(/\s*\(@[^)]+\)\s*/g, '')
            ?.trim();
          if (
            !cleanTitle ||
            cleanTitle.length < 3 ||
            cleanTitle.length > 80 ||
            /^(top\s+\d+|the\s+best\s+\d+|best\s+\d+|\d+\s+best|list\s+of|find\s+best|wikipedia)/i.test(
              cleanTitle
            )
          ) {
            continue;
          }
          const lowerUrl = r.url.toLowerCase();
          if (
            lowerUrl.includes('yelp.com/search') ||
            lowerUrl.includes('expertise.com') ||
            lowerUrl.includes('threebestrated.') ||
            lowerUrl.includes('opencare.com') ||
            lowerUrl.includes('wikipedia.org') ||
            lowerUrl.includes('reddit.com') ||
            lowerUrl.includes('quora.com') ||
            lowerUrl.includes('amazon.') ||
            lowerUrl.includes('flipkart.')
          ) {
            continue;
          }
          const snippetEmail = extractSocialsAndEmail(`${r.snippet} ${r.url}`).emails[0] ?? null;
          const phoneMatch = r.snippet.match(/(\+?\d[\d\s().-]{7,16}\d)/);
          const ownerMatch = extractOwnerCandidateFromHtml(`${r.title} ${r.snippet}`);

          let sourceLabel = sweep.tag;
          if (lowerUrl.includes('justdial.')) sourceLabel = 'Justdial Directory';
          else if (lowerUrl.includes('sulekha.')) sourceLabel = 'Sulekha Directory';
          else if (lowerUrl.includes('indiamart.')) sourceLabel = 'IndiaMART Directory';
          else if (lowerUrl.includes('yellowpages.')) sourceLabel = 'YellowPages Directory';
          else if (lowerUrl.includes('yelp.')) sourceLabel = 'Yelp Directory';
          else if (lowerUrl.includes('instagram.')) sourceLabel = 'Instagram Page';
          else if (lowerUrl.includes('facebook.') || lowerUrl.includes('fb.com')) {
            sourceLabel = 'Facebook Page';
          }

          const isDirectoryAggregator =
            lowerUrl.includes('yelp.') ||
            lowerUrl.includes('yellowpages.') ||
            lowerUrl.includes('justdial.') ||
            lowerUrl.includes('sulekha.') ||
            lowerUrl.includes('indiamart.');

          addCandidate({
            name: cleanTitle,
            category: trimmedQuery,
            address: trimmedLoc || 'Local Area',
            phone: phoneMatch?.[1] ?? null,
            website: isDirectoryAggregator ? null : r.url,
            ownerName: ownerMatch.ownerName,
            email: snippetEmail,
            sourceEngine: sourceLabel,
            sourceUrl: r.url,
            hasBingPlaces: false,
          });
        }
      }
    };

    // 5. Bing Local / Bing Places HTML Check & Lead Scraper
    const bingPlacesTask = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(
          `${trimmedQuery} ${trimmedLoc}`.trim()
        )}&count=${isPaidUser ? 30 : 10}`;
        const resp = await fetch(bingUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!resp.ok) return;
        const html = await resp.text();

        // Capture Bing Local / Entity card titles (strong Bing Places signal)
        const entityRegex =
          /class=["'][^"']*(?:lc_content|b_entityTitle|b_lLeft|b_localListItem)[^"']*["'][^>]*>([\s\S]{0,600}?)<\/(?:div|li|h2|h3|a)>/gi;
        for (const m of html.matchAll(entityRegex)) {
          const cleanText = m[1]
            .replace(/<[^>]+>/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/\s+/g, ' ')
            .trim();
          const candidateTitle = cleanText.split('·')[0]?.split('(')[0]?.trim();
          if (
            candidateTitle &&
            candidateTitle.length >= 3 &&
            candidateTitle.length <= 70 &&
            !/^(see more|directions|website|call|hours|reviews|bing maps)/i.test(candidateTitle)
          ) {
            bingMatchedNameSet.add(candidateTitle);
          }
        }

        // Capture Bing search results (<li class="b_algo"> ... <h2><a href="...">Title</a></h2>)
        const algoRegex = /<li[^>]+class=["'][^"']*b_algo[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi;
        let count = 0;
        const cap = isPaidUser ? 24 : 8;
        for (const m of html.matchAll(algoRegex)) {
          if (count >= cap) break;
          const block = m[1] || '';
          const linkMatch = block.match(/<h2[^>]*>[\s\S]*?<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
          if (!linkMatch) continue;
          const rawUrl = linkMatch[1];
          const rawTitle = linkMatch[2]
            .replace(/<[^>]+>/g, '')
            .replace(/&amp;/g, '&')
            .replace(/&#39;/g, "'")
            .replace(/&quot;/g, '"')
            .trim();
          const cleanTitle = rawTitle.split('|')[0]?.split(' - ')[0]?.trim();
          if (
            !cleanTitle ||
            cleanTitle.length < 3 ||
            cleanTitle.length > 80 ||
            /^(top\s+\d+|the\s+best\s+\d+|best\s+\d+|\d+\s+best|wikipedia)/i.test(cleanTitle)
          ) {
            continue;
          }
          const lowerUrl = rawUrl.toLowerCase();
          if (
            lowerUrl.includes('wikipedia.org') ||
            lowerUrl.includes('reddit.com') ||
            lowerUrl.includes('quora.com') ||
            lowerUrl.includes('yelp.com/search')
          ) {
            continue;
          }
          const snippetText = block
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
          const snippetEmail = extractSocialsAndEmail(`${snippetText} ${rawUrl}`).emails[0] ?? null;
          const phoneMatch = snippetText.match(/(\+?\d[\d\s().-]{7,16}\d)/);
          const ownerMatch = extractOwnerCandidateFromHtml(snippetText);
          count++;
          addCandidate({
            name: cleanTitle,
            category: trimmedQuery,
            address: trimmedLoc || 'Local Area',
            phone: phoneMatch?.[1] ?? null,
            website:
              lowerUrl.includes('yelp.') ||
              lowerUrl.includes('justdial.') ||
              lowerUrl.includes('sulekha.') ||
              lowerUrl.includes('yellowpages.')
                ? null
                : rawUrl,
            ownerName: ownerMatch.ownerName,
            email: snippetEmail,
            sourceEngine: 'Bing Places / Web',
            sourceUrl: rawUrl,
            hasBingPlaces: true,
          });
        }
      } catch {
        // Bing scrape timeout/block is non-fatal
      } finally {
        clearTimeout(timer);
      }
    };

    // 6. Free Zero-API-Key Social Profile Scraper (Instagram, Facebook Pages, LinkedIn Profiles & Companies)
    const fetchBingOrganicResults = async (
      searchQ: string,
      maxCount: number
    ): Promise<{ title: string; url: string; snippet: string }[]> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(searchQ)}&count=${Math.min(
          30,
          Math.max(5, maxCount)
        )}`;
        const resp = await fetch(bingUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        if (!resp.ok) return [];
        const html = await resp.text();
        const items: { title: string; url: string; snippet: string }[] = [];
        const algoRegex = /<li[^>]+class=["'][^"']*b_algo[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi;
        for (const m of html.matchAll(algoRegex)) {
          if (items.length >= maxCount) break;
          const block = m[1] || '';
          const linkMatch = block.match(
            /<h2[^>]*>[\s\S]*?<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/i
          );
          if (!linkMatch) continue;
          const resolvedUrl = decodeBingClickUrl(linkMatch[1]);
          const title = decodeHtmlText(linkMatch[2] || '');
          const snippet = decodeHtmlText(block);
          if (resolvedUrl && title) {
            items.push({ title, url: resolvedUrl, snippet });
          }
        }
        return items;
      } catch {
        return [];
      } finally {
        clearTimeout(timer);
      }
    };

    const socialProfileScraperTask = async () => {
      if (selectedSocialProfiles.length === 0) return;
      const locPart = trimmedLoc ? ` "${trimmedLoc}"` : '';
      const locPlain = trimmedLoc ? ` ${trimmedLoc}` : '';
      const perPlatformCap = isPaidUser ? 28 : 10;

      const formatHandleFallback = (handle: string) =>
        handle
          .replace(/^(@|in\/|company\/)/i, '')
          .replace(/[._-]+/g, ' ')
          .replace(/\b\w/g, (c) => c.toUpperCase())
          .trim();

      const ingestSocialHits = (
        expectedPlatform: SocialProfilePlatformServer,
        hits: { title: string; url: string; snippet: string }[]
      ) => {
        let added = 0;
        const seenCanonical = new Set<string>();
        for (const hit of hits) {
          if (added >= perPlatformCap) break;
          const parsed = parseSocialProfileUrl(hit.url);
          if (!parsed || parsed.platform !== expectedPlatform) continue;
          if (seenCanonical.has(parsed.canonicalUrl)) continue;
          seenCanonical.add(parsed.canonicalUrl);

          const rawTitle = decodeHtmlText(hit.title || '');
          const snippet = decodeHtmlText(hit.snippet || '');
          const combined = `${rawTitle} ${snippet}`;
          const extracted = extractSocialsAndEmail(combined);
          const bioEmail = extracted.emails[0] ?? null;
          const phoneMatch = combined.match(/(\+?\d[\d\s().-]{7,16}\d)/);
          const ownerMatch = extractOwnerCandidateFromHtml(combined);

          let displayName = '';
          let ownerName: string | null = ownerMatch.ownerName || null;
          let ownerRole: string | null = null;

          if (expectedPlatform === 'instagram') {
            displayName = rawTitle
              .replace(/\s*[•·|–-]\s*Instagram.*$/i, '')
              .replace(/\s*\(@[^)]+\)\s*/g, ' ')
              .replace(/\s+on Instagram.*$/i, '')
              .trim();
            if (!displayName || displayName.length < 2 || /^instagram$/i.test(displayName)) {
              displayName = formatHandleFallback(parsed.handle);
            }
          } else if (expectedPlatform === 'facebook') {
            displayName = rawTitle
              .replace(/\s*[|–-]\s*Facebook.*$/i, '')
              .replace(/\s*[|–-]\s*Home\s*$/i, '')
              .split('|')[0]
              .trim();
            if (!displayName || displayName.length < 2 || /^facebook$/i.test(displayName)) {
              displayName = formatHandleFallback(parsed.handle);
            }
          } else {
            const stripped = rawTitle
              .replace(/\s*[|–-]\s*LinkedIn.*$/i, '')
              .replace(/\s*:\s*Overview.*$/i, '')
              .trim();
            if (parsed.isPerson) {
              const parts = stripped
                .split(/\s+[-–|]\s+/)
                .map((p) => p.trim())
                .filter(Boolean);
              const person = parts[0] || formatHandleFallback(parsed.handle);
              const role = parts[1] || 'Founder / Decision-Maker';
              let company = parts[2] || '';
              if (!company && /\bat\s+(.+)$/i.test(role)) {
                company = role.match(/\bat\s+(.+)$/i)?.[1]?.trim() || '';
              }
              ownerName = person;
              ownerRole = role.slice(0, 80);
              displayName = company
                ? `${company} (${person})`
                : `${person} — ${role}`;
            } else {
              displayName = stripped.split('|')[0]?.trim() || formatHandleFallback(parsed.handle);
            }
          }

          displayName = displayName.replace(/\s+/g, ' ').trim().slice(0, 90);
          if (!displayName || displayName.length < 2) continue;

          const sourceEngine =
            expectedPlatform === 'instagram'
              ? 'Instagram Profile'
              : expectedPlatform === 'facebook'
                ? 'Facebook Page'
                : parsed.isPerson
                  ? 'LinkedIn Profile'
                  : 'LinkedIn Company';

          added++;
          addCandidate({
            name: displayName,
            category: trimmedQuery,
            address: trimmedLoc || `${sourceEngine} (${parsed.handle})`,
            phone: phoneMatch?.[1] ?? null,
            website: parsed.canonicalUrl,
            ownerName,
            ownerRole,
            ownerEmail: bioEmail,
            email: bioEmail,
            sourceEngine,
            sourceUrl: parsed.canonicalUrl,
            hasBingPlaces: false,
            socialProfilePlatform: expectedPlatform,
            socialProfileUrl: parsed.canonicalUrl,
            socialHandle: parsed.handle,
          });
        }
      };

      const platformJobs = selectedSocialProfiles.map(async (platform) => {
        if (platform === 'instagram') {
          const queries = [
            searchDuckDuckGoHtml(`site:instagram.com "${trimmedQuery}"${locPart}`),
            fetchBingOrganicResults(
              `site:instagram.com ${trimmedQuery}${locPlain}`,
              isPaidUser ? 24 : 10
            ),
            ...(isPaidUser
              ? [
                  searchDuckDuckGoHtml(
                    `site:instagram.com "${trimmedQuery}"${locPart} (email OR contact OR WhatsApp OR DM)`
                  ),
                ]
              : []),
          ];
          const settled = await Promise.allSettled(queries);
          const hits: { title: string; url: string; snippet: string }[] = [];
          settled.forEach((s) => {
            if (s.status !== 'fulfilled') return;
            const val = s.value;
            if (Array.isArray(val)) hits.push(...val);
            else if (val && Array.isArray(val.results)) hits.push(...val.results);
          });
          ingestSocialHits('instagram', hits);
        } else if (platform === 'facebook') {
          const queries = [
            searchDuckDuckGoHtml(`site:facebook.com "${trimmedQuery}"${locPart}`),
            fetchBingOrganicResults(
              `site:facebook.com ${trimmedQuery}${locPlain}`,
              isPaidUser ? 24 : 10
            ),
            ...(isPaidUser
              ? [
                  searchDuckDuckGoHtml(
                    `site:facebook.com "${trimmedQuery}"${locPart} (phone OR email OR WhatsApp OR contact)`
                  ),
                ]
              : []),
          ];
          const settled = await Promise.allSettled(queries);
          const hits: { title: string; url: string; snippet: string }[] = [];
          settled.forEach((s) => {
            if (s.status !== 'fulfilled') return;
            const val = s.value;
            if (Array.isArray(val)) hits.push(...val);
            else if (val && Array.isArray(val.results)) hits.push(...val.results);
          });
          ingestSocialHits('facebook', hits);
        } else if (platform === 'linkedin') {
          const queries = [
            searchDuckDuckGoHtml(`site:linkedin.com/in "${trimmedQuery}"${locPart}`),
            searchDuckDuckGoHtml(`site:linkedin.com/company "${trimmedQuery}"${locPart}`),
            fetchBingOrganicResults(
              `site:linkedin.com ${trimmedQuery}${locPlain}`,
              isPaidUser ? 24 : 10
            ),
          ];
          const settled = await Promise.allSettled(queries);
          const hits: { title: string; url: string; snippet: string }[] = [];
          settled.forEach((s) => {
            if (s.status !== 'fulfilled') return;
            const val = s.value;
            if (Array.isArray(val)) hits.push(...val);
            else if (val && Array.isArray(val.results)) hits.push(...val.results);
          });
          ingestSocialHits('linkedin', hits);
        }
      });

      await Promise.allSettled(platformJobs);
    };

    if (onlySocialMode) {
      await Promise.all([socialProfileScraperTask(), geminiDiscoveryTask()]);
    } else {
      await Promise.all([
        geminiDiscoveryTask(),
        overpassTask(),
        osmTask(),
        ddgDirectorySweepTask(),
        bingPlacesTask(),
        socialProfileScraperTask(),
      ]);
    }

    const baseLat = typeof lat === 'number' ? lat : null;
    const baseLng = typeof lng === 'number' ? lng : null;

    const mappedLeads = collected.map((item, idx) => {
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

      const parsedSocialFallback =
        item.socialProfilePlatform && item.socialProfileUrl
          ? {
              platform: item.socialProfilePlatform,
              canonicalUrl: item.socialProfileUrl,
              handle: item.socialHandle ?? null,
            }
          : parseSocialProfileUrl(item.sourceUrl) || parseSocialProfileUrl(item.website);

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
        ownerRole: item.ownerRole || null,
        ownerEmail: cleanEmail,
        emails: emailList,
        sourceEngine: item.sourceEngine || 'Web / Directory',
        hasBingPlaces: Boolean(item.hasBingPlaces),
        socialProfilePlatform: parsedSocialFallback?.platform ?? null,
        socialProfileUrl:
          parsedSocialFallback?.canonicalUrl &&
          validatePublicHttpUrl(parsedSocialFallback.canonicalUrl)
            ? validatePublicHttpUrl(parsedSocialFallback.canonicalUrl)!.toString()
            : null,
        socialHandle: item.socialHandle || parsedSocialFallback?.handle || null,
        bingMapsUri: `https://www.bing.com/maps?q=${encodeURIComponent(
          `${item.name} ${item.address || trimmedLoc}`
        )}`,
        sourceUrl:
          item.sourceUrl && validatePublicHttpUrl(item.sourceUrl)
            ? validatePublicHttpUrl(item.sourceUrl)!.toString()
            : null,
      };
    });

    const socialScopedLeads = onlySocialMode
      ? mappedLeads.filter(
          (lead) =>
            lead.socialProfilePlatform !== null &&
            selectedSocialProfiles.includes(lead.socialProfilePlatform)
        )
      : mappedLeads;

    if (activeTargets.includes('has_email')) {
      const needsScrape = socialScopedLeads
        .filter(
          (lead) =>
            !lead.ownerEmail &&
            lead.emails.length === 0 &&
            Boolean(lead.websiteUri) &&
            isOfficialWebsiteUrl(lead.websiteUri)
        )
        .slice(0, 25);
      await runWithConcurrency(needsScrape, 6, async (lead) => {
        if (!lead.websiteUri) return;
        const scraped = await scrapeEmailsForWebsiteUrl(lead.websiteUri, {
          timeoutMs: 2800,
          maxSubpages: 2,
        });
        if (scraped.emails.length > 0) {
          lead.emails = scraped.emails;
          lead.ownerEmail = scraped.emails[0];
        }
        if (!lead.ownerName && scraped.ownerName) {
          lead.ownerName = scraped.ownerName;
        }
      });
    }

    const filteredLeads =
      activeTargets.length === 0
        ? socialScopedLeads
        : socialScopedLeads.filter((lead) => {
            const hasOfficialSite = isOfficialWebsiteUrl(lead.websiteUri);
            const hasSocialOnlySite = isSocialOnlyWebsiteUrl(lead.websiteUri);
            const hasPhone = Boolean(lead.phone && lead.phone.trim());
            const hasEmail = Boolean(
              lead.ownerEmail || (lead.emails && lead.emails.length > 0)
            );
            const check = (t: PreScanTargetServer): boolean => {
              if (t === 'has_email') return hasEmail;
              if (t === 'no_website') return !hasOfficialSite;
              if (t === 'social_only_website') return hasSocialOnlySite;
              if (t === 'no_gmb') return true; // Cross-checked against Google Places names on client
              if (t === 'no_bing_places') return !lead.hasBingPlaces;
              if (t === 'no_phone') return !hasPhone;
              if (t === 'no_email') return !hasEmail;
              return true;
            };
            return matchMode === 'all'
              ? activeTargets.every(check)
              : activeTargets.some(check);
          });

    res.json({
      ok: true,
      searchGroundingLimited,
      leads: filteredLeads.slice(0, targetMaxLeads),
      bingMatchedNames: Array.from(bingMatchedNameSet),
    });
  });

  // Zero-API-Key Multi-Platform Social & Community Buyer-Intent Scraper
  const handleSocialScrape = async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required for social lead scanning.' });
      return;
    }
    const {
      searchToken,
      query,
      subreddits,
      platforms,
      buyerIntentOnly = true,
      tzOffsetMinutes,
    } = req.body as {
      searchToken?: string;
      query?: string;
      subreddits?: string[];
      platforms?: SocialPlatformKey[];
      buyerIntentOnly?: boolean;
      tzOffsetMinutes?: number;
    };

    const resolvedUid = verifiedUser.uid;
    const isPaidUser = Boolean(await getActiveSubscriptionAsync(resolvedUid, verifiedUser.idToken));
    let quotaMeta: {
      freeSearchesUsed?: number;
      freeSearchesRemaining?: number;
      nextResetAt?: string;
    } = {};

    if (!verifySearchTokenForUid(searchToken, resolvedUid, { consume: true, scope: 'search' })) {
      const tzNorm = normalizeTzOffsetMinutes(tzOffsetMinutes);
      const cookieQuota = readSignedQuotaCookie(req, resolvedUid);
      const fsQuota = await getUserQuotaFromFirestore(resolvedUid, verifiedUser.idToken);
      const now = Date.now();
      const mergedHint: SignedQuotaCookiePayload | null = (() => {
        if (!fsQuota || !fsQuota.exists) return cookieQuota;
        const base: SignedQuotaCookiePayload = cookieQuota
          ? { ...cookieQuota }
          : {
              uid: resolvedUid,
              dailyCount: 0,
              lastResetAtMs: now,
              nextResetAtMs: fsQuota.freeQuotaResetAtMs ?? computeNextMidnightMs(now, tzNorm),
            };
        if (
          !isPaidUser &&
          fsQuota.freeSearchesUsed > 0 &&
          (fsQuota.freeQuotaResetAtMs === null || fsQuota.freeQuotaResetAtMs > now)
        ) {
          base.dailyCount = Math.max(base.dailyCount, fsQuota.freeSearchesUsed);
          base.nextResetAtMs = Math.max(
            base.nextResetAtMs,
            fsQuota.freeQuotaResetAtMs ?? computeNextMidnightMs(now, tzNorm)
          );
        }
        if (
          isPaidUser &&
          fsQuota.paidSearchesUsed > 0 &&
          (fsQuota.paidQuotaResetAtMs === null || fsQuota.paidQuotaResetAtMs > now)
        ) {
          base.paidDailyCount = Math.max(base.paidDailyCount ?? 0, fsQuota.paidSearchesUsed);
          base.paidNextResetAtMs = Math.max(
            base.paidNextResetAtMs ?? 0,
            fsQuota.paidQuotaResetAtMs ?? computeNextMidnightMs(now, tzNorm)
          );
        }
        return base;
      })();
      const limitCheck = consumeSearchRateLimit(
        `uid:${resolvedUid}`,
        isPaidUser,
        tzNorm,
        resolvedUid,
        getClientIp(req),
        mergedHint
      );
      quotaMeta = {
        freeSearchesUsed: limitCheck.freeSearchesUsed,
        freeSearchesRemaining: limitCheck.freeSearchesRemaining,
        nextResetAt: limitCheck.nextResetAt,
      };
      if (isPaidUser && limitCheck.allowed && typeof limitCheck.paidSearchesUsed === 'number') {
        setSignedQuotaCookie(res, req, {
          uid: resolvedUid,
          dailyCount: cookieQuota?.dailyCount ?? 0,
          lastResetAtMs: limitCheck.lastResetAtMs,
          nextResetAtMs: limitCheck.paidNextResetAtMs ?? limitCheck.nextResetAtMs,
          lastSearchAtMs: limitCheck.lastSearchAtMs,
          paidDailyCount: limitCheck.paidSearchesUsed,
          paidNextResetAtMs: limitCheck.paidNextResetAtMs ?? limitCheck.nextResetAtMs,
          paidHourlyTsSec: limitCheck.paidHourlyTsSec ?? [],
        });
        await syncUserPaidQuotaToFirestore({
          uid: resolvedUid,
          email: verifiedUser.rawEmail || verifiedUser.email,
          displayName: verifiedUser.displayName,
          paidSearchesUsed: limitCheck.paidSearchesUsed,
          nextResetAtMs: limitCheck.paidNextResetAtMs ?? limitCheck.nextResetAtMs,
          idToken: verifiedUser.idToken,
          fsState: fsQuota,
        });
      }
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(Math.max(1, limitCheck.retryAfterSeconds)));
        res.status(429).json({
          ok: false,
          dailyLimitReached: Boolean(limitCheck.dailyLimitReached),
          paidFairUseLimitReached: Boolean(limitCheck.paidFairUseLimitReached),
          rateLimited: !limitCheck.dailyLimitReached,
          retryAfterSeconds: limitCheck.retryAfterSeconds,
          nextResetAt: limitCheck.nextResetAt,
          freeSearchesUsed: limitCheck.freeSearchesUsed,
          freeSearchesRemaining: limitCheck.freeSearchesRemaining,
          error:
            limitCheck.error ||
            (limitCheck.dailyLimitReached
              ? "Today's 3 free searches are used. Your free limit resets at 12:00 AM, or upgrade to a paid plan to continue right now."
              : 'Search temporarily paused due to high scan activity. Please try again in a few minutes.'),
        });
        return;
      }
    } else if (isPaidUser) {
      const socialBurst = enforceMultiWindowLimit([
        {
          key: `social_scrape_paid_min:${resolvedUid}`,
          max: PAID_SEARCH_PER_MINUTE_LIMIT + 2,
          windowMs: MINUTE_MS,
          label: 'minute',
        },
        {
          key: `social_scrape_paid_hr:${resolvedUid}`,
          max: PAID_SEARCH_HOURLY_LIMIT + 5,
          windowMs: SEARCH_WINDOW_MS,
          label: 'hour',
        },
      ]);
      if (!socialBurst.allowed) {
        res.setHeader('Retry-After', String(socialBurst.retryAfterSeconds));
        res.status(429).json({
          ok: false,
          rateLimited: true,
          retryAfterSeconds: socialBurst.retryAfterSeconds,
          error: `Social scan fair-use limit reached. Please try again in ${formatRetryWait(socialBurst.retryAfterSeconds)}.`,
        });
        return;
      }
    }

    const allowedPlatformSet = new Set<SocialPlatformKey>([
      'reddit',
      'hackernews',
      'mastodon',
      'devto',
      'lemmy',
      'web_social',
    ]);
    const requestedPlatforms: SocialPlatformKey[] = Array.isArray(platforms) && platforms.length > 0
      ? platforms.filter((p): p is SocialPlatformKey => allowedPlatformSet.has(p))
      : ['reddit', 'hackernews', 'mastodon', 'devto', 'lemmy', 'web_social'];
    const activePlatforms = new Set<SocialPlatformKey>(
      requestedPlatforms.length > 0 ? requestedPlatforms : ['reddit']
    );

    const sanitizedSubreddits = (Array.isArray(subreddits) ? subreddits : [])
      .map((s) => String(s || '').trim().replace(/^\/?r\//i, '').replace(/[^a-zA-Z0-9_]/g, ''))
      .filter((s) => s.length >= 2 && s.length <= 32)
      .filter((s, idx, arr) => arr.indexOf(s) === idx)
      .slice(0, 8);

    const activeSubreddits =
      sanitizedSubreddits.length > 0 ? sanitizedSubreddits : DEFAULT_REDDIT_SUBREDDITS;
    const trimmedQuery = (query || '').trim();
    const queryTokens = trimmedQuery
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    const sourcesUsedSet = new Set<string>();

    // Reddit sources
    const rssTask = activePlatforms.has('reddit')
      ? (async () => {
          const list = await fetchCombinedSubredditRssPosts(activeSubreddits);
          if (list.length > 0) sourcesUsedSet.add('Reddit Live RSS');
          return list;
        })()
      : Promise.resolve<RawRedditCandidate[]>([]);

    const singleSubForPullPush =
      sanitizedSubreddits.length === 1 ? sanitizedSubreddits[0] : undefined;
    const pullPushTask = activePlatforms.has('reddit')
      ? (async () => {
          const effectiveQuery =
            trimmedQuery ||
            (buyerIntentOnly ? 'looking to hire website OR seo OR marketing agency' : '');
          if (!effectiveQuery && !singleSubForPullPush) return [];
          const rows = await fetchPullPushPosts(effectiveQuery, singleSubForPullPush);
          if (rows.length > 0) sourcesUsedSet.add('Reddit PullPush');
          return rows;
        })()
      : Promise.resolve<RawRedditCandidate[]>([]);

    const ddgRedditTask = activePlatforms.has('reddit') && trimmedQuery
      ? (async () => {
          const subScope =
            sanitizedSubreddits.length > 0 && sanitizedSubreddits.length <= 3
              ? sanitizedSubreddits.map((s) => `site:reddit.com/r/${s}`).join(' OR ')
              : 'site:reddit.com';
          const searchQ = `(${subScope}) ${trimmedQuery} ("looking to hire" OR "[Hiring]" OR "need a website" OR "looking for an agency")`;
          const ddg = await searchDuckDuckGoHtml(searchQ);
          const list: RawRedditCandidate[] = [];
          for (const r of ddg.results) {
            if (!r.url.toLowerCase().includes('reddit.com/r/')) continue;
            const subMatch = r.url.match(/reddit\.com\/r\/([a-zA-Z0-9_]+)/i);
            const subName = subMatch?.[1] || 'reddit';
            if (
              sanitizedSubreddits.length > 0 &&
              !sanitizedSubreddits.some((s) => s.toLowerCase() === subName.toLowerCase())
            ) {
              continue;
            }
            list.push({
              id: `ddg_${crypto.createHash('md5').update(r.url).digest('hex').slice(0, 12)}`,
              platform: 'reddit',
              platformLabel: 'Reddit',
              title: r.title.replace(/\s*:\s*r\/\w+\s*$/i, '').trim(),
              selftext: r.snippet,
              author: 'reddit_thread',
              subreddit: subName,
              permalink: r.url,
              createdAt: new Date().toISOString(),
              score: 1,
              numComments: 0,
              source: 'Reddit Web Index',
            });
          }
          if (list.length > 0) sourcesUsedSet.add('Reddit Web Index');
          return list;
        })()
      : Promise.resolve<RawRedditCandidate[]>([]);

    // Additional Community & Social Platforms
    const hnTask = activePlatforms.has('hackernews')
      ? fetchHackerNewsPosts(trimmedQuery).then((rows) => {
          if (rows.length > 0) sourcesUsedSet.add('Hacker News');
          return rows;
        })
      : Promise.resolve<RawRedditCandidate[]>([]);

    const mastodonTask = activePlatforms.has('mastodon')
      ? fetchMastodonTagPosts(trimmedQuery).then((rows) => {
          if (rows.length > 0) sourcesUsedSet.add('Mastodon');
          return rows;
        })
      : Promise.resolve<RawRedditCandidate[]>([]);

    const devtoTask = activePlatforms.has('devto')
      ? fetchDevToPosts(trimmedQuery).then((rows) => {
          if (rows.length > 0) sourcesUsedSet.add('Dev.to');
          return rows;
        })
      : Promise.resolve<RawRedditCandidate[]>([]);

    const lemmyTask = activePlatforms.has('lemmy')
      ? fetchLemmyPosts(trimmedQuery).then((rows) => {
          if (rows.length > 0) sourcesUsedSet.add('Lemmy');
          return rows;
        })
      : Promise.resolve<RawRedditCandidate[]>([]);

    const webSocialTask = activePlatforms.has('web_social')
      ? fetchWebSocialPosts(trimmedQuery).then((rows) => {
          if (rows.length > 0) sourcesUsedSet.add('X / LinkedIn Web Index');
          return rows;
        })
      : Promise.resolve<RawRedditCandidate[]>([]);

    const [
      rssPosts,
      pullPushPosts,
      ddgPosts,
      hnPosts,
      mastoPosts,
      devtoPosts,
      lemmyPosts,
      webSocialPosts,
    ] = await Promise.all([
      rssTask,
      pullPushTask,
      ddgRedditTask,
      hnTask,
      mastodonTask,
      devtoTask,
      lemmyTask,
      webSocialTask,
    ]);

    const seenKeys = new Set<string>();
    const seenTitleSigs = new Set<string>();
    const combinedRaw: RawRedditCandidate[] = [];

    const addUniqueCandidate = (item: RawRedditCandidate) => {
      const linkKey = item.permalink
        .toLowerCase()
        .replace(/^https?:\/\/(old\.|www\.)?/, '')
        .replace(/\/$/, '');
      const titleKey = item.title
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 72);
      const dedupeKey =
        linkKey.includes('/comments/')
          ? linkKey.split('/comments/')[1]?.split('/')[0] || linkKey
          : linkKey || titleKey;
      if (!dedupeKey || seenKeys.has(dedupeKey)) return;
      if (titleKey.length >= 24 && seenTitleSigs.has(titleKey)) return;
      seenKeys.add(dedupeKey);
      if (titleKey.length >= 24) seenTitleSigs.add(titleKey);
      combinedRaw.push(item);
    };

    pullPushPosts.forEach(addUniqueCandidate);
    ddgPosts.forEach(addUniqueCandidate);
    hnPosts.forEach(addUniqueCandidate);
    mastoPosts.forEach(addUniqueCandidate);
    lemmyPosts.forEach(addUniqueCandidate);
    devtoPosts.forEach(addUniqueCandidate);
    webSocialPosts.forEach(addUniqueCandidate);
    rssPosts.forEach(addUniqueCandidate);

    const analyzedAll = combinedRaw.map(analyzeRedditPost);

    const finalPosts = analyzedAll.filter((post) => {
      if (buyerIntentOnly) {
        if (!post.isHiringPost || post.isForHirePost || post.isInformationalOrNews) {
          return false;
        }
      }
      if (queryTokens.length > 0) {
        const hay = `${post.title} ${post.selftext} ${post.subreddit}`.toLowerCase();
        const matchesQuery = queryTokens.some((tok) => {
          if (tok.length <= 4) {
            const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            return new RegExp(`\\b${escaped}\\b`, 'i').test(hay);
          }
          return hay.includes(tok);
        });
        if (!matchesQuery) {
          return false;
        }
      }
      return true;
    });

    const activeSubSet = new Set(activeSubreddits.map((s) => s.toLowerCase()));
    finalPosts.sort((a, b) => {
      if (b.intentScore !== a.intentScore) {
        return b.intentScore - a.intentScore;
      }
      const aInSub =
        a.platform === 'reddit' && activeSubSet.has(a.subreddit.toLowerCase()) ? 1 : 0;
      const bInSub =
        b.platform === 'reddit' && activeSubSet.has(b.subreddit.toLowerCase()) ? 1 : 0;
      if (bInSub !== aInSub) {
        return bInSub - aInSub;
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

    res.json({
      ok: true,
      posts: finalPosts.slice(0, 60),
      sourcesUsed: Array.from(sourcesUsedSet),
      subredditsScanned: activeSubreddits,
      ...quotaMeta,
    });
  };

  app.post('/api/reddit/scrape', handleSocialScrape);
  app.post('/api/social/scrape', handleSocialScrape);

  // Send real outreach email using Resend, Brevo, Mailjet, Mailtrap, SMTP2GO, or custom webhook
  app.post('/api/outreach/email', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required.' });
      return;
    }
    const {
      provider,
      to,
      subject,
      body,
      leadName,
      senderName,
      config,
    } = req.body as {
      provider?: 'resend' | 'brevo' | 'mailjet' | 'mailtrap' | 'smtp2go' | 'custom_webhook';
      to?: string;
      subject?: string;
      body?: string;
      leadName?: string;
      senderName?: string;
      config?: {
        resendApiKey?: string;
        brevoApiKey?: string;
        mailjetApiKey?: string;
        mailjetApiSecret?: string;
        mailtrapApiToken?: string;
        smtp2goApiKey?: string;
        fromEmail?: string;
        replyTo?: string;
        webhookUrl?: string;
        webhookToken?: string;
      };
    };

    if (!(await getActiveSubscriptionAsync(verifiedUser.uid, verifiedUser.idToken))) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error: 'Active paid plan (₹99/week or ₹199/month) verified on server is required for Email API outreach.',
      });
      return;
    }

    const emailIp = getClientIp(req);
    const emailRateChecks = [
      {
        key: `outreach_email_min:${verifiedUser.uid}`,
        max: PAID_OUTREACH_PER_MINUTE_LIMIT,
        windowMs: MINUTE_MS,
        label: 'minute',
      },
      {
        key: `outreach_email_hr:${verifiedUser.uid}`,
        max: PAID_OUTREACH_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      },
      {
        key: `outreach_email_day:${verifiedUser.uid}`,
        max: PAID_OUTREACH_DAILY_LIMIT,
        windowMs: DAY_MS,
        label: 'day',
      },
    ];
    if (emailIp && emailIp !== 'unknown') {
      emailRateChecks.push({
        key: `outreach_email_ip_hr:${emailIp}`,
        max: PAID_OUTREACH_IP_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      });
    }
    const emailRate = enforceMultiWindowLimit(emailRateChecks);
    if (!emailRate.allowed) {
      res.setHeader('Retry-After', String(emailRate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        rateLimited: true,
        retryAfterSeconds: emailRate.retryAfterSeconds,
        error: `Email outreach fair-use limit reached (${PAID_OUTREACH_PER_MINUTE_LIMIT}/min, ${PAID_OUTREACH_HOURLY_LIMIT}/hour). Please try again in ${formatRetryWait(emailRate.retryAfterSeconds)}.`,
      });
      return;
    }

    const isSafeEmailAddress = (val: string): boolean => {
      if (!val || /[\r\n]/.test(val) || val.length > 200) return false;
      return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,20}$/.test(val.trim());
    };

    const parseSenderIdentity = (
      rawFrom: string,
      fallbackName?: string
    ): { email: string; name?: string; formatted: string } | null => {
      const cleaned = rawFrom.replace(/[\r\n]/g, '').trim();
      if (!cleaned) return null;
      const angleMatch = cleaned.match(/^([^<>]{0,120})<([^<>]+)>$/);
      if (angleMatch) {
        const extractedEmail = angleMatch[2].trim();
        if (!isSafeEmailAddress(extractedEmail)) return null;
        const extractedName = angleMatch[1].replace(/^["']|["']$/g, '').trim() || fallbackName?.replace(/[\r\n<>]/g, '').trim();
        return {
          email: extractedEmail,
          ...(extractedName ? { name: extractedName.slice(0, 100) } : {}),
          formatted: extractedName ? `${extractedName.slice(0, 100)} <${extractedEmail}>` : extractedEmail,
        };
      }
      if (!isSafeEmailAddress(cleaned)) return null;
      const safeName = fallbackName?.replace(/[\r\n<>]/g, '').trim();
      return {
        email: cleaned,
        ...(safeName ? { name: safeName.slice(0, 100) } : {}),
        formatted: safeName ? `${safeName.slice(0, 100)} <${cleaned}>` : cleaned,
      };
    };

    const cleanTo = typeof to === 'string' ? to.trim() : '';
    const cleanSubject = typeof subject === 'string' ? subject.replace(/[\r\n]+/g, ' ').trim().slice(0, 200) : '';
    const cleanBody = typeof body === 'string' ? body.slice(0, 8000) : '';
    const cleanLeadName = typeof leadName === 'string' ? leadName.replace(/[\r\n<>]/g, '').trim().slice(0, 120) : undefined;
    const rawReplyTo = config?.replyTo?.trim() || '';
    const cleanReplyTo = rawReplyTo && isSafeEmailAddress(rawReplyTo) ? rawReplyTo : '';

    if (!cleanTo || !isSafeEmailAddress(cleanTo) || !cleanSubject || !cleanBody) {
      res.status(400).json({ ok: false, error: 'Valid recipient email, subject, and body are required.' });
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
          from: from.replace(/[\r\n]/g, ''),
          to: [cleanTo],
          subject: cleanSubject,
          text: cleanBody,
        };
        if (cleanReplyTo) {
          resendPayload.reply_to = cleanReplyTo;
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

    if (provider === 'brevo') {
      const apiKey = config?.brevoApiKey?.trim();
      const fromParsed = parseSenderIdentity(config?.fromEmail || '', senderName);
      if (!apiKey || !fromParsed) {
        res.status(400).json({
          ok: false,
          error: 'Brevo API key and a valid verified Sender Email are required in Integrations.',
        });
        return;
      }

      try {
        const brevoPayload: Record<string, unknown> = {
          sender: {
            email: fromParsed.email,
            ...(fromParsed.name ? { name: fromParsed.name } : {}),
          },
          to: [
            {
              email: cleanTo,
              ...(cleanLeadName ? { name: cleanLeadName } : {}),
            },
          ],
          subject: cleanSubject,
          textContent: cleanBody,
        };
        if (cleanReplyTo) {
          brevoPayload.replyTo = { email: cleanReplyTo };
        }

        const r = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'api-key': apiKey,
          },
          body: JSON.stringify(brevoPayload),
        });
        const data = (await r.json().catch(() => ({}))) as {
          messageId?: string;
          message?: string;
          code?: string;
        };
        if (!r.ok) {
          res.status(r.status).json({
            ok: false,
            error: data.message || `Brevo returned status ${r.status}`,
          });
          return;
        }
        res.json({ ok: true, provider: 'brevo', messageId: data.messageId ?? 'sent' });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect to Brevo API.',
        });
        return;
      }
    }

    if (provider === 'mailjet') {
      const apiKey = config?.mailjetApiKey?.trim();
      const apiSecret = config?.mailjetApiSecret?.trim();
      const fromParsed = parseSenderIdentity(config?.fromEmail || '', senderName);
      if (!apiKey || !apiSecret || !fromParsed) {
        res.status(400).json({
          ok: false,
          error: 'Mailjet API Key, Secret Key, and verified Sender Email are required in Integrations.',
        });
        return;
      }

      try {
        const messageObj: Record<string, unknown> = {
          From: {
            Email: fromParsed.email,
            ...(fromParsed.name ? { Name: fromParsed.name } : {}),
          },
          To: [
            {
              Email: cleanTo,
              ...(cleanLeadName ? { Name: cleanLeadName } : {}),
            },
          ],
          Subject: cleanSubject,
          TextPart: cleanBody,
        };
        if (cleanReplyTo) {
          messageObj.ReplyTo = { Email: cleanReplyTo };
        }

        const basicAuth = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
        const r = await fetch('https://api.mailjet.com/v3.1/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Basic ${basicAuth}`,
          },
          body: JSON.stringify({ Messages: [messageObj] }),
        });
        const data = (await r.json().catch(() => ({}))) as {
          ErrorMessage?: string;
          Messages?: {
            Status?: string;
            Errors?: { ErrorMessage?: string }[];
            To?: { MessageID?: number | string; MessageUUID?: string }[];
          }[];
        };
        const firstMsg = data.Messages?.[0];
        if (!r.ok || (firstMsg && firstMsg.Status && firstMsg.Status !== 'success')) {
          const msgErr =
            firstMsg?.Errors?.[0]?.ErrorMessage ||
            data.ErrorMessage ||
            `Mailjet returned status ${r.status}`;
          res.status(r.ok ? 400 : r.status).json({
            ok: false,
            error: msgErr,
          });
          return;
        }
        const msgId =
          firstMsg?.To?.[0]?.MessageID !== undefined
            ? String(firstMsg.To[0].MessageID)
            : firstMsg?.To?.[0]?.MessageUUID || 'sent';
        res.json({ ok: true, provider: 'mailjet', messageId: msgId });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect to Mailjet API.',
        });
        return;
      }
    }

    if (provider === 'mailtrap') {
      const apiToken = config?.mailtrapApiToken?.trim();
      const fromParsed = parseSenderIdentity(config?.fromEmail || '', senderName);
      if (!apiToken || !fromParsed) {
        res.status(400).json({
          ok: false,
          error: 'Mailtrap Sending API Token and verified Sender Email are required in Integrations.',
        });
        return;
      }

      try {
        const mailtrapPayload: Record<string, unknown> = {
          from: {
            email: fromParsed.email,
            ...(fromParsed.name ? { name: fromParsed.name } : {}),
          },
          to: [
            {
              email: cleanTo,
              ...(cleanLeadName ? { name: cleanLeadName } : {}),
            },
          ],
          subject: cleanSubject,
          text: cleanBody,
        };
        if (cleanReplyTo) {
          mailtrapPayload.headers = { 'Reply-To': cleanReplyTo };
        }

        const r = await fetch('https://send.api.mailtrap.io/api/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiToken}`,
          },
          body: JSON.stringify(mailtrapPayload),
        });
        const data = (await r.json().catch(() => ({}))) as {
          success?: boolean;
          message_ids?: string[];
          errors?: string[];
          error?: string;
        };
        if (!r.ok || data.success === false) {
          res.status(r.ok ? 400 : r.status).json({
            ok: false,
            error:
              (Array.isArray(data.errors) && data.errors[0]) ||
              data.error ||
              `Mailtrap returned status ${r.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          provider: 'mailtrap',
          messageId: data.message_ids?.[0] ?? 'sent',
        });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect to Mailtrap API.',
        });
        return;
      }
    }

    if (provider === 'smtp2go') {
      const apiKey = config?.smtp2goApiKey?.trim();
      const fromParsed = parseSenderIdentity(config?.fromEmail || '', senderName);
      if (!apiKey || !fromParsed) {
        res.status(400).json({
          ok: false,
          error: 'SMTP2GO API Key and verified Sender Email are required in Integrations.',
        });
        return;
      }

      try {
        const smtp2goPayload: Record<string, unknown> = {
          sender: fromParsed.formatted,
          to: [cleanTo],
          subject: cleanSubject,
          text_body: cleanBody,
        };
        if (cleanReplyTo) {
          smtp2goPayload.custom_headers = [{ header: 'Reply-To', value: cleanReplyTo }];
        }

        const r = await fetch('https://api.smtp2go.com/v3/email/send', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-Smtp2go-Api-Key': apiKey,
          },
          body: JSON.stringify(smtp2goPayload),
        });
        const data = (await r.json().catch(() => ({}))) as {
          request_id?: string;
          data?: {
            succeeded?: number;
            failed?: number;
            failures?: string[];
            email_id?: string;
            error?: string;
          };
        };
        if (!r.ok || (data.data?.failed && data.data.failed > 0 && !data.data?.succeeded)) {
          res.status(r.ok ? 400 : r.status).json({
            ok: false,
            error:
              data.data?.error ||
              data.data?.failures?.[0] ||
              `SMTP2GO returned status ${r.status}`,
          });
          return;
        }
        res.json({
          ok: true,
          provider: 'smtp2go',
          messageId: data.data?.email_id ?? data.request_id ?? 'sent',
        });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to connect to SMTP2GO API.',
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
          redirect: 'error',
          headers,
          body: JSON.stringify({
            channel: 'email',
            to: cleanTo,
            fromEmail: config?.fromEmail?.trim() || undefined,
            replyTo: cleanReplyTo || undefined,
            subject: cleanSubject,
            body: cleanBody,
            leadName: cleanLeadName,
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
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in with Google required.' });
      return;
    }
    const {
      provider,
      toPhone,
      message,
      leadName,
      config,
    } = req.body as {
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

    if (!(await getActiveSubscriptionAsync(verifiedUser.uid, verifiedUser.idToken))) {
      res.status(402).json({
        ok: false,
        requiresUpgrade: true,
        error: 'Active paid plan (₹99/week or ₹199/month) verified on server is required for WhatsApp API outreach.',
      });
      return;
    }

    const waIp = getClientIp(req);
    const waRateChecks = [
      {
        key: `outreach_wa_min:${verifiedUser.uid}`,
        max: PAID_OUTREACH_PER_MINUTE_LIMIT,
        windowMs: MINUTE_MS,
        label: 'minute',
      },
      {
        key: `outreach_wa_hr:${verifiedUser.uid}`,
        max: PAID_OUTREACH_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      },
      {
        key: `outreach_wa_day:${verifiedUser.uid}`,
        max: PAID_OUTREACH_DAILY_LIMIT,
        windowMs: DAY_MS,
        label: 'day',
      },
    ];
    if (waIp && waIp !== 'unknown') {
      waRateChecks.push({
        key: `outreach_wa_ip_hr:${waIp}`,
        max: PAID_OUTREACH_IP_HOURLY_LIMIT,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      });
    }
    const waRate = enforceMultiWindowLimit(waRateChecks);
    if (!waRate.allowed) {
      res.setHeader('Retry-After', String(waRate.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        rateLimited: true,
        retryAfterSeconds: waRate.retryAfterSeconds,
        error: `WhatsApp outreach fair-use limit reached (${PAID_OUTREACH_PER_MINUTE_LIMIT}/min, ${PAID_OUTREACH_HOURLY_LIMIT}/hour). Please try again in ${formatRetryWait(waRate.retryAfterSeconds)}.`,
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
              text: { body: String(message).slice(0, 4000) },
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
          redirect: 'error',
          headers,
          body: JSON.stringify({
            channel: 'whatsapp',
            toPhone: normalizedDigits,
            message: String(message).slice(0, 4000),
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

  // Live Tech-Stack, Speed, SSL & Ad-Pixel Detector
  app.post('/api/audit/tech-stack', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in required to run website tech audits.' });
      return;
    }

    const rateCheck = enforceMultiWindowLimit([
      {
        key: `tech_audit_min:${verifiedUser.uid}`,
        max: 25,
        windowMs: MINUTE_MS,
        label: 'minute',
      },
      {
        key: `tech_audit_hr:${verifiedUser.uid}`,
        max: 180,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      },
    ]);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Tech audit pace limit reached. Try again in ${formatRetryWait(rateCheck.retryAfterSeconds)}.`,
      });
      return;
    }

    const { url } = req.body as { url?: string };
    const rawUrl = typeof url === 'string' ? url.trim() : '';
    const normalizedInput =
      rawUrl && !/^https?:\/\//i.test(rawUrl) ? `https://${rawUrl}` : rawUrl;
    const initialParsed = validatePublicHttpUrl(normalizedInput);
    if (!initialParsed) {
      res.status(400).json({ ok: false, error: 'A valid public website URL is required.' });
      return;
    }

    const startedAt = Date.now();
    let currentUrl = initialParsed.toString();
    let finalResponse: globalThis.Response | null = null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);

    try {
      for (let hop = 0; hop < 3; hop++) {
        const resp = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) {
            finalResponse = resp;
            break;
          }
          const nextResolved = new URL(loc, currentUrl).toString();
          const safeNext = validatePublicHttpUrl(nextResolved);
          if (!safeNext) {
            res.status(400).json({ ok: false, error: 'Website redirected to a non-public host.' });
            return;
          }
          currentUrl = safeNext.toString();
          continue;
        }
        finalResponse = resp;
        break;
      }

      const loadTimeMs = Math.max(1, Date.now() - startedAt);
      if (!finalResponse) {
        res.json({
          ok: true,
          audit: {
            url: initialParsed.toString(),
            finalUrl: currentUrl,
            reachable: false,
            https: currentUrl.startsWith('https://'),
            statusCode: null,
            loadTimeMs,
            speedTier: 'unreachable',
            mobileViewport: false,
            hasTitle: false,
            hasMetaDescription: false,
            pageTitle: null,
            cms: null,
            technologies: [],
            pixels: {
              metaPixel: false,
              googleAnalytics: false,
              googleTagManager: false,
              googleAds: false,
              tiktokPixel: false,
              hotjar: false,
              whatsappWidget: false,
            },
            pitchAngles: ['Website failed to respond — strong pitch for a fast, modern rebuild & hosting fix.'],
            checkedAt: new Date().toISOString(),
          },
        });
        return;
      }

      const rawText = (await finalResponse.text().catch(() => '')).slice(0, 350_000);
      const htmlLower = rawText.toLowerCase();
      const serverHeader = (finalResponse.headers.get('server') || '').toLowerCase();
      const poweredBy = (finalResponse.headers.get('x-powered-by') || '').toLowerCase();
      const https = currentUrl.startsWith('https://');
      const statusCode = finalResponse.status;
      const reachable = statusCode >= 200 && statusCode < 400;

      const mobileViewport = /<meta[^>]+name=["']viewport["'][^>]*>/i.test(rawText);
      const titleMatch = rawText.match(/<title[^>]*>([\s\S]{1,160}?)<\/title>/i);
      const pageTitle = titleMatch
        ? titleMatch[1].replace(/\s+/g, ' ').replace(/<[^>]+>/g, '').trim()
        : null;
      const hasTitle = Boolean(pageTitle && pageTitle.length >= 2);
      const hasMetaDescription =
        /<meta[^>]+name=["']description["'][^>]*content=["'][^"']{10,}["']/i.test(rawText) ||
        /<meta[^>]+content=["'][^"']{10,}["'][^>]*name=["']description["']/i.test(rawText);

      const technologies: string[] = [];
      let cms: string | null = null;
      const addTech = (label: string, isCms = false) => {
        if (!technologies.includes(label)) technologies.push(label);
        if (isCms && !cms) cms = label;
      };

      if (htmlLower.includes('wp-content') || htmlLower.includes('wp-includes') || htmlLower.includes('wordpress')) {
        addTech('WordPress', true);
      }
      if (htmlLower.includes('woocommerce')) addTech('WooCommerce');
      if (htmlLower.includes('elementor')) addTech('Elementor');
      if (htmlLower.includes('cdn.shopify.com') || htmlLower.includes('shopify.theme')) {
        addTech('Shopify', true);
      }
      if (htmlLower.includes('wixstatic.com') || htmlLower.includes('wix.com')) {
        addTech('Wix', true);
      }
      if (htmlLower.includes('squarespace.com') || htmlLower.includes('static1.squarespace.com')) {
        addTech('Squarespace', true);
      }
      if (htmlLower.includes('webflow.com') || htmlLower.includes('w-webflow-badge')) {
        addTech('Webflow', true);
      }
      if (htmlLower.includes('__next_data__') || htmlLower.includes('/_next/static') || poweredBy.includes('next.js')) {
        addTech('Next.js', true);
      } else if (htmlLower.includes('react-dom') || htmlLower.includes('data-reactroot')) {
        addTech('React');
      }
      if (htmlLower.includes('tailwind')) addTech('Tailwind CSS');
      if (htmlLower.includes('bootstrap')) addTech('Bootstrap');
      if (htmlLower.includes('jquery')) addTech('jQuery');
      if (serverHeader.includes('cloudflare') || finalResponse.headers.has('cf-ray')) {
        addTech('Cloudflare');
      }

      const pixels = {
        metaPixel:
          htmlLower.includes('fbevents.js') ||
          htmlLower.includes('fbq(') ||
          htmlLower.includes('facebook.com/tr?'),
        googleAnalytics:
          htmlLower.includes('googletagmanager.com/gtag/js') ||
          htmlLower.includes('google-analytics.com') ||
          /\bgtag\s*\(\s*['"]config['"]\s*,\s*['"]g-/i.test(rawText),
        googleTagManager:
          htmlLower.includes('googletagmanager.com/gtm.js') ||
          /\bgtm-[a-z0-9]{5,}/i.test(rawText),
        googleAds:
          htmlLower.includes('googleadservices.com') ||
          /\bgtag\s*\(\s*['"]config['"]\s*,\s*['"]aw-/i.test(rawText),
        tiktokPixel:
          htmlLower.includes('analytics.tiktok.com') || htmlLower.includes('ttq.load'),
        hotjar: htmlLower.includes('static.hotjar.com') || htmlLower.includes('hj('),
        whatsappWidget:
          htmlLower.includes('wa.me/') ||
          htmlLower.includes('api.whatsapp.com') ||
          htmlLower.includes('whatsapp-widget') ||
          htmlLower.includes('elfsight-app-whatsapp'),
      };

      if (pixels.whatsappWidget) addTech('WhatsApp Chat');

      const speedTier: 'fast' | 'average' | 'slow' | 'unreachable' = !reachable
        ? 'unreachable'
        : loadTimeMs < 900
          ? 'fast'
          : loadTimeMs < 2200
            ? 'average'
            : 'slow';

      const pitchAngles: string[] = [];
      if (!reachable) {
        pitchAngles.push(`Website returned HTTP ${statusCode} — urgent website repair & redesign pitch.`);
      }
      if (!https) {
        pitchAngles.push('Not using HTTPS/SSL ("Not Secure" warning in Chrome) — instant trust & security fix.');
      }
      if (speedTier === 'slow') {
        pitchAngles.push(`Slow server response (${(loadTimeMs / 1000).toFixed(1)}s) — pitch speed optimization & modern landing page.`);
      }
      if (!mobileViewport) {
        pitchAngles.push('Missing mobile viewport tag — site looks broken on smartphones (mobile-first redesign pitch).');
      }
      if (!hasMetaDescription) {
        pitchAngles.push('Missing SEO meta description — easy Local SEO quick-win pitch.');
      }
      if (!pixels.metaPixel) {
        pitchAngles.push('No Meta/Facebook Pixel detected — not retargeting visitors (pitch Meta Ads + pixel setup).');
      }
      if (!pixels.googleAds && !pixels.googleAnalytics) {
        pitchAngles.push('No Google Analytics or Google Ads conversion tracking installed — pitch performance tracking & local search ads.');
      }
      if (!pixels.whatsappWidget) {
        pitchAngles.push('No WhatsApp click-to-chat button on website — pitch instant WhatsApp lead-capture automation.');
      }

      res.json({
        ok: true,
        audit: {
          url: initialParsed.toString(),
          finalUrl: currentUrl,
          reachable,
          https,
          statusCode,
          loadTimeMs,
          speedTier,
          mobileViewport,
          hasTitle,
          hasMetaDescription,
          pageTitle,
          cms: cms || 'Custom / Static HTML',
          technologies,
          pixels,
          pitchAngles,
          checkedAt: new Date().toISOString(),
        },
      });
    } catch {
      res.json({
        ok: true,
        audit: {
          url: initialParsed.toString(),
          finalUrl: currentUrl,
          reachable: false,
          https: currentUrl.startsWith('https://'),
          statusCode: null,
          loadTimeMs: Date.now() - startedAt,
          speedTier: 'unreachable',
          mobileViewport: false,
          hasTitle: false,
          hasMetaDescription: false,
          pageTitle: null,
          cms: null,
          technologies: [],
          pixels: {
            metaPixel: false,
            googleAnalytics: false,
            googleTagManager: false,
            googleAds: false,
            tiktokPixel: false,
            hotjar: false,
            whatsappWidget: false,
          },
          pitchAngles: ['Website timed out or blocked connection — prime candidate for a fast, reliable website rebuild.'],
          checkedAt: new Date().toISOString(),
        },
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // Bulk Email Verifier (Syntax + Disposable + Role Check + Real DNS MX Lookup)
  const DISPOSABLE_EMAIL_DOMAINS = new Set([
    'mailinator.com',
    'tempmail.com',
    'temp-mail.org',
    'guerrillamail.com',
    'guerrillamail.net',
    'yopmail.com',
    '10minutemail.com',
    'throwawaymail.com',
    'trashmail.com',
    'sharklasers.com',
    'dispostable.com',
    'getnada.com',
    'maildrop.cc',
    'fakeinbox.com',
    'mintemail.com',
    'mohmal.com',
  ]);
  const ROLE_BASED_PREFIXES = new Set([
    'info',
    'contact',
    'support',
    'admin',
    'sales',
    'hello',
    'help',
    'office',
    'team',
    'billing',
    'accounts',
    'enquiry',
    'enquiries',
    'inquiry',
    'care',
    'service',
    'hr',
    'jobs',
    'careers',
    'noreply',
    'no-reply',
    'donotreply',
    'webmaster',
    'postmaster',
  ]);

  app.post('/api/email/verify', async (req: Request, res: Response) => {
    const verifiedUser = await verifyFirebaseBearerToken(req);
    if (!verifiedUser) {
      res.status(401).json({ ok: false, error: 'Sign in required to verify emails.' });
      return;
    }

    const rateCheck = enforceMultiWindowLimit([
      {
        key: `email_verify_min:${verifiedUser.uid}`,
        max: 20,
        windowMs: MINUTE_MS,
        label: 'minute',
      },
      {
        key: `email_verify_hr:${verifiedUser.uid}`,
        max: 120,
        windowMs: SEARCH_WINDOW_MS,
        label: 'hour',
      },
    ]);
    if (!rateCheck.allowed) {
      res.setHeader('Retry-After', String(rateCheck.retryAfterSeconds));
      res.status(429).json({
        ok: false,
        error: `Email verification pace limit reached. Try again in ${formatRetryWait(rateCheck.retryAfterSeconds)}.`,
      });
      return;
    }

    const { emails } = req.body as { emails?: unknown };
    if (!Array.isArray(emails) || emails.length === 0) {
      res.status(400).json({ ok: false, error: 'Provide at least one email address to verify.' });
      return;
    }

    const cleanList = Array.from(
      new Set(
        emails
          .filter((e): e is string => typeof e === 'string')
          .map((e) => e.trim().toLowerCase())
          .filter(Boolean)
      )
    ).slice(0, 50);

    const mxCache = new Map<string, { hasMx: boolean; mxHost: string | null }>();

    const lookupDomainMx = async (
      domain: string
    ): Promise<{ hasMx: boolean; mxHost: string | null }> => {
      if (mxCache.has(domain)) return mxCache.get(domain)!;
      if (
        !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain) ||
        isPrivateOrLocalHostname(domain)
      ) {
        const resObj = { hasMx: false, mxHost: null };
        mxCache.set(domain, resObj);
        return resObj;
      }

      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), 3500)
      );
      try {
        const records = await Promise.race([
          dns.resolveMx(domain).catch(() => null),
          timeoutPromise,
        ]);
        if (Array.isArray(records) && records.length > 0) {
          const sorted = [...records].sort((a, b) => a.priority - b.priority);
          const resObj = {
            hasMx: true,
            mxHost: sorted[0]?.exchange || null,
          };
          mxCache.set(domain, resObj);
          return resObj;
        }
        // Fallback: RFC 5321 allows A record mail delivery if MX is absent
        const aRecords = await Promise.race([
          dns.resolve4(domain).catch(() => null),
          timeoutPromise,
        ]);
        if (Array.isArray(aRecords) && aRecords.length > 0) {
          const resObj = { hasMx: true, mxHost: `${domain} (A record)` };
          mxCache.set(domain, resObj);
          return resObj;
        }
      } catch {
        // Fall through as invalid
      }
      const resObj = { hasMx: false, mxHost: null };
      mxCache.set(domain, resObj);
      return resObj;
    };

    const results: {
      email: string;
      status: 'valid' | 'risky' | 'invalid';
      reason: string;
      hasMx: boolean;
      mxHost: string | null;
      isDisposable: boolean;
      isRoleBased: boolean;
    }[] = [];

    await runWithConcurrency(cleanList, 8, async (email) => {
      const validSyntax =
        email.length <= 254 &&
        !email.includes('..') &&
        /^[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,253}\.[a-z]{2,}$/i.test(email);
      if (!validSyntax) {
        results.push({
          email,
          status: 'invalid',
          reason: 'Invalid email format',
          hasMx: false,
          mxHost: null,
          isDisposable: false,
          isRoleBased: false,
        });
        return;
      }
      const [localPart, domain] = email.split('@');
      const isDisposable = DISPOSABLE_EMAIL_DOMAINS.has(domain);
      const isRoleBased = ROLE_BASED_PREFIXES.has(localPart);

      if (isDisposable) {
        results.push({
          email,
          status: 'invalid',
          reason: 'Disposable / temporary inbox domain',
          hasMx: false,
          mxHost: null,
          isDisposable: true,
          isRoleBased,
        });
        return;
      }

      if (localPart === 'noreply' || localPart === 'no-reply' || localPart === 'donotreply') {
        results.push({
          email,
          status: 'invalid',
          reason: 'Do-not-reply address (cannot receive outreach)',
          hasMx: false,
          mxHost: null,
          isDisposable: false,
          isRoleBased: true,
        });
        return;
      }

      const mx = await lookupDomainMx(domain);
      if (!mx.hasMx) {
        results.push({
          email,
          status: 'invalid',
          reason: 'No mail server (MX) found for domain — will bounce',
          hasMx: false,
          mxHost: null,
          isDisposable: false,
          isRoleBased,
        });
        return;
      }

      if (isRoleBased) {
        results.push({
          email,
          status: 'risky',
          reason: `Valid MX (${mx.mxHost || domain}), generic role inbox`,
          hasMx: true,
          mxHost: mx.mxHost,
          isDisposable: false,
          isRoleBased: true,
        });
        return;
      }

      results.push({
        email,
        status: 'valid',
        reason: `Verified mail server (${mx.mxHost || domain})`,
        hasMx: true,
        mxHost: mx.mxHost,
        isDisposable: false,
        isRoleBased: false,
      });
    });

    const ordered = cleanList
      .map((e) => results.find((r) => r.email === e))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));

    res.json({ ok: true, results: ordered });
  });

  return app;
}
