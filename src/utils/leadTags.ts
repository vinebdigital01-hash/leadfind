import { LeadNotesState, LeadTag, LeadTagColor } from '../types/lead';

export interface LeadTagColorStyle {
  id: LeadTagColor;
  label: string;
  badgeClass: string;
  dotClass: string;
  swatchClass: string;
  activeClass: string;
}

export const LEAD_TAG_PALETTE: LeadTagColorStyle[] = [
  {
    id: 'emerald',
    label: 'Emerald',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    swatchClass: 'bg-emerald-500',
    activeClass: 'bg-emerald-600 text-white border-emerald-600',
  },
  {
    id: 'blue',
    label: 'Blue',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    dotClass: 'bg-blue-500',
    swatchClass: 'bg-blue-500',
    activeClass: 'bg-blue-600 text-white border-blue-600',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    dotClass: 'bg-indigo-500',
    swatchClass: 'bg-indigo-500',
    activeClass: 'bg-indigo-600 text-white border-indigo-600',
  },
  {
    id: 'purple',
    label: 'Purple',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-500',
    swatchClass: 'bg-purple-500',
    activeClass: 'bg-purple-600 text-white border-purple-600',
  },
  {
    id: 'pink',
    label: 'Pink',
    badgeClass: 'bg-pink-50 text-pink-800 border-pink-200',
    dotClass: 'bg-pink-500',
    swatchClass: 'bg-pink-500',
    activeClass: 'bg-pink-600 text-white border-pink-600',
  },
  {
    id: 'red',
    label: 'Red',
    badgeClass: 'bg-red-50 text-red-800 border-red-200',
    dotClass: 'bg-red-500',
    swatchClass: 'bg-red-500',
    activeClass: 'bg-red-600 text-white border-red-600',
  },
  {
    id: 'orange',
    label: 'Orange',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    dotClass: 'bg-orange-500',
    swatchClass: 'bg-orange-500',
    activeClass: 'bg-orange-600 text-white border-orange-600',
  },
  {
    id: 'amber',
    label: 'Amber',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    swatchClass: 'bg-amber-500',
    activeClass: 'bg-amber-500 text-white border-amber-500',
  },
  {
    id: 'teal',
    label: 'Teal',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
    dotClass: 'bg-teal-500',
    swatchClass: 'bg-teal-500',
    activeClass: 'bg-teal-600 text-white border-teal-600',
  },
  {
    id: 'slate',
    label: 'Slate',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
    swatchClass: 'bg-slate-500',
    activeClass: 'bg-slate-700 text-white border-slate-700',
  },
];

export const DEFAULT_CRM_TAGS: LeadTag[] = [
  { id: 'vip_client', label: 'VIP Client', color: 'emerald' },
  { id: 'high_budget', label: 'High Budget', color: 'indigo' },
  { id: 'needs_redesign', label: 'Needs Redesign', color: 'orange' },
  { id: 'follow_up', label: 'Follow Up', color: 'amber' },
  { id: 'decision_maker', label: 'Decision Maker', color: 'blue' },
  { id: 'urgent', label: 'Hot Priority', color: 'red' },
];

const CUSTOM_TAGS_STORAGE_KEY = 'leadfind_crm_custom_tags_v1';

export function isValidLeadTagColor(color: unknown): color is LeadTagColor {
  return LEAD_TAG_PALETTE.some((p) => p.id === color);
}

export function getLeadTagStyle(color: LeadTagColor | string): LeadTagColorStyle {
  return (
    LEAD_TAG_PALETTE.find((p) => p.id === color) ??
    LEAD_TAG_PALETTE[1]
  );
}

export function makeTagId(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  return slug || `tag_${Date.now()}`;
}

export function loadCustomTagLibrary(): LeadTag[] {
  if (typeof window === 'undefined') return DEFAULT_CRM_TAGS;
  try {
    const raw = window.localStorage.getItem(CUSTOM_TAGS_STORAGE_KEY);
    if (!raw) return DEFAULT_CRM_TAGS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CRM_TAGS;
    const valid = parsed
      .filter(
        (t): t is LeadTag =>
          Boolean(
            t &&
              typeof t === 'object' &&
              typeof t.label === 'string' &&
              t.label.trim().length > 0 &&
              isValidLeadTagColor(t.color)
          )
      )
      .map((t) => ({
        id: String(t.id || makeTagId(t.label)).slice(0, 60),
        label: t.label.trim().slice(0, 28),
        color: t.color,
      }));
    return valid.length > 0 ? valid : DEFAULT_CRM_TAGS;
  } catch {
    return DEFAULT_CRM_TAGS;
  }
}

export function saveCustomTagLibrary(tags: LeadTag[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CUSTOM_TAGS_STORAGE_KEY,
      JSON.stringify(tags.slice(0, 40))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeAvailableTags(
  library: LeadTag[],
  notesMap: Record<string, LeadNotesState>
): LeadTag[] {
  const byKey = new Map<string, LeadTag>();
  for (const tag of library) {
    byKey.set(tag.label.trim().toLowerCase(), tag);
  }
  for (const tracker of Object.values(notesMap)) {
    for (const tag of tracker?.tags ?? []) {
      const key = tag.label.trim().toLowerCase();
      if (key && !byKey.has(key)) {
        byKey.set(key, {
          id: tag.id || makeTagId(tag.label),
          label: tag.label.trim().slice(0, 28),
          color: isValidLeadTagColor(tag.color) ? tag.color : 'blue',
        });
      }
    }
  }
  return Array.from(byKey.values());
}
