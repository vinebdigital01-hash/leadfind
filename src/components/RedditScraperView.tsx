import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Globe,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { AgencyProfile, RedditLeadPost, SocialPlatformId } from '../types/lead';

export const PRESET_REDDIT_SUBREDDITS = [
  'forhire',
  'smallbusiness',
  'entrepreneur',
  'freelance_forhire',
  'DesignJobs',
  'SEO',
  'marketing',
  'IndiaStartups',
];

const SOCIAL_PLATFORMS: {
  id: SocialPlatformId;
  label: string;
  subtitle: string;
}[] = [
  { id: 'reddit', label: 'Reddit', subtitle: 'Live RSS + PullPush' },
  { id: 'hackernews', label: 'Hacker News', subtitle: 'Startup & Ask HN' },
  { id: 'mastodon', label: 'Mastodon', subtitle: 'Live Hashtags' },
  { id: 'devto', label: 'Dev.to', subtitle: 'Tech & Hiring' },
  { id: 'lemmy', label: 'Lemmy', subtitle: 'Open Communities' },
  {
    id: 'web_social',
    label: 'X / LinkedIn (Web)',
    subtitle: 'Public Search Index',
  },
];

const SOCIAL_NICHE_PRESETS = [
  { id: 'website', label: 'Website Needed', query: 'website redesign' },
  { id: 'seo', label: 'SEO & GMB Help', query: 'seo google maps' },
  { id: 'ads', label: 'Google / Meta Ads', query: 'google ads meta ads' },
  { id: 'shopify', label: 'Shopify & E-com', query: 'shopify ecommerce' },
  { id: 'agency', label: 'Marketing Agency', query: 'marketing agency' },
  { id: 'latest', label: 'Latest Hiring Feed', query: '' },
];

function formatRelativeDate(iso: string): string {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return 'Recent';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

function buildSocialPitch(
  post: RedditLeadPost,
  mode: 'dm' | 'comment',
  agency: AgencyProfile
): string {
  const service = post.matchedServices[0] || 'website & growth work';
  const platformName = post.platformLabel || 'Reddit';
  const isReddit = !post.platform || post.platform === 'reddit';
  const handle = isReddit ? `u/${post.author}` : `@${post.author}`;
  const locationText = isReddit ? `r/${post.subreddit}` : platformName;
  const portfolioLine = agency.portfolioUrl
    ? `You can also check a quick look at our recent work here: ${agency.portfolioUrl}.`
    : '';

  if (mode === 'comment') {
    return [
      `Hey ${handle}, saw your post on ${locationText} about ${service.toLowerCase()}.`,
      `I run ${agency.agencyName} (${agency.offerSummary}) and have helped similar teams fix this fast without agency bloat.`,
      portfolioLine,
      `Happy to share 2 to 3 quick ideas tailored to your project if you want to connect.`,
    ]
      .filter(Boolean)
      .join(' ');
  }

  return [
    `Hi ${handle},`,
    ``,
    `Just saw your post on ${locationText} ("${post.title.slice(0, 75)}${post.title.length > 75 ? '...' : ''}").`,
    ``,
    `I'm ${agency.senderName} from ${agency.agencyName}. We specialize in ${agency.offerSummary} and can help directly with ${service.toLowerCase()}.`,
    post.budgetSnippet
      ? `We work comfortably around ${post.budgetSnippet} scopes with clear deliverables and fast turnaround.`
      : `Happy to put together a simple scope and 2 quick mock ideas before any commitment.`,
    portfolioLine,
    ``,
    `Would you be open to a quick 10-minute chat or sharing a few details here?`,
    ``,
    `Best,`,
    `${agency.senderName}`,
    `${agency.agencyName}`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

interface RedditScraperViewProps {
  agency: AgencyProfile;
  posts: RedditLeadPost[];
  sourcesUsed: string[];
  isScanning: boolean;
  hasScanned: boolean;
  error: string | null;
  hasUnlimitedPlan: boolean;
  onRequireUpgrade: (reason: string) => void;
  onScanReddit: (params: {
    query: string;
    subreddits: string[];
    platforms: SocialPlatformId[];
    buyerIntentOnly: boolean;
  }) => void;
}

export const RedditScraperView: React.FC<RedditScraperViewProps> = ({
  agency,
  posts,
  sourcesUsed,
  isScanning,
  hasScanned,
  error,
  hasUnlimitedPlan,
  onRequireUpgrade,
  onScanReddit,
}) => {
  const [query, setQuery] = useState('website redesign');
  const [selectedPlatforms, setSelectedPlatforms] = useState<SocialPlatformId[]>([
    'reddit',
    'hackernews',
    'mastodon',
    'devto',
    'lemmy',
    'web_social',
  ]);
  const [selectedSubreddits, setSelectedSubreddits] = useState<string[]>([
    'forhire',
    'smallbusiness',
    'entrepreneur',
    'freelance_forhire',
    'DesignJobs',
    'SEO',
  ]);
  const [customSubreddit, setCustomSubreddit] = useState('');
  const [buyerIntentOnly, setBuyerIntentOnly] = useState(true);
  const [platformFilter, setPlatformFilter] = useState<'all' | SocialPlatformId>('all');
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [pitchMode, setPitchMode] = useState<'dm' | 'comment'>('dm');
  const [draftPitch, setDraftPitch] = useState('');
  const [copiedPitch, setCopiedPitch] = useState(false);

  const visiblePosts = useMemo(() => {
    if (platformFilter === 'all') return posts;
    return posts.filter((p) => (p.platform ?? 'reddit') === platformFilter);
  }, [posts, platformFilter]);

  const selectedPost = useMemo(() => {
    if (visiblePosts.length === 0) return null;
    return visiblePosts.find((p) => p.id === selectedPostId) ?? visiblePosts[0];
  }, [visiblePosts, selectedPostId]);

  useEffect(() => {
    if (!selectedPost) {
      setDraftPitch('');
      return;
    }
    setDraftPitch(buildSocialPitch(selectedPost, pitchMode, agency));
  }, [selectedPost, pitchMode, agency]);

  const metrics = useMemo(() => {
    const hotCount = visiblePosts.filter((p) => p.intentScore >= 70).length;
    const withContacts = visiblePosts.filter(
      (p) => p.emails.length > 0 || p.websites.length > 0
    ).length;
    return {
      total: visiblePosts.length,
      hotCount,
      withContacts,
    };
  }, [visiblePosts]);

  const handleTogglePlatform = (platformId: SocialPlatformId) => {
    setSelectedPlatforms((prev) => {
      if (prev.includes(platformId)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== platformId);
      }
      return [...prev, platformId];
    });
  };

  const handleToggleSubreddit = (sub: string) => {
    setSelectedSubreddits((prev) => {
      if (prev.includes(sub)) {
        if (prev.length === 1) return prev;
        return prev.filter((item) => item !== sub);
      }
      if (prev.length >= 8) return prev;
      return [...prev, sub];
    });
  };

  const handleAddCustomSubreddit = () => {
    const clean = customSubreddit
      .trim()
      .replace(/^\/?r\//i, '')
      .replace(/[^a-zA-Z0-9_]/g, '');
    if (clean.length < 2) return;
    if (!selectedSubreddits.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSelectedSubreddits((prev) => [...prev.slice(-7), clean]);
    }
    setCustomSubreddit('');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onScanReddit({
      query,
      subreddits: selectedSubreddits,
      platforms: selectedPlatforms,
      buyerIntentOnly,
    });
  };

  const handlePresetClick = (presetQuery: string) => {
    setQuery(presetQuery);
    onScanReddit({
      query: presetQuery,
      subreddits: selectedSubreddits,
      platforms: selectedPlatforms,
      buyerIntentOnly,
    });
  };

  const handleCopyPitch = async () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Copying tailored social DM and comment outreach pitches requires a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }
    if (!draftPitch) return;
    try {
      await navigator.clipboard.writeText(draftPitch);
      setCopiedPitch(true);
      window.setTimeout(() => setCopiedPitch(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleExportCsv = () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Exporting social leads to CSV requires a paid plan (₹99/week or ₹199/month).'
      );
      return;
    }
    if (visiblePosts.length === 0) return;

    const headers = [
      'Platform',
      'Intent Score',
      'Tier',
      'Channel',
      'Author',
      'Title',
      'Budget',
      'Emails',
      'Websites',
      'Services',
      'Source',
      'Created At',
      'Permalink',
    ];
    const rows = visiblePosts.map((p) => [
      p.platformLabel || 'Reddit',
      p.intentScore,
      p.intentTier,
      !p.platform || p.platform === 'reddit' ? `r/${p.subreddit}` : p.subreddit,
      p.author,
      p.title,
      p.budgetSnippet ?? '',
      p.emails.join('; '),
      p.websites.join('; '),
      p.matchedServices.join('; '),
      p.source,
      p.createdAt,
      p.permalink,
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `leadfind_social_leads_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const redditEnabled = selectedPlatforms.includes('reddit');

  return (
    <div className="space-y-5">
      {/* Search & Multi-Platform Targeting Panel */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Social &amp; Community Buyer Leads
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Live business-need threads from Reddit, Hacker News, Mastodon, Dev.to, Lemmy, and public web-indexed social posts. Informational blogs and freelancer promos are filtered out.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={visiblePosts.length === 0}
            className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            {!hasUnlimitedPlan ? (
              <Lock className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <Download className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>Export CSV ({visiblePosts.length})</span>
          </button>
        </div>

        {/* Platform Multi-Select Bar */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 mr-1">
            Platforms:
          </span>
          {SOCIAL_PLATFORMS.map((plat) => {
            const active = selectedPlatforms.includes(plat.id);
            return (
              <button
                key={plat.id}
                type="button"
                onClick={() => handleTogglePlatform(plat.id)}
                title={plat.subtitle}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{plat.label}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search buyer keyword (e.g. website redesign, seo, shopify, leave empty for latest hiring feed)"
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-slate-900"
            />
          </div>
          <button
            type="submit"
            disabled={isScanning}
            className="px-5 py-2 text-sm font-semibold bg-orange-600 text-white rounded-lg hover:bg-orange-700 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Search className="w-4 h-4" />
            <span>{isScanning ? 'Scanning Socials...' : 'Scan Social Leads'}</span>
          </button>
        </form>

        {/* Quick Niche Chips */}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <span className="text-xs font-medium text-slate-500">Quick scans:</span>
          {SOCIAL_NICHE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetClick(preset.query)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                query.trim().toLowerCase() === preset.query.toLowerCase()
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Subreddit Selector + Buyer Intent Toggle */}
        <div className="pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {redditEnabled ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-slate-500 mr-1">
                Subreddits ({selectedSubreddits.length}/8):
              </span>
              {Array.from(
                new Set([...PRESET_REDDIT_SUBREDDITS, ...selectedSubreddits])
              ).map((sub) => {
                const active = selectedSubreddits.includes(sub);
                return (
                  <button
                    key={sub}
                    type="button"
                    onClick={() => handleToggleSubreddit(sub)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-white text-slate-500 border-slate-200 hover:text-slate-800'
                    }`}
                  >
                    r/{sub}
                  </button>
                );
              })}
              <div className="inline-flex items-center gap-1 ml-1">
                <input
                  type="text"
                  value={customSubreddit}
                  onChange={(e) => setCustomSubreddit(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomSubreddit();
                    }
                  }}
                  placeholder="Add r/sub"
                  className="w-24 px-2 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-slate-900"
                />
                <button
                  type="button"
                  onClick={handleAddCustomSubreddit}
                  title="Add custom subreddit"
                  className="p-1 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500">
              Scanning non-Reddit public feeds ({selectedPlatforms.join(', ')}).
            </div>
          )}

          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0 select-none">
            <input
              type="checkbox"
              checked={buyerIntentOnly}
              onChange={(e) => setBuyerIntentOnly(e.target.checked)}
              className="rounded border-slate-300 text-slate-900 focus:ring-slate-900"
            />
            <span>Business &amp; hiring needs only (hide news, blogs &amp; [For Hire])</span>
          </label>
        </div>

        <div className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2">
          Note on X/Twitter, Instagram, Facebook &amp; LinkedIn: those networks lock live search behind paid APIs or login walls, so X/LinkedIn results here are best-effort public web-indexed threads while Reddit, Hacker News, Mastodon, Dev.to &amp; Lemmy stream live.
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
        <div className="bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Business Needs Found</div>
          <div className="text-xl sm:text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {metrics.total}
          </div>
        </div>
        <div className="bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Hot Buyers (70+)</div>
          <div className="text-xl sm:text-2xl font-bold text-orange-600 mt-1 font-mono tabular-nums">
            {metrics.hotCount}
          </div>
        </div>
        <div className="bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Emails or Sites Found</div>
          <div className="text-xl sm:text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {metrics.withContacts}
          </div>
        </div>
        <div className="bg-white p-3.5 sm:p-4">
          <div className="text-xs font-medium text-slate-500">Active Sources</div>
          <div className="text-xs sm:text-sm font-semibold text-slate-800 mt-1.5 truncate">
            {sourcesUsed.length > 0
              ? sourcesUsed.join(' · ')
              : 'Reddit · HN · Mastodon · Dev.to · Lemmy'}
          </div>
        </div>
      </div>

      {/* Platform Filter Tabs when results exist */}
      {posts.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlatformFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
              platformFilter === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            All Platforms ({posts.length})
          </button>
          {SOCIAL_PLATFORMS.map((plat) => {
            const count = posts.filter((p) => (p.platform ?? 'reddit') === plat.id).length;
            if (count === 0) return null;
            return (
              <button
                key={plat.id}
                type="button"
                onClick={() => setPlatformFilter(plat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
                  platformFilter === plat.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {plat.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content Split */}
      {isScanning ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="text-sm font-semibold text-slate-800">
            Scanning {selectedPlatforms.length} social platforms...
          </div>
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-20 bg-slate-100 rounded-lg animate-pulse"
            />
          ))}
        </div>
      ) : visiblePosts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <h3 className="text-base font-semibold text-slate-900">
            {hasScanned
              ? 'No active business-need threads found'
              : 'Find businesses actively looking to hire across Reddit & social communities'}
          </h3>
          <p className="text-sm text-slate-500 max-w-lg mx-auto">
            {hasScanned
              ? 'Try clearing the keyword to load the Latest Hiring Feed, or enable more social platforms above.'
              : 'Click Scan Social Leads to pull active client hiring and project requests, filter out informational blogs and freelancer promos, and draft tailored replies.'}
          </p>
          <button
            type="button"
            onClick={() =>
              onScanReddit({
                query,
                subreddits: selectedSubreddits,
                platforms: selectedPlatforms,
                buyerIntentOnly,
              })
            }
            className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Run Social Scan Now</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Post List */}
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
            {visiblePosts.map((post) => {
              const isSelected = selectedPost?.id === post.id;
              const isReddit = !post.platform || post.platform === 'reddit';
              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => setSelectedPostId(post.id)}
                  className={`w-full text-left p-4 transition-colors cursor-pointer block ${
                    isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="font-semibold text-slate-900">
                        {post.platformLabel || 'Reddit'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-blue-700 truncate">
                        {isReddit ? `r/${post.subreddit}` : post.subreddit}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">
                        {isReddit ? `u/${post.author}` : `@${post.author}`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums shrink-0">
                        {formatRelativeDate(post.createdAt)}
                      </span>
                    </div>
                    <span
                      className={`font-mono tabular-nums font-bold shrink-0 inline-flex items-center gap-1 ${
                        post.intentTier === 'hot'
                          ? 'text-orange-600'
                          : post.intentTier === 'warm'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {post.intentTier === 'hot' && (
                        <Flame className="w-3.5 h-3.5 fill-orange-500 text-orange-600" />
                      )}
                      {post.intentScore}/100
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-900 leading-snug">
                    {post.title}
                  </div>

                  {post.selftext && (
                    <p className="text-xs text-slate-600 mt-1.5 line-clamp-2 leading-relaxed">
                      {post.selftext}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[11px] text-slate-500">
                    {post.matchedServices.length > 0 && (
                      <span className="font-medium text-slate-700">
                        {post.matchedServices.join(' · ')}
                      </span>
                    )}
                    {post.budgetSnippet && (
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">
                        Budget: {post.budgetSnippet}
                      </span>
                    )}
                    {post.emails.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                        <Mail className="w-3 h-3" />
                        {post.emails[0]}
                      </span>
                    )}
                    {post.websites.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                        <Globe className="w-3 h-3" />
                        Site attached
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Inspector & Pitch Composer */}
          {selectedPost && (
            <div className="xl:col-span-5 xl:sticky xl:top-20 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span className="truncate">
                    {selectedPost.platformLabel || 'Reddit'} ·{' '}
                    {!selectedPost.platform || selectedPost.platform === 'reddit'
                      ? `r/${selectedPost.subreddit} · u/${selectedPost.author}`
                      : `${selectedPost.subreddit} · @${selectedPost.author}`}{' '}
                    ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatRelativeDate(selectedPost.createdAt)}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800 shrink-0">
                    Intent {selectedPost.intentScore}/100
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 leading-snug">
                  {selectedPost.title}
                </h3>
              </div>

              {(selectedPost.emails.length > 0 ||
                selectedPost.websites.length > 0 ||
                selectedPost.budgetSnippet) && (
                <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                  {selectedPost.budgetSnippet && (
                    <div className="text-emerald-700 font-semibold font-mono tabular-nums">
                      Mentioned budget: {selectedPost.budgetSnippet}
                    </div>
                  )}
                  {selectedPost.emails.map((email) => (
                    <div key={email} className="flex items-center gap-1.5 text-blue-700">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <a href={`mailto:${email}`} className="hover:underline truncate">
                        {email}
                      </a>
                    </div>
                  ))}
                  {selectedPost.websites.map((site) => (
                    <div key={site} className="flex items-center gap-1.5 text-slate-700">
                      <Globe className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <a
                        href={site}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline truncate"
                      >
                        {site}
                      </a>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-slate-100">
                <div className="text-xs font-semibold text-slate-700 mb-1.5">
                  Original Post
                </div>
                <div className="text-xs text-slate-700 whitespace-pre-line leading-relaxed max-h-48 overflow-y-auto pr-1">
                  {selectedPost.selftext ||
                    'No body text provided. Open original post to view full discussion.'}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-slate-500" />
                    Tailored Outreach Reply
                  </span>
                  <div className="inline-flex p-0.5 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setPitchMode('dm')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        pitchMode === 'dm'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Direct DM
                    </button>
                    <button
                      type="button"
                      onClick={() => setPitchMode('comment')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        pitchMode === 'comment'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      Public Reply
                    </button>
                  </div>
                </div>

                <textarea
                  value={draftPitch}
                  onChange={(e) => setDraftPitch(e.target.value)}
                  rows={7}
                  className="w-full p-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 leading-relaxed focus:outline-none focus:bg-white focus:border-slate-900"
                />

                <div className="flex items-center justify-between gap-2">
                  <a
                    href={selectedPost.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Post</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyPitch()}
                    className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {!hasUnlimitedPlan ? (
                      <Lock className="w-3.5 h-3.5" />
                    ) : copiedPitch ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedPitch ? 'Copied Pitch' : 'Copy Pitch'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
