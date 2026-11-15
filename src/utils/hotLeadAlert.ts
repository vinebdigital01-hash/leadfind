import { BusinessLead } from '../types/lead';
import { calculateLeadScore } from './leadAudit';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function playHotLeadChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + startOffset + duration
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(880, 0, 0.16);
    playTone(1174.66, 0.13, 0.24);
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export type BrowserNotificationPermissionState =
  | NotificationPermission
  | 'unsupported';

export function getBrowserNotificationPermission(): BrowserNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function sendHotLeadBrowserNotification(hotLeads: BusinessLead[]): void {
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    Notification.permission !== 'granted' ||
    hotLeads.length === 0
  ) {
    return;
  }

  const sorted = [...hotLeads].sort(
    (a, b) => calculateLeadScore(b).score - calculateLeadScore(a).score
  );
  const top = sorted[0];
  const topScore = calculateLeadScore(top).score;

  const title =
    hotLeads.length === 1
      ? `Hot Lead Found: ${top.name} (${topScore}/100)`
      : `${hotLeads.length} Hot Leads Found! Top: ${top.name} (${topScore}/100)`;

  const body = `${top.category} · ${
    !top.hasWebsite ? 'No Website' : top.gmbStatusLabel
  } · ${top.shortAddress}`;

  try {
    const notification = new Notification(title, {
      body,
      tag: `leadatlas-hot-${top.id}`,
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Ignore environments where Notification constructor is restricted
  }
}
