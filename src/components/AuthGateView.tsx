import React from 'react';
import {
  CheckCircle2,
  Compass,
  Globe,
  Mail,
  MessageCircle,
  Search,
  ShieldCheck,
} from 'lucide-react';

interface AuthGateViewProps {
  onSignIn: () => void;
  authError: string | null;
}

export const AuthGateView: React.FC<AuthGateViewProps> = ({
  onSignIn,
  authError,
}) => {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between">
        <span className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
          LeadFind <span className="text-xs font-medium text-slate-500">by Vine B Digital</span>
        </span>
        <button
          type="button"
          onClick={onSignIn}
          className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          Sign in with Google
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-7 sm:p-8 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-blue-700">
                Agency Lead Discovery & Digital Audit Workbench
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Find local businesses missing websites, GMB optimization, and social reach.
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sign in with your Google account to run live business discovery, audit Google Business Profiles & social links, and pitch directly via Resend Email or WhatsApp.
              </p>

              <ul className="space-y-2.5 pt-2 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <Globe className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <span>Spot businesses with no website, weak Google Business Profile (GMB), or missing hours & photos</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Search className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <span>Extract public contact emails & social media handles (Instagram, Facebook, LinkedIn, YouTube)</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Mail className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <span>Attach your own Resend API / Email Webhook & launch tailored agency pitches in 1 click</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <MessageCircle className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <span>Launch WhatsApp outreach via WhatsApp Cloud API, webhook, or instant WhatsApp Web</span>
                </li>
              </ul>
            </div>

            {authError && (
              <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {authError}
              </div>
            )}

            <div className="pt-2 flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={onSignIn}
                className="px-5 py-3 text-sm font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                Continue with Google
              </button>
              <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                Login required to track quota & saved leads
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Simple Agency Pricing
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Get started instantly and upgrade anytime when you need unlimited volume.
              </p>

              <div className="mt-4 space-y-3 divide-y divide-slate-100">
                <div className="pt-1">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-slate-900">Free Business Search</span>
                    <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">₹0</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Live business discovery across Google Maps, Bing Maps, OpenStreetMap &amp; web search.
                  </p>
                </div>

                <div className="pt-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-slate-900">Weekly Pro Pass</span>
                    <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">₹99 / 1 week</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Unlocks Gap Scores, Owner Emails &amp; Socials, AI Audit Briefs, Shortlists, Unlimited Copies &amp; CSV Exports.
                  </p>
                </div>

                <div className="pt-3">
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-semibold text-slate-900">Monthly Agency Pro</span>
                    <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">₹199 / 1 month</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    Full 30-day access to all Audits, Conversion Reports, Resend &amp; WhatsApp Cloud APIs, Unlimited Copies &amp; Exports.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Your saved leads & API keys stay synced privately to your account.</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
