import React, { useState } from 'react';
import { Building2, CheckCircle2, Globe, Sparkles, User, X } from 'lucide-react';
import { AgencyProfile } from '../types/lead';

interface AgencyOnboardingModalProps {
  isOpen: boolean;
  currentProfile: AgencyProfile;
  onSave: (updated: AgencyProfile) => void;
  onClose: () => void;
}

export const AgencyOnboardingModal: React.FC<AgencyOnboardingModalProps> = ({
  isOpen,
  currentProfile,
  onSave,
  onClose,
}) => {
  const [agencyName, setAgencyName] = useState(
    currentProfile.agencyName === 'Northstar Digital Studio'
      ? ''
      : currentProfile.agencyName
  );
  const [senderName, setSenderName] = useState(
    currentProfile.senderName === 'Alex Rivera' ? '' : currentProfile.senderName
  );
  const [offerSummary, setOfferSummary] = useState(
    currentProfile.offerSummary ||
      'high-converting websites, Google Business Profile SEO & social media growth'
  );
  const [portfolioUrl, setPortfolioUrl] = useState(
    currentProfile.portfolioUrl || ''
  );

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalAgency = agencyName.trim() || 'My Digital Agency';
    const finalSender = senderName.trim() || 'Founder';

    onSave({
      ...currentProfile,
      agencyName: finalAgency,
      senderName: finalSender,
      offerSummary: offerSummary.trim() || 'website design, local SEO, and digital growth',
      portfolioUrl: portfolioUrl.trim(),
    });
    try {
      localStorage.setItem('leadfind_agency_onboarded', 'true');
    } catch {}
    onClose();
  };

  const handleSkip = () => {
    try {
      localStorage.setItem('leadfind_agency_onboarded', 'true');
    } catch {}
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      onClick={handleSkip}
    >
      <div
        className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="agency-onboarding-title"
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white p-6 relative">
          <button
            type="button"
            onClick={handleSkip}
            aria-label="Skip setup"
            className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-white rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <div className="w-12 h-12 rounded-xl bg-blue-600/30 border border-blue-400/40 flex items-center justify-center mb-3">
            <Sparkles className="w-6 h-6 text-blue-300" />
          </div>
          <h2 id="agency-onboarding-title" className="text-xl font-bold tracking-tight">
            Personalize Your Outreach Profile
          </h2>
          <p className="text-xs text-slate-300 mt-1 leading-relaxed">
            Enter your name and agency details below. All cold emails, WhatsApp messages, and pitch copies will automatically use your identity.
          </p>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-blue-600" />
              Agency / Company Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              placeholder="e.g. Vine B Digital, Apex Growth Agency"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-all"
            />
            <p className="text-[11px] text-slate-500 mt-0.5">
              Shows as your business name in email subjects and proposal signatures.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
              <User className="w-3.5 h-3.5 text-blue-600" />
              Your Name / Sender Name <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={senderName}
              onChange={(e) => setSenderName(e.target.value)}
              placeholder="e.g. Vineet, Rahul Sharma, Alex"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-all"
            />
            <p className="text-[11px] text-slate-500 mt-0.5">
              "Hi [Owner], I'm [Your Name] from [Agency Name]..."
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              What You Offer (Core Services)
            </label>
            <input
              type="text"
              value={offerSummary}
              onChange={(e) => setOfferSummary(e.target.value)}
              placeholder="e.g. high-converting websites, Google Business Profile SEO & social media growth"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-all"
            />
            <p className="text-[11px] text-slate-500 mt-0.5">
              Brief summary of services pitched to local businesses when fixing their missing gaps.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              Portfolio / Agency Website URL (Optional)
            </label>
            <input
              type="url"
              value={portfolioUrl}
              onChange={(e) => setPortfolioUrl(e.target.value)}
              placeholder="https://youragency.com"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600 transition-all"
            />
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleSkip}
              className="px-4 py-2 text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Skip for now
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-all shadow-md shadow-blue-500/20 inline-flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              Save &amp; Continue
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
