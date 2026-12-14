import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Download,
  Globe,
  Hash,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeSearchInsights,
  deleteAdminSearchLog,
  exportSearchLogsCsv,
  fetchAdminSearchLogs,
  SearchInsightsRange,
  SearchLogEntry,
  SearchLogType,
} from '../utils/searchInsights';

interface AdminInsightsViewProps {
  isAdmin: boolean;
  adminEmail?: string | null;
}

function formatRelativeTime(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function formatDateTime(tsMs: number): string {
  return new Date(tsMs).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatPlanLabel(plan: SearchLogEntry['plan']): string {
  if (plan === 'monthly_199') return 'Monthly Pro';
  if (plan === 'weekly_99') return 'Weekly Pro';
  return 'Free';
}

function formatTypeLabel(type: SearchLogType): string {
  if (type === 'multi_city') return 'Multi-City';
  if (type === 'social') return 'Social';
  return 'Maps';
}

export const AdminInsightsView: React.FC<AdminInsightsViewProps> = ({
  isAdmin,
  adminEmail,
}) => {
  const [logs, setLogs] = useState<SearchLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<SearchInsightsRange>('7d');
  const [typeFilter, setTypeFilter] = useState<'all' | SearchLogType>('all');
  const [keywordMode, setKeywordMode] = useState<'words' | 'queries'>('words');

  // Drill-down filters for the chronological activity feed
  const [searchText, setSearchText] = useState('');
  const [selectedUserEmail, setSelectedUserEmail] = useState<string | null>(null);
  const [selectedKeyword, setSelectedKeyword] = useState<string | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const [visibleRows, setVisibleRows] = useState(40);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminSearchLogs(400);
      setLogs(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load Search Insights.'
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    void loadLogs();
  }, [isAdmin, loadLogs]);

  const insights = useMemo(
    () => computeSearchInsights(logs, range, typeFilter),
    [logs, range, typeFilter]
  );

  const activityLogs = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return insights.filteredLogs.filter((item) => {
      if (selectedUserEmail && item.email.toLowerCase() !== selectedUserEmail.toLowerCase()) {
        return false;
      }
      if (selectedKeyword) {
        const kw = selectedKeyword.toLowerCase();
        const matchesKeyword =
          item.keywords.includes(kw) ||
          item.normalizedQuery.includes(kw) ||
          item.query.toLowerCase().includes(kw);
        if (!matchesKeyword) return false;
      }
      if (selectedLocation) {
        if (item.normalizedLocation !== selectedLocation) return false;
      }
      if (q) {
        const haystack = `${item.displayName} ${item.email} ${item.query} ${item.location}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [
    insights.filteredLogs,
    searchText,
    selectedUserEmail,
    selectedKeyword,
    selectedLocation,
  ]);

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center max-w-lg mx-auto mt-10">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto mb-3">
          <Lock className="w-5 h-5" />
        </div>
        <h2 className="text-base font-bold text-slate-900">
          Admin Access Only
        </h2>
        <p className="text-xs text-slate-500 mt-1.5">
          Search Insights and user search analytics are strictly restricted to the verified Admin account.
        </p>
      </div>
    );
  }

  const activeWordList =
    keywordMode === 'words' ? insights.topWords : insights.topQueries;
  const maxWordCount = activeWordList[0]?.count || 1;
  const maxLocationCount = insights.topLocations[0]?.count || 1;

  const hasActiveDrilldown = Boolean(
    selectedUserEmail || selectedKeyword || selectedLocation || searchText.trim()
  );

  const handleDeleteLog = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteAdminSearchLog(id);
      setLogs((prev) => prev.filter((item) => item.id !== id));
    } catch {
      setError('Could not delete log entry. Please refresh and try again.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Activity className="w-5 h-5 text-indigo-600" />
              Admin Search Insights
            </h2>
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              Admin Only
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Live breakdown of who searched what, when they searched, top trending keywords, and most active locations
            {adminEmail ? ` · Signed in as ${adminEmail}` : ''}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Date Range Filter */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: '7D' },
                { id: '30d', label: '30D' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setRange(opt.id);
                  setVisibleRows(40);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  range === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Search Type Filter */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'places', label: 'Maps' },
                { id: 'multi_city', label: 'Multi-City' },
                { id: 'social', label: 'Social' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setTypeFilter(opt.id);
                  setVisibleRows(40);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                  typeFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadLogs()}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <button
            type="button"
            disabled={activityLogs.length === 0}
            onClick={() => exportSearchLogsCsv(activityLogs)}
            className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Total Searches</span>
            <Search className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {insights.totalSearches}
            </span>
            <span className="text-xs text-emerald-700 font-medium">
              {insights.todaySearches} today
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Avg {insights.avgResults} leads found per search
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Active Users</span>
            <Users className="w-4 h-4 text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {insights.uniqueUsers}
            </span>
            <span className="text-xs text-slate-600 font-medium">
              unique users
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {insights.paidUsersCount} Pro · {insights.freeUsersCount} Free
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Top Searched Word</span>
            <Hash className="w-4 h-4 text-violet-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 min-w-0">
            <span className="text-xl font-bold text-slate-900 truncate capitalize">
              {insights.topWords[0]?.term || '—'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {insights.topWords[0]
              ? `${insights.topWords[0].count} searches · ${insights.topWords[0].uniqueUsers} user${
                  insights.topWords[0].uniqueUsers === 1 ? '' : 's'
                }`
              : 'Waiting for search activity'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Top Location</span>
            <MapPin className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 min-w-0">
            <span className="text-xl font-bold text-slate-900 truncate">
              {insights.topLocations[0]?.label || '—'}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {insights.topLocations[0]
              ? `${insights.topLocations[0].count} searches · ${insights.topLocations[0].sharePct}% share`
              : 'Waiting for location data'}
          </div>
        </div>
      </div>

      {/* Search Trend Chart */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-indigo-600" />
              Search Volume Trend
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {range === 'today'
                ? 'Hourly search activity for today'
                : 'Daily search activity across users'}
            </p>
          </div>
          {loading && (
            <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Syncing...
            </span>
          )}
        </div>

        {insights.totalSearches === 0 && !loading ? (
          <div className="h-44 flex flex-col items-center justify-center text-center text-xs text-slate-500 bg-slate-50/70 rounded-xl border border-dashed border-slate-200">
            <Search className="w-5 h-5 text-slate-400 mb-2" />
            <div className="font-semibold text-slate-700">
              No searches logged in this period yet
            </div>
            <div className="mt-0.5 text-[11px] max-w-sm">
              Every Google Maps, Multi-City, and Social lead search performed by signed-in users is recorded here automatically.
            </div>
          </div>
        ) : (
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={insights.timeline}
                margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="adminSearchFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="count"
                  name="Searches"
                  stroke="#4f46e5"
                  strokeWidth={2}
                  fill="url(#adminSearchFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* 2-Column Breakdown: Top Words/Queries + Top Locations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Top Words & Exact Queries */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Hash className="w-4 h-4 text-violet-600" />
                Most Searched Words &amp; Niches
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Click any item to filter the user search feed below
              </p>
            </div>
            <div className="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setKeywordMode('words')}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                  keywordMode === 'words'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Top Words
              </button>
              <button
                type="button"
                onClick={() => setKeywordMode('queries')}
                className={`px-2 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                  keywordMode === 'queries'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Exact Queries
              </button>
            </div>
          </div>

          {activeWordList.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              No keyword trends yet.
            </div>
          ) : (
            <div className="space-y-2.5 flex-1">
              {activeWordList.map((item, idx) => {
                const isSelected = selectedKeyword === item.term;
                const barWidth = Math.max(
                  8,
                  Math.round((item.count / maxWordCount) * 100)
                );
                return (
                  <button
                    key={item.term}
                    type="button"
                    onClick={() =>
                      setSelectedKeyword(isSelected ? null : item.term)
                    }
                    className={`w-full text-left p-2 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-violet-50 border-violet-300'
                        : 'bg-slate-50/60 border-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 text-[11px] font-mono text-slate-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-slate-900 truncate capitalize">
                          {item.term}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px]">
                        <span className="text-slate-500">
                          {item.uniqueUsers} user{item.uniqueUsers === 1 ? '' : 's'}
                        </span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {item.count}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200/70 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-violet-500"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Top Searched Locations */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col">
          <div className="mb-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-emerald-600" />
              Top Searched Locations
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Cities and regions where users are hunting leads most often
            </p>
          </div>

          {insights.topLocations.length === 0 ? (
            <div className="text-xs text-slate-400 py-8 text-center">
              No location insights yet.
            </div>
          ) : (
            <div className="space-y-2.5 flex-1">
              {insights.topLocations.map((loc, idx) => {
                const isSelected = selectedLocation === loc.normalizedKey;
                const barWidth = Math.max(
                  8,
                  Math.round((loc.count / maxLocationCount) * 100)
                );
                return (
                  <button
                    key={loc.normalizedKey}
                    type="button"
                    onClick={() =>
                      setSelectedLocation(isSelected ? null : loc.normalizedKey)
                    }
                    className={`w-full text-left p-2 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-50 border-emerald-300'
                        : 'bg-slate-50/60 border-slate-100 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 text-[11px] font-mono text-slate-400 shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">
                          {loc.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 text-[11px]">
                        <span className="text-slate-500">
                          {loc.uniqueUsers} user{loc.uniqueUsers === 1 ? '' : 's'} · {loc.sharePct}%
                        </span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {loc.count}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200/70 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Per-User Search Leaderboard */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-blue-600" />
              User Search Breakdown ({insights.userSummaries.length})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Click any user row to inspect their complete search history below
            </p>
          </div>
        </div>

        {insights.userSummaries.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No user search summaries available yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-4">User</th>
                  <th className="py-2.5 px-3">Plan</th>
                  <th className="py-2.5 px-3 text-right">Searches</th>
                  <th className="py-2.5 px-3">Top Searches</th>
                  <th className="py-2.5 px-3">Top Locations</th>
                  <th className="py-2.5 px-4 text-right">Last Active</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {insights.userSummaries.map((u) => {
                  const isSelected = selectedUserEmail === u.email;
                  return (
                    <tr
                      key={u.uid || u.email}
                      onClick={() =>
                        setSelectedUserEmail(isSelected ? null : u.email)
                      }
                      className={`transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-50/70'
                          : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">
                          {u.displayName}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {u.email}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            u.plan === 'free'
                              ? 'bg-slate-50 text-slate-600 border-slate-200'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          {formatPlanLabel(u.plan)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 tabular-nums">
                        {u.totalSearches}
                      </td>
                      <td className="py-3 px-3 text-slate-700 max-w-[220px] truncate">
                        {u.topQueries.length > 0 ? u.topQueries.join(', ') : '—'}
                      </td>
                      <td className="py-3 px-3 text-slate-600 max-w-[200px] truncate">
                        {u.topLocations.length > 0
                          ? u.topLocations.join(', ')
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right text-slate-500 whitespace-nowrap">
                        <div className="font-medium text-slate-800">
                          {formatRelativeTime(u.lastSearchedAtMs)}
                        </div>
                        <div className="text-[10px]">
                          {formatDateTime(u.lastSearchedAtMs)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Chronological Search Activity Feed */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-indigo-600" />
              Live Search History Feed ({activityLogs.length})
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Exact record of who searched what, which city, and when
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  setVisibleRows(40);
                }}
                placeholder="Filter by user, word, or city..."
                className="pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-indigo-400 w-56"
              />
            </div>

            {hasActiveDrilldown && (
              <button
                type="button"
                onClick={() => {
                  setSelectedUserEmail(null);
                  setSelectedKeyword(null);
                  setSelectedLocation(null);
                  setSearchText('');
                }}
                className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3 h-3" />
                Clear filters
              </button>
            )}
          </div>
        </div>

        {(selectedUserEmail || selectedKeyword || selectedLocation) && (
          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-500 font-medium">Active filters:</span>
            {selectedUserEmail && (
              <button
                type="button"
                onClick={() => setSelectedUserEmail(null)}
                className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                User: {selectedUserEmail}
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedKeyword && (
              <button
                type="button"
                onClick={() => setSelectedKeyword(null)}
                className="px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                Word: {selectedKeyword}
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedLocation && (
              <button
                type="button"
                onClick={() => setSelectedLocation(null)}
                className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                Location: {selectedLocation}
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {activityLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No matching search records found.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-2.5 px-4">When</th>
                    <th className="py-2.5 px-3">User</th>
                    <th className="py-2.5 px-3">Searched Query</th>
                    <th className="py-2.5 px-3">Location</th>
                    <th className="py-2.5 px-3">Source</th>
                    <th className="py-2.5 px-3 text-right">Leads</th>
                    <th className="py-2.5 px-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {activityLogs.slice(0, visibleRows).map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-800">
                          {formatRelativeTime(log.createdAtMs)}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {formatDateTime(log.createdAtMs)}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => setSelectedUserEmail(log.email)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-semibold text-slate-900 group-hover:text-indigo-700">
                            {log.displayName}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {log.email}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">
                          {log.query}
                        </div>
                        {log.keywords.length > 0 && (
                          <div className="text-[10px] text-slate-500 mt-0.5 truncate max-w-[240px]">
                            {log.keywords.slice(0, 5).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 max-w-[200px] truncate">
                        {log.location}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
                            log.searchType === 'social'
                              ? 'bg-orange-50 text-orange-700 border-orange-200'
                              : log.searchType === 'multi_city'
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {formatTypeLabel(log.searchType)}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800 tabular-nums">
                        {log.resultsCount}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={deletingId === log.id}
                          onClick={() => void handleDeleteLog(log.id)}
                          title="Delete search log entry"
                          className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer disabled:opacity-40"
                        >
                          {deletingId === log.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {activityLogs.length > visibleRows && (
              <div className="p-3.5 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleRows((c) => c + 50)}
                  className="px-4 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg cursor-pointer"
                >
                  Load more ({activityLogs.length - visibleRows} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
