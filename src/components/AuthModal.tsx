import React from 'react';
import { CheckCircle2, Compass, ShieldCheck, Sparkles, X } from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  onSignIn: () => void;
  onClose: () => void;
  authError: string | null;
  pendingQueryLabel?: string | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onSignIn,
  onClose,
  authError,
  pendingQueryLabel,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <h2
              id="auth-modal-title"
              className="text-base font-bold text-slate-900"
            >
              Sign in to Run Your Search
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {pendingQueryLabel
                ? `Ready to scan: "${pendingQueryLabel}"`
                : 'Sign in with Google to run live business scans'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in prompt"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <p className="text-sm text-slate-600 leading-relaxed">
            Your search filters are saved. Continue with Google to run live
            business discovery across maps and web directories for free.
          </p>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs text-slate-700">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>Free access to live multi-engine local business searching</span>
            </div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                Unlock Audits, Emails, Copies &amp; Exports: <strong>₹99 / 1 week</strong> or{' '}
                <strong>₹199 / 1 month</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Your saved leads & Resend/WhatsApp settings stay private</span>
            </div>
          </div>

          {authError && (
            <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {authError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Back to Filters
            </button>
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors inline-flex items-center gap-2 cursor-pointer shadow-sm"
            >
              <Compass className="w-3.5 h-3.5" />
              Continue with Google & Scan
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
