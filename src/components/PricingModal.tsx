import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { UserAccountState } from '../types/lead';
import { ResetCountdownTimer } from './ResetCountdownTimer';

interface AdminUtrRequest {
  utr: string;
  uid: string;
  email: string;
  plan: 'weekly_99' | 'monthly_199';
  amountInr: 99 | 199;
  status: 'pending' | 'approved' | 'rejected';
  note?: string;
  submittedAt: string;
}

interface AdminSubscriptionRow {
  uid: string;
  email: string;
  plan: 'weekly_99' | 'monthly_199';
  amountInr: 99 | 199;
  paymentRef: string;
  verifiedBy: string;
  expiresAt: string;
}

interface PricingModalProps {
  isOpen: boolean;
  initialTab?: 'plans' | 'admin';
  account: UserAccountState | null;
  hasUnlimitedPlan: boolean;
  upgradeReason?: string | null;
  freeSearchesRemaining?: number;
  freeDailyLimit?: number;
  nextResetAt?: string | null;
  isAdmin: boolean;
  paymentInfo: {
    upiId: string | null;
    upiPayeeName: string;
    pendingUtrCount?: number;
    activePaidUsersCount?: number;
    totalRevenueInr?: number;
    razorpayEnabled: boolean;
    razorpayKeyId: string | null;
    latestRequest: {
      utr: string;
      plan: 'weekly_99' | 'monthly_199';
      amountInr: 99 | 199;
      status: 'pending' | 'approved' | 'rejected';
      note: string | null;
      submittedAt: string;
      reviewedAt: string | null;
    } | null;
  };
  onSubmitUtr: (
    plan: 'weekly_99' | 'monthly_199',
    paymentRef: string
  ) => Promise<string>;
  onRefreshStatus: () => Promise<void>;
  onLoadAdminPayments: () => Promise<{
    requests: AdminUtrRequest[];
    subscriptions: AdminSubscriptionRow[];
    exhaustedFreeCount?: number;
  }>;
  onApproveUtr: (utr: string) => Promise<void>;
  onRejectUtr: (utr: string, note?: string) => Promise<void>;
  onRevokePaidPlan: (params: { uid?: string; all?: boolean }) => Promise<void>;
  onResetExhaustedLimits?: (all?: boolean) => Promise<number>;
  onClose: () => void;
}

export const PricingModal: React.FC<PricingModalProps> = ({
  isOpen,
  initialTab = 'plans',
  account,
  hasUnlimitedPlan,
  upgradeReason,
  freeSearchesRemaining = 3,
  freeDailyLimit = 3,
  nextResetAt = null,
  isAdmin,
  paymentInfo,
  onSubmitUtr,
  onRefreshStatus,
  onLoadAdminPayments,
  onApproveUtr,
  onRejectUtr,
  onRevokePaidPlan,
  onResetExhaustedLimits,
  onClose,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<'weekly_99' | 'monthly_199'>(
    'monthly_199'
  );
  const [utrInput, setUtrInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [tab, setTab] = useState<'plans' | 'admin'>(initialTab);
  const [adminViewFilter, setAdminViewFilter] = useState<'all' | 'paid' | 'pending'>('all');
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminBusyKey, setAdminBusyKey] = useState<string | null>(null);
  const [rejectNoteMap, setRejectNoteMap] = useState<Record<string, string>>({});
  const [adminData, setAdminData] = useState<{
    requests: AdminUtrRequest[];
    subscriptions: AdminSubscriptionRow[];
    exhaustedFreeCount: number;
  }>({ requests: [], subscriptions: [], exhaustedFreeCount: 0 });

  useEffect(() => {
    if (isOpen) {
      setTab(isAdmin ? initialTab : 'plans');
    }
  }, [isOpen, initialTab, isAdmin]);

  const upiId = paymentInfo.upiId || 's5305704393562990@slc';
  const upiPayeeName = paymentInfo.upiPayeeName || 'VINEBDIGITAL';
  const selectedAmount = selectedPlan === 'weekly_99' ? 99 : 199;

  const upiPayUri = useMemo(() => {
    return `upi://pay?pa=${upiId}&pn=${encodeURIComponent(upiPayeeName)}&am=${selectedAmount}&cu=INR`;
  }, [upiId, upiPayeeName, selectedAmount]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void QRCode.toDataURL(upiPayUri, {
      width: 220,
      margin: 1,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, upiPayUri]);

  const loadAdmin = async () => {
    if (!isAdmin) return;
    setAdminLoading(true);
    setError(null);
    try {
      const data = await onLoadAdminPayments();
      setAdminData({
        requests: data.requests ?? [],
        subscriptions: data.subscriptions ?? [],
        exhaustedFreeCount: data.exhaustedFreeCount ?? 0,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load payment verification queue.'
      );
    } finally {
      setAdminLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && tab === 'admin' && isAdmin) {
      void loadAdmin();
    }
  }, [isOpen, tab, isAdmin]);

  if (!isOpen) return null;

  const cleanUtr = utrInput.replace(/[^\d]/g, '').slice(0, 12);
  const latestReq = paymentInfo.latestRequest;
  const pendingAdminCount =
    adminData.requests.length > 0
      ? adminData.requests.filter((r) => r.status === 'pending').length
      : paymentInfo.pendingUtrCount ?? 0;

  const sortedAdminRequests = [...adminData.requests].sort((a, b) => {
    if (a.status === 'pending' && b.status !== 'pending') return -1;
    if (a.status !== 'pending' && b.status === 'pending') return 1;
    return new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
  });

  const handleCopyUpi = async () => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!/^\d{12}$/.test(cleanUtr)) {
      setError('Enter the exact 12-digit numeric UPI UTR / Reference ID.');
      return;
    }
    setIsSubmitting(true);
    try {
      const msg = await onSubmitUtr(selectedPlan, cleanUtr);
      setNotice(msg);
      setUtrInput('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to submit UTR for verification.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    setError(null);
    try {
      await onRefreshStatus();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {tab === 'admin' && isAdmin
                ? `Admin Console · ${adminData.subscriptions.length} Paid Users (${pendingAdminCount} Pending)`
                : upgradeReason
                  ? 'Paid Plan Required'
                  : 'Upgrade for Full Audits, Outreach, Copies & Unlimited Exports'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {tab === 'admin' && isAdmin
                ? 'Manage active paid agency accounts, verify UTR payments & monitor revenue'
                : hasUnlimitedPlan && account?.planExpiresAt
                  ? `Verified plan active until ${new Date(account.planExpiresAt).toLocaleDateString()}`
                  : `Pay via UPI to ${upiPayeeName} & submit your 12-digit UTR for admin verification`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-6">
          {tab === 'admin' && isAdmin ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-blue-600" />
                    Verify UTRs &amp; Paid Users
                  </h3>
                  <p className="text-xs text-slate-500">
                    Match the 12-digit UTR &amp; amount in your {upiPayeeName} UPI/bank app ({upiId}) before approving.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadAdmin()}
                    disabled={adminLoading}
                    className="px-2.5 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                  {onResetExhaustedLimits && (
                    <button
                      type="button"
                      onClick={async () => {
                        setAdminBusyKey('reset_free');
                        setError(null);
                        setNotice(null);
                        try {
                          const count = await onResetExhaustedLimits(false);
                          setNotice(
                            count > 0
                              ? `Reset daily free limits for ${count} exhausted user${count === 1 ? '' : 's'}.`
                              : 'All users already have free searches available.'
                          );
                          await loadAdmin();
                        } catch (err) {
                          setError(
                            err instanceof Error
                              ? err.message
                              : 'Unable to reset exhausted free limits.'
                          );
                        } finally {
                          setAdminBusyKey(null);
                        }
                      }}
                      disabled={adminBusyKey === 'reset_free'}
                      className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Clock className="w-3.5 h-3.5" />
                      Reset Exhausted Free Limits ({adminData.exhaustedFreeCount})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      setAdminBusyKey('all');
                      setError(null);
                      try {
                        await onRevokePaidPlan({ all: true });
                        await loadAdmin();
                      } catch (err) {
                        setError(
                          err instanceof Error ? err.message : 'Unable to clear paid users.'
                        );
                      } finally {
                        setAdminBusyKey(null);
                      }
                    }}
                    disabled={adminBusyKey === 'all'}
                    className="px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remove All Paid Users
                  </button>
                </div>
              </div>

              {error && (
                <div className="px-3.5 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {error}
                </div>
              )}

              {notice && (
                <div className="px-3.5 py-2 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {notice}
                </div>
              )}

              {/* Executive KPI Stats Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div
                  onClick={() => setAdminViewFilter('paid')}
                  className={`p-3 rounded-lg border cursor-pointer transition-all ${
                    adminViewFilter === 'paid'
                      ? 'bg-emerald-50 border-emerald-300 ring-2 ring-emerald-500/20'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
                    <span>Active Paid Users</span>
                    <Users className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <div className="text-xl font-bold text-slate-900 mt-1">
                    {adminData.subscriptions.length}
                  </div>
                  <div className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                    ● Live Subscribers
                  </div>
                </div>

                <div
                  onClick={() => setAdminViewFilter('pending')}
                  className={`p-3 rounded-lg border cursor-pointer transition-all ${
                    adminViewFilter === 'pending'
                      ? 'bg-amber-50 border-amber-300 ring-2 ring-amber-500/20'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
                    <span>Pending UTRs</span>
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                  </div>
                  <div className="text-xl font-bold text-slate-900 mt-1">
                    {pendingAdminCount}
                  </div>
                  <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                    Awaiting Verification
                  </div>
                </div>

                <div className="p-3 rounded-lg border bg-white border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
                    <span>Total Revenue</span>
                    <span className="font-bold text-emerald-600">₹</span>
                  </div>
                  <div className="text-xl font-bold text-slate-900 mt-1">
                    ₹{adminData.subscriptions.reduce((acc, s) => acc + (s.amountInr || 0), 0)}
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium mt-0.5">
                    Total Active Plan Value
                  </div>
                </div>

                <div className="p-3 rounded-lg border bg-white border-slate-200">
                  <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
                    <span>Exhausted Free</span>
                    <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
                  </div>
                  <div className="text-xl font-bold text-slate-900 mt-1">
                    {adminData.exhaustedFreeCount}
                  </div>
                  <div className="text-[10px] text-slate-500 font-medium mt-0.5">
                    Users at 0 limit
                  </div>
                </div>
              </div>

              {/* Section Filter Pills */}
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-xs">
                <button
                  type="button"
                  onClick={() => setAdminViewFilter('all')}
                  className={`px-3 py-1.5 font-semibold rounded-lg transition-colors cursor-pointer ${
                    adminViewFilter === 'all'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  All ({adminData.subscriptions.length + adminData.requests.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAdminViewFilter('paid')}
                  className={`px-3 py-1.5 font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    adminViewFilter === 'paid'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Active Paid Users ({adminData.subscriptions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setAdminViewFilter('pending')}
                  className={`px-3 py-1.5 font-semibold rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    adminViewFilter === 'pending'
                      ? 'bg-amber-700 text-white'
                      : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  Pending Approvals ({pendingAdminCount})
                </button>
              </div>

              {/* Active Paid Users Section (shown at top when 'paid' is selected or in 'all') */}
              {(adminViewFilter === 'paid' || adminViewFilter === 'all') && (
                <div className="border border-slate-200 rounded-lg overflow-hidden shadow-sm">
                  <div className="px-3.5 py-2.5 bg-emerald-50/70 border-b border-emerald-200 text-xs font-semibold text-emerald-950 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-emerald-700" />
                      Active Paid Subscribers ({adminData.subscriptions.length})
                    </span>
                    <span className="text-[11px] font-mono text-emerald-800">
                      Total: ₹{adminData.subscriptions.reduce((acc, s) => acc + (s.amountInr || 0), 0)}
                    </span>
                  </div>
                  {adminData.subscriptions.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500">
                      Zero users on active paid plans right now. Approve pending UTRs below to activate subscriptions.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {adminData.subscriptions.map((sub) => {
                        const daysLeft = Math.max(
                          0,
                          Math.ceil(
                            (new Date(sub.expiresAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                          )
                        );
                        return (
                          <div
                            key={sub.uid}
                            className="px-3.5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs bg-white hover:bg-slate-50/60 transition-colors"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900 text-sm">
                                  {sub.email || sub.uid}
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  ● ACTIVE ({daysLeft}d left)
                                </span>
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                                  {sub.plan === 'weekly_99' ? 'Weekly ₹99' : 'Monthly ₹199'}
                                </span>
                              </div>
                              <div className="text-slate-500 text-[11px] flex flex-wrap items-center gap-x-3 gap-y-1">
                                <span>
                                  Amount: <strong className="text-slate-800 font-mono">₹{sub.amountInr}</strong>
                                </span>
                                <span>
                                  UTR: <strong className="font-mono text-slate-800">{sub.paymentRef}</strong>
                                </span>
                                <span>
                                  Expires: <strong className="text-slate-800">{new Date(sub.expiresAt).toLocaleDateString()}</strong>
                                </span>
                                <span>
                                  Via: <span className="font-mono text-slate-600">{sub.verifiedBy}</span>
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={adminBusyKey === sub.uid}
                              onClick={async () => {
                                if (
                                  !window.confirm(
                                    `Are you sure you want to revoke the paid plan for ${sub.email || sub.uid}?`
                                  )
                                ) {
                                  return;
                                }
                                setAdminBusyKey(sub.uid);
                                setError(null);
                                try {
                                  await onRevokePaidPlan({ uid: sub.uid });
                                  await loadAdmin();
                                } catch (err) {
                                  setError(
                                    err instanceof Error ? err.message : 'Unable to remove paid user.'
                                  );
                                } finally {
                                  setAdminBusyKey(null);
                                }
                              }}
                              className="px-2.5 py-1.5 text-xs font-semibold bg-red-50 text-red-700 border border-red-200 rounded-md hover:bg-red-100 cursor-pointer shrink-0 disabled:opacity-50 inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3 h-3" />
                              Revoke Plan
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Submitted UTR Requests */}
              {(adminViewFilter === 'pending' || adminViewFilter === 'all') && (
                <div className="border border-slate-200 rounded-lg overflow-hidden shadow-sm">
                  <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-800 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-blue-600" />
                      Submitted UTR Requests ({sortedAdminRequests.length})
                    </span>
                    {pendingAdminCount > 0 && (
                      <span className="text-amber-700 font-semibold px-2 py-0.5 bg-amber-100 border border-amber-200 rounded text-[11px]">
                        {pendingAdminCount} awaiting approval
                      </span>
                    )}
                  </div>
                  {sortedAdminRequests.length === 0 ? (
                    <div className="p-5 text-center text-xs text-slate-500">
                      No UTR payment requests submitted yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                      {sortedAdminRequests
                        .filter((req) => (adminViewFilter === 'pending' ? req.status === 'pending' : true))
                        .map((req) => (
                          <div key={req.utr} className="px-3.5 py-3 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 flex items-center gap-2">
                                  <span className="font-mono text-sm tracking-wide">
                                    {req.utr}
                                  </span>
                                  <span className="font-mono font-bold text-slate-900">
                                    ₹{req.amountInr}
                                  </span>
                                  <span
                                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                      req.status === 'approved'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : req.status === 'rejected'
                                          ? 'bg-red-50 text-red-700 border border-red-200'
                                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                                    }`}
                                  >
                                    {req.status.toUpperCase()}
                                  </span>
                                </div>
                                <div className="text-slate-500 text-[11px] truncate mt-0.5">
                                  {req.email || req.uid} ·{' '}
                                  {req.plan === 'weekly_99' ? '1 Week Plan' : '1 Month Plan'} ·{' '}
                                  {new Date(req.submittedAt).toLocaleString()}
                                </div>
                              </div>

                              {req.status === 'pending' && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={adminBusyKey === req.utr}
                                    onClick={async () => {
                                      setAdminBusyKey(req.utr);
                                      setError(null);
                                      try {
                                        await onApproveUtr(req.utr);
                                        await loadAdmin();
                                      } catch (err) {
                                        setError(
                                          err instanceof Error ? err.message : 'Unable to approve UTR.'
                                        );
                                      } finally {
                                        setAdminBusyKey(null);
                                      }
                                    }}
                                    className="px-3 py-1.5 text-xs font-semibold bg-emerald-600 text-white rounded-md hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                                  >
                                    Approve Payment
                                  </button>
                                  <button
                                    type="button"
                                    disabled={adminBusyKey === req.utr}
                                    onClick={async () => {
                                      setAdminBusyKey(req.utr);
                                      setError(null);
                                      try {
                                        await onRejectUtr(
                                          req.utr,
                                          rejectNoteMap[req.utr]?.trim() ||
                                            'Payment UTR not found in VINEBDIGITAL UPI statement.'
                                        );
                                        await loadAdmin();
                                      } catch (err) {
                                        setError(
                                          err instanceof Error ? err.message : 'Unable to reject UTR.'
                                        );
                                      } finally {
                                        setAdminBusyKey(null);
                                      }
                                    }}
                                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}
                            </div>

                            {req.status === 'pending' && (
                              <input
                                type="text"
                                value={rejectNoteMap[req.utr] ?? ''}
                                onChange={(e) =>
                                  setRejectNoteMap((prev) => ({
                                    ...prev,
                                    [req.utr]: e.target.value,
                                  }))
                                }
                                placeholder="Optional rejection reason if payment didn't arrive..."
                                className="w-full h-7 px-2.5 text-[11px] bg-slate-50 border border-slate-200 rounded text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-slate-400"
                              />
                            )}
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmitUtr(e)} className="space-y-5">
              {upgradeReason && !hasUnlimitedPlan && (
                <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>{upgradeReason}</span>
                </div>
              )}

              {account && !hasUnlimitedPlan && (
                <div
                  className={`px-3.5 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    freeSearchesRemaining <= 0
                      ? 'bg-slate-900 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Clock
                      className={`w-4 h-4 shrink-0 ${
                        freeSearchesRemaining <= 0 ? 'text-amber-400' : 'text-blue-600'
                      }`}
                    />
                    <span>
                      {freeSearchesRemaining <= 0
                        ? `Daily free searches used (0/${freeDailyLimit} left) · Next free access at 12:00 AM`
                        : `${freeSearchesRemaining}/${freeDailyLimit} free searches available today · Resets at 12:00 AM`}
                    </span>
                  </div>
                  <div
                    className={`px-2 py-0.5 rounded font-semibold ${
                      freeSearchesRemaining <= 0
                        ? 'bg-amber-400/15 text-amber-300 border border-amber-400/30'
                        : 'bg-white text-slate-900 border border-slate-200'
                    }`}
                  >
                    <ResetCountdownTimer nextResetAt={nextResetAt} />
                  </div>
                </div>
              )}

              {latestReq && !hasUnlimitedPlan && (
                <div
                  className={`px-3.5 py-3 rounded-lg border text-xs flex items-start justify-between gap-3 ${
                    latestReq.status === 'rejected'
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-blue-50 border-blue-200 text-blue-950'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    {latestReq.status === 'rejected' ? (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5">
                      <div className="font-semibold">
                        {latestReq.status === 'rejected'
                          ? `UTR ${latestReq.utr} Rejected`
                          : `UTR ${latestReq.utr} Pending Admin Approval`}
                      </div>
                      <div className="opacity-90">
                        {latestReq.status === 'rejected'
                          ? latestReq.note ||
                            'Payment not received for this UTR. Pay via UPI and enter your valid 12-digit UTR below.'
                          : `Submitted ₹${latestReq.amountInr} UTR. Once admin confirms receipt on ${upiPayeeName}, click Check Status to unlock.`}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRefresh()}
                    disabled={isRefreshing}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-200 text-slate-800 rounded hover:bg-slate-50 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`}
                    />
                    Check Status
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setSelectedPlan('weekly_99')}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    selectedPlan === 'weekly_99'
                      ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/10'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-bold text-slate-900">
                      1 Week Unlimited
                    </span>
                    <span className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                      ₹99
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Valid for 7 days · One-time UPI payment
                  </div>
                  <ul className="mt-3 space-y-1.5 text-xs text-slate-700">
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      0-100 Gap Scores, Owner Emails &amp; LinkedIn Discovery
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Unlimited Pitch Copies, AI Audit Briefs &amp; Shortlist CRM
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Unlimited CSV Exports, Resend Email &amp; WhatsApp APIs
                    </li>
                  </ul>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedPlan('monthly_199')}
                  className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                    selectedPlan === 'monthly_199'
                      ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-600/15'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                      1 Month Unlimited
                      <span className="text-[11px] font-semibold text-blue-700">
                        Best Value
                      </span>
                    </span>
                    <span className="font-mono text-lg font-bold text-blue-700 tabular-nums">
                      ₹199
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    Valid for 30 days · Full Agency Access
                  </div>
                  <ul className="mt-3 space-y-1.5 text-xs text-slate-700">
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Full Audits, Conversion Reports &amp; Hot Lead Alerts
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Unlimited CSV Exports, Pitch Copies &amp; Shortlists
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Owner Email/Social Discovery &amp; Resend + WA APIs
                    </li>
                  </ul>
                </button>
              </div>

              {/* Direct UPI QR + UPI Intent + 12-Digit UTR Form */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900 inline-flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-blue-700" />
                    Step 1: Pay ₹{selectedAmount} via UPI to {upiPayeeName}
                  </span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    Amount: ₹{selectedAmount} INR
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-[164px_1fr] gap-4 items-center bg-white border border-slate-200 rounded-lg p-3.5">
                  <div className="flex flex-col items-center justify-center">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`UPI QR code for ${upiPayeeName} ₹${selectedAmount}`}
                        className="w-36 h-36 rounded-lg border border-slate-100"
                      />
                    ) : (
                      <div className="w-36 h-36 rounded-lg bg-slate-100 flex items-center justify-center text-[11px] text-slate-500">
                        Generating QR...
                      </div>
                    )}
                    <span className="mt-1.5 text-[10px] font-medium text-slate-500 text-center">
                      Scan with GPay / PhonePe / Paytm
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="text-[11px] text-slate-500">Merchant Name</div>
                      <div className="font-bold text-slate-900">{upiPayeeName}</div>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500">UPI ID</div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <code className="px-2 py-1 bg-slate-100 border border-slate-200 rounded font-mono text-xs text-slate-900 select-all">
                          {upiId}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyUpi()}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-white border border-slate-200 rounded hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {copiedUpi ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-slate-500" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="pt-1">
                      <a
                        href={upiPayUri}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                      >
                        <Smartphone className="w-3.5 h-3.5" />
                        Open UPI App to Pay ₹{selectedAmount}
                        <ExternalLink className="w-3 h-3 opacity-80" />
                      </a>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 pt-1 border-t border-slate-200/80">
                  <label className="block text-xs font-bold text-slate-900">
                    Step 2: Enter Your 12-Digit UPI UTR / Reference Number
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    minLength={12}
                    maxLength={12}
                    value={cleanUtr}
                    onChange={(e) => setUtrInput(e.target.value)}
                    placeholder="Enter exact 12-digit UPI UTR / RRN (e.g. 431298451209)"
                    className="w-full h-9 px-3 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 font-mono"
                  />
                  <p className="text-[11px] text-slate-500">
                    After paying ₹{selectedAmount} to {upiPayeeName}, enter the 12-digit UTR from your UPI receipt. Admin verifies payment receipt before unlocking your plan.
                  </p>
                </div>
              </div>

              {error && (
                <div className="px-3.5 py-2 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {error}
                </div>
              )}

              {notice && (
                <div className="px-3.5 py-2 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {notice}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || cleanUtr.length !== 12}
                  className="px-5 py-2.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {isSubmitting
                    ? 'Submitting UTR...'
                    : `Submit ₹${selectedAmount} UTR for Admin Approval`}
                </button>
              </div>
            </form>
          )}
        </div>

        {isAdmin && (
          <div className="px-6 py-2.5 bg-blue-50/70 border-t border-blue-200 flex items-center justify-between gap-2 text-xs shrink-0">
            <span className="text-blue-900 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
              Admin signed in (<span className="font-mono">vinebdigital01@gmail.com</span>)
            </span>
            <div className="flex items-center gap-2">
              {tab === 'admin' ? (
                <button
                  type="button"
                  onClick={() => setTab('plans')}
                  className="font-semibold text-slate-700 hover:text-slate-900 hover:underline cursor-pointer"
                >
                  View Public Plans
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  className="font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Open Admin Console ({adminData.subscriptions.length} Paid · {pendingAdminCount} Pending)
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
