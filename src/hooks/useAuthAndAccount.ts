import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  authorizedFetch,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AgencyProfile,
  BusinessLead,
  LeadNotesState,
  UserAccountState,
} from '../types/lead';
import { DEFAULT_AGENCY_PROFILE } from '../utils/leadAudit';

function toSafeDocId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function formatAuthError(err: unknown): string | null {
  if (!err) return null;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string })?.code || '';

  // User intentionally closed or cancelled the popup — not a bug/error, ignore silently
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    msg.includes('popup-closed-by-user') ||
    msg.includes('cancelled-popup-request')
  ) {
    return null;
  }

  // Browser blocked popup window
  if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
    return 'The sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }

  // Network connection failure
  if (code === 'auth/network-request-failed' || msg.includes('network-request-failed')) {
    return 'Network connection issue. Please check your internet connection and try again.';
  }

  // Clean raw "Firebase: Error (auth/...)" strings into readable text
  const cleaned = msg
    .replace(/^Firebase:\s*Error\s*\(([^)]+)\)\.?/i, '$1')
    .replace(/^auth\//i, '')
    .replace(/-/g, ' ');

  return cleaned || 'Unable to complete sign-in. Please try again.';
}

export function useAuthAndAccount() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [account, setAccount] = useState<UserAccountState | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);

  const [agencyProfile, setAgencyProfile] = useState<AgencyProfile>(() => {
    try {
      const raw = localStorage.getItem('leadfind_agency_profile');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return { ...DEFAULT_AGENCY_PROFILE, ...parsed };
        }
      }
    } catch {}
    return DEFAULT_AGENCY_PROFILE;
  });
  const [savedLeadsMap, setSavedLeadsMap] = useState<
    Record<string, BusinessLead>
  >({});
  const [notesMap, setNotesMap] = useState<Record<string, LeadNotesState>>({});

  const [serverPlanState, setServerPlanState] = useState<{
    checkedUid: string | null;
    hasActivePlan: boolean;
    plan: 'free' | 'weekly_99' | 'monthly_199';
    planExpiresAt: string | null;
    lastPaymentRef: string | null;
    isAdmin: boolean;
    pendingUtrCount: number;
    activePaidUsersCount: number;
    totalRevenueInr: number;
    razorpayEnabled: boolean;
    razorpayKeyId: string | null;
    upiId: string | null;
    upiPayeeName: string;
    latestRequest: {
      utr: string;
      plan: 'weekly_99' | 'monthly_199';
      amountInr: 99 | 199;
      status: 'pending' | 'approved' | 'rejected';
      note: string | null;
      submittedAt: string;
      reviewedAt: string | null;
    } | null;
  }>({
    checkedUid: null,
    hasActivePlan: false,
    plan: 'free',
    planExpiresAt: null,
    lastPaymentRef: null,
    isAdmin: false,
    pendingUtrCount: 0,
    activePaidUsersCount: 0,
    totalRevenueInr: 0,
    razorpayEnabled: false,
    razorpayKeyId: null,
    upiId: 's5305704393562990@slc',
    upiPayeeName: 'VINEBDIGITAL',
    latestRequest: null,
  });

  const [searchQuota, setSearchQuota] = useState<{
    checkedUid: string | null;
    dailyLimit: number;
    used: number;
    remaining: number;
    nextResetAt: string | null;
  }>({
    checkedUid: null,
    dailyLimit: 3,
    used: 0,
    remaining: 3,
    nextResetAt: null,
  });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setAccount(null);
        setServerPlanState({
          checkedUid: null,
          hasActivePlan: false,
          plan: 'free',
          planExpiresAt: null,
          lastPaymentRef: null,
          isAdmin: false,
          pendingUtrCount: 0,
          activePaidUsersCount: 0,
          totalRevenueInr: 0,
          razorpayEnabled: false,
          razorpayKeyId: null,
          upiId: 's5305704393562990@slc',
          upiPayeeName: 'VINEBDIGITAL',
          latestRequest: null,
        });
        setSearchQuota({
          checkedUid: null,
          dailyLimit: 3,
          used: 0,
          remaining: 3,
          nextResetAt: null,
        });
        setSavedLeadsMap({});
        setNotesMap({});
        setAgencyProfile(DEFAULT_AGENCY_PROFILE);
      }
    });
    return () => unsub();
  }, []);

  // Ensure user document exists & subscribe to account quota/plan + settings + leads
  useEffect(() => {
    if (!authReady || !user) return;
    setAccountLoading(true);

    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);

    let cancelled = false;
    const ensureUserDoc = async () => {
      try {
        const snap = await getDoc(userRef);
        if (!snap.exists() && !cancelled) {
          await setDoc(userRef, {
            uid: user.uid,
            email: user.email || '',
            displayName: (user.displayName || 'Agency User').slice(0, 120),
            freeSearchesUsed: 0,
            plan: 'free',
            planExpiresAt: null,
            lastPaymentRef: null,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }
    };
    void ensureUserDoc();

    const unsubUser = onSnapshot(
      userRef,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setAccount({
            uid: d.uid,
            email: d.email,
            displayName: d.displayName ?? 'Agency User',
            freeSearchesUsed:
              typeof d.freeSearchesUsed === 'number' ? d.freeSearchesUsed : 0,
            plan: d.plan ?? 'free',
            planExpiresAt: d.planExpiresAt ?? null,
            lastPaymentRef: d.lastPaymentRef ?? null,
          });
        }
        setAccountLoading(false);
      },
      (err) => {
        setAccountLoading(false);
        handleFirestoreError(err, OperationType.GET, userPath);
      }
    );

    const settingsPath = `users/${user.uid}/settings/agency`;
    const settingsRef = doc(db, 'users', user.uid, 'settings', 'agency');
    const unsubSettings = onSnapshot(
      settingsRef,
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setAgencyProfile({
            agencyName: d.agencyName || DEFAULT_AGENCY_PROFILE.agencyName,
            senderName: d.senderName || DEFAULT_AGENCY_PROFILE.senderName,
            offerSummary: d.offerSummary || DEFAULT_AGENCY_PROFILE.offerSummary,
            portfolioUrl: d.portfolioUrl || '',
            emailProvider: d.emailProvider || 'mailto',
            resendApiKey: d.resendApiKey || '',
            resendFromEmail: d.resendFromEmail || '',
            resendReplyTo: d.resendReplyTo || '',
            brevoApiKey: d.brevoApiKey || '',
            mailjetApiKey: d.mailjetApiKey || '',
            mailjetApiSecret: d.mailjetApiSecret || '',
            mailtrapApiToken: d.mailtrapApiToken || '',
            smtp2goApiKey: d.smtp2goApiKey || '',
            emailWebhookUrl: d.emailWebhookUrl || '',
            emailWebhookToken: d.emailWebhookToken || '',
            whatsappProvider: d.whatsappProvider || 'wa_link',
            whatsappPhoneNumberId: d.whatsappPhoneNumberId || '',
            whatsappAccessToken: d.whatsappAccessToken || '',
            whatsappWebhookUrl: d.whatsappWebhookUrl || '',
            whatsappWebhookToken: d.whatsappWebhookToken || '',
          });
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, settingsPath);
      }
    );

    const leadsPath = `users/${user.uid}/leads`;
    const leadsQuery = query(
      collection(db, 'users', user.uid, 'leads'),
      where('ownerUid', '==', user.uid)
    );
    const unsubLeads = onSnapshot(
      leadsQuery,
      (snapshot) => {
        const nextLeads: Record<string, BusinessLead> = {};
        const nextNotes: Record<string, LeadNotesState> = {};

        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          const id = d.id || docSnap.id;
          nextLeads[id] = {
            id,
            name: d.name || 'Business',
            category: d.category || 'Local Business',
            formattedAddress: d.formattedAddress || 'Address unavailable',
            shortAddress: d.shortAddress || d.formattedAddress || 'Address unavailable',
            lat: typeof d.lat === 'number' ? d.lat : null,
            lng: typeof d.lng === 'number' ? d.lng : null,
            isServiceAreaOnly: Boolean(d.isServiceAreaOnly),
            businessStatus: d.businessStatus || null,
            websiteUri: d.websiteUri || null,
            websiteType:
              d.websiteType === 'official' ||
              d.websiteType === 'social_only' ||
              d.websiteType === 'none'
                ? d.websiteType
                : d.hasWebsite
                  ? 'official'
                  : 'none',
            socialWebsitePlatform:
              typeof d.socialWebsitePlatform === 'string'
                ? d.socialWebsitePlatform
                : null,
            nationalPhone: d.nationalPhone || null,
            internationalPhone: d.internationalPhone || null,
            rating: typeof d.rating === 'number' ? d.rating : null,
            userRatingCount: typeof d.userRatingCount === 'number' ? d.userRatingCount : 0,
            hasOpeningHours: Boolean(d.hasOpeningHours),
            weekdayDescriptions: [],
            photosCount: typeof d.photosCount === 'number' ? d.photosCount : 0,
            previewPhotoUri: null,
            previewPhotoAttributions: [],
            googleMapsUri: d.googleMapsUri || null,
            placeAttributions: [],
            gaps: [],
            hasWebsite: Boolean(d.hasWebsite),
            opportunityTier: d.opportunityTier || (d.hasWebsite ? 'profile_gap' : 'prime_web'),
            opportunityLabel: d.opportunityLabel || (d.hasWebsite ? 'Profile Gap' : 'No Website'),
            gmbStatus: d.gmbStatus || 'incomplete_gbp',
            gmbStatusLabel: d.gmbStatusLabel || 'Incomplete GMB',
            gmbMissingChecks: [],
            discoverySource: typeof d.discoverySource === 'string' ? d.discoverySource : undefined,
            socialEnrichment:
              d.socialLinks || d.ownerName || d.ownerEmail || d.discoveredEmail
                ? {
                    status: 'done',
                    websiteReachable: true,
                    ownerName: d.ownerName || null,
                    ownerEmail: d.ownerEmail || null,
                    email: d.ownerEmail || d.discoveredEmail || null,
                    emails: [d.ownerEmail, d.discoveredEmail].filter(
                      (v, i, arr): v is string => Boolean(v) && arr.indexOf(v) === i
                    ),
                    socials: d.socialLinks ?? {
                      instagram: null,
                      facebook: null,
                      linkedin: null,
                      youtube: null,
                      x: null,
                    },
                  }
                : undefined,
            discoveredAt: d.discoveredAt || new Date().toISOString(),
          };
          nextNotes[id] = {
            status: d.status || 'new',
            notes: d.notes || '',
            customEmail: d.ownerEmail || d.discoveredEmail || undefined,
            ownerName: typeof d.ownerName === 'string' ? d.ownerName : undefined,
            ownerEmail: typeof d.ownerEmail === 'string' ? d.ownerEmail : undefined,
            outreachCount:
              typeof d.outreachCount === 'number' ? d.outreachCount : 0,
            lastContactedAt:
              typeof d.lastContactedAt === 'string' ? d.lastContactedAt : null,
            convertedAt:
              typeof d.convertedAt === 'string' ? d.convertedAt : null,
            interactions: Array.isArray(d.interactions) ? d.interactions : [],
            tags: Array.isArray(d.tags)
              ? d.tags
                  .filter(
                    (t: unknown): t is { id: string; label: string; color: string } =>
                      Boolean(
                        t &&
                          typeof t === 'object' &&
                          typeof (t as { label?: unknown }).label === 'string'
                      )
                  )
                  .slice(0, 10)
                  .map((t) => ({
                    id: String(t.id || t.label).slice(0, 60),
                    label: String(t.label).slice(0, 28),
                    color: (t.color as LeadNotesState['tags'] extends (infer U)[] | undefined
                      ? U extends { color: infer C }
                        ? C
                        : never
                      : never) || 'blue',
                  }))
              : [],
            updatedAt:
              typeof d.updatedAt === 'string'
                ? d.updatedAt
                : new Date().toISOString(),
          };
        });

        setSavedLeadsMap(nextLeads);
        setNotesMap((prev) => ({ ...prev, ...nextNotes }));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, leadsPath);
      }
    );

    return () => {
      cancelled = true;
      unsubUser();
      unsubSettings();
      unsubLeads();
    };
  }, [authReady, user]);

  const refreshPaymentStatus = useCallback(async () => {
    if (!user) return;
    try {
      const tzOffsetMinutes = new Date().getTimezoneOffset();
      const res = await authorizedFetch(
        `/api/payments/status?uid=${encodeURIComponent(user.uid)}&tzOffsetMinutes=${encodeURIComponent(
          String(tzOffsetMinutes)
        )}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        hasActivePlan?: boolean;
        plan?: 'free' | 'weekly_99' | 'monthly_199';
        planExpiresAt?: string | null;
        lastPaymentRef?: string | null;
        freeDailyLimit?: number;
        freeSearchesUsed?: number;
        freeSearchesRemaining?: number;
        nextResetAt?: string | null;
        isAdmin?: boolean;
        pendingUtrCount?: number;
        activePaidUsersCount?: number;
        totalRevenueInr?: number;
        razorpayEnabled?: boolean;
        razorpayKeyId?: string | null;
        upiId?: string | null;
        upiPayeeName?: string;
        latestRequest?: {
          utr: string;
          plan: 'weekly_99' | 'monthly_199';
          amountInr: 99 | 199;
          status: 'pending' | 'approved' | 'rejected';
          note: string | null;
          submittedAt: string;
          reviewedAt: string | null;
        } | null;
      };
      if (!data.ok) return;
      setServerPlanState({
        checkedUid: user.uid,
        hasActivePlan: Boolean(data.hasActivePlan),
        plan: data.plan ?? 'free',
        planExpiresAt: data.planExpiresAt ?? null,
        lastPaymentRef: data.lastPaymentRef ?? null,
        isAdmin: Boolean(data.isAdmin),
        pendingUtrCount: typeof data.pendingUtrCount === 'number' ? data.pendingUtrCount : 0,
        activePaidUsersCount: typeof data.activePaidUsersCount === 'number' ? data.activePaidUsersCount : 0,
        totalRevenueInr: typeof data.totalRevenueInr === 'number' ? data.totalRevenueInr : 0,
        razorpayEnabled: Boolean(data.razorpayEnabled),
        razorpayKeyId: data.razorpayKeyId ?? null,
        upiId: data.upiId ?? 's5305704393562990@slc',
        upiPayeeName: data.upiPayeeName || 'VINEBDIGITAL',
        latestRequest: data.latestRequest ?? null,
      });
      setSearchQuota({
        checkedUid: user.uid,
        dailyLimit: typeof data.freeDailyLimit === 'number' ? data.freeDailyLimit : 3,
        used: typeof data.freeSearchesUsed === 'number' ? data.freeSearchesUsed : 0,
        remaining:
          typeof data.freeSearchesRemaining === 'number'
            ? Math.max(0, data.freeSearchesRemaining)
            : 3,
        nextResetAt: data.nextResetAt ?? null,
      });
    } catch {
      setServerPlanState((prev) =>
        prev.checkedUid === user.uid
          ? prev
          : {
              ...prev,
              checkedUid: null,
              hasActivePlan: false,
              plan: 'free',
              planExpiresAt: null,
              lastPaymentRef: null,
            }
      );
    }
  }, [user]);

  // Sync payment status & daily search quota from backend server ledger + live Firestore subscription listener
  useEffect(() => {
    if (!authReady || !user) return;
    void refreshPaymentStatus();

    const subPath = `subscriptions/${user.uid}`;
    const subRef = doc(db, 'subscriptions', user.uid);
    let lastSubSignature: string | null = null;
    const unsubSubscription = onSnapshot(
      subRef,
      (snap) => {
        const d = snap.exists() ? snap.data() : null;
        const sig = d
          ? `${String(d.plan || '')}:${String(d.expiresAt || '')}:${String(d.paymentRef || '')}:${String(d.updatedAt || '')}`
          : 'none';
        if (lastSubSignature !== null && sig !== lastSubSignature) {
          void refreshPaymentStatus();
        }
        lastSubSignature = sig;
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, subPath);
      }
    );

    return () => unsubSubscription();
  }, [authReady, user, refreshPaymentStatus]);

  // Auto-refresh quota immediately after 12:00 AM daily reset if the workspace stays open
  useEffect(() => {
    if (!user || !searchQuota.nextResetAt) return;
    const resetMs = new Date(searchQuota.nextResetAt).getTime();
    if (!Number.isFinite(resetMs)) return;
    const delayMs = resetMs - Date.now() + 800;
    if (delayMs <= 0) {
      void refreshPaymentStatus();
      return;
    }
    const cappedDelay = Math.min(delayMs, 24 * 60 * 60 * 1000 + 5000);
    const timer = window.setTimeout(() => {
      void refreshPaymentStatus();
    }, cappedDelay);
    return () => window.clearTimeout(timer);
  }, [user, searchQuota.nextResetAt, refreshPaymentStatus]);

  // Remove any legacy/unverified paid user in Firestore when server ledger has no active subscription
  useEffect(() => {
    if (!user || !account) return;
    if (serverPlanState.checkedUid !== user.uid) return;
    if (
      !serverPlanState.hasActivePlan &&
      (account.plan !== 'free' ||
        account.planExpiresAt !== null ||
        account.lastPaymentRef !== null)
    ) {
      const userPath = `users/${user.uid}`;
      void updateDoc(doc(db, 'users', user.uid), {
        plan: 'free',
        planExpiresAt: null,
        lastPaymentRef: null,
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      });
    }
  }, [user, account, serverPlanState]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const friendlyMessage = formatAuthError(err);
      if (friendlyMessage) {
        setAuthError(friendlyMessage);
      }
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const hasUnlimitedPlan = useMemo(() => {
    if (!user || !account) return false;
    if (serverPlanState.checkedUid !== user.uid || !serverPlanState.hasActivePlan) {
      return false;
    }
    if (
      serverPlanState.plan !== 'weekly_99' &&
      serverPlanState.plan !== 'monthly_199'
    ) {
      return false;
    }
    if (!serverPlanState.planExpiresAt) return false;
    return new Date(serverPlanState.planExpiresAt).getTime() > Date.now();
  }, [user, account, serverPlanState]);

  const freeSearchesRemaining = !user
    ? 3
    : hasUnlimitedPlan
      ? searchQuota.dailyLimit
      : searchQuota.remaining;
  const freeSearchesUsed = !user || hasUnlimitedPlan ? 0 : searchQuota.used;
  const freeDailyLimit = searchQuota.dailyLimit;
  const nextResetAt = searchQuota.nextResetAt;

  // Expose effective account state synced strictly with server verification
  const effectiveAccount = useMemo<UserAccountState | null>(() => {
    if (!account) return null;
    if (hasUnlimitedPlan) {
      return {
        ...account,
        freeSearchesUsed: 0,
        plan: serverPlanState.plan,
        planExpiresAt: serverPlanState.planExpiresAt,
        lastPaymentRef: serverPlanState.lastPaymentRef,
      };
    }
    return {
      ...account,
      freeSearchesUsed,
      plan: 'free',
      planExpiresAt: null,
      lastPaymentRef: null,
    };
  }, [account, hasUnlimitedPlan, serverPlanState, freeSearchesUsed]);

  const tryConsumeSearch = useCallback(async (): Promise<{
    allowed: boolean;
    dailyLimitReached?: boolean;
    nextResetAt?: string | null;
    searchToken?: string;
    error?: string;
  }> => {
    if (!user) return { allowed: false };
    try {
      const tzOffsetMinutes = new Date().getTimezoneOffset();
      const res = await authorizedFetch('/api/search/authorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ uid: user.uid, tzOffsetMinutes }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        dailyLimitReached?: boolean;
        freeSearchesUsed?: number;
        freeSearchesRemaining?: number;
        nextResetAt?: string | null;
        searchToken?: string;
        error?: string;
      };
      if (
        typeof data.freeSearchesRemaining === 'number' ||
        typeof data.freeSearchesUsed === 'number' ||
        data.nextResetAt
      ) {
        setSearchQuota((prev) => ({
          checkedUid: user.uid,
          dailyLimit: prev.dailyLimit,
          used:
            typeof data.freeSearchesUsed === 'number'
              ? data.freeSearchesUsed
              : prev.used,
          remaining:
            typeof data.freeSearchesRemaining === 'number'
              ? Math.max(0, data.freeSearchesRemaining)
              : prev.remaining,
          nextResetAt: data.nextResetAt ?? prev.nextResetAt,
        }));
      }
      if (!res.ok || !data.ok) {
        const defaultMsg =
          res.status === 429
            ? 'Search temporarily paused due to high scan activity. Please try again in a few minutes.'
            : `Search service unavailable (HTTP ${res.status}). Please try again in a moment.`;
        return {
          allowed: false,
          dailyLimitReached: Boolean(data.dailyLimitReached),
          nextResetAt: data.nextResetAt ?? searchQuota.nextResetAt,
          error: data.error || defaultMsg,
        };
      }
      return {
        allowed: true,
        nextResetAt: data.nextResetAt ?? searchQuota.nextResetAt,
        searchToken: data.searchToken,
      };
    } catch {
      return {
        allowed: false,
        error: 'Unable to verify search quota right now. Please check your connection and try again.',
      };
    }
  }, [user, account, searchQuota.nextResetAt]);

  // Submit 12-digit UPI UTR for pending verification (does NOT unlock paid features without server/admin verification)
  const submitUtrForVerification = useCallback(
    async (plan: 'weekly_99' | 'monthly_199', paymentRef: string): Promise<string> => {
      if (!user) {
        throw new Error('Please sign in first before submitting a payment UTR.');
      }
      const res = await authorizedFetch('/api/payments/submit-utr', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          plan,
          paymentRef: paymentRef.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to submit UTR for verification.');
      }
      await refreshPaymentStatus();
      return (
        data.message ||
        'UTR submitted for verification. Your plan activates once confirmed.'
      );
    },
    [user, refreshPaymentStatus]
  );

  const fetchAdminPayments = useCallback(async () => {
    if (!user) throw new Error('Sign in required.');
    const res = await authorizedFetch('/api/admin/payments');
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      requests?: {
        utr: string;
        uid: string;
        email: string;
        plan: 'weekly_99' | 'monthly_199';
        amountInr: 99 | 199;
        status: 'pending' | 'approved' | 'rejected';
        note?: string;
        submittedAt: string;
      }[];
      subscriptions?: {
        uid: string;
        email: string;
        plan: 'weekly_99' | 'monthly_199';
        amountInr: 99 | 199;
        paymentRef: string;
        verifiedBy: string;
        expiresAt: string;
      }[];
      exhaustedFreeCount?: number;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Failed to load billing ledger.');
    }
    return {
      requests: data.requests ?? [],
      subscriptions: data.subscriptions ?? [],
      exhaustedFreeCount:
        typeof data.exhaustedFreeCount === 'number' ? data.exhaustedFreeCount : 0,
    };
  }, [user]);

  const adminResetExhaustedLimits = useCallback(
    async (all = false): Promise<number> => {
      if (!user) return 0;
      const res = await authorizedFetch('/api/admin/limits/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ all }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        resetCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to reset free search limits.');
      }
      await refreshPaymentStatus();
      return typeof data.resetCount === 'number' ? data.resetCount : 0;
    },
    [user, refreshPaymentStatus]
  );

  const adminApproveUtr = useCallback(
    async (utr: string) => {
      if (!user) return;
      const res = await authorizedFetch('/api/admin/payments/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ utr }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to approve UTR.');
      }
      await refreshPaymentStatus();
    },
    [user, refreshPaymentStatus]
  );

  const adminRejectUtr = useCallback(
    async (utr: string, note?: string) => {
      if (!user) return;
      const res = await authorizedFetch('/api/admin/payments/reject', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ utr, note }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to reject UTR.');
      }
      await refreshPaymentStatus();
    },
    [user, refreshPaymentStatus]
  );

  const adminRevokePaidPlan = useCallback(
    async (params: { uid?: string; all?: boolean }) => {
      if (!user) return;
      const res = await authorizedFetch('/api/admin/payments/revoke', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(params),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to revoke paid access.');
      }
      await refreshPaymentStatus();
    },
    [user, refreshPaymentStatus]
  );

  const saveAgencySettings = useCallback(
    async (next: AgencyProfile) => {
      setAgencyProfile(next);
      try {
        localStorage.setItem('leadfind_agency_profile', JSON.stringify(next));
      } catch {}
      if (!user) return;
      const settingsPath = `users/${user.uid}/settings/agency`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'settings', 'agency'), {
          ownerUid: user.uid,
          agencyName: next.agencyName.slice(0, 160),
          senderName: next.senderName.slice(0, 120),
          offerSummary: next.offerSummary.slice(0, 300),
          portfolioUrl: next.portfolioUrl.slice(0, 300),
          emailProvider: next.emailProvider,
          resendApiKey: (next.resendApiKey || '').slice(0, 200),
          resendFromEmail: (next.resendFromEmail || '').slice(0, 200),
          resendReplyTo: (next.resendReplyTo || '').slice(0, 200),
          brevoApiKey: (next.brevoApiKey || '').slice(0, 250),
          mailjetApiKey: (next.mailjetApiKey || '').slice(0, 200),
          mailjetApiSecret: (next.mailjetApiSecret || '').slice(0, 200),
          mailtrapApiToken: (next.mailtrapApiToken || '').slice(0, 250),
          smtp2goApiKey: (next.smtp2goApiKey || '').slice(0, 250),
          emailWebhookUrl: (next.emailWebhookUrl || '').slice(0, 400),
          emailWebhookToken: (next.emailWebhookToken || '').slice(0, 300),
          whatsappProvider: next.whatsappProvider,
          whatsappPhoneNumberId: next.whatsappPhoneNumberId.slice(0, 100),
          whatsappAccessToken: next.whatsappAccessToken.slice(0, 400),
          whatsappWebhookUrl: next.whatsappWebhookUrl.slice(0, 400),
          whatsappWebhookToken: next.whatsappWebhookToken.slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, settingsPath);
      }
    },
    [user]
  );

  const persistLeadRecord = useCallback(
    async (lead: BusinessLead, tracker: LeadNotesState) => {
      if (!user) return;
      const safeId = toSafeDocId(lead.id);
      const leadPath = `users/${user.uid}/leads/${safeId}`;
      try {
        await setDoc(doc(db, 'users', user.uid, 'leads', safeId), {
          ownerUid: user.uid,
          id: safeId,
          name: lead.name.slice(0, 200),
          category: lead.category.slice(0, 120),
          formattedAddress: lead.formattedAddress.slice(0, 300),
          shortAddress: lead.shortAddress.slice(0, 300),
          lat: lead.lat,
          lng: lead.lng,
          isServiceAreaOnly: lead.isServiceAreaOnly,
          businessStatus: lead.businessStatus,
          websiteUri: lead.websiteUri ? lead.websiteUri.slice(0, 500) : null,
          websiteType: lead.websiteType ?? (lead.hasWebsite ? 'official' : 'none'),
          socialWebsitePlatform: lead.socialWebsitePlatform
            ? lead.socialWebsitePlatform.slice(0, 60)
            : null,
          nationalPhone: lead.nationalPhone ? lead.nationalPhone.slice(0, 60) : null,
          internationalPhone: lead.internationalPhone
            ? lead.internationalPhone.slice(0, 60)
            : null,
          rating: lead.rating,
          userRatingCount: lead.userRatingCount,
          hasOpeningHours: lead.hasOpeningHours,
          photosCount: lead.photosCount,
          googleMapsUri: lead.googleMapsUri ? lead.googleMapsUri.slice(0, 500) : null,
          hasWebsite: lead.hasWebsite,
          opportunityTier: lead.opportunityTier,
          opportunityLabel: lead.opportunityLabel.slice(0, 100),
          discoveredAt: lead.discoveredAt,
          discoveredEmail: (
            tracker.customEmail ||
            lead.socialEnrichment?.email ||
            ''
          )
            .trim()
            .slice(0, 200) || null,
          ownerName: (
            tracker.ownerName ||
            lead.socialEnrichment?.ownerName ||
            ''
          )
            .trim()
            .slice(0, 120) || null,
          ownerEmail: (
            tracker.ownerEmail ||
            lead.socialEnrichment?.ownerEmail ||
            ''
          )
            .trim()
            .slice(0, 200) || null,
          discoverySource: lead.discoverySource
            ? lead.discoverySource.slice(0, 60)
            : null,
          socialLinks: lead.socialEnrichment?.socials ?? null,
          gmbStatus: lead.gmbStatus,
          gmbStatusLabel: lead.gmbStatusLabel,
          outreachCount:
            typeof tracker.outreachCount === 'number'
              ? Math.max(0, Math.min(10000, Math.floor(tracker.outreachCount)))
              : 0,
          lastContactedAt: tracker.lastContactedAt
            ? tracker.lastContactedAt.slice(0, 50)
            : null,
          convertedAt: tracker.convertedAt
            ? tracker.convertedAt.slice(0, 50)
            : null,
          interactions: (tracker.interactions ?? []).slice(-40).map((item) => ({
            id: String(item.id).slice(0, 80),
            type: item.type,
            summary: String(item.summary).slice(0, 240),
            timestamp: String(item.timestamp).slice(0, 50),
          })),
          tags: (tracker.tags ?? []).slice(0, 10).map((t) => ({
            id: String(t.id).slice(0, 60),
            label: String(t.label).trim().slice(0, 28),
            color: String(t.color).slice(0, 20),
          })),
          status: tracker.status,
          notes: (tracker.notes || '').slice(0, 2000),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, leadPath);
      }
    },
    [user]
  );

  const deleteSavedLead = useCallback(
    async (leadId: string) => {
      if (!user) return;
      const safeId = toSafeDocId(leadId);
      const leadPath = `users/${user.uid}/leads/${safeId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'leads', safeId));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, leadPath);
      }
    },
    [user]
  );

  return {
    user,
    authReady,
    authError,
    account: effectiveAccount,
    accountLoading,
    hasUnlimitedPlan,
    freeSearchesRemaining,
    freeSearchesUsed,
    freeDailyLimit,
    nextResetAt,
    isAdmin: Boolean(
      user?.email &&
        user.email.trim().toLowerCase() === 'vinebdigital01@gmail.com' &&
        serverPlanState.checkedUid === user.uid &&
        serverPlanState.isAdmin
    ),
    paymentInfo: {
      upiId: serverPlanState.upiId,
      upiPayeeName: serverPlanState.upiPayeeName,
      pendingUtrCount: serverPlanState.pendingUtrCount,
      activePaidUsersCount: serverPlanState.activePaidUsersCount,
      totalRevenueInr: serverPlanState.totalRevenueInr,
      razorpayEnabled: serverPlanState.razorpayEnabled,
      razorpayKeyId: serverPlanState.razorpayKeyId,
      latestRequest: serverPlanState.latestRequest,
    },
    agencyProfile,
    setAgencyProfile,
    savedLeadsMap,
    setSavedLeadsMap,
    notesMap,
    setNotesMap,
    signInWithGoogle,
    signOutUser,
    tryConsumeSearch,
    refreshPaymentStatus,
    submitUtrForVerification,
    fetchAdminPayments,
    adminApproveUtr,
    adminRejectUtr,
    adminRevokePaidPlan,
    adminResetExhaustedLimits,
    saveAgencySettings,
    persistLeadRecord,
    deleteSavedLead,
  };
}
