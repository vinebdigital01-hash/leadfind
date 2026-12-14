import { authorizedFetch } from '../firebase';
import {
  AgencyProfile,
  BusinessLead,
  EmailVerificationResult,
  FollowUpSequenceItem,
  TechStackAuditResult,
} from '../types/lead';
import { buildPitchCopy, calculateLeadScore } from './leadAudit';
import {
  emailVerifyQueue,
  isQueueCancelledError,
  isRateLimitError,
  parseRetryAfterSeconds,
  QueuePriority,
  RateLimitError,
} from './rateLimitQueue';

export async function runTechStackAudit(
  url: string
): Promise<{ ok: boolean; audit?: TechStackAuditResult; error?: string }> {
  try {
    const res = await authorizedFetch('/api/audit/tech-stack', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      audit?: TechStackAuditResult;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.audit) {
      return {
        ok: false,
        error: data.error || `Website tech audit failed (HTTP ${res.status}).`,
      };
    }
    return { ok: true, audit: data.audit };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error during tech audit.',
    };
  }
}

export interface VerifyEmailsBatchOptions {
  priority?: QueuePriority;
  chunkSize?: number;
  tag?: string;
  onChunkProgress?: (progress: {
    processed: number;
    total: number;
    chunkResults: EmailVerificationResult[];
    allResults: EmailVerificationResult[];
  }) => void;
}

export async function verifyEmailsBatch(
  emails: string[],
  options: VerifyEmailsBatchOptions = {}
): Promise<{
  ok: boolean;
  results: EmailVerificationResult[];
  error?: string;
  cancelled?: boolean;
}> {
  const unique = Array.from(
    new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))
  );
  if (unique.length === 0) {
    return { ok: true, results: [] };
  }

  const chunkSize = Math.max(1, Math.min(50, options.chunkSize ?? 25));
  const priority: QueuePriority = options.priority ?? 'normal';
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += chunkSize) {
    chunks.push(unique.slice(i, i + chunkSize));
  }

  const collected: EmailVerificationResult[] = [];
  let processed = 0;

  try {
    const tasks = chunks.map((chunk, idx) => {
      const rangeStart = idx * chunkSize + 1;
      const rangeEnd = Math.min(unique.length, rangeStart + chunk.length - 1);
      const label =
        unique.length === 1
          ? chunk[0]
          : `Emails ${rangeStart}–${rangeEnd} of ${unique.length}`;
      const dedupeKey =
        chunk.length === 1 ? `email_verify:${chunk[0]}` : undefined;

      return emailVerifyQueue
        .enqueue(
          async () => {
            const res = await authorizedFetch('/api/email/verify', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({ emails: chunk }),
            });

            if (res.status === 429) {
              const errBody = (await res.json().catch(() => null)) as {
                retryAfterSeconds?: unknown;
                error?: string;
              } | null;
              const retryAfter = parseRetryAfterSeconds(res, errBody, 15);
              throw new RateLimitError(retryAfter, errBody?.error, 429);
            }

            const data = (await res.json().catch(() => ({}))) as {
              ok?: boolean;
              results?: EmailVerificationResult[];
              error?: string;
            };
            if (!res.ok || !data.ok || !Array.isArray(data.results)) {
              throw new Error(
                data.error || `Email verification failed (HTTP ${res.status}).`
              );
            }
            return data.results;
          },
          {
            priority,
            dedupeKey,
            label,
            tag: options.tag,
          }
        )
        .then((chunkResults) => {
          collected.push(...chunkResults);
          processed += chunk.length;
          options.onChunkProgress?.({
            processed,
            total: unique.length,
            chunkResults,
            allResults: [...collected],
          });
          return chunkResults;
        });
    });

    const settled = await Promise.allSettled(tasks);
    let wasCancelled = false;
    let firstError: string | undefined;

    for (const outcome of settled) {
      if (outcome.status === 'rejected') {
        if (isQueueCancelledError(outcome.reason)) {
          wasCancelled = true;
        } else if (!firstError) {
          firstError = isRateLimitError(outcome.reason)
            ? outcome.reason.message
            : outcome.reason instanceof Error
              ? outcome.reason.message
              : 'Network error during verification.';
        }
      }
    }

    if (wasCancelled) {
      return {
        ok: true,
        results: collected,
        cancelled: true,
      };
    }
    if (firstError) {
      return {
        ok: collected.length > 0,
        results: collected,
        error: firstError,
      };
    }
    return { ok: true, results: collected };
  } catch (err) {
    return {
      ok: collected.length > 0,
      results: collected,
      error: err instanceof Error ? err.message : 'Network error during verification.',
    };
  }
}

export function buildThreeStepSequence(
  lead: BusinessLead,
  agency: AgencyProfile,
  recipientEmail: string,
  channel: 'email' | 'whatsapp' = 'email',
  ownerNameOverride?: string | null
): FollowUpSequenceItem {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const initialPitch = buildPitchCopy(
    lead,
    channel,
    agency,
    'auto',
    ownerNameOverride
  );
  const ownerFirst = (
    ownerNameOverride ||
    lead.socialEnrichment?.ownerName ||
    ''
  )
    .trim()
    .split(/\s+/)[0];
  const greeting = ownerFirst ? `Hi ${ownerFirst},` : `Hi ${lead.name} team,`;
  const topGap = lead.gaps[0]?.label || 'online visibility';
  const portfolioLine = agency.portfolioUrl
    ? `\nRecent work: ${agency.portfolioUrl}`
    : '';

  const step1Body = initialPitch.body;
  const step1Subject =
    initialPitch.subject || `Quick digital audit for ${lead.name}`;

  const step2Subject = `Re: ${step1Subject}`;
  const step2Body = `${greeting}\n\nJust bumping this up in case it got buried — I noticed ${lead.name} is still missing out on local leads due to ${topGap.toLowerCase()}.\n\nI put together 3 quick, practical fixes specifically for ${lead.category.toLowerCase()} businesses in your area. Would you like me to send over the 1-minute scorecard?${portfolioLine}\n\nBest,\n${agency.senderName} · ${agency.agencyName}`;

  const step3Subject = `Free 1-page mockup for ${lead.name}?`;
  const step3Body = `${greeting}\n\nLast quick note from me — if improving ${lead.name}'s online leads isn't a priority this month, totally understand.\n\nIf it is, reply "YES" and I'll build a free 1-page homepage + Google profile growth mockup for ${lead.name} with zero obligation.${portfolioLine}\n\nWarm regards,\n${agency.senderName}\n${agency.agencyName}`;

  return {
    id: `seq_${lead.id}_${now}`,
    leadId: lead.id,
    leadName: lead.name,
    category: lead.category,
    recipientEmail: recipientEmail.trim(),
    recipientPhone: lead.nationalPhone || lead.internationalPhone || null,
    status: 'active',
    enrolledAt: new Date(now).toISOString(),
    steps: [
      {
        stepNumber: 1,
        dayOffset: 0,
        label: 'Day 0 · Audit Pitch',
        channel,
        subject: step1Subject,
        body: step1Body,
        dueAt: new Date(now).toISOString(),
        sentAt: null,
      },
      {
        stepNumber: 2,
        dayOffset: 3,
        label: 'Day 3 · Value Follow-Up',
        channel,
        subject: step2Subject,
        body: step2Body,
        dueAt: new Date(now + 3 * dayMs).toISOString(),
        sentAt: null,
      },
      {
        stepNumber: 3,
        dayOffset: 7,
        label: 'Day 7 · Free Mockup Offer',
        channel,
        subject: step3Subject,
        body: step3Body,
        dueAt: new Date(now + 7 * dayMs).toISOString(),
        sentAt: null,
      },
    ],
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safePublicHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Ignore invalid URL
  }
  return null;
}

export function buildAuditReportSummaryText(
  lead: BusinessLead,
  agency: AgencyProfile,
  techAudit?: TechStackAuditResult | null
): string {
  const score = calculateLeadScore(lead);
  const healthScore = Math.max(10, 100 - score.score);
  const lines: string[] = [
    `DIGITAL HEALTH SCORECARD — ${lead.name}`,
    `Prepared by ${agency.agencyName} (${agency.senderName})`,
    `----------------------------------------`,
    `Digital Health Score: ${healthScore}/100 (${lead.opportunityLabel})`,
    `Google Business Profile: ${lead.hasGmbProfile === false ? 'Not Found' : lead.gmbStatusLabel}`,
    `Bing Places: ${lead.hasBingPlaces ? 'Listed' : 'Not Listed'}`,
    `Website: ${lead.hasWebsite && lead.websiteUri ? lead.websiteUri : lead.websiteType === 'social_only' ? `Social Link Only (${lead.socialWebsitePlatform})` : 'Missing Official Website'}`,
    `Reviews: ${lead.rating !== null ? `${lead.rating.toFixed(1)}★ (${lead.userRatingCount} reviews)` : 'No public rating'}`,
  ];

  if (techAudit) {
    lines.push(
      `Website Speed & SSL: ${techAudit.https ? 'HTTPS OK' : 'No SSL'} · ${techAudit.loadTimeMs ? `${techAudit.loadTimeMs}ms` : 'Unreachable'} · ${techAudit.mobileViewport ? 'Mobile-ready' : 'Not mobile-friendly'}`,
      `Ad & Tracking Pixels: Meta Pixel ${techAudit.pixels.metaPixel ? 'Yes' : 'Missing'} · Google Analytics ${techAudit.pixels.googleAnalytics ? 'Yes' : 'Missing'} · Google Ads ${techAudit.pixels.googleAds ? 'Yes' : 'Missing'}`
    );
  }

  if (lead.gaps.length > 0) {
    lines.push('', 'TOP GROWTH OPPORTUNITIES:');
    lead.gaps.forEach((g, idx) => {
      lines.push(`${idx + 1}. ${g.label}: ${g.pitchAngle}`);
    });
  }

  if (techAudit && techAudit.pitchAngles.length > 0) {
    lines.push('', 'TECHNICAL & AD-PIXEL FINDINGS:');
    techAudit.pitchAngles.slice(0, 4).forEach((p) => lines.push(`• ${p}`));
  }

  lines.push(
    '',
    `Want us to fix these gaps for ${lead.name}? Reply here to book a quick 10-min walkthrough.`,
    agency.portfolioUrl ? `Portfolio: ${agency.portfolioUrl}` : '',
    `— ${agency.senderName}, ${agency.agencyName}`
  );

  return lines.filter(Boolean).join('\n');
}

export function buildAuditReportHtml(
  lead: BusinessLead,
  agency: AgencyProfile,
  techAudit?: TechStackAuditResult | null
): string {
  const score = calculateLeadScore(lead);
  const healthScore = Math.max(10, 100 - score.score);
  const safePortfolio = safePublicHref(agency.portfolioUrl);
  const safeSite = safePublicHref(lead.websiteUri);
  const dateStr = new Date().toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const gapItems =
    lead.gaps.length > 0
      ? lead.gaps
          .map(
            (g) => `
          <li style="margin-bottom:10px;padding:12px 14px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
            <strong style="color:#0f172a;">${escapeHtml(g.label)}</strong>
            <div style="font-size:13px;color:#475569;margin-top:4px;">${escapeHtml(g.pitchAngle)}</div>
          </li>`
          )
          .join('')
      : `<li style="padding:12px;border:1px solid #d1fae5;border-radius:10px;background:#ecfdf5;color:#065f46;">Core digital profile looks healthy — ready for paid ads &amp; conversion scaling.</li>`;

  const techBlock = techAudit
    ? `
      <div style="margin-top:24px;">
        <h2 style="font-size:16px;margin:0 0 12px;color:#0f172a;">Website Tech-Stack, Speed &amp; Ad-Pixel Audit</h2>
        <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px;font-size:13px;">
          <div style="padding:12px;border:1px solid #e2e8f0;border-radius:10px;">
            <div style="color:#64748b;font-size:11px;text-transform:uppercase;">SSL &amp; Speed</div>
            <div style="font-weight:700;margin-top:4px;">${techAudit.https ? 'HTTPS Active' : 'Missing SSL'} · ${techAudit.loadTimeMs ? `${techAudit.loadTimeMs}ms` : 'Unreachable'}</div>
          </div>
          <div style="padding:12px;border:1px solid #e2e8f0;border-radius:10px;">
            <div style="color:#64748b;font-size:11px;text-transform:uppercase;">Mobile &amp; Platform</div>
            <div style="font-weight:700;margin-top:4px;">${techAudit.mobileViewport ? 'Mobile Viewport OK' : 'Not Mobile-Ready'} · ${escapeHtml(techAudit.cms || 'Custom')}</div>
          </div>
          <div style="padding:12px;border:1px solid #e2e8f0;border-radius:10px;">
            <div style="color:#64748b;font-size:11px;text-transform:uppercase;">Meta / Facebook Pixel</div>
            <div style="font-weight:700;margin-top:4px;color:${techAudit.pixels.metaPixel ? '#047857' : '#b91c1c'};">${techAudit.pixels.metaPixel ? 'Detected' : 'Missing'}</div>
          </div>
          <div style="padding:12px;border:1px solid #e2e8f0;border-radius:10px;">
            <div style="color:#64748b;font-size:11px;text-transform:uppercase;">Google Analytics / Ads</div>
            <div style="font-weight:700;margin-top:4px;color:${techAudit.pixels.googleAnalytics || techAudit.pixels.googleAds ? '#047857' : '#b91c1c'};">${techAudit.pixels.googleAnalytics ? 'GA4 Active' : 'No GA4'} · ${techAudit.pixels.googleAds ? 'Ads Tag Active' : 'No Ads Tag'}</div>
          </div>
        </div>
        ${
          techAudit.pitchAngles.length > 0
            ? `<ul style="margin:12px 0 0;padding-left:18px;font-size:13px;color:#334155;">${techAudit.pitchAngles
                .map((p) => `<li style="margin-bottom:6px;">${escapeHtml(p)}</li>`)
                .join('')}</ul>`
            : ''
        }
      </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Digital Growth Audit — ${escapeHtml(lead.name)}</title>
</head>
<body style="margin:0;padding:32px 16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:760px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(15,23,42,0.06);">
    <div style="background:#0f172a;color:#ffffff;padding:28px 32px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
      <div>
        <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#93c5fd;font-weight:700;">Digital Presence Audit Report</div>
        <h1 style="margin:6px 0 0;font-size:24px;">${escapeHtml(lead.name)}</h1>
        <div style="font-size:13px;color:#cbd5e1;margin-top:4px;">${escapeHtml(lead.category)} · ${escapeHtml(lead.formattedAddress)}</div>
      </div>
      <div style="text-align:right;">
        <div style="font-size:12px;color:#cbd5e1;">Prepared by</div>
        <div style="font-size:16px;font-weight:700;">${escapeHtml(agency.agencyName)}</div>
        <div style="font-size:12px;color:#94a3b8;">${escapeHtml(dateStr)}</div>
      </div>
    </div>
    <div style="padding:28px 32px;">
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;">
        <div style="padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;">
          <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;">Digital Health</div>
          <div style="font-size:28px;font-weight:800;margin-top:4px;color:${healthScore >= 70 ? '#047857' : healthScore >= 40 ? '#b45309' : '#b91c1c'};">${healthScore}/100</div>
        </div>
        <div style="padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;">
          <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;">Google Profile</div>
          <div style="font-size:15px;font-weight:700;margin-top:8px;">${escapeHtml(lead.hasGmbProfile === false ? 'Not Found' : lead.gmbStatusLabel)}</div>
          <div style="font-size:12px;color:#64748b;margin-top:2px;">Bing Places: ${lead.hasBingPlaces ? 'Listed' : 'Not Listed'}</div>
        </div>
        <div style="padding:16px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;">
          <div style="font-size:11px;color:#64748b;text-transform:uppercase;font-weight:600;">Official Website</div>
          <div style="font-size:14px;font-weight:700;margin-top:8px;color:${lead.hasWebsite ? '#047857' : '#b91c1c'};">${
            lead.hasWebsite && safeSite
              ? `<a href="${escapeHtml(safeSite)}" style="color:#047857;">Active</a>`
              : lead.websiteType === 'social_only'
                ? escapeHtml(`Only ${lead.socialWebsitePlatform || 'Social'} Link`)
                : 'Missing'
          }</div>
        </div>
      </div>

      <div style="margin-top:24px;">
        <h2 style="font-size:16px;margin:0 0 12px;color:#0f172a;">Priority Digital Growth Gaps</h2>
        <ul style="list-style:none;padding:0;margin:0;">${gapItems}</ul>
      </div>

      ${techBlock}

      <div style="margin-top:28px;padding:20px;border-radius:12px;background:#eff6ff;border:1px solid #bfdbfe;">
        <div style="font-size:15px;font-weight:700;color:#1e3a8a;">Recommended Next Step with ${escapeHtml(agency.agencyName)}</div>
        <p style="margin:6px 0 0;font-size:13px;color:#1e40af;line-height:1.5;">
          We help local ${escapeHtml(lead.category.toLowerCase())} businesses with ${escapeHtml(agency.offerSummary)}.
          Reply to ${escapeHtml(agency.senderName)} to review a free custom improvement plan for ${escapeHtml(lead.name)}.
        </p>
        ${
          safePortfolio
            ? `<div style="margin-top:10px;font-size:13px;"><a href="${escapeHtml(safePortfolio)}" style="color:#1d4ed8;font-weight:600;">View Our Work: ${escapeHtml(safePortfolio)}</a></div>`
            : ''
        }
      </div>
    </div>
  </div>
</body>
</html>`;
}
