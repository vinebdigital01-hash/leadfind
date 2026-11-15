import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Download,
  ExternalLink,
  Lock,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BusinessLead, LeadNotesState } from '../types/lead';
import { calculateLeadScore } from '../utils/leadAudit';

interface ConversionReportViewProps {
  leads: BusinessLead[];
  notesMap: Record<string, LeadNotesState>;
  hasUnlimitedPlan: boolean;
  onRequireUpgrade: (reason: string) => void;
  onOpenDrawer: (lead: BusinessLead) => void;
  onGoToDiscover: () => void;
}

interface BucketStats {
  label: string;
  total: number;
  contacted: number;
  converted: number;
  outreachAttempts: number;
}

function formatPct(num: number, denom: number): number {
  if (denom <= 0) return 0;
  return Math.round((num / denom) * 1000) / 10;
}

function toDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ConversionReportView: React.FC<ConversionReportViewProps> = ({
  leads,
  notesMap,
  hasUnlimitedPlan,
  onRequireUpgrade,
  onOpenDrawer,
  onGoToDiscover,
}) => {
  const [trendMode, setTrendMode] = useState<'cumulative' | 'daily'>('cumulative');

  const analytics = useMemo(() => {
    let total = 0;
    let contacted = 0;
    let converted = 0;
    let totalOutreachOnConverted = 0;

    const categoryMap: Record<string, BucketStats> = {};
    const scoreBands: Record<
      'hot_80' | 'high_65' | 'warm_35' | 'low_0',
      BucketStats
    > = {
      hot_80: {
        label: 'Hot Prospects (Score 81–100)',
        total: 0,
        contacted: 0,
        converted: 0,
        outreachAttempts: 0,
      },
      high_65: {
        label: 'High Priority (Score 65–80)',
        total: 0,
        contacted: 0,
        converted: 0,
        outreachAttempts: 0,
      },
      warm_35: {
        label: 'Warm Leads (Score 35–64)',
        total: 0,
        contacted: 0,
        converted: 0,
        outreachAttempts: 0,
      },
      low_0: {
        label: 'Standard Leads (Score 0–34)',
        total: 0,
        contacted: 0,
        converted: 0,
        outreachAttempts: 0,
      },
    };

    const convertedList: {
      lead: BusinessLead;
      score: number;
      tracker: LeadNotesState;
    }[] = [];

    leads.forEach((lead) => {
      total += 1;
      const tracker = notesMap[lead.id];
      const status = tracker?.status ?? 'new';
      const outreachCount = tracker?.outreachCount ?? 0;
      const isConverted = status === 'booked';
      const isContacted =
        outreachCount > 0 ||
        status === 'pitched' ||
        status === 'replied' ||
        isConverted;

      if (isContacted) contacted += 1;
      if (isConverted) {
        converted += 1;
        totalOutreachOnConverted += outreachCount;
      }

      const catKey = lead.category || 'Local Business';
      if (!categoryMap[catKey]) {
        categoryMap[catKey] = {
          label: catKey,
          total: 0,
          contacted: 0,
          converted: 0,
          outreachAttempts: 0,
        };
      }
      categoryMap[catKey].total += 1;
      if (isContacted) categoryMap[catKey].contacted += 1;
      if (isConverted) categoryMap[catKey].converted += 1;
      categoryMap[catKey].outreachAttempts += outreachCount;

      const score = calculateLeadScore(lead).score;
      const bandKey =
        score > 80
          ? 'hot_80'
          : score >= 65
            ? 'high_65'
            : score >= 35
              ? 'warm_35'
              : 'low_0';
      scoreBands[bandKey].total += 1;
      if (isContacted) scoreBands[bandKey].contacted += 1;
      if (isConverted) scoreBands[bandKey].converted += 1;
      scoreBands[bandKey].outreachAttempts += outreachCount;

      if (isConverted && tracker) {
        convertedList.push({ lead, score, tracker });
      }
    });

    const categoryRows = Object.values(categoryMap).sort((a, b) => {
      if (b.converted !== a.converted) return b.converted - a.converted;
      return b.total - a.total;
    });

    const scoreRows = [
      scoreBands.hot_80,
      scoreBands.high_65,
      scoreBands.warm_35,
      scoreBands.low_0,
    ];

    convertedList.sort((a, b) => {
      const ta = a.tracker.convertedAt || a.tracker.updatedAt;
      const tb = b.tracker.convertedAt || b.tracker.updatedAt;
      return new Date(tb).getTime() - new Date(ta).getTime();
    });

    const contactedConversionRate = formatPct(converted, contacted);
    const overallConversionRate = formatPct(converted, total);
    const avgTouchesToConvert =
      converted > 0
        ? Math.round((totalOutreachOnConverted / converted) * 10) / 10
        : 0;

    // Build 30-day trend data from actual discoveredAt, outreach, and conversion timestamps
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startDay = new Date(today);
    startDay.setDate(startDay.getDate() - 29);

    const dayBuckets: {
      dayKey: string;
      label: string;
      dailyAcquired: number;
      dailyContacted: number;
      dailyConverted: number;
    }[] = [];
    const bucketLookup: Record<string, (typeof dayBuckets)[number]> = {};

    for (let i = 0; i < 30; i++) {
      const dt = new Date(startDay);
      dt.setDate(startDay.getDate() + i);
      const dayKey = toDayKey(dt);
      const bucket = {
        dayKey,
        label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        dailyAcquired: 0,
        dailyContacted: 0,
        dailyConverted: 0,
      };
      dayBuckets.push(bucket);
      bucketLookup[dayKey] = bucket;
    }

    const firstDayKey = dayBuckets[0].dayKey;
    let baseAcquired = 0;
    let baseContacted = 0;
    let baseConverted = 0;

    leads.forEach((lead) => {
      const tracker = notesMap[lead.id];
      const acquiredIso = lead.discoveredAt || tracker?.updatedAt;
      if (acquiredIso) {
        const dt = new Date(acquiredIso);
        if (!Number.isNaN(dt.getTime())) {
          const key = toDayKey(dt);
          if (key < firstDayKey) {
            baseAcquired += 1;
          } else if (bucketLookup[key]) {
            bucketLookup[key].dailyAcquired += 1;
          }
        }
      }

      const status = tracker?.status ?? 'new';
      const isConverted = status === 'booked';
      const isContacted =
        (tracker?.outreachCount ?? 0) > 0 ||
        status === 'pitched' ||
        status === 'replied' ||
        isConverted;

      if (isContacted && tracker) {
        const outreachEvents = (tracker.interactions ?? []).filter(
          (ev) => ev.type === 'email' || ev.type === 'whatsapp' || ev.type === 'call'
        );
        const earliestOutreach =
          outreachEvents.length > 0
            ? outreachEvents[outreachEvents.length - 1].timestamp
            : tracker.lastContactedAt || tracker.updatedAt;
        if (earliestOutreach) {
          const dt = new Date(earliestOutreach);
          if (!Number.isNaN(dt.getTime())) {
            const key = toDayKey(dt);
            if (key < firstDayKey) {
              baseContacted += 1;
            } else if (bucketLookup[key]) {
              bucketLookup[key].dailyContacted += 1;
            }
          }
        }
      }

      if (isConverted && tracker) {
        const convIso = tracker.convertedAt || tracker.updatedAt;
        if (convIso) {
          const dt = new Date(convIso);
          if (!Number.isNaN(dt.getTime())) {
            const key = toDayKey(dt);
            if (key < firstDayKey) {
              baseConverted += 1;
            } else if (bucketLookup[key]) {
              bucketLookup[key].dailyConverted += 1;
            }
          }
        }
      }
    });

    let runningAcquired = baseAcquired;
    let runningContacted = baseContacted;
    let runningConverted = baseConverted;

    const trend30Days = dayBuckets.map((b) => {
      runningAcquired += b.dailyAcquired;
      runningContacted += b.dailyContacted;
      runningConverted += b.dailyConverted;

      const cumulativeConversionRate = formatPct(
        runningConverted,
        runningContacted > 0 ? runningContacted : runningAcquired
      );
      const dailyConversionRate = formatPct(
        b.dailyConverted,
        b.dailyContacted > 0 ? b.dailyContacted : b.dailyAcquired
      );

      return {
        label: b.label,
        dailyAcquired: b.dailyAcquired,
        dailyContacted: b.dailyContacted,
        dailyConverted: b.dailyConverted,
        cumulativeAcquired: runningAcquired,
        cumulativeContacted: runningContacted,
        cumulativeConverted: runningConverted,
        cumulativeConversionRate,
        dailyConversionRate,
      };
    });

    return {
      total,
      contacted,
      converted,
      contactedConversionRate,
      overallConversionRate,
      avgTouchesToConvert,
      categoryRows,
      scoreRows,
      convertedList,
      trend30Days,
    };
  }, [leads, notesMap]);

  const handleExportConversionCsv = () => {
    if (!hasUnlimitedPlan) {
      onRequireUpgrade(
        'Exporting conversion reports & lead spreadsheets requires an active paid plan (₹99/week or ₹199/month).'
      );
      return;
    }

    const escapeCell = (val: string | number) => {
      const s = String(val);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };

    const rows: string[] = [
      ['Report Section', 'Segment', 'Total Leads', 'Contacted', 'Converted', 'Success Rate (%)']
        .map(escapeCell)
        .join(','),
      ...analytics.categoryRows.map((r) =>
        [
          'By Category',
          r.label,
          r.total,
          r.contacted,
          r.converted,
          formatPct(r.converted, r.contacted || r.total),
        ]
          .map(escapeCell)
          .join(',')
      ),
      ...analytics.scoreRows.map((r) =>
        [
          'By Lead Score',
          r.label,
          r.total,
          r.contacted,
          r.converted,
          formatPct(r.converted, r.contacted || r.total),
        ]
          .map(escapeCell)
          .join(',')
      ),
    ];

    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'leadfind-conversion-report.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (leads.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-3xl">
        <div className="w-11 h-11 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 mx-auto mb-3">
          <BarChart3 className="w-5 h-5" />
        </div>
        <h2 className="text-base font-bold text-slate-900">
          No Leads Tracked Yet
        </h2>
        <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto">
          Scan businesses and pitch or mark prospects as Converted to generate success rates by category and priority score.
        </p>
        <button
          type="button"
          onClick={onGoToDiscover}
          className="mt-5 px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 cursor-pointer"
        >
          Go to Lead Discovery
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5 max-w-5xl">
      {/* Header Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600" />
            Conversion Tracking & Success Report
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            Measures booked/converted prospects across business niches and priority lead score tiers.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportConversionCsv}
          className="px-3.5 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
        >
          {!hasUnlimitedPlan ? (
            <Lock className="w-3.5 h-3.5" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          Export Summary CSV
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Tracked Leads
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
            {analytics.total}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">
            Contacted / Pitched
          </div>
          <div className="text-2xl font-bold text-blue-700 mt-1 font-mono tabular-nums">
            {analytics.contacted}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">
            Converted (Booked)
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 font-mono tabular-nums">
            {analytics.converted}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">
            Contact-to-Convert Rate
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
              {analytics.contactedConversionRate}%
            </span>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              ({analytics.avgTouchesToConvert} avg touches)
            </span>
          </div>
        </div>
      </div>

      {/* 30-Day Recharts Lead Acquisition & Outreach Conversion Trend */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              30-Day Acquisition &amp; Outreach Conversion Trend
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Tracks lead discovery volume alongside outreach conversion progress over the past 30 days.
            </p>
          </div>
          <div className="inline-flex p-0.5 bg-slate-100 rounded-lg self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setTrendMode('cumulative')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                trendMode === 'cumulative'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cumulative Progress
            </button>
            <button
              type="button"
              onClick={() => setTrendMode('daily')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                trendMode === 'daily'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daily Activity
            </button>
          </div>
        </div>

        <div className="h-64 sm:h-72 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={analytics.trend30Days}
              margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={{ stroke: '#cbd5e1' }}
                minTickGap={22}
              />
              <YAxis
                yAxisId="leads"
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#64748b' }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                yAxisId="rate"
                orientation="right"
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
                tick={{ fontSize: 11, fill: '#059669' }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#1e293b',
                  borderRadius: '0.5rem',
                  fontSize: '12px',
                  color: '#f8fafc',
                }}
                labelStyle={{ color: '#94a3b8', fontWeight: 600, marginBottom: '4px' }}
                formatter={(value, name) => {
                  const label = String(name ?? '');
                  if (label.includes('Rate')) return [`${value ?? 0}%`, label];
                  return [String(value ?? 0), label];
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }}
              />
              <Line
                yAxisId="leads"
                type="monotone"
                dataKey={trendMode === 'cumulative' ? 'cumulativeAcquired' : 'dailyAcquired'}
                name={trendMode === 'cumulative' ? 'Total Leads Acquired' : 'Leads Acquired'}
                stroke="#2563eb"
                strokeWidth={2.2}
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Line
                yAxisId="leads"
                type="monotone"
                dataKey={trendMode === 'cumulative' ? 'cumulativeContacted' : 'dailyContacted'}
                name={trendMode === 'cumulative' ? 'Total Leads Pitched' : 'Leads Pitched'}
                stroke="#7c3aed"
                strokeWidth={1.8}
                strokeDasharray="4 4"
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Line
                yAxisId="rate"
                type="monotone"
                dataKey={
                  trendMode === 'cumulative'
                    ? 'cumulativeConversionRate'
                    : 'dailyConversionRate'
                }
                name="Conversion Rate (%)"
                stroke="#059669"
                strokeWidth={2.4}
                dot={false}
                activeDot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Two Summary Tables: By Score Band & By Business Category */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* By Priority Lead Score */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Success Rate by Priority Score
            </h3>
          </div>
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500">
                <th className="px-4 py-2.5 font-medium">Score Band</th>
                <th className="px-3 py-2.5 font-medium text-right">Contacted</th>
                <th className="px-3 py-2.5 font-medium text-right">Converted</th>
                <th className="px-4 py-2.5 font-medium text-right">Win Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analytics.scoreRows.map((row) => {
                const rate = formatPct(
                  row.converted,
                  row.contacted > 0 ? row.contacted : row.total
                );
                return (
                  <tr key={row.label}>
                    <td className="px-4 py-3 font-medium text-slate-800">
                      <div>{row.label}</div>
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {row.total} total
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                      {row.contacted}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {row.converted}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-2 justify-end">
                        <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{ width: `${Math.min(100, rate)}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums font-semibold text-slate-900 w-10 text-right">
                          {rate}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* By Business Category */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Success Rate by Category
            </h3>
          </div>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Business Category</th>
                  <th className="px-3 py-2.5 font-medium text-right">Contacted</th>
                  <th className="px-3 py-2.5 font-medium text-right">Converted</th>
                  <th className="px-4 py-2.5 font-medium text-right">Win Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {analytics.categoryRows.map((row) => {
                  const rate = formatPct(
                    row.converted,
                    row.contacted > 0 ? row.contacted : row.total
                  );
                  return (
                    <tr key={row.label}>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        <div>{row.label}</div>
                        <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {row.total} total
                        </div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-slate-700">
                        {row.contacted}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {row.converted}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {rate}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Recently Converted Deals */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
            Converted Prospects ({analytics.convertedList.length})
          </h3>
        </div>
        {analytics.convertedList.length === 0 ? (
          <div className="p-6 text-xs text-slate-500">
            No leads marked as Converted yet. Open any prospect drawer and click <strong>Mark as Converted</strong> when a meeting or deal is booked.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {analytics.convertedList.map(({ lead, score, tracker }) => (
              <div
                key={lead.id}
                className="px-4 py-3 flex items-center justify-between gap-4 text-xs hover:bg-slate-50"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 flex items-center gap-2">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span className="truncate">{lead.name}</span>
                  </div>
                  <div className="text-slate-500 mt-0.5 truncate">
                    {lead.category} · Score {score}/100 · {tracker.outreachCount ?? 0} outreach touch
                    {(tracker.outreachCount ?? 0) === 1 ? '' : 'es'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenDrawer(lead)}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-800 rounded-md hover:bg-slate-50 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  Inspect
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
