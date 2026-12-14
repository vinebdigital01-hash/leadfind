import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

export type SearchLogType = 'places' | 'social' | 'multi_city';
export type SearchLogPlan = 'free' | 'weekly_99' | 'monthly_199';
export type SearchInsightsRange = 'today' | '7d' | '30d' | 'all';

export interface SearchLogEntry {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  plan: SearchLogPlan;
  searchType: SearchLogType;
  query: string;
  normalizedQuery: string;
  keywords: string[];
  location: string;
  normalizedLocation: string;
  resultsCount: number;
  createdAtMs: number;
}

export interface KeywordRankItem {
  term: string;
  count: number;
  uniqueUsers: number;
  sharePct: number;
}

export interface LocationRankItem {
  normalizedKey: string;
  label: string;
  count: number;
  uniqueUsers: number;
  sharePct: number;
}

export interface UserSearchSummary {
  uid: string;
  email: string;
  displayName: string;
  plan: SearchLogPlan;
  totalSearches: number;
  placesCount: number;
  socialCount: number;
  multiCityCount: number;
  lastSearchedAtMs: number;
  topQueries: string[];
  topLocations: string[];
}

export interface TimelineBucket {
  label: string;
  count: number;
}

export interface ComputedSearchInsights {
  filteredLogs: SearchLogEntry[];
  totalSearches: number;
  todaySearches: number;
  uniqueUsers: number;
  paidUsersCount: number;
  freeUsersCount: number;
  avgResults: number;
  topWords: KeywordRankItem[];
  topQueries: KeywordRankItem[];
  topLocations: LocationRankItem[];
  userSummaries: UserSearchSummary[];
  timeline: TimelineBucket[];
}

const STOP_WORDS = new Set([
  'in',
  'near',
  'me',
  'the',
  'for',
  'of',
  'and',
  'or',
  'to',
  'at',
  'by',
  'on',
  'with',
  'from',
  'best',
  'top',
  'local',
  'around',
  'city',
  'area',
  'services',
  'service',
  'business',
  'businesses',
  'looking',
  'need',
  'want',
  'who',
]);

export function extractSearchKeywords(rawQuery: string): string[] {
  const cleaned = rawQuery
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim();
  if (!cleaned) return [];
  const parts = cleaned.split(/\s+/);
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of parts) {
    const token = part.slice(0, 60);
    if (token.length < 2 || STOP_WORDS.has(token) || seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
    if (tokens.length >= 12) break;
  }
  return tokens;
}

export function normalizeLocationLabel(rawLocation: string): {
  display: string;
  normalized: string;
} {
  const trimmed = rawLocation.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!trimmed) {
    return { display: 'Unspecified location', normalized: 'unspecified' };
  }
  // Group "Jaipur, Rajasthan, India" and "Jaipur, Rajasthan" under a clean city/state key
  const segments = trimmed
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const keySegments = segments.length >= 2 ? segments.slice(0, 2) : segments;
  const normalized = keySegments
    .join(', ')
    .toLowerCase()
    .replace(/\b\d{5,6}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);

  return {
    display: trimmed,
    normalized: normalized || trimmed.toLowerCase().slice(0, 200),
  };
}

function generateSearchLogId(): string {
  const rand = Math.random().toString(36).slice(2, 10).replace(/[^a-z0-9]/g, 'x');
  return `sl_${Date.now()}_${rand}`.slice(0, 128);
}

export async function logUserSearchEvent(params: {
  query: string;
  location: string;
  searchType: SearchLogType;
  resultsCount: number;
  plan?: string | null;
  displayName?: string | null;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email || !currentUser.emailVerified) {
    return;
  }

  const rawQuery = params.query.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!rawQuery) return;

  const normalizedQuery = rawQuery.toLowerCase().slice(0, 200);
  const keywords = extractSearchKeywords(rawQuery);
  const { display: location, normalized: normalizedLocation } =
    normalizeLocationLabel(params.location || '');

  const validPlan: SearchLogPlan =
    params.plan === 'weekly_99' || params.plan === 'monthly_199'
      ? params.plan
      : 'free';

  const validType: SearchLogType =
    params.searchType === 'social' || params.searchType === 'multi_city'
      ? params.searchType
      : 'places';

  const safeCount = Math.max(
    0,
    Math.min(5000, Math.round(Number(params.resultsCount) || 0))
  );

  const logId = generateSearchLogId();
  const payload = {
    id: logId,
    uid: currentUser.uid.slice(0, 128),
    email: currentUser.email.trim().toLowerCase().slice(0, 200),
    displayName: (
      params.displayName ||
      currentUser.displayName ||
      currentUser.email.split('@')[0] ||
      'User'
    )
      .trim()
      .slice(0, 120),
    plan: validPlan,
    searchType: validType,
    query: rawQuery,
    normalizedQuery,
    keywords,
    location,
    normalizedLocation,
    resultsCount: safeCount,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'search_logs', logId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `search_logs/${logId}`);
  }
}

export async function fetchAdminSearchLogs(
  maxDocs = 400
): Promise<SearchLogEntry[]> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with your admin account to view Search Insights.');
  }

  const boundedLimit = Math.max(10, Math.min(500, maxDocs));
  const path = 'search_logs';

  try {
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(boundedLimit)
    );
    const snap = await getDocs(q);
    const items: SearchLogEntry[] = [];

    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const createdTs = data.createdAt;
      let createdAtMs = Date.now();
      if (createdTs instanceof Timestamp) {
        createdAtMs = createdTs.toMillis();
      } else if (
        createdTs &&
        typeof createdTs === 'object' &&
        typeof (createdTs as { toMillis?: () => number }).toMillis === 'function'
      ) {
        createdAtMs = (createdTs as { toMillis: () => number }).toMillis();
      } else if (typeof createdTs === 'string') {
        const parsed = Date.parse(createdTs);
        if (Number.isFinite(parsed)) createdAtMs = parsed;
      }

      const plan: SearchLogPlan =
        data.plan === 'weekly_99' || data.plan === 'monthly_199'
          ? data.plan
          : 'free';
      const searchType: SearchLogType =
        data.searchType === 'social' || data.searchType === 'multi_city'
          ? data.searchType
          : 'places';

      items.push({
        id: String(data.id || docSnap.id),
        uid: String(data.uid || ''),
        email: String(data.email || ''),
        displayName: String(data.displayName || data.email || 'User'),
        plan,
        searchType,
        query: String(data.query || ''),
        normalizedQuery: String(data.normalizedQuery || '').toLowerCase(),
        keywords: Array.isArray(data.keywords)
          ? data.keywords.filter((k): k is string => typeof k === 'string')
          : [],
        location: String(data.location || ''),
        normalizedLocation: String(data.normalizedLocation || '').toLowerCase(),
        resultsCount: Number(data.resultsCount) || 0,
        createdAtMs,
      });
    });

    return items.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission')) {
      throw new Error('Access denied. Search Insights are restricted to the Admin account.');
    }
    throw new Error('Unable to load Search Insights right now. Please retry.');
  }
}

export async function deleteAdminSearchLog(logId: string): Promise<void> {
  const path = `search_logs/${logId}`;
  try {
    await deleteDoc(doc(db, 'search_logs', logId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

export function computeSearchInsights(
  allLogs: SearchLogEntry[],
  range: SearchInsightsRange,
  typeFilter: 'all' | SearchLogType
): ComputedSearchInsights {
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();

  let cutoffMs = 0;
  if (range === 'today') {
    cutoffMs = startOfToday;
  } else if (range === '7d') {
    cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  } else if (range === '30d') {
    cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  }

  const filteredLogs = allLogs.filter((log) => {
    if (cutoffMs > 0 && log.createdAtMs < cutoffMs) return false;
    if (typeFilter !== 'all' && log.searchType !== typeFilter) return false;
    return true;
  });

  const totalSearches = filteredLogs.length;
  const todaySearches = filteredLogs.filter(
    (log) => log.createdAtMs >= startOfToday
  ).length;

  // Track unique users + paid/free split
  const userMap = new Map<
    string,
    {
      uid: string;
      email: string;
      displayName: string;
      plan: SearchLogPlan;
      totalSearches: number;
      placesCount: number;
      socialCount: number;
      multiCityCount: number;
      lastSearchedAtMs: number;
      queryCounts: Map<string, number>;
      locationCounts: Map<string, number>;
    }
  >();

  // Track word frequencies
  const wordStats = new Map<string, { count: number; users: Set<string> }>();
  // Track exact query frequencies
  const queryStats = new Map<
    string,
    { label: string; count: number; users: Set<string> }
  >();
  // Track location frequencies
  const locationStats = new Map<
    string,
    { label: string; count: number; users: Set<string> }
  >();

  let totalResultsSum = 0;

  for (const log of filteredLogs) {
    totalResultsSum += log.resultsCount;
    const userKey = log.uid || log.email;

    // Per-user aggregation
    let u = userMap.get(userKey);
    if (!u) {
      u = {
        uid: log.uid,
        email: log.email,
        displayName: log.displayName,
        plan: log.plan,
        totalSearches: 0,
        placesCount: 0,
        socialCount: 0,
        multiCityCount: 0,
        lastSearchedAtMs: log.createdAtMs,
        queryCounts: new Map(),
        locationCounts: new Map(),
      };
      userMap.set(userKey, u);
    }
    u.totalSearches += 1;
    if (log.searchType === 'places') u.placesCount += 1;
    else if (log.searchType === 'social') u.socialCount += 1;
    else if (log.searchType === 'multi_city') u.multiCityCount += 1;

    if (log.createdAtMs > u.lastSearchedAtMs) {
      u.lastSearchedAtMs = log.createdAtMs;
      u.plan = log.plan;
      u.displayName = log.displayName || u.displayName;
    }
    if (log.query) {
      u.queryCounts.set(log.query, (u.queryCounts.get(log.query) ?? 0) + 1);
    }
    if (log.location && log.normalizedLocation !== 'unspecified') {
      u.locationCounts.set(
        log.location,
        (u.locationCounts.get(log.location) ?? 0) + 1
      );
    }

    // Word aggregation
    const tokens =
      log.keywords.length > 0
        ? log.keywords
        : extractSearchKeywords(log.query);
    for (const token of tokens) {
      let w = wordStats.get(token);
      if (!w) {
        w = { count: 0, users: new Set() };
        wordStats.set(token, w);
      }
      w.count += 1;
      w.users.add(userKey);
    }

    // Exact query aggregation
    const normQ = log.normalizedQuery || log.query.toLowerCase().trim();
    if (normQ) {
      let qItem = queryStats.get(normQ);
      if (!qItem) {
        qItem = { label: log.query.trim(), count: 0, users: new Set() };
        queryStats.set(normQ, qItem);
      }
      qItem.count += 1;
      qItem.users.add(userKey);
    }

    // Location aggregation
    const normLoc = log.normalizedLocation || 'unspecified';
    if (normLoc && normLoc !== 'unspecified') {
      let locItem = locationStats.get(normLoc);
      if (!locItem) {
        const prettyLabel = log.location
          .split(',')
          .slice(0, 2)
          .map((s) => s.trim())
          .filter(Boolean)
          .join(', ');
        locItem = {
          label: prettyLabel || log.location,
          count: 0,
          users: new Set(),
        };
        locationStats.set(normLoc, locItem);
      }
      locItem.count += 1;
      locItem.users.add(userKey);
    }
  }

  const topWords: KeywordRankItem[] = Array.from(wordStats.entries())
    .map(([term, info]) => ({
      term,
      count: info.count,
      uniqueUsers: info.users.size,
      sharePct:
        totalSearches > 0
          ? Math.round((info.count / totalSearches) * 100)
          : 0,
    }))
    .sort((a, b) => b.count - a.count || b.uniqueUsers - a.uniqueUsers)
    .slice(0, 15);

  const topQueries: KeywordRankItem[] = Array.from(queryStats.values())
    .map((info) => ({
      term: info.label,
      count: info.count,
      uniqueUsers: info.users.size,
      sharePct:
        totalSearches > 0
          ? Math.round((info.count / totalSearches) * 100)
          : 0,
    }))
    .sort((a, b) => b.count - a.count || b.uniqueUsers - a.uniqueUsers)
    .slice(0, 15);

  const topLocations: LocationRankItem[] = Array.from(locationStats.entries())
    .map(([normalizedKey, info]) => ({
      normalizedKey,
      label: info.label,
      count: info.count,
      uniqueUsers: info.users.size,
      sharePct:
        totalSearches > 0
          ? Math.round((info.count / totalSearches) * 100)
          : 0,
    }))
    .sort((a, b) => b.count - a.count || b.uniqueUsers - a.uniqueUsers)
    .slice(0, 15);

  const userSummaries: UserSearchSummary[] = Array.from(userMap.values())
    .map((u) => ({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      plan: u.plan,
      totalSearches: u.totalSearches,
      placesCount: u.placesCount,
      socialCount: u.socialCount,
      multiCityCount: u.multiCityCount,
      lastSearchedAtMs: u.lastSearchedAtMs,
      topQueries: Array.from(u.queryCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([q]) => q),
      topLocations: Array.from(u.locationCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([loc]) => loc.split(',').slice(0, 2).join(', ').trim()),
    }))
    .sort(
      (a, b) =>
        b.totalSearches - a.totalSearches ||
        b.lastSearchedAtMs - a.lastSearchedAtMs
    );

  let paidUsersCount = 0;
  let freeUsersCount = 0;
  for (const u of userSummaries) {
    if (u.plan === 'weekly_99' || u.plan === 'monthly_199') paidUsersCount += 1;
    else freeUsersCount += 1;
  }

  // Timeline buckets (hourly for 'today', daily for '7d'/'30d'/'all')
  const timeline: TimelineBucket[] = [];
  if (range === 'today') {
    const hourCounts = new Array<number>(24).fill(0);
    for (const log of filteredLogs) {
      const h = new Date(log.createdAtMs).getHours();
      hourCounts[h] = (hourCounts[h] ?? 0) + 1;
    }
    const maxHour = Math.max(now.getHours(), 0);
    for (let h = 0; h <= maxHour; h++) {
      const label =
        h === 0
          ? '12 AM'
          : h < 12
            ? `${h} AM`
            : h === 12
              ? '12 PM'
              : `${h - 12} PM`;
      timeline.push({ label, count: hourCounts[h] });
    }
  } else {
    const days = range === '7d' ? 7 : range === '30d' ? 14 : 14;
    const bucketMap = new Map<string, number>();
    const dayKeys: { key: string; label: string }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
      });
      dayKeys.push({ key, label });
      bucketMap.set(key, 0);
    }
    for (const log of filteredLogs) {
      const d = new Date(log.createdAtMs);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        '0'
      )}-${String(d.getDate()).padStart(2, '0')}`;
      if (bucketMap.has(key)) {
        bucketMap.set(key, (bucketMap.get(key) ?? 0) + 1);
      }
    }
    for (const item of dayKeys) {
      timeline.push({ label: item.label, count: bucketMap.get(item.key) ?? 0 });
    }
  }

  return {
    filteredLogs,
    totalSearches,
    todaySearches,
    uniqueUsers: userSummaries.length,
    paidUsersCount,
    freeUsersCount,
    avgResults:
      totalSearches > 0 ? Math.round(totalResultsSum / totalSearches) : 0,
    topWords,
    topQueries,
    topLocations,
    userSummaries,
    timeline,
  };
}

function escapeCsvCell(raw: string | number): string {
  const str = String(raw ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportSearchLogsCsv(logs: SearchLogEntry[]): void {
  if (logs.length === 0) return;
  const header = [
    'Timestamp',
    'User Name',
    'Email',
    'Plan',
    'Search Type',
    'Searched Query',
    'Location',
    'Keywords',
    'Results Count',
  ];
  const rows = logs.map((log) => [
    new Date(log.createdAtMs).toISOString(),
    log.displayName,
    log.email,
    log.plan,
    log.searchType,
    log.query,
    log.location,
    log.keywords.join(', '),
    log.resultsCount,
  ]);
  const csv = [header, ...rows]
    .map((line) => line.map(escapeCsvCell).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `leadfind-search-insights-${new Date()
    .toISOString()
    .slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
