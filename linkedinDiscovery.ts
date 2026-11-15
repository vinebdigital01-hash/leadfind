import { GoogleGenAI } from '@google/genai';

export interface LinkedInDecisionMaker {
  name: string;
  role: string;
  profileUrl: string;
  headline: string | null;
  confidence: 'high' | 'medium';
  sourceEngine: string;
}

export interface LinkedInDiscoveryResult {
  primaryDecisionMaker: LinkedInDecisionMaker | null;
  profiles: LinkedInDecisionMaker[];
  companyLinkedInUrl: string | null;
  searchQueriesUsed: string[];
  sources: { title: string; url: string; engine: string }[];
  quotaLimited: boolean;
}

interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  queryUsed: string;
}

const EXECUTIVE_ROLE_KEYWORDS = [
  'founder',
  'co-founder',
  'cofounder',
  'owner',
  'proprietor',
  'ceo',
  'chief executive',
  'managing director',
  'director',
  'principal',
  'partner',
  'president',
  'chair',
  'dentist',
  'doctor',
  'physician',
  'practitioner',
  'head of',
  'general manager',
  'manager',
];

function extractCityHint(address?: string): string {
  if (!address) return '';
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    return parts[parts.length - 3] || parts[0] || '';
  }
  if (parts.length === 2) {
    return parts[0] || '';
  }
  return '';
}

function normalizeLinkedInUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.toLowerCase().includes('linkedin.com')) return null;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    if (
      !cleanPath.toLowerCase().startsWith('/in/') &&
      !cleanPath.toLowerCase().startsWith('/company/')
    ) {
      return null;
    }
    return `https://www.linkedin.com${cleanPath}`;
  } catch {
    return null;
  }
}

function cleanPersonName(raw: string): string {
  return raw
    .replace(/\s*\|.*$/, '')
    .replace(/^(?:LinkedIn\s*[-–:]\s*)/i, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isLikelyPersonName(name: string): boolean {
  if (!name || name.length < 4 || name.length > 55) return false;
  if (/linkedin|sign up|log in|directory|jobs|top \d+|profiles/i.test(name)) {
    return false;
  }
  const words = name.split(/\s+/).filter(Boolean);
  return words.length >= 2 && words.length <= 4;
}

function parseLinkedInSearchHit(
  hit: SearchHit,
  businessName: string
): LinkedInDecisionMaker | null {
  const normalizedUrl = normalizeLinkedInUrl(hit.url);
  if (!normalizedUrl || !normalizedUrl.includes('/in/')) return null;

  // Common LinkedIn SERP title patterns:
  // "John Doe - Founder & CEO - Acme Clinic | LinkedIn"
  // "Dr. Jane Smith, DDS - Owner at Bright Dental | LinkedIn"
  // "Rahul Verma | Managing Director at Verma Motors | LinkedIn"
  const withoutBrand = hit.title.replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
  const segments = withoutBrand
    .split(/\s+[-–|]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let rawName = segments[0] || '';
  // Strip trailing credentials after comma for clean name validation
  const commaParts = rawName.split(',');
  const candidateName = cleanPersonName(commaParts[0] || rawName);

  if (!isLikelyPersonName(candidateName)) return null;

  let role = 'Decision Maker';
  if (segments.length >= 2) {
    role = segments.slice(1).join(' · ').slice(0, 90);
  } else if (commaParts.length > 1) {
    role = commaParts.slice(1).join(', ').trim().slice(0, 90);
  }

  const combinedText = `${hit.title} ${hit.snippet}`.toLowerCase();
  const hasExecutiveRole = EXECUTIVE_ROLE_KEYWORDS.some((kw) =>
    combinedText.includes(kw)
  );

  // Check if at least one distinctive word (len >= 3) of businessName appears in title or snippet
  const bizTokens = businessName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['the', 'and', 'llc', 'inc', 'ltd', 'pvt'].includes(t));
  const matchesBusiness =
    bizTokens.length === 0 ||
    bizTokens.some((tok) => combinedText.includes(tok));

  if (!matchesBusiness && !hasExecutiveRole) {
    return null;
  }

  return {
    name: candidateName,
    role: role || (hasExecutiveRole ? 'Owner / Executive' : 'Decision Maker'),
    profileUrl: normalizedUrl,
    headline: hit.snippet ? hit.snippet.slice(0, 180) : null,
    confidence: matchesBusiness && hasExecutiveRole ? 'high' : 'medium',
    sourceEngine: 'LinkedIn Profile Search',
  };
}

export async function discoverLinkedInDecisionMakers(params: {
  businessName: string;
  category?: string;
  address?: string;
  websiteDomain?: string | null;
  searchDdg: (query: string) => Promise<{
    results: { title: string; url: string; snippet: string }[];
  }>;
  ai?: GoogleGenAI | null;
  canUseGeminiSearch?: boolean;
  onGeminiQuotaHit?: () => void;
}): Promise<LinkedInDiscoveryResult> {
  const cleanBiz = params.businessName.trim();
  const cityHint = extractCityHint(params.address);
  const categoryHint = params.category?.trim() || '';

  const executiveQuery = `site:linkedin.com/in "${cleanBiz}" (Founder OR Owner OR CEO OR "Managing Director" OR Principal OR Partner)`;
  const localRoleQuery = `site:linkedin.com/in "${cleanBiz}" ${
    cityHint || categoryHint
  } (Director OR President OR Owner OR Dentist OR Doctor OR Manager)`.trim();
  const companyQuery = `site:linkedin.com/company "${cleanBiz}" ${cityHint}`.trim();

  const searchQueriesUsed = [executiveQuery, localRoleQuery, companyQuery];
  const candidatesByUrl = new Map<string, LinkedInDecisionMaker>();
  const sourcesMap = new Map<string, { title: string; url: string; engine: string }>();
  let companyLinkedInUrl: string | null = null;
  let quotaLimited = false;

  const ingestHit = (hit: SearchHit) => {
    const normalized = normalizeLinkedInUrl(hit.url);
    if (!normalized) return;

    if (normalized.includes('/company/')) {
      if (!companyLinkedInUrl) {
        companyLinkedInUrl = normalized;
      }
      sourcesMap.set(normalized, {
        title: hit.title || `${cleanBiz} LinkedIn Company`,
        url: normalized,
        engine: 'LinkedIn Company',
      });
      return;
    }

    const parsed = parseLinkedInSearchHit(hit, cleanBiz);
    if (!parsed) return;

    const existing = candidatesByUrl.get(parsed.profileUrl);
    if (!existing || (existing.confidence === 'medium' && parsed.confidence === 'high')) {
      candidatesByUrl.set(parsed.profileUrl, parsed);
    }
    sourcesMap.set(parsed.profileUrl, {
      title: `${parsed.name} — ${parsed.role}`,
      url: parsed.profileUrl,
      engine: 'LinkedIn Profile Search',
    });
  };

  // Run DuckDuckGo targeted site:linkedin.com searches in parallel
  const ddgTask = async () => {
    const [execRes, roleRes, compRes] = await Promise.all([
      params.searchDdg(executiveQuery).catch(() => ({ results: [] })),
      params.searchDdg(localRoleQuery).catch(() => ({ results: [] })),
      params.searchDdg(companyQuery).catch(() => ({ results: [] })),
    ]);

    execRes.results.forEach((r) =>
      ingestHit({ ...r, queryUsed: executiveQuery })
    );
    roleRes.results.forEach((r) =>
      ingestHit({ ...r, queryUsed: localRoleQuery })
    );
    compRes.results.forEach((r) =>
      ingestHit({ ...r, queryUsed: companyQuery })
    );
  };

  // Optional Gemini Google Search grounding focused specifically on LinkedIn executive profiles
  const geminiLinkedInTask = async () => {
    if (!params.ai || !params.canUseGeminiSearch) return;
    try {
      const prompt =
        `Perform a targeted LinkedIn decision-maker search using Google Search patterns like:\n` +
        `- site:linkedin.com/in "${cleanBiz}" (Founder OR Owner OR CEO OR "Managing Director" OR Principal OR Partner)\n` +
        `- site:linkedin.com/company "${cleanBiz}" ${cityHint}\n` +
        `Business: ${cleanBiz}\n` +
        `Category: ${categoryHint || 'Local Business'}\n` +
        `Location: ${params.address || cityHint || 'Local'}\n` +
        `Domain: ${params.websiteDomain || 'None'}\n\n` +
        `Return ONLY valid JSON with real LinkedIn URLs verified from search results:\n` +
        `{\n` +
        `  "companyLinkedInUrl": string | null,\n` +
        `  "profiles": [\n` +
        `    {\n` +
        `      "name": string,\n` +
        `      "role": string,\n` +
        `      "profileUrl": string,\n` +
        `      "headline": string | null\n` +
        `    }\n` +
        `  ]\n` +
        `}\n` +
        `Rules: Never invent LinkedIn URLs or names. Only include linkedin.com/in/ or linkedin.com/company/ URLs found in search results.`;

      const gRes = await params.ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }],
        },
      });

      const rawText = (gRes.text ?? '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const start = rawText.indexOf('{');
      const end = rawText.lastIndexOf('}');
      if (start !== -1 && end > start) {
        try {
          const parsed = JSON.parse(rawText.slice(start, end + 1)) as {
            companyLinkedInUrl?: string | null;
            profiles?: {
              name?: string;
              role?: string;
              profileUrl?: string;
              headline?: string | null;
            }[];
          };
          if (parsed.companyLinkedInUrl) {
            const normComp = normalizeLinkedInUrl(parsed.companyLinkedInUrl);
            if (normComp && normComp.includes('/company/')) {
              companyLinkedInUrl = normComp;
            }
          }
          if (Array.isArray(parsed.profiles)) {
            for (const p of parsed.profiles) {
              if (!p?.profileUrl || !p?.name) continue;
              const normProf = normalizeLinkedInUrl(p.profileUrl);
              if (!normProf || !normProf.includes('/in/')) continue;
              const cleanName = cleanPersonName(p.name);
              if (!isLikelyPersonName(cleanName)) continue;
              const roleStr = (p.role || 'Decision Maker').trim().slice(0, 90);
              const isExec = EXECUTIVE_ROLE_KEYWORDS.some((kw) =>
                roleStr.toLowerCase().includes(kw)
              );
              const existing = candidatesByUrl.get(normProf);
              if (!existing || isExec) {
                candidatesByUrl.set(normProf, {
                  name: cleanName,
                  role: roleStr,
                  profileUrl: normProf,
                  headline: p.headline ? String(p.headline).slice(0, 180) : null,
                  confidence: isExec ? 'high' : 'medium',
                  sourceEngine: 'LinkedIn + Google Search',
                });
                sourcesMap.set(normProf, {
                  title: `${cleanName} — ${roleStr}`,
                  url: normProf,
                  engine: 'LinkedIn + Google Search',
                });
              }
            }
          }
        } catch {
          // Ignore malformed JSON
        }
      }

      const chunks = gRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const chunk of chunks) {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title;
        if (uri && uri.toLowerCase().includes('linkedin.com')) {
          ingestHit({
            title: title || cleanBiz,
            url: uri,
            snippet: cleanBiz,
            queryUsed: executiveQuery,
          });
        }
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err ?? '');
      if (text.includes('429') || text.includes('RESOURCE_EXHAUSTED')) {
        quotaLimited = true;
        params.onGeminiQuotaHit?.();
      }
    }
  };

  await Promise.all([ddgTask(), geminiLinkedInTask()]);

  const profiles = Array.from(candidatesByUrl.values())
    .sort((a, b) => {
      if (a.confidence !== b.confidence) {
        return a.confidence === 'high' ? -1 : 1;
      }
      const aExec = EXECUTIVE_ROLE_KEYWORDS.findIndex((kw) =>
        a.role.toLowerCase().includes(kw)
      );
      const bExec = EXECUTIVE_ROLE_KEYWORDS.findIndex((kw) =>
        b.role.toLowerCase().includes(kw)
      );
      const aRank = aExec === -1 ? 99 : aExec;
      const bRank = bExec === -1 ? 99 : bExec;
      return aRank - bRank;
    })
    .slice(0, 4);

  return {
    primaryDecisionMaker: profiles[0] ?? null,
    profiles,
    companyLinkedInUrl,
    searchQueriesUsed,
    sources: Array.from(sourcesMap.values()),
    quotaLimited,
  };
}
