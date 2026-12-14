import React, { useState } from 'react';
import { Check, Plus, Tag, X } from 'lucide-react';
import { LeadTag, LeadTagColor } from '../types/lead';
import {
  getLeadTagStyle,
  LEAD_TAG_PALETTE,
  makeTagId,
} from '../utils/leadTags';

interface LeadTagPickerProps {
  leadTags: LeadTag[];
  availableTags: LeadTag[];
  onToggleTag: (tag: LeadTag) => void;
  onCreateTag: (tag: LeadTag) => void;
  compact?: boolean;
}

export const LeadTagPicker: React.FC<LeadTagPickerProps> = ({
  leadTags,
  availableTags,
  onToggleTag,
  onCreateTag,
  compact = false,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState<LeadTagColor>('indigo');

  const activeKeys = new Set(
    leadTags.map((t) => t.label.trim().toLowerCase())
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLabel.trim().slice(0, 28);
    if (!cleaned) return;
    const tag: LeadTag = {
      id: makeTagId(cleaned),
      label: cleaned,
      color: newColor,
    };
    onCreateTag(tag);
    setNewLabel('');
    setIsAdding(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-slate-600 uppercase tracking-wider inline-flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-slate-400" />
          CRM Tags ({leadTags.length}/10)
        </span>
        <button
          type="button"
          onClick={() => setIsAdding((v) => !v)}
          className="text-[11px] font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
        >
          {isAdding ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
          {isAdding ? 'Cancel' : 'New Tag'}
        </button>
      </div>

      {/* Currently Applied Tags */}
      {leadTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {leadTags.map((tag) => {
            const style = getLeadTagStyle(tag.color);
            return (
              <span
                key={tag.id || tag.label}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${style.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${style.dotClass}`} />
                <span>{tag.label}</span>
                <button
                  type="button"
                  onClick={() => onToggleTag(tag)}
                  aria-label={`Remove tag ${tag.label}`}
                  className="ml-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {/* Create New Custom Tag Inline Form */}
      {isAdding && (
        <form
          onSubmit={handleCreate}
          className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5"
        >
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value.slice(0, 28))}
              placeholder="e.g. Q2 Target, Local SEO, Referred..."
              autoFocus
              className="flex-1 min-w-0 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-400"
            />
            <button
              type="submit"
              disabled={!newLabel.trim()}
              className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-40 cursor-pointer shrink-0"
            >
              Add
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[10px] font-medium text-slate-500">
              Color:
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {LEAD_TAG_PALETTE.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  onClick={() => setNewColor(swatch.id)}
                  title={swatch.label}
                  aria-label={`Select ${swatch.label} tag color`}
                  className={`w-5 h-5 rounded-full ${swatch.swatchClass} flex items-center justify-center transition-transform cursor-pointer ${
                    newColor === swatch.id
                      ? 'ring-2 ring-offset-1 ring-slate-900 scale-110'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  {newColor === swatch.id && (
                    <Check className="w-3 h-3 text-white stroke-[3]" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </form>
      )}

      {/* Quick-Toggle Palette of Existing / Preset Tags */}
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {availableTags.map((tag) => {
          const isApplied = activeKeys.has(tag.label.trim().toLowerCase());
          const style = getLeadTagStyle(tag.color);
          if (compact && isApplied) return null;
          return (
            <button
              key={tag.id || tag.label}
              type="button"
              onClick={() => onToggleTag(tag)}
              disabled={!isApplied && leadTags.length >= 10}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-40 ${
                isApplied
                  ? style.activeClass
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isApplied ? 'bg-white' : style.dotClass
                }`}
              />
              <span>{tag.label}</span>
              {isApplied && <Check className="w-3 h-3" />}
            </button>
          );
        })}
      </div>
    </div>
  );
};
