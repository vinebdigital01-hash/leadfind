import React, { useEffect, useState } from 'react';
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from 'motion/react';
import {
  ArrowRight,
  BarChart3,
  Check,
  CheckCircle2,
  Compass,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  Linkedin,
  LocateFixed,
  Mail,
  MapPin,
  MessageCircle,
  Minus,
  Play,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Star,
  XCircle,
} from 'lucide-react';
import coldChaosImg from '../assets/images/story_cold_chaos_1794728538174.jpg';
import clientMeetingImg from '../assets/images/story_client_meeting_1794728537907.jpg';

interface HomePageProps {
  isSignedIn: boolean;
  userEmail?: string | null;
  authError: string | null;
  onStartFree: () => void;
  onOpenWorkspace: () => void;
  onOpenRedditScraper?: () => void;
  onLaunchSearch?: (query: string, location: string) => void;
}

interface StageProspect {
  id: string;
  name: string;
  category: string;
  city: string;
  score: number;
  rating: string;
  reviews: number;
  pinX: number;
  pinY: number;
  coords: string;
  streetHint: string;
  primaryGap: string;
  websiteState: string;
  gmbState: string;
  gaps: string[];
  ownerName: string;
  ownerRole: string;
  email: string;
  linkedinHandle: string;
  sourceLabel: string;
  iceBreaker: string;
  pitchSubject: string;
  pitchBody: string;
}

const STAGE_PROSPECTS: StageProspect[] = [
  {
    id: 'apex-dental',
    name: 'Apex Family Dental Studio',
    category: 'Dental Clinic',
    city: 'Austin, TX',
    score: 94,
    rating: '4.7',
    reviews: 19,
    pinX: 33,
    pinY: 36,
    coords: '30.2718° N, 97.7429° W',
    streetHint: 'Congress Ave & W 7th St',
    primaryGap: 'No Website',
    websiteState: 'No website attached to Google profile',
    gmbState: 'Missing hours · Only 2 photos uploaded',
    gaps: ['No Website', 'Missing Hours', 'Only 2 Photos', 'No Instagram'],
    ownerName: 'Dr. Hannah Brooks',
    ownerRole: 'Founder & Lead Dentist',
    email: 'hannah.brooks@apexdentalstudio.com',
    linkedinHandle: 'linkedin.com/in/dr-hannah-brooks',
    sourceLabel: 'Google Maps + Web + LinkedIn',
    iceBreaker:
      'Strong 4.7 patient rating across 19 reviews, yet zero website link for patients ready to book online.',
    pitchSubject: 'Quick fix for Apex Family Dental on Google Maps',
    pitchBody:
      'Hi Hannah, saw Apex Family Dental holds a 4.7 rating across 19 reviews in Austin, but patients clicking your Maps listing still see no website link or opening hours. Put together a 3-point breakdown showing how capturing those clicks turns straight into booked appointments.',
  },
  {
    id: 'velvet-salon',
    name: 'Atelier Velvet Hair & Skin',
    category: 'Beauty Salon',
    city: 'Bandra, Mumbai',
    score: 89,
    rating: '4.5',
    reviews: 11,
    pinX: 66,
    pinY: 28,
    coords: '30.2756° N, 97.7341° W',
    streetHint: 'E 6th St & I-35 Frontage',
    primaryGap: 'Weak Mobile Site',
    websiteState: 'ateliervelvet.in (slow mobile load, no booking)',
    gmbState: 'Unclaimed Profile Risk · 1 storefront photo',
    gaps: ['Slow Mobile Page', 'Unclaimed Profile', '1 Photo', 'Below 15 Reviews'],
    ownerName: 'Riya Deshmukh',
    ownerRole: 'Co-Founder & Director',
    email: 'riya@ateliervelvet.in',
    linkedinHandle: 'linkedin.com/in/riyadeshmukh-atelier',
    sourceLabel: 'Google Maps + Website Crawl',
    iceBreaker:
      'High neighborhood rating in Bandra, held back by an unverified profile and missing mobile booking.',
    pitchSubject: '3 quick booking wins spotted for Atelier Velvet',
    pitchBody:
      'Hi Riya, Atelier Velvet is already rated 4.5 in Bandra, but your Google listing shows only 1 photo and your mobile page has no quick booking flow. Happy to share a 1-page teardown so weekend clients can book directly from Maps.',
  },
  {
    id: 'northline-hvac',
    name: 'Northline Climate & HVAC',
    category: 'HVAC Contractor',
    city: 'Dallas, TX',
    score: 84,
    rating: '4.3',
    reviews: 7,
    pinX: 43,
    pinY: 66,
    coords: '30.2584° N, 97.7492° W',
    streetHint: 'S Congress Ave & Barton Springs',
    primaryGap: 'Bing Only / No GMB Site',
    websiteState: 'Directory link only, no dedicated domain',
    gmbState: 'Only 7 reviews · Missing service hours',
    gaps: ['No Official Domain', 'Only 7 Reviews', 'Missing Hours', 'No LinkedIn'],
    ownerName: 'David Morales',
    ownerRole: 'Managing Owner',
    email: 'service@northlinehvac.com',
    linkedinHandle: 'linkedin.com/in/david-morales-hvac',
    sourceLabel: 'Bing Maps + Web Search + LinkedIn',
    iceBreaker:
      'Active service contractor missing an official website and trailing competitors on Google review count.',
    pitchSubject: 'Northline HVAC: capturing urgent Dallas repair calls',
    pitchBody:
      'Hi David, found Northline Climate & HVAC while auditing Dallas contractors. Newer competitors with half your experience rank higher on Maps simply because your listing has 7 reviews and no dedicated website yet. Want me to send the gap checklist?',
  },
  {
    id: 'oak-physio',
    name: 'Oakridge Spine & Rehab',
    category: 'Physiotherapy',
    city: 'Austin, TX',
    score: 79,
    rating: '4.8',
    reviews: 14,
    pinX: 74,
    pinY: 63,
    coords: '30.2602° N, 97.7318° W',
    streetHint: 'E Riverside Dr & S Lakeshore',
    primaryGap: 'Missing Socials',
    websiteState: 'oakridgephysio.com (no intake tracking)',
    gmbState: 'Hours listed · Needs photo refresh & IG/FB',
    gaps: ['No Instagram', 'No Facebook', 'Only 3 Photos', 'Missing LinkedIn'],
    ownerName: 'Dr. Arjun Patel',
    ownerRole: 'Clinic Director',
    email: 'arjun@oakridgephysio.com',
    linkedinHandle: 'linkedin.com/in/dr-arjun-patel-pt',
    sourceLabel: 'Google Maps + Subpage Crawl',
    iceBreaker:
      '4.8 patient trust score with zero active Instagram/Facebook presence or local authority content.',
    pitchSubject: 'Oakridge Spine: turning 4.8 patient reviews into referrals',
    pitchBody:
      'Hi Arjun, Oakridge Spine has a standout 4.8 rating in Austin, yet there is no active Instagram or Facebook link connected to convert local searchers. Put together a quick roadmap if you are open to reviewing it.',
  },
];

const PROBLEM_STORIES = [
  {
    id: 'lists',
    num: '01.',
    tabLabel: 'Dead Lead Lists',
    headline: 'Bought spreadsheets are full of closed shops & agency retainers.',
    description:
      'Cold CSV vendors sell the exact same recycled rows to 500 freelancers. You spend hours dialing disconnected numbers or pitching businesses that already rebuilt their site last month.',
    oldSteps: [
      { label: 'Row #14 · Bella Cafe', status: 'CLOSED 2024', bad: true },
      { label: 'Row #15 · Summit Dental', status: 'ALREADY HAS AGENCY', bad: true },
      { label: 'Row #16 · Apex Repairs', status: 'BOUNCED EMAIL', bad: true },
    ],
    costMetric: '11 hrs / week scrubbed',
    fixTitle: 'Live Map + Web Discovery Ranked by Need',
    fixBody:
      'Every LeadFind scan queries active local listings across Google Maps, Bing Maps, and web search in real time, surfacing businesses with actual missing websites and incomplete profiles today.',
    gainMetric: '100% live audited targets',
  },
  {
    id: 'tabs',
    num: '02.',
    tabLabel: '40-Tab Burnout',
    headline: 'Manually auditing websites & Google Profiles eats your morning.',
    description:
      'Clicking 40 listings one by one to check whether a business has a working mobile site, opening hours, photos, and enough reviews destroys your focus before you send a single message.',
    oldSteps: [
      { label: 'Tab 1-12: Google Maps check', status: '38 MIN LOST', bad: true },
      { label: 'Tab 13-28: Website speed & SSL', status: '46 MIN LOST', bad: true },
      { label: 'Tab 29-40: Review & photo tally', status: '34 MIN LOST', bad: true },
    ],
    costMetric: '2.5 hrs / morning wasted',
    fixTitle: 'Instant 0-100 Digital Gap Score Per Business',
    fixBody:
      'LeadFind audits website presence, Google Business Profile completeness, hours, photos, and review volume automatically, ranking the highest-opportunity prospects right at the top.',
    gainMetric: '45 seconds per city scan',
  },
  {
    id: 'inbox',
    num: '03.',
    tabLabel: '"info@" Black Hole',
    headline: 'Contact forms never reach the owner who approves budgets.',
    description:
      'Even after spotting a clinic or contractor missing a website, digging across footer links, Bing directories, and LinkedIn for the founder’s real name and direct email kills your outreach speed.',
    oldSteps: [
      { label: 'Website footer form', status: 'UNREAD INBOX', bad: true },
      { label: 'contact@generic-host.com', status: 'NO DECISION MAKER', bad: true },
      { label: 'Manual LinkedIn hunting', status: '20 MIN PER LEAD', bad: true },
    ],
    costMetric: '72% stuck at gatekeepers',
    fixTitle: 'Automatic Owner Email & LinkedIn Discovery',
    fixBody:
      'Paid plans trigger automatic website subpage crawling and LinkedIn decision-maker search patterns, delivering direct public emails, owner names, and social handles in 1 click.',
    gainMetric: 'Direct owner trail in 1 click',
  },
  {
    id: 'spam',
    num: '04.',
    tabLabel: 'Ignored Templates',
    headline: 'Copy-paste "we do SEO & websites" messages get deleted fast.',
    description:
      'Business owners delete dozens of generic agency pitches every week. If your opening sentence fails to call out the exact missing asset on their listing, you look identical to every bot.',
    oldSteps: [
      { label: '"Hi Sir, we make cheap websites..."', status: 'MARKED SPAM', bad: true },
      { label: 'Zero mention of Maps rating/gaps', status: 'NO TRUST SIGNAL', bad: true },
      { label: 'Manual deck personalization', status: 'TOO SLOW TO SCALE', bad: true },
    ],
    costMetric: 'Under 3% cold reply rate',
    fixTitle: 'AI Audit Summary + Real-Time Pitch Preview',
    fixBody:
      'Inspect the prospect’s storefront photo, AI gap brief, and live WhatsApp or Email pitch side-by-side, with their rating, city, and missing gaps woven directly into the first sentence.',
    gainMetric: 'Proof-led pitch in 10 seconds',
  },
];

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const SCAN_STEPS = [
  'Querying Google Maps Places...',
  'Merging Bing Maps & Web Listings...',
  'Auditing Website, Reviews & Emails...',
  '4 High-Opportunity Leads Ranked',
];

const ENGINE_DETAILS: Record<
  'google' | 'bing' | 'web',
  { title: string; signal: string; badge: string }
> = {
  google: {
    title: 'Google Maps Places Engine',
    signal:
      'Extracts official website URL, phone, hours, photo count, star rating & GMB optimization score.',
    badge: 'Primary Local Signal',
  },
  bing: {
    title: 'Bing Maps Cross-Check',
    signal:
      'Finds service-area trades & new shops listed on Bing Maps without a claimed Google Business Profile.',
    badge: 'Non-GMB Opportunities',
  },
  web: {
    title: 'Public Web & LinkedIn Crawler',
    signal:
      'Scans public contact/about pages and LinkedIn patterns to reveal owner names & direct emails.',
    badge: 'Owner Email Discovery',
  },
};

export const HomePage: React.FC<HomePageProps> = ({
  isSignedIn,
  userEmail,
  authError,
  onStartFree,
  onOpenWorkspace,
  onOpenRedditScraper,
  onLaunchSearch,
}) => {
  const [heroNiche, setHeroNiche] = useState('dental clinic');
  const [heroCity, setHeroCity] = useState('Austin, TX');

  const [activeProspectId, setActiveProspectId] = useState<string>('apex-dental');
  const [drawerTab, setDrawerTab] = useState<'audit' | 'contacts' | 'pitch'>('audit');
  const [pitchChannel, setPitchChannel] = useState<'email' | 'whatsapp'>('email');
  const [copiedPitch, setCopiedPitch] = useState(false);
  const [activeProblemId, setActiveProblemId] = useState<string>('lists');
  const [selectedEngine, setSelectedEngine] = useState<'google' | 'bing' | 'web'>('google');
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [scanSimStep, setScanSimStep] = useState<number | null>(null);

  const [problemImgFailed, setProblemImgFailed] = useState(false);
  const [outcomeImgFailed, setOutcomeImgFailed] = useState(false);

  // Cursor-reactive hero ambient spotlight (GPU transform/gradient, no React re-renders)
  const pointerX = useMotionValue(50);
  const pointerY = useMotionValue(22);
  const smoothX = useSpring(pointerX, { stiffness: 120, damping: 24 });
  const smoothY = useSpring(pointerY, { stiffness: 120, damping: 24 });
  const heroSpotlightBg = useMotionTemplate`radial-gradient(640px circle at ${smoothX}% ${smoothY}%, rgba(56, 189, 248, 0.14), rgba(37, 99, 235, 0.08) 40%, transparent 72%)`;

  const handleHeroMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointerX.set(((e.clientX - rect.left) / rect.width) * 100);
    pointerY.set(((e.clientY - rect.top) / rect.height) * 100);
  };

  useEffect(() => {
    if (scanSimStep === null) return;
    if (scanSimStep >= SCAN_STEPS.length - 1) {
      const doneTimer = window.setTimeout(() => {
        setScanSimStep(null);
      }, 1800);
      return () => window.clearTimeout(doneTimer);
    }
    const timer = window.setTimeout(() => {
      const nextStep = scanSimStep + 1;
      setScanSimStep(nextStep);
      const nextProspect = STAGE_PROSPECTS[nextStep % STAGE_PROSPECTS.length];
      if (nextProspect) setActiveProspectId(nextProspect.id);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [scanSimStep]);

  const activeProspect =
    STAGE_PROSPECTS.find((p) => p.id === activeProspectId) ?? STAGE_PROSPECTS[0];
  const activeProblem =
    PROBLEM_STORIES.find((p) => p.id === activeProblemId) ?? PROBLEM_STORIES[0];

  const handleHeroSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onLaunchSearch) {
      onLaunchSearch(heroNiche.trim() || 'dental clinic', heroCity.trim() || 'Austin, TX');
    } else if (isSignedIn) {
      onOpenWorkspace();
    } else {
      onStartFree();
    }
  };

  const handlePresetLaunch = (niche: string, city: string) => {
    setHeroNiche(niche);
    setHeroCity(city);
    if (onLaunchSearch) {
      onLaunchSearch(niche, city);
    }
  };

  const handleCopyStagePitch = () => {
    const text =
      pitchChannel === 'whatsapp'
        ? activeProspect.pitchBody
        : `Subject: ${activeProspect.pitchSubject}\n\n${activeProspect.pitchBody}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedPitch(true);
    window.setTimeout(() => setCopiedPitch(false), 1800);
  };

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-[#040711] text-slate-900 flex flex-col overflow-x-hidden selection:bg-blue-600 selection:text-white">
      {/* Strict 3-Zone Top Navigation Bar */}
      <motion.header
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
        className="sticky top-0 z-40 bg-[#040711]/90 backdrop-blur-md border-b border-white/10 text-white"
      >
        <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-baseline gap-1.5 tracking-tight text-white whitespace-nowrap shrink-0"
          >
            <span className="text-lg font-bold">LeadFind</span>
            <span className="text-[11px] font-medium text-slate-400">by Vine B Digital</span>
          </a>

          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-300"
          >
            <a
              href="#problem"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Problem
            </a>
            <a
              href="#engine"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Discovery Engine
            </a>
            <a
              href="#free-access"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Free Access
            </a>
            <a
              href="#pricing"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={isSignedIn ? onOpenWorkspace : onStartFree}
              className="px-4 py-2 text-xs sm:text-sm font-semibold bg-white text-slate-950 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSignedIn ? 'Open Workspace' : 'Start Free'}
            </button>
          </div>
        </div>
      </motion.header>

      <main id="top" className="flex-1">
        {/* HERO: Centered Editorial Hook + Command Bar + Widescreen Interactive 3-Pane Product Stage */}
        <section
          onMouseMove={handleHeroMouseMove}
          className="relative bg-[#040711] text-white overflow-hidden pb-16 lg:pb-24 border-b border-white/10"
        >
          {/* Atmospheric radial glow pools + cursor spotlight + crisp hairline perspective grid */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,rgba(37,99,235,0.28),transparent),radial-gradient(ellipse_50%_40%_at_80%_30%,rgba(16,185,129,0.12),transparent)]"
          />
          <motion.div
            aria-hidden="true"
            className="pointer-events-none hidden lg:block absolute inset-0"
            style={{ background: heroSpotlightBg }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage:
                'linear-gradient(to right, #cbd5e1 1px, transparent 1px), linear-gradient(to bottom, #cbd5e1 1px, transparent 1px)',
              backgroundSize: '56px 56px',
            }}
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 pt-12 lg:pt-16">
            {/* Centered Hero Statement with Staggered Intro Animation */}
            <div className="max-w-4xl mx-auto text-center space-y-5">
              <motion.div
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.05, ease: EASE_OUT_EXPO }}
                className="text-xs sm:text-sm font-medium text-blue-300 tracking-wide"
              >
                Free Multi-Engine Local Search · Agency Gap Audits &amp; Outreach Pro
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.55, delay: 0.12, ease: EASE_OUT_EXPO }}
                className="text-[clamp(2.35rem,5vw,4.35rem)] font-bold tracking-[-0.03em] text-white leading-[1.04] text-balance"
              >
                Find local businesses losing customers online,{' '}
                <span className="bg-gradient-to-r from-blue-300 via-sky-200 to-emerald-300 bg-clip-text text-transparent">
                  before anyone else pitches them.
                </span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.2, ease: EASE_OUT_EXPO }}
                className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl mx-auto"
              >
                Search Google Maps, Bing Maps, and web directories free in
                seconds. Upgrade anytime to unlock gap scoring, owner emails, AI
                briefs, unlimited pitch copies, and CSV exports.
              </motion.p>

              {/* Floating Command-Style Hero Search Bar */}
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.55, delay: 0.28, ease: EASE_OUT_EXPO }}
                className="pt-3 max-w-3xl mx-auto"
              >
                <form
                  onSubmit={handleHeroSearchSubmit}
                  className="bg-slate-900/90 backdrop-blur-md border border-white/15 rounded-2xl p-3.5 sm:p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-2 shadow-[0_20px_60px_-15px_rgba(37,99,235,0.45)]"
                >
                  <div className="flex-1 flex items-center gap-3 sm:gap-2.5 px-4 sm:px-3.5 h-12 sm:h-11 bg-slate-950/90 sm:bg-slate-950/80 rounded-xl border border-white/10 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
                    <Search className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={heroNiche}
                      onChange={(e) => setHeroNiche(e.target.value)}
                      aria-label="Target business category"
                      placeholder="Niche (e.g. dental clinic, salon, roofer)"
                      className="w-full bg-transparent text-base sm:text-sm text-white placeholder:text-slate-400 sm:placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex-1 flex items-center gap-3 sm:gap-2.5 px-4 sm:px-3.5 h-12 sm:h-11 bg-slate-950/90 sm:bg-slate-950/80 rounded-xl border border-white/10 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      value={heroCity}
                      onChange={(e) => setHeroCity(e.target.value)}
                      aria-label="Target city or area"
                      placeholder="City (e.g. Austin, TX or Mumbai)"
                      className="w-full bg-transparent text-base sm:text-sm text-white placeholder:text-slate-400 sm:placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                  <motion.button
                    type="submit"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="h-12 sm:h-11 px-6 text-base sm:text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer shadow-lg shadow-blue-600/30 mt-0.5 sm:mt-0"
                  >
                    <span>{isSignedIn ? 'Run Free Scan' : 'Scan City Free'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </form>

                <div className="mt-4 sm:mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:gap-y-1.5 text-xs text-slate-400 px-2">
                  <span>Try live examples:</span>
                  <button
                    type="button"
                    onClick={() => handlePresetLaunch('dental clinic', 'Austin, TX')}
                    className="text-slate-200 hover:text-white underline underline-offset-4 cursor-pointer"
                  >
                    Dental Clinics · Austin
                  </button>
                  <span aria-hidden="true">/</span>
                  <button
                    type="button"
                    onClick={() => handlePresetLaunch('beauty salon', 'Mumbai')}
                    className="text-slate-200 hover:text-white underline underline-offset-4 cursor-pointer"
                  >
                    Salons · Mumbai
                  </button>
                  <span aria-hidden="true">/</span>
                  <button
                    type="button"
                    onClick={() => handlePresetLaunch('hvac contractor', 'Dallas, TX')}
                    className="text-slate-200 hover:text-white underline underline-offset-4 cursor-pointer"
                  >
                    HVAC · Dallas
                  </button>
                  {onOpenRedditScraper && (
                    <>
                      <span aria-hidden="true">/</span>
                      <button
                        type="button"
                        onClick={onOpenRedditScraper}
                        className="text-orange-300 hover:text-orange-200 font-semibold underline underline-offset-4 cursor-pointer"
                      >
                        Reddit &amp; Social Buyer Leads
                      </button>
                    </>
                  )}
                  {isSignedIn && userEmail && (
                    <>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={onOpenWorkspace}
                        className="text-emerald-300 hover:text-emerald-200 underline underline-offset-4 cursor-pointer"
                      >
                        Resume workspace ({userEmail})
                      </button>
                    </>
                  )}
                </div>

                {authError && (
                  <div className="mt-3 px-4 py-2 bg-red-950/70 border border-red-700 rounded-lg text-xs text-red-200">
                    {authError}
                  </div>
                )}
              </motion.div>
            </div>

            {/* WIDESCREEN INTERACTIVE 3-PANE PRODUCT STAGE */}
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.65, delay: 0.36, ease: EASE_OUT_EXPO }}
              className="mt-10 lg:mt-14 rounded-2xl border border-white/15 bg-[#090F1D]/95 shadow-[0_40px_120px_-20px_rgba(37,99,235,0.38)] overflow-hidden"
            >
              {/* Top Window Bar with Interactive Scan Simulator Trigger */}
              <div className="px-4 sm:px-5 py-3 bg-[#060A14] border-b border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs text-slate-400 min-w-0">
                  <span className="font-semibold text-white shrink-0">LeadFind Live Radar</span>
                  <span aria-hidden="true" className="hidden sm:inline">·</span>
                  <AnimatePresence mode="wait">
                    <motion.span
                      key={scanSimStep !== null ? `sim-${scanSimStep}` : 'idle'}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className={`font-mono truncate ${
                        scanSimStep !== null ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    >
                      {scanSimStep !== null
                        ? SCAN_STEPS[scanSimStep]
                        : 'Click any map pin or lead row below to inspect gaps & owner email'}
                    </motion.span>
                  </AnimatePresence>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setScanSimStep(0);
                      setActiveProspectId(STAGE_PROSPECTS[0].id);
                    }}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 border border-white/15 text-slate-200 rounded-md inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Play className="w-3 h-3 text-emerald-400 fill-emerald-400" />
                    <span>{scanSimStep !== null ? 'Scanning...' : 'Simulate Scan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={isSignedIn ? onOpenWorkspace : onStartFree}
                    className="text-xs font-semibold text-blue-300 hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>Open Full Interactive Map</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* 3-Column Interactive Console: Radar Map | Audited Table | Live Pitch Drawer */}
              <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/10">
                {/* Pane 1 (4 cols): Realistic Dark Cartographic City Map Preview */}
                <div className="lg:col-span-4 p-4 sm:p-5 bg-[#070C18] flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-semibold text-slate-200 inline-flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                      Local Gap Map Preview
                    </span>
                    <span className="font-mono text-[11px] text-emerald-400 tabular-nums shrink-0">
                      Austin Metro · {STAGE_PROSPECTS.length} Pins
                    </span>
                  </div>

                  {/* Interactive Realistic Vector Street Map */}
                  <div className="relative h-64 sm:h-72 rounded-xl border border-white/15 bg-[#09111f] overflow-hidden select-none shadow-inner">
                    {/* Zoomable Cartographic Canvas */}
                    <div
                      className="w-full h-full relative transition-transform duration-300 ease-out origin-center"
                      style={{ transform: `scale(${previewZoom})` }}
                    >
                      <svg
                        viewBox="0 0 420 280"
                        className="w-full h-full"
                        preserveAspectRatio="xMidYMid slice"
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id="riverGrad" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#091d36" />
                            <stop offset="50%" stopColor="#0e2c52" />
                            <stop offset="100%" stopColor="#091d36" />
                          </linearGradient>
                        </defs>

                        {/* Base Landmass */}
                        <rect width="420" height="280" fill="#09111e" />

                        {/* Urban Parks & Greenbelts */}
                        <path
                          d="M12 182 Q55 162 96 172 L108 214 Q60 226 14 218 Z"
                          fill="#0b241d"
                          stroke="#12382c"
                          strokeWidth="0.8"
                        />
                        <path
                          d="M274 20 L338 14 L344 54 L278 58 Z"
                          fill="#0b241d"
                          stroke="#12382c"
                          strokeWidth="0.8"
                        />
                        <path
                          d="M250 165 Q295 152 342 162 L352 182 Q296 176 248 186 Z"
                          fill="#0b241d"
                        />

                        {/* Downtown & Midtown Architectural Building Footprints */}
                        <g fill="#101b30" stroke="#162540" strokeWidth="0.5">
                          <rect x="116" y="40" width="22" height="16" rx="1.5" />
                          <rect x="144" y="42" width="18" height="14" rx="1.5" />
                          <rect x="172" y="38" width="26" height="18" rx="1.5" />
                          <rect x="118" y="64" width="20" height="22" rx="1.5" />
                          <rect x="144" y="66" width="22" height="18" rx="1.5" />
                          <rect x="174" y="64" width="20" height="20" rx="1.5" />
                          <rect x="118" y="94" width="26" height="16" rx="1.5" />
                          <rect x="150" y="92" width="18" height="18" rx="1.5" />
                          <rect x="174" y="94" width="24" height="14" rx="1.5" />
                          <rect x="212" y="68" width="22" height="18" rx="1.5" />
                          <rect x="240" y="70" width="20" height="15" rx="1.5" />
                          <rect x="212" y="94" width="24" height="16" rx="1.5" />
                          <rect x="304" y="88" width="20" height="14" rx="1.5" />
                          <rect x="330" y="90" width="24" height="16" rx="1.5" />
                          <rect x="156" y="186" width="20" height="15" rx="1.5" />
                          <rect x="184" y="190" width="22" height="16" rx="1.5" />
                        </g>

                        {/* Secondary Neighborhood Street Grid */}
                        <g stroke="#18243a" strokeWidth="1.2" fill="none">
                          <path d="M0 32 H420 M0 60 H420 M0 86 H420 M0 112 H420 M0 198 H420 M0 232 H420 M0 258 H420" />
                          <path d="M36 0 V280 M72 0 V280 M108 0 V280 M140 0 V280 M204 0 V280 M264 0 V280 M316 0 V280 M368 0 V280" />
                        </g>

                        {/* Colorado River / Lady Bird Lake Waterway */}
                        <path
                          d="M-10 156 Q80 174 164 146 T310 144 T432 162"
                          stroke="#163c69"
                          strokeWidth="25"
                          strokeLinecap="round"
                          fill="none"
                        />
                        <path
                          d="M-10 156 Q80 174 164 146 T310 144 T432 162"
                          stroke="url(#riverGrad)"
                          strokeWidth="21"
                          strokeLinecap="round"
                          fill="none"
                        />

                        {/* Arterial Avenues & Bridges Over River */}
                        <g stroke="#293a59" strokeWidth="3.2" fill="none">
                          <path d="M0 124 Q140 120 420 128" />
                          <path d="M170 0 L174 280" />
                          <path d="M96 0 Q106 140 86 280" />
                          <path d="M0 214 L420 202" />
                        </g>

                        {/* Interstate I-35 Highway Casing + Inner Warm Amber Expressway */}
                        <path
                          d="M276 -10 Q284 125 256 290"
                          stroke="#451a03"
                          strokeWidth="6.5"
                          fill="none"
                        />
                        <path
                          d="M276 -10 Q284 125 256 290"
                          stroke="#b45309"
                          strokeOpacity="0.8"
                          strokeWidth="2.4"
                          fill="none"
                        />

                        {/* Loop 1 Westside Expressway */}
                        <path
                          d="M52 -10 Q42 130 62 290"
                          stroke="#1e3a8a"
                          strokeOpacity="0.7"
                          strokeWidth="4.5"
                          fill="none"
                        />
                        <path
                          d="M52 -10 Q42 130 62 290"
                          stroke="#3b82f6"
                          strokeOpacity="0.6"
                          strokeWidth="1.5"
                          fill="none"
                        />

                        {/* Active Scan Perimeter Ring + Animated Sonar Wave */}
                        <motion.circle
                          cx="205"
                          cy="132"
                          r="92"
                          stroke="#3b82f6"
                          strokeOpacity="0.28"
                          strokeDasharray="4 4"
                          fill="rgba(37, 99, 235, 0.04)"
                          animate={
                            scanSimStep !== null
                              ? { r: [35, 110], strokeOpacity: [0.65, 0.08] }
                              : { r: 92, strokeOpacity: 0.28 }
                          }
                          transition={
                            scanSimStep !== null
                              ? { duration: 1.4, repeat: Infinity, ease: 'easeOut' }
                              : { duration: 0.3 }
                          }
                        />

                        {/* Cartographic District & Road Typography */}
                        <g fontFamily="ui-sans-serif, system-ui, sans-serif" fontWeight="600" letterSpacing="1.6">
                          <text x="122" y="54" fill="#64748b" fontSize="8">DOWNTOWN</text>
                          <text x="292" y="102" fill="#475569" fontSize="7.5">EAST AUSTIN</text>
                          <text x="118" y="210" fill="#475569" fontSize="7.5">SOUTH CONGRESS</text>
                          <text x="20" y="198" fill="#2d6a57" fontSize="7">ZILKER PARK</text>
                        </g>
                        <g fontFamily="ui-monospace, monospace" fontSize="7" fill="#64748b">
                          <text x="184" y="150" fill="#60a5fa" opacity="0.85">Colorado River</text>
                          <text x="180" y="119">W Cesar Chavez St</text>
                        </g>

                        {/* Highway I-35 Route Shield */}
                        <g transform="translate(268, 42)">
                          <rect width="18" height="14" rx="3" fill="#1e293b" stroke="#f59e0b" strokeWidth="1" />
                          <text x="9" y="10" textAnchor="middle" fill="#fde68a" fontSize="8" fontWeight="700">35</text>
                        </g>

                        {/* Ambient Non-Target Local Context POI Dots */}
                        <g fill="#334155" stroke="#0f172a" strokeWidth="1">
                          <circle cx="90" cy="48" r="3" />
                          <circle cx="212" cy="44" r="3" />
                          <circle cx="344" cy="118" r="3" />
                          <circle cx="122" cy="186" r="3" />
                          <circle cx="218" cy="236" r="3" />
                          <circle cx="352" cy="212" r="3" />
                        </g>
                      </svg>

                      {/* Realistic Teardrop Map Pins with Score Color Tiers */}
                      {STAGE_PROSPECTS.map((p, idx) => {
                        const isActive = p.id === activeProspect.id;
                        const isHot = p.score > 80;
                        return (
                          <motion.button
                            key={p.id}
                            type="button"
                            initial={{ opacity: 0, y: -10, scale: 0.75 }}
                            animate={{ opacity: 1, y: 0, scale: isActive ? 1.12 : 1 }}
                            transition={{
                              duration: 0.35,
                              delay: 0.45 + idx * 0.08,
                              type: 'spring',
                              stiffness: 320,
                              damping: 22,
                            }}
                            whileHover={{ scale: isActive ? 1.16 : 1.08 }}
                            onClick={() => {
                              setScanSimStep(null);
                              setActiveProspectId(p.id);
                            }}
                            aria-label={`Select ${p.name}, Gap Score ${p.score}`}
                            style={{ left: `${p.pinX}%`, top: `${p.pinY}%` }}
                            className={`-translate-x-1/2 -translate-y-full absolute group cursor-pointer ${
                              isActive ? 'z-30' : 'z-20'
                            }`}
                          >
                            {/* Ground Coordinate Halo on Selected Pin */}
                            {isActive && (
                              <motion.span
                                layoutId="active-pin-halo"
                                aria-hidden="true"
                                className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-5 h-2 rounded-full blur-[2px] ${
                                  isHot ? 'bg-red-500/80' : 'bg-amber-400/80'
                                }`}
                              />
                            )}
                            {/* Teardrop Pill Marker */}
                            <div
                              className={`relative px-2 py-0.5 rounded-md font-mono text-[11px] font-bold tabular-nums shadow-lg border flex items-center gap-1 ${
                                isHot
                                  ? isActive
                                    ? 'bg-red-600 text-white border-white shadow-[0_6px_18px_rgba(220,38,38,0.65)]'
                                    : 'bg-red-600/90 text-white border-red-300/70'
                                  : isActive
                                    ? 'bg-amber-500 text-slate-950 border-white shadow-[0_6px_18px_rgba(245,158,11,0.65)]'
                                    : 'bg-amber-500/90 text-slate-950 border-amber-200/80'
                              }`}
                            >
                              <span>{p.score}</span>
                            </div>
                            {/* Pin Anchor Stem Triangle */}
                            <div
                              aria-hidden="true"
                              className={`w-2 h-2 rotate-45 mx-auto -mt-1 border-r border-b ${
                                isHot
                                  ? isActive
                                    ? 'bg-red-600 border-white'
                                    : 'bg-red-600/90 border-red-300/70'
                                  : isActive
                                    ? 'bg-amber-500 border-white'
                                    : 'bg-amber-500/90 border-amber-200/80'
                              }`}
                            />
                          </motion.button>
                        );
                      })}
                    </div>

                    {/* Top-Left Floating Live Coordinate Callout */}
                    <div className="absolute top-2.5 left-2.5 right-12 pointer-events-none">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={activeProspect.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.2 }}
                          className="inline-flex flex-col bg-slate-950/90 backdrop-blur-md border border-white/15 rounded-lg px-2.5 py-1.5 shadow-xl max-w-full"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white truncate">
                            <span className="truncate">{activeProspect.name}</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-400 font-mono shrink-0">
                              <Star className="w-2.5 h-2.5 fill-amber-400" />
                              {activeProspect.rating}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {activeProspect.streetHint} · {activeProspect.primaryGap}
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>

                    {/* Top-Right Interactive Map Zoom HUD */}
                    <div className="absolute top-2.5 right-2.5 flex flex-col bg-slate-950/90 backdrop-blur-md border border-white/15 rounded-lg overflow-hidden shadow-lg z-30">
                      <button
                        type="button"
                        onClick={() => setPreviewZoom((z) => Math.min(1.3, Number((z + 0.15).toFixed(2))))}
                        aria-label="Zoom in map preview"
                        className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-b border-white/10"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewZoom((z) => Math.max(1, Number((z - 0.15).toFixed(2))))}
                        aria-label="Zoom out map preview"
                        className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-b border-white/10"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewZoom(1)}
                        aria-label="Reset map view"
                        className="p-1.5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <LocateFixed className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Bottom Cartographic Scale Bar + Compact Pin Key */}
                    <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none text-[10px] font-mono">
                      <div className="bg-slate-950/85 border border-white/10 rounded px-2 py-1 text-slate-300 flex items-center gap-1.5">
                        <span className="inline-block w-8 h-1 border-x border-b border-slate-400" />
                        <span>{previewZoom > 1.1 ? '1 km' : '2 km'}</span>
                      </div>
                      <div className="bg-slate-950/85 border border-white/10 rounded px-2 py-1 text-slate-300 flex items-center gap-2.5">
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-sm bg-red-600 inline-block" />
                          <span>81+ Hot</span>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="w-2 h-2 rounded-sm bg-amber-500 inline-block" />
                          <span>50-80 Warm</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-400 flex items-center justify-between">
                    <span className="font-mono text-[11px] truncate">
                      {activeProspect.coords}
                    </span>
                    <span className="font-mono text-slate-300 tabular-nums shrink-0 ml-2">
                      10 km radius
                    </span>
                  </div>
                </div>

                {/* Pane 2 (4 cols): Audited Business Queue */}
                <div className="lg:col-span-4 p-4 sm:p-5 bg-[#090F1D] flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200">
                      Prioritized Opportunity Queue
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      Sorted by Gap Score
                    </span>
                  </div>

                  <div className="divide-y divide-white/10 border border-white/10 rounded-xl overflow-hidden bg-slate-950/50">
                    {STAGE_PROSPECTS.map((p) => {
                      const isActive = p.id === activeProspect.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setScanSimStep(null);
                            setActiveProspectId(p.id);
                          }}
                          className={`relative w-full text-left p-3.5 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                            isActive ? 'text-white' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          {isActive && (
                            <motion.div
                              layoutId="stage-queue-active"
                              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                              className="absolute inset-0 bg-blue-600/15 pointer-events-none"
                            />
                          )}
                          <div className="relative min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs sm:text-sm font-semibold text-white truncate">
                                {p.name}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                              {p.primaryGap} · <span className="font-mono text-emerald-300">{p.email}</span>
                            </div>
                          </div>

                          <div className="relative text-right shrink-0">
                            <span
                              className={`font-mono text-sm font-bold tabular-nums ${
                                isActive ? 'text-blue-300' : 'text-emerald-400'
                              }`}
                            >
                              {p.score}
                            </span>
                            <div className="text-[10px] text-slate-500">score</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="text-[11px] text-slate-400">
                    Emails, owner names &amp; LinkedIn links populate automatically.
                  </div>
                </div>

                {/* Pane 3 (4 cols): Live Prospect Audit & Pitch Preview Drawer */}
                <div className="lg:col-span-4 p-4 sm:p-5 bg-[#0B1222] flex flex-col justify-between space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] text-blue-300 font-medium">
                        {activeProspect.category} · {activeProspect.city}
                      </div>
                      <div className="text-sm sm:text-base font-bold text-white truncate mt-0.5">
                        {activeProspect.name}
                      </div>
                    </div>
                    <div className="font-mono text-base font-bold text-emerald-400 tabular-nums shrink-0">
                      {activeProspect.score}/100
                    </div>
                  </div>

                  {/* Interactive Drawer Tabs with Spring Indicator */}
                  <div className="flex items-center gap-1 p-1 bg-slate-950/90 border border-white/10 rounded-lg">
                    {(
                      [
                        { id: 'audit', label: 'Gap Audit' },
                        { id: 'contacts', label: 'Owner & Email' },
                        { id: 'pitch', label: 'Pitch Preview' },
                      ] as const
                    ).map((t) => {
                      const active = drawerTab === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setDrawerTab(t.id)}
                          className={`relative flex-1 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            active ? 'text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="stage-drawer-tab"
                              transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                              className="absolute inset-0 bg-slate-800 rounded-md"
                            />
                          )}
                          <span className="relative z-10">{t.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <AnimatePresence mode="wait">
                    <motion.div
                      key={`${activeProspect.id}-${drawerTab}-${pitchChannel}`}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.18 }}
                      className="flex-1 flex flex-col"
                    >
                      {drawerTab === 'audit' && (
                        <div className="space-y-2.5 text-xs bg-slate-950/60 border border-white/10 rounded-xl p-3.5 flex-1">
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <span className="text-slate-400">Website</span>
                            <span className="text-rose-300 font-medium text-right">
                              {activeProspect.websiteState}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <span className="text-slate-400">Google Profile</span>
                            <span className="text-amber-300 text-right">
                              {activeProspect.gmbState}
                            </span>
                          </div>
                          <div className="pt-1">
                            <div className="text-slate-400 mb-1">Detected Pitch Angles</div>
                            <div className="text-slate-200 leading-relaxed">
                              {activeProspect.gaps.join('  ·  ')}
                            </div>
                          </div>
                        </div>
                      )}

                      {drawerTab === 'contacts' && (
                        <div className="space-y-2.5 text-xs bg-slate-950/60 border border-white/10 rounded-xl p-3.5 flex-1">
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <span className="text-slate-400">Decision Maker</span>
                            <span className="text-white font-semibold">
                              {activeProspect.ownerName}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <span className="text-slate-400">Role</span>
                            <span className="text-slate-200">{activeProspect.ownerRole}</span>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <span className="text-slate-400">Email</span>
                            <span className="font-mono text-emerald-300 truncate">
                              {activeProspect.email}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">LinkedIn</span>
                            <span className="font-mono text-blue-300 inline-flex items-center gap-1 truncate">
                              {activeProspect.linkedinHandle}
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </span>
                          </div>
                        </div>
                      )}

                      {drawerTab === 'pitch' && (
                        <div className="space-y-2 text-xs bg-slate-950/60 border border-white/10 rounded-xl p-3.5 flex-1">
                          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setPitchChannel('email')}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                  pitchChannel === 'email'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                Email
                              </button>
                              <button
                                type="button"
                                onClick={() => setPitchChannel('whatsapp')}
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                                  pitchChannel === 'whatsapp'
                                    ? 'bg-emerald-600 text-white'
                                    : 'text-slate-400 hover:text-white'
                                }`}
                              >
                                WhatsApp
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={handleCopyStagePitch}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-300 hover:text-white cursor-pointer"
                            >
                              {copiedPitch ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-300">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                          {pitchChannel === 'email' && (
                            <div className="text-slate-400 truncate">
                              Subject:{' '}
                              <span className="text-white font-medium">
                                {activeProspect.pitchSubject}
                              </span>
                            </div>
                          )}
                          <p className="text-slate-200 leading-relaxed">
                            {activeProspect.pitchBody}
                          </p>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>

                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.99 }}
                    onClick={() =>
                      handlePresetLaunch(
                        activeProspect.category.toLowerCase(),
                        activeProspect.city
                      )
                    }
                    className="w-full py-2.5 px-4 text-xs font-semibold bg-white text-slate-950 rounded-lg hover:bg-slate-100 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Scan {activeProspect.city} Free Now</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </motion.button>
                </div>
              </div>
            </motion.div>
          </div>
        </section>

        {/* CHAPTER 1: THE PROBLEM STORY - Interactive Before vs. After Stage */}
        <section id="problem" className="py-16 lg:py-24 bg-white text-slate-900 border-b border-slate-200">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10"
          >
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-3">
                <div className="text-xs font-semibold text-blue-700">
                  The Prospecting Problem
                </div>
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                  Why agency prospecting feels broken, and how one scan fixes it.
                </h2>
              </div>

              {/* Interactive Stage Selector Tabs */}
              <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-xl w-full lg:w-auto">
                {PROBLEM_STORIES.map((prob) => {
                  const active = activeProblemId === prob.id;
                  return (
                    <button
                      key={prob.id}
                      type="button"
                      onClick={() => setActiveProblemId(prob.id)}
                      className={`relative px-2.5 sm:px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer truncate ${
                        active
                          ? 'text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="problem-tab-pill"
                          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          className="absolute inset-0 bg-slate-900 rounded-lg shadow-sm"
                        />
                      )}
                      <span className="relative z-10">
                        {prob.num} {prob.tabLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tactile Split Contrast: Old Pain vs LeadFind Fix */}
            <AnimatePresence mode="wait">
              <motion.div
                key={activeProblem.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: EASE_OUT_EXPO }}
                className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch"
              >
              {/* Left 6 Cols: The Manual Chaos */}
              <div className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-rose-700 inline-flex items-center gap-1.5">
                      <XCircle className="w-4 h-4 shrink-0" />
                      The Old Agency Grind
                    </span>
                    <span className="font-mono text-slate-500 tabular-nums">
                      {activeProblem.costMetric}
                    </span>
                  </div>

                  <h3 className="text-xl sm:text-2xl font-bold text-slate-900 text-balance">
                    {activeProblem.headline}
                  </h3>

                  <p className="text-sm text-slate-600 leading-relaxed">
                    {activeProblem.description}
                  </p>
                </div>

                {/* Tactile Failing Log Visual + Documentary Photo */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch pt-2">
                  <div className="sm:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {activeProblem.oldSteps.map((step) => (
                      <div
                        key={step.label}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-slate-700 truncate">{step.label}</span>
                        <span className="font-mono text-[11px] font-semibold text-rose-600 shrink-0">
                          {step.status}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="sm:col-span-5 rounded-xl overflow-hidden border border-slate-200 bg-slate-200 min-h-[112px]">
                    {!problemImgFailed ? (
                      <img
                        src={coldChaosImg}
                        alt="Manual printed business lists and outreach notes"
                        referrerPolicy="no-referrer"
                        onError={() => setProblemImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center p-4 text-xs text-slate-500 text-center">
                        Manual directory sheets
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right 6 Cols: The LeadFind Resolution */}
              <div className="lg:col-span-6 bg-[#070C18] text-white border border-slate-800 rounded-2xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-400 inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      With LeadFind Pro
                    </span>
                    <span className="font-mono text-emerald-300 tabular-nums">
                      {activeProblem.gainMetric}
                    </span>
                  </div>

                  <h3 className="text-xl sm:text-2xl font-bold text-white text-balance">
                    {activeProblem.fixTitle}
                  </h3>

                  <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                    {activeProblem.fixBody}
                  </p>
                </div>

                {/* Concrete Output Card Preview */}
                <div className="bg-slate-900/90 border border-white/10 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs border-b border-white/10 pb-2.5">
                    <span className="text-slate-400">Live Prospect Extracted</span>
                    <span className="font-mono text-emerald-400 font-bold tabular-nums">
                      Score 94 / 100
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-400">Owner &amp; Direct Email</div>
                      <div className="text-white font-medium mt-0.5 truncate">
                        Dr. Hannah Brooks · hannah@...
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Verified Pitch Hook</div>
                      <div className="text-blue-300 font-medium mt-0.5 truncate">
                        No Website · Missing Hours
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                  <button
                    type="button"
                    onClick={isSignedIn ? onOpenWorkspace : onStartFree}
                    className="px-5 py-2.5 text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <span>
                      {isSignedIn ? 'Open Live Discovery' : 'Try This Free Now'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <span className="text-xs text-slate-400">
                    Included free · No card needed
                  </span>
                </div>
              </div>
            </motion.div>
            </AnimatePresence>
          </motion.div>
        </section>

        {/* CHAPTER 2: MULTI-ENGINE DISCOVERY & RICH PRODUCT BENTO */}
        <section id="engine" className="py-16 lg:py-24 bg-[#F8FAFC] text-slate-900 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
              className="max-w-2xl space-y-3"
            >
              <div className="text-xs font-semibold text-blue-700">
                Inside the Engine
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                Four engines working together inside one scan.
              </h2>
              <p className="text-base text-slate-600 leading-relaxed">
                Search any niche and city free. Upgrade to unlock automated
                digital audits, owner email extraction, and pitch preparation.
              </p>
            </motion.div>

            {/* Bento Grid with Interactive Embedded Mini UI Previews */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Bento 1 (7 Cols): Interactive Multi-Engine Merge */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
                className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-mono text-blue-700">
                    <span>01. Multi-Engine Local Radar</span>
                    <Globe className="w-4 h-4 text-slate-400" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">
                    Google Maps + Bing Maps + Web merged automatically
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Click any search engine below to see how LeadFind combines
                    live map results with hidden off-radar listings.
                  </p>
                </div>

                {/* Interactive Mini Engine Selector */}
                <div className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        { id: 'google', label: 'Google Maps', sub: 'Website, hours & photos' },
                        { id: 'bing', label: 'Bing Maps', sub: 'Catches non-GMB targets' },
                        { id: 'web', label: 'Web Search', sub: 'Surfaces owner domains' },
                      ] as const
                    ).map((eng) => {
                      const active = selectedEngine === eng.id;
                      return (
                        <button
                          key={eng.id}
                          type="button"
                          onClick={() => setSelectedEngine(eng.id)}
                          className={`relative text-left rounded-lg p-3 border transition-colors cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                              : 'bg-white text-slate-900 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          <div className="font-semibold">{eng.label}</div>
                          <div
                            className={`mt-1 ${
                              active ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            {eng.sub}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={selectedEngine}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16 }}
                      className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                    >
                      <span className="font-medium text-slate-800">
                        {ENGINE_DETAILS[selectedEngine].signal}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-blue-700 shrink-0">
                        {ENGINE_DETAILS[selectedEngine].badge}
                      </span>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </motion.div>

              {/* Bento 2 (5 Cols): Owner Email & LinkedIn Card */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5, delay: 0.08, ease: EASE_OUT_EXPO }}
                whileHover={{ y: -2 }}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-mono text-blue-700">
                    <span>02. Owner Email &amp; LinkedIn</span>
                    <Linkedin className="w-4 h-4 text-slate-400" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">
                    Real decision-makers discovered in 1 click
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Automatic website subpage crawls and LinkedIn queries reveal
                    public emails, owner names, and social handles.
                  </p>
                </div>

                <div className="bg-slate-900 text-white rounded-xl p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold truncate">Dr. Hannah Brooks</span>
                    <span className="text-emerald-300 font-mono shrink-0">Owner Verified</span>
                  </div>
                  <div className="font-mono text-slate-300 flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">hannah.brooks@apexdentalstudio.com</span>
                  </div>
                  <div className="font-mono text-blue-300 flex items-center gap-1.5 min-w-0">
                    <Linkedin className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                    <span className="truncate">linkedin.com/in/dr-hannah-brooks</span>
                  </div>
                </div>
              </motion.div>

              {/* Bento 3 (5 Cols): Real-Time Pitch Preview */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5, delay: 0.12, ease: EASE_OUT_EXPO }}
                whileHover={{ y: -2 }}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-mono text-blue-700">
                    <span>03. AI Brief &amp; Pitch Preview</span>
                    <MessageCircle className="w-4 h-4 text-slate-400" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">
                    Tailored WhatsApp &amp; Email drafts side-by-side
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Every prospect opens with an AI ice-breaker paired beside your
                    ready-to-edit Email or WhatsApp message.
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2 text-xs">
                  <div className="font-semibold text-slate-900">
                    Live Injected Preview
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    &ldquo;Hi Hannah, saw Apex Family Dental has 4.7 stars in
                    Austin, but no website or hours linked on Google Maps...&rdquo;
                  </p>
                </div>
              </motion.div>

              {/* Bento 4 (7 Cols): Animated Conversion Analytics */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.5, delay: 0.16, ease: EASE_OUT_EXPO }}
                whileHover={{ y: -2 }}
                className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between space-y-6 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-mono text-blue-700">
                    <span>04. Shortlist &amp; Conversion Analytics</span>
                    <BarChart3 className="w-4 h-4 text-slate-400" />
                  </div>
                  <h3 className="text-xl font-bold text-slate-900">
                    Track outreach attempts and see which categories close best
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Log calls, emails, and WhatsApp follow-ups inside every lead,
                    mark booked meetings as Converted, and track conversion rate by
                    category and gap score.
                  </p>
                </div>

                {/* Clean Animated Mini Conversion Bar Chart */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs">
                  {[
                    { label: 'Dental Clinics', pct: '68%', color: 'bg-emerald-600', score: 'Score 85+', delay: 0.1 },
                    { label: 'Beauty Salons', pct: '54%', color: 'bg-blue-600', score: 'Score 80+', delay: 0.2 },
                    { label: 'HVAC & Trades', pct: '44%', color: 'bg-slate-700', score: 'Score 75+', delay: 0.3 },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between gap-3">
                      <span className="text-slate-700 font-medium w-32 truncate">
                        {row.label}
                      </span>
                      <div className="flex-1 h-2 bg-slate-200 rounded-full overflow-hidden">
                        <motion.div
                          initial={{ width: '0%' }}
                          whileInView={{ width: row.pct }}
                          viewport={{ once: true, amount: 0.5 }}
                          transition={{ duration: 0.85, delay: row.delay, ease: EASE_OUT_EXPO }}
                          className={`h-full ${row.color} rounded-full`}
                        />
                      </div>
                      <span className="font-mono text-slate-900 font-semibold tabular-nums">
                        {row.score}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* CHAPTER 3: FOCUS ON FREE - Free Agency Starter vs. Optional Scale */}
        <section id="free-access" className="py-16 lg:py-24 bg-white text-slate-900 border-b border-slate-200">
          <motion.div
            id="pricing"
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            className="max-w-7xl mx-auto px-4 sm:px-6 space-y-12"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="max-w-2xl space-y-3">
                <div className="text-xs font-semibold text-emerald-700">
                  Start Free · Upgrade Anytime
                </div>
                <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                  Search any local market free. Unlock full agency tools on Pro.
                </h2>
                <p className="text-base text-slate-600 leading-relaxed">
                  Explore live local businesses across Google Maps, Bing Maps,
                  and web directories free. Upgrade for gap scores, owner
                  emails, unlimited pitch copies, CRM shortlists, and CSV exports.
                </p>
              </div>
              <motion.button
                type="button"
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={isSignedIn ? onOpenWorkspace : onStartFree}
                className="px-6 py-3 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-auto"
              >
                {isSignedIn ? 'Open Workspace' : 'Start Searching Free'}
              </motion.button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Free Search Only Plan */}
              <motion.div
                whileHover={{ y: -3 }}
                transition={{ duration: 0.2 }}
                className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-7 sm:p-8 flex flex-col justify-between space-y-6"
              >
                <div className="space-y-5">
                  <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-5">
                    <div>
                      <div className="text-xs font-semibold text-emerald-700">
                        Free Forever · Search Only
                      </div>
                      <h3 className="text-2xl font-bold text-slate-900 mt-1">
                        Free Business Search
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                        ₹0
                      </span>
                      <div className="text-xs text-slate-500">no card needed</div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 leading-relaxed">
                    Run live business discovery across cities and categories on
                    Google Maps, Bing Maps, OpenStreetMap, and web directories.
                  </p>

                  <ul className="space-y-2.5 text-sm text-slate-700">
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <span>Google Maps, Bing Maps &amp; Web business search</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <span>Location radius, quick niches &amp; map area scan</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
                      <span>Ratings, review counts, phone &amp; quick text filter</span>
                    </li>
                  </ul>
                </div>

                <div className="pt-4 border-t border-slate-200">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={isSignedIn ? onOpenWorkspace : onStartFree}
                    className="w-full px-5 py-3 text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>
                      {isSignedIn ? 'Launch Free Search' : 'Start Free with Google'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </div>
              </motion.div>

              {/* Primary Pro Agency Suite */}
              <motion.div
                whileHover={{ y: -3 }}
                transition={{ duration: 0.2 }}
                className="lg:col-span-7 bg-[#070C18] text-white rounded-2xl p-7 sm:p-9 border border-slate-800 border-t-2 border-t-blue-500 flex flex-col justify-between space-y-7"
              >
                <div className="space-y-5">
                  <div className="flex items-baseline justify-between gap-4 border-b border-white/10 pb-5">
                    <div>
                      <div className="text-xs font-semibold text-blue-400">
                        Full Agency Pro · All Tools Unlocked
                      </div>
                      <h3 className="text-2xl sm:text-3xl font-bold mt-1">
                        Pro Audits, Outreach &amp; Unlimited Exports
                      </h3>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono text-2xl sm:text-3xl font-bold text-white tabular-nums">
                        ₹99/wk · ₹199/mo
                      </span>
                      <div className="text-xs text-slate-400">direct UPI verification</div>
                    </div>
                  </div>

                  <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                    Unlock every prospecting, enrichment, outreach, copy, and
                    reporting tool for your entire agency workflow.
                  </p>

                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1 text-sm text-slate-100">
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <span>0-100 Digital Gap Score &amp; Hot Prospect filter</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <span>Owner emails, LinkedIn &amp; social enrichment</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <span>AI audit brief &amp; personalized ice-breakers</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <span>Unlimited pitch script copies &amp; Playbook</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <span>Unlimited CSV exports &amp; CRM Shortlist pipeline</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <Check className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                      <span>Resend Email, WhatsApp APIs &amp; 30-day Reports</span>
                    </li>
                  </ul>
                </div>

                <div className="pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4 text-xs">
                    <span className="px-3 py-1.5 rounded-lg bg-white/10 font-mono font-bold text-blue-300">
                      ₹99 / 7 days
                    </span>
                    <span className="px-3 py-1.5 rounded-lg bg-emerald-500/15 font-mono font-bold text-emerald-300">
                      ₹199 / 30 days
                    </span>
                  </div>
                  <span className="text-xs text-slate-400 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                    Server-verified UPI billing
                  </span>
                </div>
              </motion.div>
            </div>
          </motion.div>
        </section>

        {/* CHAPTER 4: REAL-WORLD CLIENT OUTCOME & FINAL CTA */}
        <section className="py-16 lg:py-24 bg-[#040711] text-white">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.55, ease: EASE_OUT_EXPO }}
            className="max-w-7xl mx-auto px-4 sm:px-6"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-white/10 bg-slate-900 min-h-[300px]">
                {!outcomeImgFailed ? (
                  <img
                    src={clientMeetingImg}
                    alt="Agency consultant walking a local business owner through a website and Maps growth plan"
                    referrerPolicy="no-referrer"
                    onError={() => setOutcomeImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[300px] bg-gradient-to-br from-slate-900 to-slate-800 flex flex-col items-center justify-center p-8 text-center">
                    <Compass className="w-10 h-10 text-blue-400 mb-3" />
                    <div className="text-sm font-semibold">
                      Lead With Proof, Not Cold Guesses
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 flex flex-col justify-between space-y-6 py-2">
                <div className="space-y-4">
                  <div className="text-xs font-semibold text-blue-300">
                    Why Agencies Switch
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight text-balance">
                    Walk into every conversation showing the exact gaps costing them
                    calls today.
                  </h2>
                  <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                    Start free on LeadFind, surface businesses scoring 80+ on
                    digital gaps, collect the owner&apos;s public email and LinkedIn
                    profile, and send a message backed by proof in under a minute.
                  </p>
                </div>

                <div className="border-t border-white/10 pt-6 space-y-6">
                  <div className="grid grid-cols-2 gap-6 text-xs">
                    <div>
                      <div className="font-mono text-lg font-bold text-slate-400 line-through tabular-nums">
                        2.5 hrs / morning
                      </div>
                      <div className="text-slate-400 mt-1">
                        Manual Maps, website &amp; LinkedIn checks across 30 tabs
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums">
                        45 seconds
                      </div>
                      <div className="text-slate-200 mt-1">
                        Scored leads, owner emails, LinkedIn &amp; pitch drafts
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.02 }}
                      whileTap={{ scale: 0.98 }}
                      onClick={isSignedIn ? onOpenWorkspace : onStartFree}
                      className="px-6 py-3.5 text-sm font-semibold bg-white text-slate-950 rounded-xl hover:bg-slate-100 transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                    >
                      <Compass className="w-4 h-4" />
                      <span>
                        {isSignedIn
                          ? 'Open LeadFind Workspace'
                          : 'Start Finding Leads Free'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </motion.button>
                    <button
                      type="button"
                      onClick={onOpenWorkspace}
                      className="px-4 py-3 text-sm font-medium text-slate-300 hover:text-white underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Preview Live Workspace
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-[#040711] border-t border-white/10 py-6 text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-5">
            <span className="font-bold text-white text-sm">LeadFind by Vine B Digital</span>
            <a href="#problem" className="hover:text-white">
              Problem
            </a>
            <a href="#engine" className="hover:text-white">
              Discovery Engine
            </a>
            <a href="#free-access" className="hover:text-white">
              Free Access
            </a>
            <a href="#pricing" className="hover:text-white">
              Pricing
            </a>
          </div>
          <div>
            Business listings powered by Google Maps Platform &amp; live public
            search signals. Free to start.
          </div>
        </div>
      </footer>
    </div>
    </MotionConfig>
  );
};
