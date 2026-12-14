import React, { useEffect, useState } from 'react';
import { Lock, Mail, MessageCircle, Settings2, Wand2, X } from 'lucide-react';
import {
  AgencyProfile,
  EmailProviderType,
  WhatsAppProviderType,
} from '../types/lead';
import { getEmailProviderShortLabel } from '../utils/leadAudit';
import {
  CUSTOM_DOMAIN_VINE_SITES_URL,
  DEFAULT_VINE_SITES_URL,
  getVineSitesBaseUrl,
  setVineSitesBaseUrl,
} from '../utils/vineSites';

interface AgencySettingsModalProps {
  isOpen: boolean;
  agency: AgencyProfile;
  initialTab?: 'identity' | 'email' | 'whatsapp';
  hasUnlimitedPlan: boolean;
  onRequireUpgrade: (reason: string) => void;
  onSave: (next: AgencyProfile) => void;
  onClose: () => void;
}

export const AgencySettingsModal: React.FC<AgencySettingsModalProps> = ({
  isOpen,
  agency,
  initialTab = 'identity',
  hasUnlimitedPlan,
  onRequireUpgrade,
  onSave,
  onClose,
}) => {
  const [form, setForm] = useState<AgencyProfile>(agency);
  const [activeTab, setActiveTab] = useState<'identity' | 'email' | 'whatsapp'>(
    initialTab
  );
  const [saveBlockedNotice, setSaveBlockedNotice] = useState<string | null>(
    null
  );
  const [vineSitesUrl, setVineSitesUrl] = useState<string>(() =>
    getVineSitesBaseUrl()
  );

  useEffect(() => {
    setForm(agency);
  }, [agency]);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setSaveBlockedNotice(null);
      setVineSitesUrl(getVineSitesBaseUrl());
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !hasUnlimitedPlan &&
      ((activeTab === 'email' && form.emailProvider !== 'mailto') ||
        (activeTab === 'whatsapp' && form.whatsappProvider !== 'wa_link'))
    ) {
      const msg =
        'Paid plan required (₹99/week or ₹199/month) to connect custom Outreach API integrations (Brevo, Mailjet, Mailtrap, SMTP2GO, Resend, Meta WhatsApp & Webhooks).';
      setSaveBlockedNotice(msg);
      onRequireUpgrade(msg);
      return;
    }
    setSaveBlockedNotice(null);
    onSave({
      ...form,
      agencyName: form.agencyName.trim() || 'Your Agency',
      senderName: form.senderName.trim() || 'Team',
      offerSummary:
        form.offerSummary.trim() ||
        'website design, GMB SEO, and social media growth',
      portfolioUrl: form.portfolioUrl.trim(),
      emailProvider: form.emailProvider,
      whatsappProvider: form.whatsappProvider,
      resendApiKey: (form.resendApiKey || '').trim(),
      resendFromEmail: (form.resendFromEmail || '').trim(),
      resendReplyTo: (form.resendReplyTo || '').trim(),
      brevoApiKey: (form.brevoApiKey || '').trim(),
      mailjetApiKey: (form.mailjetApiKey || '').trim(),
      mailjetApiSecret: (form.mailjetApiSecret || '').trim(),
      mailtrapApiToken: (form.mailtrapApiToken || '').trim(),
      smtp2goApiKey: (form.smtp2goApiKey || '').trim(),
      emailWebhookUrl: (form.emailWebhookUrl || '').trim(),
      emailWebhookToken: (form.emailWebhookToken || '').trim(),
      whatsappPhoneNumberId: (form.whatsappPhoneNumberId || '').trim(),
      whatsappAccessToken: (form.whatsappAccessToken || '').trim(),
      whatsappWebhookUrl: (form.whatsappWebhookUrl || '').trim(),
      whatsappWebhookToken: (form.whatsappWebhookToken || '').trim(),
    });
    setVineSitesBaseUrl(vineSitesUrl);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Agency Profile & Outreach APIs
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect Brevo, Mailjet, Mailtrap, SMTP2GO, Resend, Meta WhatsApp, or webhooks for 1-click outreach.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 border-b border-slate-100 flex items-center gap-2 shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('identity')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'identity'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Settings2 className="w-3.5 h-3.5" />
            Agency Offer
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('email')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'email'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email API ({getEmailProviderShortLabel(form.emailProvider)})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('whatsapp')}
            className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              activeTab === 'whatsapp'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp ({form.whatsappProvider === 'meta_cloud' ? 'Cloud API' : form.whatsappProvider === 'custom_webhook' ? 'Webhook' : '1-Click'})
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {activeTab === 'identity' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Agency Name
                </label>
                <input
                  type="text"
                  value={form.agencyName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, agencyName: e.target.value }))
                  }
                  required
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Your Name
                </label>
                <input
                  type="text"
                  value={form.senderName}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, senderName: e.target.value }))
                  }
                  required
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Core Service Offer
                </label>
                <input
                  type="text"
                  value={form.offerSummary}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, offerSummary: e.target.value }))
                  }
                  placeholder="e.g. local websites, Google Business Profile SEO & Meta ads"
                  required
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Portfolio / Case Study URL (Optional)
                </label>
                <input
                  type="url"
                  value={form.portfolioUrl}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, portfolioUrl: e.target.value }))
                  }
                  placeholder="https://youragency.com/work"
                  className="w-full h-9 px-3 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-indigo-950 inline-flex items-center gap-1.5">
                    <Wand2 className="w-3.5 h-3.5 text-indigo-600" />
                    Connected Vine Sites Builder URL
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setVineSitesUrl(DEFAULT_VINE_SITES_URL)}
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded border cursor-pointer ${
                        vineSitesUrl === DEFAULT_VINE_SITES_URL
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      AI Studio Live
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setVineSitesUrl(CUSTOM_DOMAIN_VINE_SITES_URL)
                      }
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded border cursor-pointer ${
                        vineSitesUrl === CUSTOM_DOMAIN_VINE_SITES_URL
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      vineb.site
                    </button>
                  </div>
                </div>
                <input
                  type="url"
                  value={vineSitesUrl}
                  onChange={(e) => setVineSitesUrl(e.target.value)}
                  placeholder={DEFAULT_VINE_SITES_URL}
                  className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                />
                <p className="text-[11px] text-slate-500">
                  Clicking &ldquo;Auto-Build Demo&rdquo; on any lead opens this URL with all 16 business details pre-filled. Switch to <span className="font-mono">vineb.site/onboarding</span> once your custom domain is live.
                </p>
              </div>
            </>
          )}

          {activeTab === 'email' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Email Sending Provider
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'brevo', label: 'Brevo' },
                      { id: 'mailjet', label: 'Mailjet' },
                      { id: 'mailtrap', label: 'Mailtrap' },
                      { id: 'smtp2go', label: 'SMTP2GO' },
                      { id: 'resend', label: 'Resend' },
                      { id: 'custom_webhook', label: 'Webhook' },
                      { id: 'mailto', label: 'Mail App' },
                    ] as { id: EmailProviderType; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, emailProvider: opt.id }))
                      }
                      className={`px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        form.emailProvider === opt.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {form.emailProvider === 'brevo' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Brevo API Key (brevo.com)
                    </label>
                    <input
                      type="password"
                      value={form.brevoApiKey}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          brevoApiKey: e.target.value,
                        }))
                      }
                      placeholder="Enter your Brevo API key"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.emailProvider === 'mailjet' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mailjet API Key (mailjet.com)
                    </label>
                    <input
                      type="password"
                      value={form.mailjetApiKey}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          mailjetApiKey: e.target.value,
                        }))
                      }
                      placeholder="Mailjet Public API Key"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mailjet Secret Key
                    </label>
                    <input
                      type="password"
                      value={form.mailjetApiSecret}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          mailjetApiSecret: e.target.value,
                        }))
                      }
                      placeholder="Mailjet Private Secret Key"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.emailProvider === 'mailtrap' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Mailtrap Sending API Token (mailtrap.io)
                    </label>
                    <input
                      type="password"
                      value={form.mailtrapApiToken}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          mailtrapApiToken: e.target.value,
                        }))
                      }
                      placeholder="Mailtrap Email Sending API Token"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.emailProvider === 'smtp2go' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      SMTP2GO API Key (smtp2go.com)
                    </label>
                    <input
                      type="password"
                      value={form.smtp2goApiKey}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          smtp2goApiKey: e.target.value,
                        }))
                      }
                      placeholder="Enter your SMTP2GO API key"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.emailProvider === 'resend' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Resend API Key
                    </label>
                    <input
                      type="password"
                      value={form.resendApiKey}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          resendApiKey: e.target.value,
                        }))
                      }
                      placeholder="Enter your Resend API key"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {(form.emailProvider === 'brevo' ||
                form.emailProvider === 'mailjet' ||
                form.emailProvider === 'mailtrap' ||
                form.emailProvider === 'smtp2go' ||
                form.emailProvider === 'resend') && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Verified Sender (&quot;From&quot;) Email
                    </label>
                    <input
                      type="text"
                      value={form.resendFromEmail}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          resendFromEmail: e.target.value,
                        }))
                      }
                      placeholder="Vineet <hello@yourdomain.com>"
                      className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Must be a verified sender or domain inside your{' '}
                      {getEmailProviderShortLabel(form.emailProvider)} dashboard.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Reply-To Email (Optional)
                    </label>
                    <input
                      type="email"
                      value={form.resendReplyTo}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          resendReplyTo: e.target.value,
                        }))
                      }
                      placeholder="replies@yourdomain.com"
                      className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.emailProvider === 'custom_webhook' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Custom Email API / Make / n8n Webhook URL
                    </label>
                    <input
                      type="url"
                      value={form.emailWebhookUrl}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          emailWebhookUrl: e.target.value,
                        }))
                      }
                      placeholder="https://hook.yourworkflow.com/send-email"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bearer Auth Token (Optional)
                    </label>
                    <input
                      type="password"
                      value={form.emailWebhookToken}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          emailWebhookToken: e.target.value,
                        }))
                      }
                      placeholder="Optional Authorization header token"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      From Email (Passed to Webhook)
                    </label>
                    <input
                      type="text"
                      value={form.resendFromEmail}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          resendFromEmail: e.target.value,
                        }))
                      }
                      placeholder="hello@yourdomain.com"
                      className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.emailProvider === 'mailto' && (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  Uses your computer&apos;s default email app (`mailto:`) when clicking Send Email. Switch to <strong>Brevo</strong>, <strong>Mailjet</strong>, <strong>Mailtrap</strong>, <strong>SMTP2GO</strong>, <strong>Resend</strong>, or <strong>Webhook</strong> above to send emails directly from LeadFind in 1 click.
                </p>
              )}
            </>
          )}

          {activeTab === 'whatsapp' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  WhatsApp Dispatch Method
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'wa_link', label: 'WhatsApp Web' },
                      { id: 'meta_cloud', label: 'Meta Cloud API' },
                      { id: 'custom_webhook', label: 'Custom API / Twilio' },
                    ] as { id: WhatsAppProviderType; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({ ...prev, whatsappProvider: opt.id }))
                      }
                      className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        form.whatsappProvider === opt.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {form.whatsappProvider === 'meta_cloud' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Meta Phone Number ID
                    </label>
                    <input
                      type="text"
                      value={form.whatsappPhoneNumberId}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          whatsappPhoneNumberId: e.target.value,
                        }))
                      }
                      placeholder="e.g. 109482716253412"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      WhatsApp Cloud Access Token
                    </label>
                    <input
                      type="password"
                      value={form.whatsappAccessToken}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          whatsappAccessToken: e.target.value,
                        }))
                      }
                      placeholder="EAAG..."
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.whatsappProvider === 'custom_webhook' && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      WhatsApp API / WATI / Twilio / Webhook URL
                    </label>
                    <input
                      type="url"
                      value={form.whatsappWebhookUrl}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          whatsappWebhookUrl: e.target.value,
                        }))
                      }
                      placeholder="https://api.yourprovider.com/send-whatsapp"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Bearer Auth Token (Optional)
                    </label>
                    <input
                      type="password"
                      value={form.whatsappWebhookToken}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          whatsappWebhookToken: e.target.value,
                        }))
                      }
                      placeholder="Optional API token"
                      className="w-full h-9 px-3 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {form.whatsappProvider === 'wa_link' && (
                <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3 leading-relaxed">
                  Opens WhatsApp Web / Desktop (`wa.me`) pre-filled with your tailored pitch. Attach <strong>Meta Cloud API</strong> or a <strong>Custom WhatsApp API</strong> above to send messages automatically in-app.
                </p>
              )}
            </>
          )}

          {saveBlockedNotice && !hasUnlimitedPlan && (
            <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-950 flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{saveBlockedNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => onRequireUpgrade(saveBlockedNotice)}
                className="px-2.5 py-1 text-[11px] font-semibold bg-amber-900 text-white rounded hover:bg-amber-950 shrink-0 cursor-pointer"
              >
                Upgrade Plan
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
