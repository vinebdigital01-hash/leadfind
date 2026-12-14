import { jsPDF } from 'jspdf';
import {
  AgencyProfile,
  BusinessLead,
  LeadNotesState,
  TechStackAuditResult,
} from '../types/lead';
import { calculateLeadScore } from './leadAudit';

export type AuditPdfTheme = 'slate' | 'blue' | 'indigo' | 'emerald';

interface ThemeColors {
  headerBg: [number, number, number];
  accent: [number, number, number];
  accentSoft: [number, number, number];
  accentBorder: [number, number, number];
  accentText: [number, number, number];
}

const PDF_THEMES: Record<AuditPdfTheme, ThemeColors> = {
  slate: {
    headerBg: [15, 23, 42],
    accent: [37, 99, 235],
    accentSoft: [239, 246, 255],
    accentBorder: [191, 219, 254],
    accentText: [30, 58, 138],
  },
  blue: {
    headerBg: [23, 37, 84],
    accent: [59, 130, 246],
    accentSoft: [239, 246, 255],
    accentBorder: [147, 197, 253],
    accentText: [30, 64, 175],
  },
  indigo: {
    headerBg: [30, 27, 75],
    accent: [99, 102, 241],
    accentSoft: [238, 242, 255],
    accentBorder: [199, 210, 254],
    accentText: [49, 46, 129],
  },
  emerald: {
    headerBg: [6, 78, 59],
    accent: [16, 185, 129],
    accentSoft: [236, 253, 245],
    accentBorder: [167, 243, 208],
    accentText: [6, 95, 70],
  },
};

function cleanPdfText(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '|')
    .replace(/\u2605/g, '/5')
    .replace(/[^\x20-\x7E\n]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function safeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const candidate = raw.startsWith('http') ? raw : `https://${raw}`;
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Ignore malformed URL
  }
  return null;
}

export interface GenerateAuditPdfOptions {
  lead: BusinessLead;
  agency: AgencyProfile;
  techAudit?: TechStackAuditResult | null;
  tracker?: LeadNotesState;
  theme?: AuditPdfTheme;
  customSummaryNote?: string;
}

export function generateAndDownloadBrandedAuditPdf(
  options: GenerateAuditPdfOptions
): string {
  const {
    lead,
    agency,
    techAudit,
    tracker,
    theme = 'slate',
    customSummaryNote,
  } = options;

  const palette = PDF_THEMES[theme] ?? PDF_THEMES.slate;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  let y = 0;

  const score = calculateLeadScore(lead);
  const healthScore = Math.max(10, 100 - score.score);
  const dateStr = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 18) {
      doc.addPage();
      y = 16;
    }
  };

  // --- 1. Full-Bleed Branded Header Banner ---
  const headerHeight = 44;
  doc.setFillColor(...palette.headerBg);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');

  // Top accent ribbon
  doc.setFillColor(...palette.accent);
  doc.rect(0, 0, pageWidth, 3, 'F');

  // Kicker
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(147, 197, 253);
  doc.text('LOCAL DIGITAL PRESENCE & GROWTH AUDIT', margin, 12);

  // Business Name (left column, max width ~125mm)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  const businessNameLines = doc.splitTextToSize(cleanPdfText(lead.name), 124);
  doc.text(businessNameLines.slice(0, 2), margin, 20.5);

  const subY = businessNameLines.length > 1 ? 33 : 27.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  const metaLine = cleanPdfText(
    `${lead.category} | ${lead.shortAddress || lead.formattedAddress}`
  );
  const metaWrapped = doc.splitTextToSize(metaLine, 124);
  doc.text(metaWrapped.slice(0, 2), margin, subY);

  // Right-aligned White-Label Agency Block
  const rightX = pageWidth - margin;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('PREPARED EXCLUSIVELY BY', rightX, 13, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(255, 255, 255);
  doc.text(cleanPdfText(agency.agencyName || 'Digital Growth Agency'), rightX, 20.5, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    cleanPdfText(`${agency.senderName || 'Lead Strategist'} | ${dateStr}`),
    rightX,
    26.5,
    { align: 'right' }
  );

  if (agency.portfolioUrl) {
    doc.setFontSize(7.5);
    doc.setTextColor(147, 197, 253);
    doc.text(
      cleanPdfText(agency.portfolioUrl).slice(0, 38),
      rightX,
      32.5,
      { align: 'right' }
    );
  }

  y = headerHeight + 8;

  // --- 2. 3-Column Executive Scorecard ---
  const cardGap = 4;
  const cardW = (contentWidth - cardGap * 2) / 3;
  const cardH = 31;

  const healthColor: [number, number, number] =
    healthScore >= 70
      ? [4, 120, 87]
      : healthScore >= 40
        ? [180, 83, 9]
        : [185, 28, 28];

  // Card 1: Digital Health Score
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, cardW, cardH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('DIGITAL HEALTH SCORE', margin + 4, y + 6.5);

  doc.setFontSize(19);
  doc.setTextColor(...healthColor);
  doc.text(`${healthScore}/100`, margin + 4, y + 16.5);

  // Health progress bar
  const barX = margin + 4;
  const barY = y + 20;
  const barW = cardW - 8;
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(barX, barY, barW, 2.2, 1, 1, 'F');
  doc.setFillColor(...healthColor);
  doc.roundedRect(barX, barY, Math.max(4, (barW * healthScore) / 100), 2.2, 1, 1, 'F');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    cleanPdfText(lead.opportunityLabel).slice(0, 30),
    margin + 4,
    y + 27.5
  );

  // Card 2: Maps & Search Visibility
  const c2X = margin + cardW + cardGap;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(c2X, y, cardW, cardH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('GOOGLE & LOCAL MAPS', c2X + 4, y + 6.5);

  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  const gbpLabel =
    lead.hasGmbProfile === false
      ? 'No Google Profile Found'
      : cleanPdfText(lead.gmbStatusLabel);
  doc.text(gbpLabel.slice(0, 26), c2X + 4, y + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  const ratingText =
    lead.rating !== null
      ? `Rating: ${lead.rating.toFixed(1)}/5 (${lead.userRatingCount} reviews)`
      : 'Rating: No public reviews';
  doc.text(ratingText, c2X + 4, y + 20.5);
  doc.text(
    `Bing: ${lead.hasBingPlaces ? 'Listed' : 'Missing'} | Photos: ${lead.photosCount}`,
    c2X + 4,
    y + 26.5
  );

  // Card 3: Website Readiness
  const c3X = margin + (cardW + cardGap) * 2;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(c3X, y, cardW, cardH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text('WEBSITE READINESS', c3X + 4, y + 6.5);

  const webColor: [number, number, number] = lead.hasWebsite
    ? [4, 120, 87]
    : [185, 28, 28];
  doc.setFontSize(9.5);
  doc.setTextColor(...webColor);
  const webStatus = lead.hasWebsite
    ? 'Official Site Active'
    : lead.websiteType === 'social_only'
      ? `Only ${cleanPdfText(lead.socialWebsitePlatform || 'Social')} Link`
      : 'Missing Official Website';
  doc.text(webStatus.slice(0, 26), c3X + 4, y + 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  const domainLine = cleanPdfText(lead.websiteUri || 'No custom domain linked');
  const domainWrapped = doc.splitTextToSize(domainLine, cardW - 8);
  doc.text(domainWrapped.slice(0, 2), c3X + 4, y + 20.5);

  y += cardH + 7;

  // --- 3. Optional Executive Note ---
  const trimmedNote = cleanPdfText(customSummaryNote);
  if (trimmedNote) {
    const noteLines = doc.splitTextToSize(trimmedNote, contentWidth - 10);
    const boxH = 12 + noteLines.length * 4.4;
    ensureSpace(boxH + 4);

    doc.setFillColor(...palette.accentSoft);
    doc.setDrawColor(...palette.accentBorder);
    doc.roundedRect(margin, y, contentWidth, boxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...palette.accentText);
    doc.text('EXECUTIVE SUMMARY NOTE', margin + 5, y + 6.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(noteLines, margin + 5, y + 12);

    y += boxH + 7;
  }

  // --- 4. Priority Digital Growth Gaps ---
  ensureSpace(18);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Priority Digital Growth Opportunities', margin, y);
  y += 5;

  if (lead.gaps.length === 0) {
    ensureSpace(14);
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(167, 243, 208);
    doc.roundedRect(margin, y, contentWidth, 12, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(6, 95, 70);
    doc.text(
      'Core listing fundamentals look strong - ready for paid ads, CRO, and local SEO scaling.',
      margin + 4,
      y + 7.5
    );
    y += 17;
  } else {
    lead.gaps.forEach((gap, index) => {
      const pitchLines = doc.splitTextToSize(
        cleanPdfText(gap.pitchAngle),
        contentWidth - 12
      );
      const itemH = 11.5 + pitchLines.length * 4.2;
      ensureSpace(itemH + 3);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(margin, y, contentWidth, itemH, 2, 2, 'FD');

      const sevColor: [number, number, number] =
        gap.severity === 'high'
          ? [220, 38, 38]
          : gap.severity === 'medium'
            ? [217, 119, 6]
            : [100, 116, 139];

      // Left severity bar
      doc.setFillColor(...sevColor);
      doc.roundedRect(margin, y, 2, itemH, 1, 1, 'F');

      // Gap Title
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(`${index + 1}. ${cleanPdfText(gap.label)}`, margin + 5.5, y + 6.5);

      // Severity Badge right-aligned
      const sevLabel =
        gap.severity === 'high'
          ? 'HIGH PRIORITY'
          : gap.severity === 'medium'
            ? 'MEDIUM'
            : 'LOW';
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...sevColor);
      doc.text(sevLabel, margin + contentWidth - 4, y + 6.2, { align: 'right' });

      // Pitch / Impact explanation
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.3);
      doc.setTextColor(71, 85, 105);
      doc.text(pitchLines, margin + 5.5, y + 11.5);

      y += itemH + 3;
    });
    y += 4;
  }

  // --- 5. Live Website Tech-Stack, Speed & Ad-Pixel Diagnostics ---
  if (techAudit) {
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('Website Tech-Stack, Speed & Ad-Pixel Audit', margin, y);
    y += 5;

    const techGap = 3;
    const techW = (contentWidth - techGap * 3) / 4;
    const techH = 18;
    const techCards: Array<{
      title: string;
      val: string;
      ok: boolean;
    }> = [
      {
        title: 'SSL / HTTPS',
        val: techAudit.https ? 'Secure (HTTPS)' : 'Missing SSL',
        ok: techAudit.https,
      },
      {
        title: 'RESPONSE SPEED',
        val: techAudit.loadTimeMs ? `${techAudit.loadTimeMs} ms` : 'Timeout',
        ok: Boolean(techAudit.loadTimeMs && techAudit.loadTimeMs < 1800),
      },
      {
        title: 'META PIXEL',
        val: techAudit.pixels.metaPixel ? 'Installed' : 'Not Detected',
        ok: techAudit.pixels.metaPixel,
      },
      {
        title: 'GOOGLE TAGS',
        val: `${techAudit.pixels.googleAnalytics ? 'GA4' : 'No GA4'} | ${
          techAudit.pixels.googleAds ? 'Ads' : 'No Ads'
        }`,
        ok: techAudit.pixels.googleAnalytics || techAudit.pixels.googleAds,
      },
    ];

    techCards.forEach((tc, i) => {
      const tx = margin + i * (techW + techGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(tx, y, techW, techH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(tc.title, tx + 3, y + 6);

      doc.setFontSize(8.5);
      if (tc.ok) {
        doc.setTextColor(4, 120, 87);
      } else {
        doc.setTextColor(185, 28, 28);
      }
      doc.text(tc.val, tx + 3, y + 13.5);
    });

    y += techH + 4;

    if (techAudit.cms || typeof techAudit.mobileViewport === 'boolean') {
      ensureSpace(8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        cleanPdfText(
          `Platform / CMS: ${techAudit.cms || 'Custom HTML'} | Mobile Viewport: ${
            techAudit.mobileViewport ? 'Mobile-Friendly' : 'Not Optimized'
          }`
        ),
        margin,
        y + 3
      );
      y += 7;
    }

    if (techAudit.pitchAngles.length > 0) {
      techAudit.pitchAngles.slice(0, 5).forEach((angle) => {
        const lines = doc.splitTextToSize(`* ${cleanPdfText(angle)}`, contentWidth - 4);
        ensureSpace(lines.length * 4.3 + 2);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.3);
        doc.setTextColor(51, 65, 85);
        doc.text(lines, margin + 2, y + 2);
        y += lines.length * 4.3 + 1.5;
      });
    }
    y += 4;
  }

  // --- 6. Business Contact & Social Footprint Snapshot ---
  const bestEmail =
    tracker?.ownerEmail ||
    tracker?.customEmail ||
    lead.socialEnrichment?.ownerEmail ||
    lead.socialEnrichment?.email ||
    lead.socialEnrichment?.emails?.[0] ||
    null;
  const ownerName =
    tracker?.ownerName || lead.socialEnrichment?.ownerName || null;
  const phone = lead.nationalPhone || lead.internationalPhone || null;
  const socials = lead.socialEnrichment?.socials;
  const activeSocialNames: string[] = [];
  if (socials?.instagram || lead.socialProfilePlatform === 'instagram') {
    activeSocialNames.push('Instagram');
  }
  if (socials?.facebook || lead.socialProfilePlatform === 'facebook') {
    activeSocialNames.push('Facebook');
  }
  if (socials?.linkedin || lead.socialProfilePlatform === 'linkedin') {
    activeSocialNames.push('LinkedIn');
  }
  if (socials?.youtube) activeSocialNames.push('YouTube');
  if (socials?.x) activeSocialNames.push('X / Twitter');

  ensureSpace(28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Contact & Online Channel Snapshot', margin, y);
  y += 5;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, 21, 2.5, 2.5, 'FD');

  doc.setFontSize(8.2);
  const colMid = margin + contentWidth / 2;

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Phone:', margin + 4, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(cleanPdfText(phone || 'Not listed'), margin + 19, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Email:', margin + 4, y + 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(cleanPdfText(bestEmail || 'Not discovered'), margin + 19, y + 14.5);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Decision Maker:', colMid, y + 7);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(cleanPdfText(ownerName || 'Business Owner / Team'), colMid + 27, y + 7);

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('Social Channels:', colMid, y + 14.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  doc.text(
    activeSocialNames.length > 0
      ? activeSocialNames.join(', ')
      : 'None detected',
    colMid + 27,
    y + 14.5
  );

  y += 28;

  // --- 7. Recommended Next Step & Agency CTA Box ---
  const ctaParagraph = cleanPdfText(
    `At ${agency.agencyName}, we specialize in ${agency.offerSummary}. Let's schedule a quick 10-minute walkthrough with ${agency.senderName} to implement these high-impact fixes for ${lead.name} and start capturing more local customers.`
  );
  const ctaLines = doc.splitTextToSize(ctaParagraph, contentWidth - 10);
  const safePortfolio = safeHttpUrl(agency.portfolioUrl);
  const ctaBoxH = 16 + ctaLines.length * 4.4 + (safePortfolio ? 6 : 0);

  ensureSpace(ctaBoxH + 8);
  doc.setFillColor(...palette.accentSoft);
  doc.setDrawColor(...palette.accentBorder);
  doc.roundedRect(margin, y, contentWidth, ctaBoxH, 2.5, 2.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...palette.accentText);
  doc.text(
    cleanPdfText(`Recommended Action Plan with ${agency.agencyName}`),
    margin + 5,
    y + 7.5
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  doc.text(ctaLines, margin + 5, y + 13.5);

  if (safePortfolio) {
    const linkY = y + 13.5 + ctaLines.length * 4.4 + 2;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...palette.accent);
    doc.textWithLink(
      `View Our Recent Work: ${safePortfolio}`,
      margin + 5,
      linkY,
      { url: safePortfolio }
    );
  }

  // --- 8. Footer on Every Page ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 13, pageWidth - margin, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      cleanPdfText(
        `Confidential Digital Growth Audit | Prepared for ${lead.name} by ${agency.agencyName}`
      ).slice(0, 95),
      margin,
      pageHeight - 8.5
    );
    doc.text(
      `Page ${p} of ${totalPages}`,
      pageWidth - margin,
      pageHeight - 8.5,
      { align: 'right' }
    );
  }

  const safeSlug = lead.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  const filename = `${safeSlug || 'business'}-branded-audit-report.pdf`;
  doc.save(filename);
  return filename;
}
